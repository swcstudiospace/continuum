/**
 * The Harness HTTP service surface for the Cosmo Nomad estate.
 *
 * One small fetch handler over the realised data-plane dependencies, giving
 * Nomad stable liveness, readiness and status probes without exposing any
 * credential, token, password or raw error text.
 *
 * Routes:
 *   - `GET /health` — liveness; no I/O, always 200 `{ ok: true }`.
 *   - `GET /ready` — readiness; 200 only when the ledger answers `SELECT 1`
 *     and the flow reports its stream state, else 503 with a value-free
 *     reason.
 *   - `GET /status` — the Harness namespace constants, the four boot
 *     connection entries (already value-free) and the flow stream info.
 *   - every other path — 404 JSON.
 */
import { CONNECTION_NAMES, type ProbeEntry } from "./boot-connections";
import { HARNESS_DATABASE, HARNESS_STREAM, HARNESS_SUBJECTS } from "./data-plane";

/** The ledger subset the service reads. */
export interface HarnessServiceLedger {
	query(sql: string): Promise<unknown>;
}

/** The flow subset the service reads. */
export interface HarnessServiceFlow {
	streamInfo(): Promise<{ readonly messages: number; readonly subjects: readonly string[] }>;
}

/** The boot-connections subset the service reads. */
export interface HarnessServiceBoot {
	status(): readonly ProbeEntry[];
}

/** Structural dependencies, so tests and embedders can supply fakes. */
export interface HarnessServiceDeps {
	readonly ledger: HarnessServiceLedger;
	readonly flow: HarnessServiceFlow;
	readonly boot: HarnessServiceBoot;
}

/** Stream state as reported by `/status`. */
export interface HarnessStreamInfo {
	readonly messages: number;
	readonly subjects: readonly string[];
}

/** The value-free `/status` payload. */
export interface HarnessStatus {
	readonly database: string;
	readonly stream: string;
	readonly subjects: string;
	readonly connections: readonly ProbeEntry[];
	readonly flow: HarnessStreamInfo | null;
}

/** The Harness service surface. */
export interface HarnessService {
	fetch(request: Request): Promise<Response>;
	status(): Promise<HarnessStatus>;
}

const REASON_LEDGER = "ledger_unavailable";
const REASON_FLOW = "flow_unavailable";
const REASON_BOTH = "ledger_and_flow_unavailable";

function json(body: unknown, status: number): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

async function probe(run: () => Promise<unknown>): Promise<boolean> {
	try {
		await run();
		return true;
	} catch {
		return false;
	}
}

async function readiness(deps: HarnessServiceDeps): Promise<Response> {
	const [ledgerOk, flowOk] = await Promise.all([
		probe(() => deps.ledger.query("SELECT 1")),
		probe(() => deps.flow.streamInfo()),
	]);
	if (ledgerOk && flowOk) return json({ ok: true }, 200);
	if (!ledgerOk && !flowOk) return json({ ok: false, reason: REASON_BOTH }, 503);
	return json({ ok: false, reason: ledgerOk ? REASON_FLOW : REASON_LEDGER }, 503);
}

async function statusOf(deps: HarnessServiceDeps): Promise<HarnessStatus> {
	const entries = deps.boot.status();
	const connections = CONNECTION_NAMES.map(name => entries.find(entry => entry.name === name)).filter(
		(entry): entry is ProbeEntry => entry !== undefined,
	);
	let flow: HarnessStreamInfo | null = null;
	try {
		flow = await deps.flow.streamInfo();
	} catch {
		flow = null;
	}
	return {
		database: HARNESS_DATABASE,
		stream: HARNESS_STREAM,
		subjects: HARNESS_SUBJECTS,
		connections,
		flow,
	};
}

/** Build the Harness service over its structural dependencies. */
export function createHarnessService(deps: HarnessServiceDeps): HarnessService {
	const status = (): Promise<HarnessStatus> => statusOf(deps);
	const fetchHandler = async (request: Request): Promise<Response> => {
		if (request.method !== "GET") return json({ ok: false, error: "not_found" }, 404);
		const pathname = new URL(request.url).pathname;
		switch (pathname) {
			case "/health":
				return json({ ok: true }, 200);
			case "/ready":
				return readiness(deps);
			case "/status":
				return json(await status(), 200);
			default:
				return json({ ok: false, error: "not_found" }, 404);
		}
	};
	return { fetch: fetchHandler, status };
}
