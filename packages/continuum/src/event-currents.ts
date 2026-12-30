/**
 * The Harness event-currents registry: Cosmo's frozen-baseline pattern
 * (`CosmoHost.EventCurrents.Registry`, Cosmo `14fe4039`) adapted to the
 * Harness namespace in the `continuum_harness` database.
 *
 *   - `continuum_current_streams` — one row per stream definition:
 *     `stream_id, subject_pattern, schema_ref, retention, graph_id,
 *     owner, defined_at`. The `graph_id` is the stream's continuum
 *     graph, `event-currents/<stream>`. `schema_ref` is the artefact
 *     path plus the `sha256:` of its content.
 *   - `continuum_current_checkpoints` — consumer progress, one current
 *     row per subscription: `subscription, stream_id, stream_seq,
 *     consumer_seq, checkpoint_at, receipt_id`. A checkpoint is
 *     recorded only for progress the consumer actually made (the
 *     message was acked), and each checkpoint carries the receipt id
 *     of the ledger receipt that evidences it. Harness adaptation:
 *     where the frozen baseline keeps one row per proven checkpoint
 *     keyed by epoch node, the Harness registry keeps the *current*
 *     checkpoint per subscription and advances it in place — consumer
 *     progress is a current value, while the history of every advance
 *     lives in the ledger's append-only receipts.
 *   - `continuum_current_seed_caps` — persisted sha256 of the
 *     per-evidence seed capability `(receipt_id, node_id)`, so seeded
 *     evidence can be rolled back cross-process only by its holder.
 *
 * Stream definitions and seed caps are insert-only. Timestamps are
 * caller-supplied ISO-8601 strings, the ledger's standing convention.
 */
import { createHash } from "node:crypto";
import { EVENT_CURRENT_TABLES } from "./data-plane";
import { Ledger, literal, type LedgerRow } from "./ledger";

export const EVENT_CURRENTS_DDL: readonly string[] = [
	`
    CREATE TABLE IF NOT EXISTS continuum_current_streams (
        stream_id       VARCHAR NOT NULL,
        subject_pattern VARCHAR,
        schema_ref      VARCHAR,
        retention       VARCHAR,
        graph_id        VARCHAR,
        owner           VARCHAR,
        defined_at      VARCHAR
    )
    `,
	`
    CREATE TABLE IF NOT EXISTS continuum_current_checkpoints (
        subscription  VARCHAR NOT NULL,
        stream_id     VARCHAR,
        stream_seq    BIGINT,
        consumer_seq  BIGINT,
        checkpoint_at VARCHAR,
        receipt_id    VARCHAR
    )
    `,
	`
    CREATE TABLE IF NOT EXISTS continuum_current_seed_caps (
        receipt_id VARCHAR NOT NULL,
        node_id    VARCHAR,
        cap_hash   VARCHAR
    )
    `,
];

export interface CurrentStream {
	readonly streamId: string;
	readonly subjectPattern: string;
	readonly retention: string;
	readonly owner: string;
	/** Schema artefact path plus the `sha256:` of its content. */
	readonly schemaArtefactPath: string;
	readonly schemaContent: string;
}

export interface Checkpoint {
	readonly subscription: string;
	readonly streamId: string;
	readonly streamSeq: number;
	readonly consumerSeq: number;
	readonly receiptId: string;
}

/** Compose a stream's schema ref: artefact path + content hash. */
export function schemaRef(stream: Pick<CurrentStream, "schemaArtefactPath" | "schemaContent">): string {
	const digest = createHash("sha256").update(stream.schemaContent).digest("hex");
	return `${stream.schemaArtefactPath} sha256:${digest}`;
}

export class EventCurrents {
	readonly #ledger: Ledger;

	constructor(ledger: Ledger) {
		this.#ledger = ledger;
	}

	/** The registry's table names, in DDL order. */
	static tables(): readonly string[] {
		return EVENT_CURRENT_TABLES;
	}

	/** Apply the registry DDL (idempotent — every statement is IF NOT EXISTS). */
	async ensureTables(): Promise<void> {
		await EVENT_CURRENTS_DDL.reduce<Promise<void>>(
			(chain, statement) => chain.then(() => this.#ledger.exec(statement)),
			Promise.resolve(),
		);
	}

	/** Define a stream if absent (insert-only, idempotent). */
	async defineStream(stream: CurrentStream, at: string): Promise<void> {
		const existing = await this.#ledger.query(
			`SELECT stream_id FROM continuum_current_streams WHERE stream_id = ${literal(stream.streamId)}`,
		);
		if (existing.length > 0) return;
		const values = [
			literal(stream.streamId),
			literal(stream.subjectPattern),
			literal(schemaRef(stream)),
			literal(stream.retention),
			literal(`event-currents/${stream.streamId}`),
			literal(stream.owner),
			literal(at),
		];
		await this.#ledger.exec(
			`INSERT INTO continuum_current_streams (stream_id, subject_pattern, schema_ref, retention, graph_id, owner, defined_at) VALUES (${values.join(", ")})`,
		);
	}

	/** Read a stream definition back, or `undefined` when it is not defined. */
	async getStream(streamId: string): Promise<LedgerRow | undefined> {
		const rows = await this.#ledger.query(
			`SELECT stream_id, subject_pattern, schema_ref, retention, graph_id, owner, defined_at FROM continuum_current_streams WHERE stream_id = ${literal(streamId)}`,
		);
		return rows[0];
	}

	/**
	 * Advance a subscription's checkpoint to a proven position. The
	 * caller records the evidencing ledger receipt first; this writes
	 * the subscription's current row at the new position.
	 */
	async recordCheckpoint(checkpoint: Checkpoint, at: string): Promise<void> {
		const values = [
			literal(checkpoint.subscription),
			literal(checkpoint.streamId),
			literal(checkpoint.streamSeq),
			literal(checkpoint.consumerSeq),
			literal(at),
			literal(checkpoint.receiptId),
		];
		await this.#ledger.exec(
			`REPLACE INTO continuum_current_checkpoints (subscription, stream_id, stream_seq, consumer_seq, checkpoint_at, receipt_id) ON (subscription) VALUES (${values.join(", ")})`,
		);
	}

	/** Read a subscription's current checkpoint back, or `undefined`. */
	async getCheckpoint(subscription: string): Promise<LedgerRow | undefined> {
		const rows = await this.#ledger.query(
			`SELECT subscription, stream_id, stream_seq, consumer_seq, checkpoint_at, receipt_id FROM continuum_current_checkpoints WHERE subscription = ${literal(subscription)}`,
		);
		return rows[0];
	}

	/** Persist the hash of a seed capability for `(receipt_id, node_id)` (insert-only). */
	async registerSeedCap(receiptId: string, nodeId: string, capability: string): Promise<void> {
		const existing = await this.#ledger.query(
			`SELECT receipt_id FROM continuum_current_seed_caps WHERE receipt_id = ${literal(receiptId)}`,
		);
		if (existing.length > 0) return;
		const capHash = createHash("sha256").update(capability).digest("hex");
		await this.#ledger.exec(
			`INSERT INTO continuum_current_seed_caps (receipt_id, node_id, cap_hash) VALUES (${literal(receiptId)}, ${literal(nodeId)}, ${literal(capHash)})`,
		);
	}
}
