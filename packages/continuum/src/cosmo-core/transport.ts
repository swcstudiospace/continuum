/**
 * Cosmo core transports (W5, Cosmo Core Integration phase 15): how the
 * ported core reaches the surfaces its routes name.
 *
 * Three transports, all in the W3 boot-connections idiom (Bun.spawn
 * captures; shell pipelines with positional parameters only):
 *
 * - **host** — the live Cosmo host surface,
 *   `POST http://127.0.0.1:4000/connector/tools/run` with
 *   `{"tool", "args"}` — the exact shape the estate's connector helper
 *   uses. The bearer lives only on the server
 *   (`~/.omega-host/connector-token`); it is read inside the pipeline
 *   and piped into curl's stdin as the Authorization header. It never
 *   enters this process, an argument, or a log.
 * - **ultrathink / substrate** — the W3 connections' own MCP pipelines
 *   (`ULTRATHINK_REQUEST_SCRIPT` / `SUBSTRATE_REQUEST_SCRIPT` from
 *   boot-connections, reused, not copied): JSON-RPC `tools/call` with
 *   the credential read in-pipeline from the service's env file.
 *
 * No fallback across surfaces: a failed transport returns its own
 * failure, and the dispatch reports it as that route's failure.
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
	type BootConnectionsConfig,
	type BootTransports,
	type CaptureResult,
	SUBSTRATE_REQUEST_SCRIPT,
	ULTRATHINK_REQUEST_SCRIPT,
	bootConnectionsConfig,
	decodeRpc,
	defaultTransports,
} from "../boot-connections";

export type TransportOutcome =
	| { readonly ok: true; readonly value: unknown }
	| { readonly ok: false; readonly error: string };

export interface CosmoTransports {
	readonly hostCall: (tool: string, args: Readonly<Record<string, unknown>>) => Promise<TransportOutcome>;
	readonly ultrathinkCall: (tool: string, args: Readonly<Record<string, unknown>>) => Promise<TransportOutcome>;
	readonly substrateCall: (tool: string, args: Readonly<Record<string, unknown>>) => Promise<TransportOutcome>;
	readonly ultrathinkList: () => Promise<TransportOutcome>;
	readonly substrateList: () => Promise<TransportOutcome>;
}

export interface CosmoTransportConfig {
	readonly hostUrl: string;
	readonly hostTokenFile: string;
	readonly boot: BootConnectionsConfig;
	readonly timeoutMs: number;
}

export interface CosmoHostProbe {
	probe(): Promise<void>;
}

function expandHome(file: string): string {
	return file.startsWith("~/") ? path.join(os.homedir(), file.slice(2)) : file;
}

const DEFAULT_TIMEOUT_MS = 300_000;

/** Parse a positive integer millisecond timeout, falling back when the value is not numeric. */
function parseTimeoutMs(raw: string | undefined): number {
	const parsed = raw === undefined ? Number.NaN : Number(raw);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

/**
 * Resolve the transport configuration from the environment:
 * `HARNESS_COSMO_*` variables name the host endpoint and token file;
 * the boot-connection endpoints come from the W3 config. Defaults are
 * the estate's Texas loopback surfaces.
 */
export function cosmoTransportConfig(
	env: Readonly<Record<string, string | undefined>> = process.env,
): CosmoTransportConfig {
	return {
		hostUrl: env.HARNESS_COSMO_URL ?? "http://127.0.0.1:4000/connector/tools/run",
		hostTokenFile: expandHome(env.HARNESS_COSMO_TOKEN_FILE ?? "~/.omega-host/connector-token"),
		boot: bootConnectionsConfig(env),
		timeoutMs: parseTimeoutMs(env.HARNESS_COSMO_TIMEOUT_MS),
	};
}

/**
 * The host request pipeline. Positional parameters only ($1 token
 * file, $2 URL, $3 body file): the shell never parses a value as code.
 * The token is trimmed and validated as a single token of visible
 * ASCII in-shell (fail-closed), then piped into curl's stdin as the
 * Authorization header — never an argument of any process.
 */
export const HOST_REQUEST_SCRIPT = [
	"export LC_ALL=C",
	"key=$(sed -e 's/\\r$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -- \"$1\" | head -n 1)",
	'if [ -z "$key" ]; then echo "no connector token readable in $1"; exit 3; fi',
	'case "$key" in *[![:graph:]]*) echo "connector token in $1 is not a single token of visible ASCII"; exit 3;; esac',
	'printf \'Authorization: Bearer %s\\n\' "$key" | curl -sS --fail-with-body -m 280 -X POST -H \'Content-Type: application/json\' -H @- --data-binary @"$3" -- "$2"',
].join("\n");

/**
 * The host readiness probe pipeline. Same fail-closed token extraction
 * as the request pipeline; positional parameters only ($1 token file,
 * $2 probe URL). The token is piped into curl's stdin as the
 * Authorization header and never enters an argument or a log.
 */
export const HOST_PROBE_SCRIPT = [
	"export LC_ALL=C",
	"key=$(sed -e 's/\\r$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -- \"$1\" | head -n 1)",
	'if [ -z "$key" ]; then echo "no connector token readable in $1"; exit 3; fi',
	'case "$key" in *[![:graph:]]*) echo "connector token in $1 is not a single token of visible ASCII"; exit 3;; esac',
	'printf \'Authorization: Bearer %s\\n\' "$key" | curl -sS --fail-with-body -m 2 -H @- -- "$2"',
].join("\n");

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Derive the connector tools probe URL from the host's /run endpoint. */
export function cosmoHostProbeUrl(hostUrl: string): string {
	const url = new URL(hostUrl);
	if (!url.pathname.endsWith("/run")) throw new Error("cosmo host endpoint must end in /run");
	url.pathname = url.pathname.slice(0, -"/run".length);
	return url.toString();
}

/** Decode the connector surface listing returned by the readiness probe. */
export function parseHostProbe(body: string): TransportOutcome {
	const parsed = tryParse(body);
	if (!isRecord(parsed)) return { ok: false, error: "cosmo host: undecodable connector response" };
	if (parsed.surface !== "omega-host-connector/1.0.0" || !Array.isArray(parsed.tools))
		return { ok: false, error: "cosmo host: unexpected connector surface" };
	return {
		ok: true,
		value: { surface: "omega-host-connector/1.0.0", tools: parsed.tools.length },
	};
}

function tryParse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

async function withBodyFile<T>(body: unknown, run: (file: string) => Promise<T>): Promise<T> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cosmo-core-"));
	const file = path.join(dir, "body.json");
	try {
		await fs.writeFile(file, JSON.stringify(body), { mode: 0o600 });
		return await run(file);
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

/** Decode an MCP tools/call response (plain JSON or SSE-framed). */
export function decodeToolCall(body: string, tool: string): TransportOutcome {
	const rpc = decodeRpc(body);
	if (!rpc) return { ok: false, error: `${tool}: undecodable MCP response` };
	if (rpc.error !== undefined) return { ok: false, error: `${tool}: MCP error ${JSON.stringify(rpc.error)}` };
	const result = isRecord(rpc.result) ? rpc.result : undefined;
	if (!result) return { ok: false, error: `${tool}: MCP response carried no result` };
	const content = Array.isArray(result.content) ? result.content : [];
	const textPart = content.find(part => isRecord(part) && part.type === "text");
	const text = textPart && typeof textPart.text === "string" ? textPart.text : undefined;
	if (result.isError === true) return { ok: false, error: `${tool}: ${text ?? "tool reported an error"}` };
	if (text === undefined) return { ok: true, value: result };
	return { ok: true, value: tryParse(text) ?? text };
}

/** The live transports: real pipelines on this host. */
export function liveTransports(
	config: CosmoTransportConfig = cosmoTransportConfig(),
	transports: BootTransports = defaultTransports,
): CosmoTransports {
	const hostCall: CosmoTransports["hostCall"] = async (tool, args) => {
		const run = await withBodyFile({ tool, args }, file =>
			transports.shell(HOST_REQUEST_SCRIPT, [config.hostTokenFile, config.hostUrl, file], {
				timeoutMs: config.timeoutMs,
			}),
		);
		const parsed = tryParse(run.stdout.trim());
		if (isRecord(parsed) && typeof parsed.error === "string") return { ok: false, error: `host: ${parsed.error}` };
		if (run.exitCode !== 0)
			return { ok: false, error: `host transport exit ${run.exitCode}: ${run.stderr.trim().slice(0, 300)}` };
		if (!isRecord(parsed)) return { ok: false, error: "cosmo host: undecodable connector response" };
		return { ok: true, value: parsed };
	};
	const mcpRequest =
		(script: string, pipelineArgs: (bodyFile: string) => string[], label: string) =>
		async (body: Record<string, unknown>): Promise<TransportOutcome> => {
			const run = await withBodyFile(body, file =>
				transports.shell(script, pipelineArgs(file), { timeoutMs: config.timeoutMs }),
			);
			if (run.exitCode !== 0)
				return { ok: false, error: `${label} transport exit ${run.exitCode}: ${run.stderr.trim().slice(0, 300)}` };
			return { ok: true, value: run.stdout };
		};
	const mcpSurface = (script: string, pipelineArgs: (bodyFile: string) => string[], label: string) => {
		const request = mcpRequest(script, pipelineArgs, label);
		return {
			call: async (tool: string, args: Readonly<Record<string, unknown>>): Promise<TransportOutcome> => {
				const raw = await request({
					jsonrpc: "2.0",
					id: `cosmo-core-${tool}`,
					method: "tools/call",
					params: { name: tool, arguments: args },
				});
				return raw.ok ? decodeToolCall(raw.value as string, tool) : raw;
			},
			list: async (): Promise<TransportOutcome> => {
				const raw = await request({
					jsonrpc: "2.0",
					id: "cosmo-core-tools-list",
					method: "tools/list",
					params: {},
				});
				if (!raw.ok) return raw;
				const rpc = decodeRpc(raw.value as string);
				if (!rpc) return { ok: false, error: `${label}: undecodable MCP response` };
				if (rpc.error !== undefined)
					return { ok: false, error: `${label}: MCP error ${JSON.stringify(rpc.error)}` };
				const result = isRecord(rpc.result) ? rpc.result : undefined;
				return { ok: true, value: result?.tools ?? result };
			},
		};
	};
	const ultrathink = mcpSurface(
		ULTRATHINK_REQUEST_SCRIPT,
		file => [
			config.boot.ultrathinkEnvFile,
			config.boot.ultrathinkUrl,
			file,
			config.boot.ultrathinkCa,
			config.boot.ultrathinkCert,
			config.boot.ultrathinkKey,
		],
		"ultrathink",
	);
	const substrate = mcpSurface(
		SUBSTRATE_REQUEST_SCRIPT,
		file => [config.boot.substrateEnvFile, config.boot.substrateUrl, file, config.boot.substrateTokenVar],
		"substrate",
	);
	return {
		hostCall,
		ultrathinkCall: ultrathink.call,
		substrateCall: substrate.call,
		ultrathinkList: ultrathink.list,
		substrateList: substrate.list,
	};
}

/** The live readiness probe: the configured host connector must answer on its surface listing. */
export function liveHostProbe(
	config: CosmoTransportConfig = cosmoTransportConfig(),
	transports: BootTransports = defaultTransports,
): CosmoHostProbe {
	return {
		probe: async (): Promise<void> => {
			const probeUrl = cosmoHostProbeUrl(config.hostUrl);
			let run: CaptureResult;
			try {
				run = await transports.shell(HOST_PROBE_SCRIPT, [config.hostTokenFile, probeUrl], {
					timeoutMs: 3000,
				});
			} catch {
				throw new Error("cosmo host probe failed: connector unreachable");
			}
			if (run.exitCode !== 0)
				throw new Error(`cosmo host probe failed: connector unreachable or rejected (exit ${run.exitCode})`);
			const parsed = parseHostProbe(run.stdout.trim());
			if (!parsed.ok) throw new Error(parsed.error);
		},
	};
}
