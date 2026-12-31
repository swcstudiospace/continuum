/**
 * The Harness HTTP service surface for the Cosmo Nomad estate.
 *
 * One small fetch handler over the realised data-plane dependencies, giving
 * Nomad stable liveness, readiness and status probes without exposing any
 * credential, token, password or raw error text.
 *
 * Routes:
 *   - `GET /health` — liveness; no I/O, always 200 `{ ok: true }`.
 *   - `GET /ready` — readiness; 200 only when the ledger answers `SELECT 1`,
 *     the flow reports its stream state and the live Cosmo host connector
 *     answers its probe, else 503 with a value-free reason.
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

/** The live Cosmo host connector subset the service reads. */
export interface HarnessServiceCosmoHost {
	probe(): Promise<void>;
}

/** Structural dependencies, so tests and embedders can supply fakes. */
export interface HarnessServiceDeps {
	readonly ledger: HarnessServiceLedger;
	readonly flow: HarnessServiceFlow;
	readonly boot: HarnessServiceBoot;
	readonly cosmoHost: HarnessServiceCosmoHost;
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
	const [ledgerOk, flowOk, cosmoHostOk] = await Promise.all([
		probe(() => deps.ledger.query("SELECT 1")),
		probe(() => deps.flow.streamInfo()),
		probe(() => deps.cosmoHost.probe()),
	]);
	if (ledgerOk && flowOk && cosmoHostOk) return json({ ok: true }, 200);
	const failing = [
		{ name: "ledger", ok: ledgerOk },
		{ name: "flow", ok: flowOk },
		{ name: "cosmo_host", ok: cosmoHostOk },
	]
		.filter(check => !check.ok)
		.map(check => check.name);
	return json({ ok: false, reason: `${failing.join("_and_")}_unavailable` }, 503);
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
