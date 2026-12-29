/**
 * Boot connections (W3, Cosmo Core Integration phase 15): Core,
 * Ultrathink, Substrate and Swarm connected from boot.
 *
 * Adapted from Cosmo's frozen-baseline `CosmoHost.Connections` pattern
 * (Cosmo `14fe4039`): one supervised set of clients, each holding a
 * transport that reaches the system's **existing surface at its
 * current admitted scope**, the same way the estate's connector for
 * that system reaches it — Core's registry script, Ultrathink's
 * loopback MCP over mTLS, Substrate's loopback MCP, Swarm's live
 * script. No new credentials, no widened scope, no new listener on
 * any estate service, and no fallback across surfaces: a failed read
 * is reported as that connection's failure, never rerouted.
 *
 * `boot()` probes every connection once, in parallel, and records a
 * per-connection entry (`{name, at, result}`). A connection that is
 * down, refused or undecodable lands as `{ok: false, error}` in its
 * own entry — boot itself never rejects on a connection's failure
 * (the degradation leg): the Harness starts with an honest map of
 * what it can reach, not with a crash or a silent hole.
 *
 * Credential discipline (Cosmo's, unchanged): the Ultrathink
 * connector key and the Substrate surface token are read from their
 * server env files **inside the shell pipeline** (via passwordless
 * `sudo -n`, the estate's on-host privilege seam) and piped into
 * curl's stdin as a header (`-H @-`). A secret never enters this
 * process, is never an argument of any process, and is never logged,
 * returned or recorded. Config carries endpoints and file *paths*
 * only.
 *
 * One adaptation from the reference: Cosmo's Substrate read predates
 * the estate's anonymous-off flip (FR-21), so it presented no token;
 * production now refuses anonymous `tools/call`, so this connection
 * presents the `muse` surface token for its read too, through the
 * same in-pipeline discipline as Cosmo's authenticated set.
 */
import { randomBytes } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

/** The four commissioned boot connections, in Cosmo's ADR order. */
export const CONNECTION_NAMES = ["core", "ultrathink", "substrate", "swarm"] as const;
export type ConnectionName = (typeof CONNECTION_NAMES)[number];

export interface BootConnectionsConfig {
	readonly coreRepo: string;
	readonly ultrathinkUrl: string;
	readonly ultrathinkEnvFile: string;
	readonly ultrathinkCa: string;
	readonly ultrathinkCert: string;
	readonly ultrathinkKey: string;
	readonly substrateUrl: string;
	readonly substrateEnvFile: string;
	readonly substrateTokenVar: string;
	readonly swarmRepo: string;
}

function expandHome(file: string): string {
	return file.startsWith("~/") ? path.join(os.homedir(), file.slice(2)) : file;
}

/**
 * Resolve the boot-connections configuration from the environment:
 * `HARNESS_*` variables name the repo paths, endpoints and credential
 * files; the defaults are the estate's Texas loopback surfaces.
 */
export function bootConnectionsConfig(
	env: Readonly<Record<string, string | undefined>> = process.env,
): BootConnectionsConfig {
	return {
		coreRepo: expandHome(env.HARNESS_CORE_REPO ?? "~/src/repos/gsd-pstack"),
		ultrathinkUrl: env.HARNESS_ULTRATHINK_URL ?? "https://127.0.0.1:8795/mcp",
		ultrathinkEnvFile: env.HARNESS_ULTRATHINK_ENV_FILE ?? "/etc/ultrathink/ultrathink.env",
		ultrathinkCa: env.HARNESS_ULTRATHINK_TLS_CA ?? "/etc/ultrathink/tls/ca.pem",
		ultrathinkCert: env.HARNESS_ULTRATHINK_TLS_CERT ?? "/etc/ultrathink/tls/edge/cert.pem",
		ultrathinkKey: env.HARNESS_ULTRATHINK_TLS_KEY ?? "/etc/ultrathink/tls/edge/key.pem",
		substrateUrl: env.HARNESS_SUBSTRATE_URL ?? "http://127.0.0.1:7410/mcp",
		substrateEnvFile: env.HARNESS_SUBSTRATE_ENV_FILE ?? "/etc/substrate/substrate.env",
		substrateTokenVar: env.HARNESS_SUBSTRATE_TOKEN_VAR ?? "SUBSTRATE_TOKEN_MUSE",
		swarmRepo: expandHome(env.HARNESS_SWARM_REPO ?? "~/src/repos/agent-swarm"),
	};
}

export interface CaptureResult {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
}

/** Process transports, injectable so the boot logic is unit-testable. */
export interface BootTransports {
	readonly exec: (
		cmd: readonly string[],
		opts: { readonly cwd?: string; readonly timeoutMs: number },
	) => Promise<CaptureResult>;
	readonly shell: (
		script: string,
		args: readonly string[],
		opts: { readonly timeoutMs: number },
	) => Promise<CaptureResult>;
}

async function capture(cmd: string[], timeoutMs: number, cwd?: string): Promise<CaptureResult> {
	const proc = Bun.spawn(cmd, {
		cwd,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	const timer = setTimeout(() => proc.kill(), timeoutMs);
	try {
		const [exitCode, stdout, stderr] = await Promise.all([
			proc.exited,
			new Response(proc.stdout).text(),
			new Response(proc.stderr).text(),
		]);
		return { exitCode, stdout, stderr };
	} finally {
		clearTimeout(timer);
	}
}

/** The default transports: real processes on this host. */
export const defaultTransports: BootTransports = {
	exec: (cmd, opts) => capture([...cmd], opts.timeoutMs, opts.cwd),
	shell: (script, args, opts) => capture(["bash", "-c", script, "boot-connections", ...args], opts.timeoutMs),
};

/**
 * The Ultrathink request pipeline, ported from Cosmo's
 * `Connections.Ultrathink` request script. Positional parameters only
 * ($1 env file, $2 URL, $3 body file, $4 CA, $5 cert, $6 key): the
 * shell never parses a value as code. The connector key is extracted,
 * trimmed, unquoted and validated as a single token of visible ASCII
 * in-shell (fail-closed: an empty or malformed value stops before any
 * request), then piped into curl's stdin as the `x-connector-key`
 * header — it is never an argument of any process.
 */
export const ULTRATHINK_REQUEST_SCRIPT = [
	"export LC_ALL=C",
	"line=$(sudo -n grep '^ULTRATHINK_CONNECTOR_KEY=' -- \"$1\" | tail -n 1)",
	"key=$(printf '%s' \"$line\" | cut -d= -f2- | sed -e 's/\\r$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^\"//' -e 's/\"$//' -e \"s/^'//\" -e \"s/'$//\" -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')",
	"if [ -z \"$key\" ]; then echo \"no Ultrathink connector key readable in $1\"; exit 3; fi",
	"case \"$key\" in *[![:graph:]]*) echo \"Ultrathink connector key in $1 is not a single token of visible ASCII\"; exit 3;; esac",
	"printf 'x-connector-key: %s\\n' \"$key\" | sudo -n curl -s -m 90 --cacert \"$4\" --cert \"$5\" --key \"$6\" -X POST -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H @- -d @\"$3\" -- \"$2\"",
].join("\n");

/**
 * The Substrate request pipeline, ported from Cosmo's
 * `Connections.Substrate` request script. Positional parameters only
 * ($1 env file, $2 URL, $3 body file, $4 token variable name — host
 * config, never tool input). The surface token is extracted in-shell,
 * cut to the first element of its rotation pair, validated as a
 * single token of visible ASCII, then piped into curl's stdin as the
 * `Authorization: Bearer` header.
 */
export const SUBSTRATE_REQUEST_SCRIPT = [
	"export LC_ALL=C",
	"line=$(sudo -n grep \"^$4=\" -- \"$1\" | tail -n 1)",
	"key=$(printf '%s' \"$line\" | cut -d= -f2- | cut -d, -f1 | sed -e 's/\\r$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')",
	"if [ -z \"$key\" ]; then echo \"no substrate surface token readable in $1\"; exit 3; fi",
	"case \"$key\" in *[![:graph:]]*) echo \"substrate surface token in $1 is not a single token of visible ASCII\"; exit 3;; esac",
	"printf 'Authorization: Bearer %s\\n' \"$key\" | sudo -n curl -s -m 90 -X POST -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H @- -d @\"$3\" -- \"$2\"",
].join("\n");

export type ProbeResult =
	| { readonly ok: true; readonly summary: Readonly<Record<string, unknown>> }
	| { readonly ok: false; readonly error: string };

export interface ProbeEntry {
	readonly name: ConnectionName;
	readonly at: string;
	readonly result: ProbeResult;
}

function err(error: string): ProbeResult {
	return { ok: false, error };
}

function firstLine(text: string, max = 200): string {
	return (text.split("\n")[0] ?? "").slice(0, max);
}

/** Parse `tool_registry.py --validate` output (pure; fixture-tested). */
export function parseCoreValidate(out: string): ProbeResult {
	const match = /OK: registry valid \((\d+) tools\)/.exec(out);
	if (!match) return err(`core_validate: unexpected output: ${firstLine(out)}`);
	return {
		ok: true,
		summary: {
			tool: "core_validate",
			registry: "omp-plugin/registry/tools.json",
			registryTools: Number.parseInt(match[1] ?? "0", 10),
			verdict: "registry valid",
		},
	};
}

function tryParse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/**
 * Decode an MCP JSON-RPC response body (plain JSON or SSE-framed):
 * the first `data:` payload that parses, else the body itself.
 */
export function decodeRpc(body: string): Record<string, unknown> | undefined {
	const dataLines = body
		.split("\n")
		.map(line => line.trim())
		.filter(line => line.startsWith("data: "))
		.map(line => line.slice(5).trim());
	const candidates = dataLines.length > 0 ? dataLines : [body.trim()];
	return candidates.map(tryParse).find(isRecord);
}

function rpcError(rpc: Record<string, unknown>, tool: string): ProbeResult | undefined {
	return rpc.error === undefined ? undefined : err(`${tool}: MCP error ${JSON.stringify(rpc.error)}`);
}

function resultText(rpc: Record<string, unknown>): string | undefined {
	const result = isRecord(rpc.result) ? rpc.result : undefined;
	const content = result && Array.isArray(result.content) ? result.content : [];
	const textPart = content.find(part => isRecord(part) && part.type === "text");
	return textPart && typeof textPart.text === "string" ? textPart.text : undefined;
}

/** Parse an `ultrathink_sessions` MCP response (pure; fixture-tested). */
export function parseUltrathinkSessions(body: string): ProbeResult {
	const rpc = decodeRpc(body);
	if (!rpc) return err("ultrathink_sessions: no decodable JSON-RPC in response");
	const failed = rpcError(rpc, "ultrathink_sessions");
	if (failed) return failed;
	const result = isRecord(rpc.result) ? rpc.result : undefined;
	const structured = result && isRecord(result.structuredContent) ? result.structuredContent : undefined;
	if (structured && Array.isArray(structured.sessions)) {
		const sessions = structured.sessions.filter(isRecord);
		const byStatus = sessions.reduce<Record<string, number>>((acc, session) => {
			const status = typeof session.status === "string" ? session.status : "unknown";
			acc[status] = (acc[status] ?? 0) + 1;
			return acc;
		}, {});
		return {
			ok: true,
			summary: {
				tool: "ultrathink_sessions",
				sessions: sessions.length,
				byStatus,
				recentIds: sessions
					.slice(0, 5)
					.map(session => session.sessionId)
					.filter(id => typeof id === "string"),
			},
		};
	}
	const text = resultText(rpc);
	if (text) {
		const match = /Recent sessions, newest first \((\d+)\)/.exec(text);
		if (match) {
			return {
				ok: true,
				summary: {
					tool: "ultrathink_sessions",
					sessions: Number.parseInt(match[1] ?? "0", 10),
					byStatus: {},
					recentIds: [],
				},
			};
		}
	}
	return err("ultrathink_sessions: unexpected result shape");
}

/** Parse a `planning_status` MCP response (pure; fixture-tested). */
export function parseSubstratePlanning(body: string): ProbeResult {
	const rpc = decodeRpc(body);
	if (!rpc) return err("planning_status: no decodable JSON-RPC in response");
	const failed = rpcError(rpc, "planning_status");
	if (failed) return failed;
	const result = isRecord(rpc.result) ? rpc.result : undefined;
	const structured = result && isRecord(result.structuredContent) ? result.structuredContent : undefined;
	const text = resultText(rpc);
	const planning = structured ?? (text ? tryParse(text) : undefined);
	if (!isRecord(planning)) return err("planning_status: unexpected result shape");
	const checkouts = Array.isArray(planning.checkouts) ? planning.checkouts.filter(isRecord) : [];
	const stateOf = (checkout: Record<string, unknown>): string => {
		const view = isRecord(checkout.view) ? checkout.view : undefined;
		return view && typeof view.state === "string" ? view.state : "unknown";
	};
	return {
		ok: true,
		summary: {
			tool: "planning_status",
			state: planning.state ?? null,
			code: planning.code ?? null,
			checkouts: checkouts.length,
			checkoutsOk: checkouts.filter(checkout => stateOf(checkout) === "ok").length,
			checkoutsUnavailable: checkouts.filter(checkout => stateOf(checkout) === "unavailable").length,
		},
	};
}

/** Parse `swarm_live.py --json` output (pure; fixture-tested). */
export function parseSwarmLive(out: string): ProbeResult {
	const view = tryParse(out);
	if (!isRecord(view)) return err(`swarm_live: undecodable output: ${firstLine(out)}`);
	if (view.status !== "ok" || !isRecord(view.live)) {
		return err(`swarm_live: unexpected view: ${Object.keys(view).join(",")}`);
	}
	const live = view.live;
	const swarm = isRecord(live.swarm) ? live.swarm : {};
	return {
		ok: true,
		summary: {
			tool: "swarm_live",
			source: view.source ?? null,
			correlationId: live.correlation_id ?? null,
			swarmState: swarm.state ?? null,
			running: swarm.running ?? null,
			queued: swarm.queued ?? null,
			completed: swarm.completed ?? null,
			failed: swarm.failed ?? null,
			stale: live.stale ?? false,
			staleReason: live.stale_reason ?? null,
		},
	};
}

function mcpCallBody(tool: string): string {
	return JSON.stringify({
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: tool, arguments: {} },
	});
}

/**
 * The boot-connections registry: the four connections, their live
 * reads, and the recorded probe entries. One instance is the
 * Harness's boot surface for the estate services.
 */
export class BootConnections {
	readonly #config: BootConnectionsConfig;
	readonly #transports: BootTransports;
	readonly #entries = new Map<ConnectionName, ProbeEntry>();

	constructor(config: BootConnectionsConfig, transports: BootTransports = defaultTransports) {
		this.#config = config;
		this.#transports = transports;
	}

	/** The connection set, in ADR order. */
	names(): readonly ConnectionName[] {
		return CONNECTION_NAMES;
	}

	/**
	 * Resolve a caller-supplied name to an admitted connection — only
	 * names in the fixed set resolve (no name is ever minted from
	 * input).
	 */
	resolve(name: string): ConnectionName | undefined {
		return CONNECTION_NAMES.find(candidate => candidate === name);
	}

	/** The latest probe entry for one connection, or `undefined`. */
	last(name: ConnectionName): ProbeEntry | undefined {
		return this.#entries.get(name);
	}

	/** Per-connection status: the latest probe entries, in ADR order. */
	status(): ProbeEntry[] {
		return CONNECTION_NAMES.map(name => this.#entries.get(name)).filter(
			(entry): entry is ProbeEntry => entry !== undefined,
		);
	}

	/**
	 * Probe every connection once, in parallel, recording each entry.
	 * Never rejects on a connection's failure — a failed connection is
	 * its own `{ok: false, error}` entry (the degradation leg).
	 */
	async boot(): Promise<ProbeEntry[]> {
		return Promise.all(CONNECTION_NAMES.map(name => this.probe(name)));
	}

	/** Run one connection's live read and record the entry. */
	async probe(name: ConnectionName): Promise<ProbeEntry> {
		const result = await this.#read(name).catch((caught: unknown) => ({
			ok: false as const,
			error: caught instanceof Error ? caught.message : String(caught),
		}));
		const entry: ProbeEntry = { name, at: new Date().toISOString(), result };
		this.#entries.set(name, entry);
		return entry;
	}

	async #read(name: ConnectionName): Promise<ProbeResult> {
		switch (name) {
			case "core":
				return this.#readCore();
			case "ultrathink":
				return this.#readUltrathink();
			case "substrate":
				return this.#readSubstrate();
			case "swarm":
				return this.#readSwarm();
		}
	}

	async #readCore(): Promise<ProbeResult> {
		const { exitCode, stdout, stderr } = await this.#transports.exec(
			["python3", "omp-plugin/scripts/tool_registry.py", "--validate"],
			{ cwd: this.#config.coreRepo, timeoutMs: 60_000 },
		);
		return exitCode === 0
			? parseCoreValidate(stdout)
			: err(`core_validate exec exit ${exitCode}: ${firstLine(stderr || stdout)}`);
	}

	async #readSwarm(): Promise<ProbeResult> {
		const { exitCode, stdout, stderr } = await this.#transports.exec(
			["python3", "scripts/swarm_live.py", "--json"],
			{ cwd: this.#config.swarmRepo, timeoutMs: 60_000 },
		);
		return exitCode === 0
			? parseSwarmLive(stdout)
			: err(`swarm_live exec exit ${exitCode}: ${firstLine(stderr || stdout)}`);
	}

	async #readUltrathink(): Promise<ProbeResult> {
		const config = this.#config;
		const captured = await this.#postMcp(ULTRATHINK_REQUEST_SCRIPT, "ultrathink_sessions", bodyFile => [
			config.ultrathinkEnvFile,
			config.ultrathinkUrl,
			bodyFile,
			config.ultrathinkCa,
			config.ultrathinkCert,
			config.ultrathinkKey,
		]);
		return captured.exitCode === 0
			? parseUltrathinkSessions(captured.stdout)
			: err(`ultrathink_sessions exec exit ${captured.exitCode}: ${firstLine(captured.stderr || captured.stdout)}`);
	}

	async #readSubstrate(): Promise<ProbeResult> {
		const config = this.#config;
		const captured = await this.#postMcp(SUBSTRATE_REQUEST_SCRIPT, "planning_status", bodyFile => [
			config.substrateEnvFile,
			config.substrateUrl,
			bodyFile,
			config.substrateTokenVar,
		]);
		return captured.exitCode === 0
			? parseSubstratePlanning(captured.stdout)
			: err(`planning_status exec exit ${captured.exitCode}: ${firstLine(captured.stderr || captured.stdout)}`);
	}

	/**
	 * Write the JSON-RPC body to a private temp file (the pipeline's
	 * stdin carries the credential header, so the body rides a file —
	 * Cosmo's shape) and run the connection's request pipeline with
	 * the body path among its positional arguments.
	 */
	async #postMcp(
		script: string,
		tool: string,
		args: (bodyFile: string) => string[],
	): Promise<CaptureResult> {
		const suffix = randomBytes(16).toString("hex");
		const bodyFile = path.join(os.tmpdir(), `continuum-boot-connections-${suffix}.json`);
		await fs.writeFile(bodyFile, mcpCallBody(tool), { mode: 0o600 });
		try {
			return await this.#transports.shell(script, args(bodyFile), { timeoutMs: 120_000 });
		} finally {
			await fs.rm(bodyFile, { force: true });
		}
	}
}
