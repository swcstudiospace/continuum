/**
 * The Harness ledger: a Databend client on Cosmo's frozen-baseline
 * pattern (`CosmoHost.Continuum.Ledger`, Cosmo `14fe4039`), adapted to
 * the Harness-owned `continuum_harness` database.
 *
 * The ledger is reached over Databend's HTTP query API at the plane's
 * loopback endpoint. Every request carries the session role + database
 * in the request's session object. The password is read from its file
 * at call time; its value is never logged or returned.
 *
 * Every value placed in a statement built here passes through one
 * literal function: `null` is `NULL`, integers are bare, strings are
 * escaped and quoted. A string holding a NUL byte, or a value of any
 * other type, is refused with a `DataPlaneError` before any statement
 * is sent.
 *
 * The ledger is append-only: transitions and receipts are insert-only
 * (receipt seeding is the reference driver's delete-free `REPLACE`),
 * and snapshots are a reproducible cache, never the truth.
 */
import * as fs from "node:fs";
import { DataPlaneError, HARNESS_DATABASE, LEDGER_TABLES, type DataPlaneConfig } from "./data-plane";

/** DDL for the ledger core, adapted from the frozen-baseline column sets. */
export const LEDGER_DDL: readonly string[] = [
	`
    CREATE TABLE IF NOT EXISTS continuum_graphs (
        graph_id       VARCHAR NOT NULL,
        title          VARCHAR,
        owner          VARCHAR,
        kernel_version VARCHAR,
        machine_version VARCHAR,
        created_at     VARCHAR
    )
    `,
	`
    CREATE TABLE IF NOT EXISTS continuum_transitions (
        node_id      VARCHAR NOT NULL,
        graph_id     VARCHAR,
        seq          BIGINT NOT NULL,
        from_state   VARCHAR,
        to_state     VARCHAR,
        event        VARCHAR,
        origin_state VARCHAR,
        evidence_ref VARCHAR,
        at           VARCHAR,
        note         VARCHAR
    )
    `,
	`
    CREATE TABLE IF NOT EXISTS continuum_snapshots (
        node_id    VARCHAR NOT NULL,
        graph_id   VARCHAR,
        seq        BIGINT,
        state      VARCHAR,
        context    VARCHAR,
        updated_at VARCHAR
    )
    `,
	`
    CREATE TABLE IF NOT EXISTS continuum_receipts (
        receipt_id    VARCHAR NOT NULL,
        ts            VARCHAR,
        correlation_id VARCHAR,
        caller        VARCHAR,
        tool          VARCHAR,
        outcome       VARCHAR,
        detail        VARCHAR
    )
    `,
];

export type LedgerValue = string | number | null;
export type LedgerRow = readonly unknown[];

/** Escape a string literal for Databend SQL (the reference driver's convention). */
export function escapeLiteral(value: string): string {
	return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/** The one path from a value to SQL text. */
export function literal(value: LedgerValue): string {
	if (value === null) return "NULL";
	if (typeof value === "number") {
		if (!Number.isInteger(value)) throw new DataPlaneError("invalid_input", "non-integer number");
		return String(value);
	}
	if (typeof value === "string") {
		if (value.includes("\0")) throw new DataPlaneError("invalid_input", "NUL byte in string");
		return `'${escapeLiteral(value)}'`;
	}
	throw new DataPlaneError("invalid_input", `unsupported value type ${typeof value}`);
}

function literals(values: readonly LedgerValue[]): string[] {
	return values.map(literal);
}

interface QueryPage {
	readonly data?: unknown[][];
	readonly next_uri?: string | null;
	readonly state?: string;
	readonly error?: { readonly message?: string } | null;
}

export class Ledger {
	readonly config: DataPlaneConfig;

	constructor(config: DataPlaneConfig) {
		this.config = config;
	}

	#password(): string {
		try {
			return fs.readFileSync(this.config.databendPasswordPath, "utf8").trim();
		} catch {
			throw new DataPlaneError(
				"password_read_failed",
				`cannot read the Databend password file at ${this.config.databendPasswordPath}`,
			);
		}
	}

	/**
	 * Run one SQL statement against `database` (default: the Harness
	 * database). Returns the result rows; every result page is followed.
	 */
	async query(sql: string, database: string = this.config.database): Promise<LedgerRow[]> {
		const body = JSON.stringify({
			sql,
			session: this.config.databendRole === null ? { database } : { database, role: this.config.databendRole },
			pagination: { wait_time_secs: 30, max_rows_in_buffer: 50_000, max_rows_per_page: 50_000 },
		});
		const headers = {
			authorization: `Basic ${Buffer.from(`${this.config.databendUser}:${this.#password()}`).toString("base64")}`,
			"content-type": "application/json",
		};
		const first = await fetch(`${this.config.databendUrl}/v1/query`, { method: "POST", headers, body });
		return this.#follow(first, headers, []);
	}

	async #follow(response: Response, headers: Record<string, string>, pages: LedgerRow[][]): Promise<LedgerRow[]> {
		if (response.status !== 200) throw new DataPlaneError("http_status", String(response.status));
		const page = (await response.json()) as QueryPage;
		if (page.error?.message) throw new DataPlaneError("query_failed", page.error.message);
		const rows = (page.data ?? []) as LedgerRow[];
		if (page.next_uri) {
			if (!page.next_uri.startsWith("/v1/query/")) {
				throw new DataPlaneError("unexpected_response", "next_uri outside the query API");
			}
			const next = await fetch(`${this.config.databendUrl}${page.next_uri}`, { method: "GET", headers });
			return this.#follow(next, headers, [...pages, rows]);
		}
		if (page.state === "Succeeded" || page.state === undefined) return [...pages, rows].flat();
		throw new DataPlaneError("unexpected_response", `query state ${page.state ?? "unknown"}`);
	}

	/** Run a statement that returns no rows of interest. */
	async exec(sql: string, database: string = this.config.database): Promise<void> {
		await this.query(sql, database);
	}

	/**
	 * Create the Harness database and the ledger core tables
	 * (idempotent). Creating a database is an estate provisioning act:
	 * when the connecting principal cannot create it (Cosmo's
	 * `omega_plane` role holds no CreateDatabase privilege — the
	 * namespace is provisioned by the estate's Databend app principal),
	 * creation is skipped only when the database verifiably answers.
	 */
	async ensureTables(): Promise<void> {
		try {
			await this.exec(`CREATE DATABASE IF NOT EXISTS ${HARNESS_DATABASE}`, "system");
		} catch {
			await this.query("SELECT 1", HARNESS_DATABASE);
		}
		await LEDGER_DDL.reduce<Promise<void>>(
			(chain, statement) => chain.then(() => this.exec(statement)),
			Promise.resolve(),
		);
	}

	/** The ledger's table names, in DDL order. */
	static tables(): readonly string[] {
		return LEDGER_TABLES;
	}

	/** Register a graph if absent (idempotent, as the reference driver). */
	async registerGraph(
		graphId: string,
		title: string,
		owner: string,
		kernelVersion: string,
		machineVersion: string,
		at: string,
	): Promise<void> {
		const values: readonly LedgerValue[] = [graphId, title, owner, kernelVersion, machineVersion, at];
		const existing = await this.query(`SELECT graph_id FROM continuum_graphs WHERE graph_id = ${literal(graphId)}`);
		if (existing.length > 0) return;
		await this.exec(
			`INSERT INTO continuum_graphs (graph_id, title, owner, kernel_version, machine_version, created_at) VALUES (${literals(values).join(", ")})`,
		);
	}

	/**
	 * Append one transition row (insert only). Idempotent on
	 * `(node_id, seq)`: the same transition already there is a no-op, a
	 * different one is a `seq_conflict` error. Per-node engine calls are
	 * serialized by `ContinuumEngine`; this keeps the ledger's own
	 * idempotent guard and conflict report.
	 */
	async appendTransition(
		nodeId: string,
		graphId: string,
		seq: number,
		record: {
			readonly from: string | null;
			readonly to: string | null;
			readonly event: string | null;
			readonly origin: string | null;
			readonly at: string;
			readonly note?: string;
		},
		evidenceRef: string | null,
	): Promise<void> {
		const values: readonly LedgerValue[] = [
			nodeId,
			graphId,
			seq,
			record.from,
			record.to,
			record.event,
			record.origin,
			evidenceRef === "" ? null : evidenceRef,
			record.at,
			record.note ?? "",
		];
		const existing = await this.query(
			`SELECT from_state, to_state, event, evidence_ref, note FROM continuum_transitions WHERE node_id = ${literal(nodeId)} AND seq = ${literal(seq)}`,
		);
		if (existing.length > 0) {
			const [from, to, event, evidence, note] = existing[0] as [unknown, unknown, unknown, unknown, unknown];
			const same =
				from === record.from &&
				to === record.to &&
				event === record.event &&
				(evidence ?? null) === (evidenceRef === "" ? null : evidenceRef) &&
				note === (record.note ?? "");
			if (same) return;
			throw new DataPlaneError("seq_conflict", `node ${nodeId} seq ${seq} already holds a different transition`);
		}
		await this.exec(
			`INSERT INTO continuum_transitions (node_id, graph_id, seq, from_state, to_state, event, origin_state, evidence_ref, at, note) VALUES (${literals(values).join(", ")})`,
		);
	}

	/** Read back a node's transition rows, in seq order. */
	async readTransitions(nodeId: string): Promise<LedgerRow[]> {
		return this.query(
			`SELECT node_id, graph_id, seq, from_state, to_state, event, origin_state, evidence_ref, at, note FROM continuum_transitions WHERE node_id = ${literal(nodeId)} ORDER BY seq`,
		);
	}

	/** How many transition rows the ledger holds for a node. */
	async transitionCount(nodeId: string): Promise<number> {
		const rows = await this.query(`SELECT count() FROM continuum_transitions WHERE node_id = ${literal(nodeId)}`);
		const first = rows[0]?.[0];
		return typeof first === "number" ? first : Number(first ?? 0);
	}

	/** Seed (or re-seed) an evidence receipt — the reference driver's replace. */
	async seedReceipt(
		receiptId: string,
		tool: string,
		outcome: string,
		detail: string,
		correlation = "",
		at: string,
	): Promise<void> {
		const values: readonly LedgerValue[] = [receiptId, at, correlation, "continuum-harness", tool, outcome, detail];
		await this.exec(
			`REPLACE INTO continuum_receipts (receipt_id, ts, correlation_id, caller, tool, outcome, detail) ON (receipt_id) VALUES (${literals(values).join(", ")})`,
		);
	}

	/** Whether a receipt id resolves to a real ledger row. */
	async lookupReceipt(receiptId: string): Promise<boolean> {
		const rows = await this.query(
			`SELECT receipt_id FROM continuum_receipts WHERE receipt_id = ${literal(receiptId)}`,
		);
		return rows.length > 0;
	}
}
