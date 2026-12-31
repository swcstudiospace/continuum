/**
 * Cosmo core native handlers (W5, Cosmo Core Integration phase 15):
 * the tools whose port lives in the Harness itself.
 *
 * Twenty-five tools route `native` (see the registry's route bases):
 * the skills pack reads (the pack ports as data), the web transport
 * trio, the gate trio (Cosmo's gate semantics executed against the
 * Harness's own gates, never Cosmo's tree), two estate ops reads, the
 * data-plane health read, the registry's own pack mounting, and the
 * desk reads over Harness state (roster / doctor / brief / receipts).
 *
 * Handlers are plain async functions over an injectable context, so
 * unit tests drive them with fixture contexts and the live proof
 * drives them with the real host context. A handler that cannot
 * honestly answer refuses or errors — it never fabricates a result
 * (the `web_search` refusal mirrors the host surface's own
 * refused-by-configuration posture).
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { type BootConnectionsConfig, type BootTransports, bootConnectionsConfig } from "../boot-connections";
import { HARNESS_DATABASE, HARNESS_STREAM, HARNESS_SUBJECTS, dataPlaneConfig } from "../data-plane";
import { Ledger, literal } from "../ledger";
import { type LspClient, sharedLspClient } from "./lsp-client";
import { type CosmoRegistry, validateCosmoRegistry } from "./registry";
import { SkillsPack } from "./skills";

/** A refusal the dispatch surfaces verbatim (mirrors a host refusal). */
export class CosmoRefusal extends Error {}

export interface NativeContext {
	readonly pack: SkillsPack;
	readonly registry: CosmoRegistry;
	readonly exec: BootTransports["exec"];
	readonly packageDir: string;
	readonly repoRoot: string;
	readonly bootConfig: BootConnectionsConfig;
	readonly ledger?: Ledger;
	readonly fetchFn: typeof fetch;
	/** LSP client for the native LSP reads (defaults to the shared spawned-server client). */
	readonly lspClient?: LspClient;
}

export type NativeHandler = (args: Readonly<Record<string, unknown>>, ctx: NativeContext) => Promise<unknown>;

/** The default context: the real pack, gates and (when configured) ledger. */
export function defaultNativeContext(
	registry: CosmoRegistry,
	exec: BootTransports["exec"],
	overrides: Partial<NativeContext> = {},
): NativeContext {
	const packageDir = overrides.packageDir ?? path.join(import.meta.dir, "..", "..");
	const ledger = overrides.ledger ?? new Ledger(dataPlaneConfig());
	return {
		pack: overrides.pack ?? new SkillsPack(),
		registry,
		exec,
		packageDir,
		repoRoot: overrides.repoRoot ?? path.join(packageDir, "..", ".."),
		bootConfig: overrides.bootConfig ?? bootConnectionsConfig(),
		ledger,
		fetchFn: overrides.fetchFn ?? fetch,
	};
}

function stringArg(args: Readonly<Record<string, unknown>>, ...names: string[]): string {
	const found = names
		.map(name => args[name])
		.find((value): value is string => typeof value === "string" && value.length > 0);
	if (found === undefined) throw new Error(`missing required string argument: ${names.join(" | ")}`);
	return found;
}

const OUTPUT_CAP = 60_000;

function bounded(text: string): string {
	return text.length > OUTPUT_CAP ? `${text.slice(0, OUTPUT_CAP)}…[truncated at ${OUTPUT_CAP} chars]` : text;
}

/** skill_read / skill_view / harness_get — reads over the ported pack. */
const readSkill: NativeHandler = async (args, ctx) => {
	const id = stringArg(args, "id", "skill", "name");
	const doc = await ctx.pack.read(id);
	if (!doc) throw new CosmoRefusal(`skill not found: ${id}`);
	return { id: doc.id, group: doc.group, name: doc.name, sha256: doc.sha256, document: doc.document };
};

const viewSkill: NativeHandler = async (args, ctx) => {
	const id = stringArg(args, "id", "skill", "name");
	const entry = ctx.pack.entry(id);
	if (!entry) throw new CosmoRefusal(`skill not found: ${id}`);
	const doc = await ctx.pack.read(id);
	return {
		id: entry.id,
		group: entry.group,
		name: entry.name,
		path: entry.path,
		sha256: entry.sha256,
		bytes: entry.bytes,
		document: doc?.document,
	};
};

const harnessList: NativeHandler = async (args, ctx) => {
	const group = typeof args.group === "string" ? args.group : undefined;
	if (group) {
		const entries = ctx.pack.byGroup(group);
		return { group, count: entries.length, skills: entries.map(entry => entry.id) };
	}
	return {
		groups: ctx.pack.groups().map(name => ({ group: name, count: ctx.pack.byGroup(name).length })),
		total: ctx.pack.index().length,
		source: "ported Cosmo skills pack (frozen baseline 14fe4039)",
	};
};

async function fetchText(
	args: Readonly<Record<string, unknown>>,
	ctx: NativeContext,
): Promise<{ status: number; contentType: string; text: string }> {
	const url = stringArg(args, "url");
	if (!/^https?:\/\//.test(url)) throw new CosmoRefusal(`web fetch refuses non-http(s) URL: ${url}`);
	const response = await ctx.fetchFn(url, { headers: { "user-agent": "continuum-harness/cosmo-core" } });
	return {
		status: response.status,
		contentType: response.headers.get("content-type") ?? "",
		text: await response.text(),
	};
}

const webFetch: NativeHandler = async (args, ctx) => {
	const { status, contentType, text } = await fetchText(args, ctx);
	return { status, contentType, text: bounded(text) };
};

/** Strip HTML to its text (bounded, dependency-free extraction). */
export function extractText(html: string): string {
	return html
		.replace(/<script[\s\S]*?<\/script>/gi, " ")
		.replace(/<style[\s\S]*?<\/style>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/\s+/g, " ")
		.trim();
}

const webExtract: NativeHandler = async (args, ctx) => {
	const { status, contentType, text } = await fetchText(args, ctx);
	const extracted = contentType.includes("html") || /^\s*</.test(text) ? extractText(text) : text;
	return { status, contentType, text: bounded(extracted) };
};

const webSearch: NativeHandler = async () => {
	throw new CosmoRefusal(
		"web_search is refused-by-configuration in the Harness port: no search backend is configured (the host surface carries the same posture today)",
	);
};

interface GateLeg {
	readonly name: string;
	readonly exitCode: number;
	readonly ok: boolean;
	readonly tail: string;
}

const GATE_LEGS = {
	loop: { name: "loop-gate", cmd: ["bun", "scripts/continuum/check-no-loops.ts"], cwd: "repo" },
	types: { name: "typecheck", cmd: ["bun", "run", "check:types"], cwd: "package" },
	tests: { name: "tests", cmd: ["bun", "test", "--parallel"], cwd: "package" },
} as const;

const gatesRun: NativeHandler = async (args, ctx) => {
	const requested = Array.isArray(args.legs) ? args.legs.filter((leg): leg is string => typeof leg === "string") : [];
	const legNames = (requested.length > 0 ? requested : Object.keys(GATE_LEGS)).filter(
		(leg): leg is keyof typeof GATE_LEGS => leg in GATE_LEGS,
	);
	const legs = await legNames.reduce<Promise<GateLeg[]>>(async (pending, legName) => {
		const done = await pending;
		const leg = GATE_LEGS[legName];
		const result = await ctx.exec(leg.cmd, {
			cwd: leg.cwd === "repo" ? ctx.repoRoot : ctx.packageDir,
			timeoutMs: 900_000,
		});
		return [
			...done,
			{
				name: leg.name,
				exitCode: result.exitCode,
				ok: result.exitCode === 0,
				tail: `${result.stdout}\n${result.stderr}`.slice(-500),
			},
		];
	}, Promise.resolve([]));
	return { target: "harness", legs, ok: legs.every(leg => leg.ok) };
};

const SECRET_PATTERNS: readonly { readonly name: string; readonly pattern: RegExp }[] = [
	{ name: "private_key_header", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
	{ name: "aws_access_key_id", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
	{ name: "github_token", pattern: /\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{20,}\b/ },
	{
		name: "secret_assignment",
		pattern: /(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*[:=]\s*["'][^"'\s]{12,}["']/i,
	},
	{ name: "bearer_literal", pattern: /Authorization:\s*Bearer\s+[A-Za-z0-9._~-]{16,}/ },
];

async function walkFiles(root: string, cap: number): Promise<string[]> {
	const visit = async (dir: string, acc: readonly string[]): Promise<readonly string[]> => {
		if (acc.length >= cap) return acc;
		const entries = await fs.readdir(dir, { withFileTypes: true });
		return entries.reduce<Promise<readonly string[]>>(async (pending, entry) => {
			const done = await pending;
			if (done.length >= cap) return done;
			if (entry.name === "node_modules" || entry.name === ".git") return done;
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) return visit(full, done);
			return entry.isFile() ? [...done, full] : done;
		}, Promise.resolve(acc));
	};
	return [...(await visit(root, []))];
}

const secretScan: NativeHandler = async (args, ctx) => {
	const root = typeof args.root === "string" ? args.root : path.join(ctx.packageDir, "src");
	const files = await walkFiles(root, 2_000);
	const perFile = await Promise.all(
		files.map(async (file): Promise<{ scanned: boolean; findings: { file: string; pattern: string }[] }> => {
			const stat = await fs.stat(file);
			if (stat.size > 1_000_000) return { scanned: false, findings: [] };
			const text = await fs.readFile(file, "utf8").catch(() => "");
			if (!text) return { scanned: false, findings: [] };
			return {
				scanned: true,
				findings: SECRET_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ name }) => ({
					file: path.relative(ctx.repoRoot, file),
					pattern: name,
				})),
			};
		}),
	);
	const findings = perFile.flatMap(result => result.findings);
	return {
		root,
		scannedFiles: perFile.filter(result => result.scanned).length,
		findings,
		ok: findings.length === 0,
	};
};

/** Non-registry specifiers; `workspace:` is the monorepo's own linking protocol, not an external source. */
const NON_REGISTRY_SPEC = /^(?:git:|github:|https?:|file:|link:|portal:)/;

const supplyChainCheck: NativeHandler = async (_args, ctx) => {
	const lockfile = await fs
		.stat(path.join(ctx.repoRoot, "bun.lock"))
		.then(() => true)
		.catch(() => false);
	const packagesDir = path.join(ctx.repoRoot, "packages");
	const packageFiles = [
		path.join(ctx.repoRoot, "package.json"),
		...(await fs.readdir(packagesDir)).map(name => path.join(packagesDir, name, "package.json")),
	];
	const perFile = await Promise.all(
		packageFiles.map(async file => {
			const parsed = await fs
				.readFile(file, "utf8")
				.then(text => JSON.parse(text) as Record<string, unknown>)
				.catch(() => undefined);
			if (!parsed)
				return {
					packages: 0,
					dependencies: 0,
					nonRegistry: [] as { package: string; dependency: string; specifier: string }[],
				};
			const sections = ["dependencies", "devDependencies", "peerDependencies"] as const;
			const entries = sections.flatMap(section =>
				Object.entries((parsed[section] as Record<string, unknown> | undefined) ?? {}).filter(
					(entry): entry is [string, string] => typeof entry[1] === "string",
				),
			);
			return {
				packages: 1,
				dependencies: entries.length,
				nonRegistry: entries
					.filter(([, specifier]) => NON_REGISTRY_SPEC.test(specifier))
					.map(([dependency, specifier]) => ({
						package: typeof parsed.name === "string" ? parsed.name : file,
						dependency,
						specifier,
					})),
			};
		}),
	);
	const packages = perFile.reduce((sum, result) => sum + result.packages, 0);
	const dependencies = perFile.reduce((sum, result) => sum + result.dependencies, 0);
	const nonRegistry = perFile.flatMap(result => result.nonRegistry);
	return { lockfile, packages, dependencies, nonRegistry, ok: lockfile && nonRegistry.length === 0 };
};

const dbHealth: NativeHandler = async (_args, ctx) => {
	if (!ctx.ledger)
		throw new CosmoRefusal("infra_db_health: no data plane configured in this dispatch (OMEGA_DATABEND_* unset)");
	await ctx.ledger.query("SELECT 1");
	return {
		ok: true,
		url: ctx.ledger.config.databendUrl,
		database: ctx.ledger.config.database,
		stream: HARNESS_STREAM,
	};
};

const tailscaleStatus: NativeHandler = async (_args, ctx) => {
	const result = await ctx.exec(["tailscale", "status", "--json"], { timeoutMs: 30_000 });
	if (result.exitCode !== 0)
		throw new Error(`tailscale status exit ${result.exitCode}: ${result.stderr.trim().slice(0, 200)}`);
	const parsed = JSON.parse(result.stdout) as {
		BackendState?: string;
		Self?: { HostName?: string; DNSName?: string; TailscaleIPs?: string[] };
		Peer?: Record<string, { HostName?: string }>;
	};
	return {
		backendState: parsed.BackendState,
		self: { hostName: parsed.Self?.HostName, dnsName: parsed.Self?.DNSName, ips: parsed.Self?.TailscaleIPs },
		peerCount: Object.keys(parsed.Peer ?? {}).length,
		peers: Object.values(parsed.Peer ?? {})
			.map(peer => peer.HostName)
			.filter(Boolean),
	};
};

const vpsUnits: NativeHandler = async (_args, ctx) => {
	const result = await ctx.exec(["systemctl", "list-units", "--type=service", "--all", "--no-legend", "--no-pager"], {
		timeoutMs: 30_000,
	});
	if (result.exitCode !== 0)
		throw new Error(`systemctl list-units exit ${result.exitCode}: ${result.stderr.trim().slice(0, 200)}`);
	const units = result.stdout
		.split("\n")
		.map(line => line.trim())
		.filter(line => line.length > 0)
		.map(line => line.split(/\s+/))
		.map(parts => ({ unit: parts[0] ?? "", load: parts[1] ?? "", active: parts[2] ?? "", sub: parts[3] ?? "" }));
	return {
		count: units.length,
		active: units.filter(unit => unit.active === "active").length,
		failed: units.filter(unit => unit.active === "failed").map(unit => unit.unit),
		units: units.slice(0, 200).map(unit => unit.unit),
	};
};

const appToolsLoad: NativeHandler = async (args, ctx) => {
	const group = typeof args.group === "string" ? args.group : undefined;
	const tools = group ? ctx.registry.byGroup(group) : ctx.registry.tools();
	return {
		mounted: tools.map(tool => tool.name),
		count: tools.length,
		approvalRequired: tools.filter(tool => tool.approvalRequired).map(tool => tool.name),
		source: "cosmo-core registry (frozen baseline 14fe4039)",
	};
};

const rosterStatus: NativeHandler = async (_args, ctx) => {
	const boot = ctx.bootConfig;
	return {
		connections: {
			core: { repo: boot.coreRepo },
			ultrathink: { url: boot.ultrathinkUrl },
			substrate: { url: boot.substrateUrl },
			swarm: { repo: boot.swarmRepo },
		},
		dataPlane: { database: HARNESS_DATABASE, stream: HARNESS_STREAM, subjects: HARNESS_SUBJECTS },
		cosmoCore: {
			tools: ctx.registry.tools().length,
			approvalRequired: ctx.registry.approvalRequired().length,
			skills: ctx.registry.skillCount(),
			frozenBaseline: ctx.registry.frozenBaseline,
		},
	};
};

const doctor: NativeHandler = async (_args, ctx) => {
	const checks: { name: string; ok: boolean; detail: string }[] = [];
	const registryProblems = validateCosmoRegistry(ctx.registry);
	checks.push({
		name: "registry",
		ok: registryProblems.length === 0,
		detail: registryProblems.length === 0 ? "registry reconciles with the census" : registryProblems.join("; "),
	});
	const packProblems = await ctx.pack.verifyIntegrity();
	checks.push({
		name: "skills_pack_integrity",
		ok: packProblems.length === 0,
		detail: packProblems.length === 0 ? "529 files verified against the index" : packProblems.slice(0, 5).join("; "),
	});
	if (ctx.ledger) {
		try {
			await ctx.ledger.query("SELECT 1");
			checks.push({ name: "data_plane", ok: true, detail: `SELECT 1 answered (${ctx.ledger.config.database})` });
		} catch (error) {
			checks.push({ name: "data_plane", ok: false, detail: error instanceof Error ? error.message : String(error) });
		}
	} else {
		checks.push({ name: "data_plane", ok: false, detail: "not configured in this dispatch" });
	}
	return { checks, ok: checks.every(check => check.ok) };
};

const brief: NativeHandler = async (args, ctx) => {
	return {
		roster: await rosterStatus(args, ctx),
		doctor: await doctor(args, ctx),
		routes: {
			native: ctx.registry.byRoute("native").length,
			connection: ctx.registry.byRoute("connection").length,
			host: ctx.registry.byRoute("host").length,
		},
		prepared: ctx.registry.prepared().map(tool => tool.name),
	};
};

const receiptCheck: NativeHandler = async (args, ctx) => {
	if (!ctx.ledger)
		throw new CosmoRefusal("lead_receipt_check: no data plane configured in this dispatch (OMEGA_DATABEND_* unset)");
	const receiptId = typeof args.receipt_id === "string" ? args.receipt_id : undefined;
	const tool = typeof args.tool === "string" ? args.tool : undefined;
	const where = receiptId ? `receipt_id = ${literal(receiptId)}` : tool ? `tool = ${literal(tool)}` : "1 = 1";
	const rows = await ctx.ledger.query(
		`SELECT receipt_id, ts, correlation_id, caller, tool, outcome, detail FROM continuum_receipts WHERE ${where} ORDER BY ts DESC LIMIT 20`,
	);
	return { receipts: rows, count: rows.length };
};

function intArg(args: Readonly<Record<string, unknown>>, name: string): number {
	const value = args[name];
	return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 0;
}

function workspaceArg(args: Readonly<Record<string, unknown>>): string | undefined {
	return typeof args.workspace === "string" && args.workspace.length > 0 ? args.workspace : undefined;
}

/** The native LSP reads (FLIP-PROOF row 5): served by the continuum-native spawned-server client. */
const lspDiagnostics: NativeHandler = async (args, ctx) => {
	const file = stringArg(args, "path");
	return (ctx.lspClient ?? sharedLspClient).diagnostics(file, workspaceArg(args));
};

const sysLspDiagnostics: NativeHandler = async (args, ctx) => lspDiagnostics(args, ctx);

const lspDefinition: NativeHandler = async (args, ctx) => {
	const file = stringArg(args, "path");
	return (ctx.lspClient ?? sharedLspClient).definition(
		file,
		intArg(args, "line"),
		intArg(args, "character"),
		workspaceArg(args),
	);
};

const lspReferences: NativeHandler = async (args, ctx) => {
	const file = stringArg(args, "path");
	return (ctx.lspClient ?? sharedLspClient).references(
		file,
		intArg(args, "line"),
		intArg(args, "character"),
		workspaceArg(args),
	);
};

const lspHover: NativeHandler = async (args, ctx) => {
	const file = stringArg(args, "path");
	return (ctx.lspClient ?? sharedLspClient).hover(
		file,
		intArg(args, "line"),
		intArg(args, "character"),
		workspaceArg(args),
	);
};

const lspSymbols: NativeHandler = async (args, ctx) => {
	const file = stringArg(args, "path");
	return (ctx.lspClient ?? sharedLspClient).symbols(file, workspaceArg(args));
};

const lspStatus: NativeHandler = async (_args, ctx) => (ctx.lspClient ?? sharedLspClient).status();

/** The native handler set, keyed by tool name — exactly the registry's native routes. */
export const NATIVE_HANDLERS: ReadonlyMap<string, NativeHandler> = new Map<string, NativeHandler>([
	["skill_read", readSkill],
	["skill_view", viewSkill],
	["harness_get", viewSkill],
	["harness_list", harnessList],
	["web_fetch", webFetch],
	["web_extract", webExtract],
	["web_search", webSearch],
	["qua_gates_run", gatesRun],
	["qua_secret_scan", secretScan],
	["qua_supply_chain_check", supplyChainCheck],
	["infra_db_health", dbHealth],
	["infra_tailscale_status", tailscaleStatus],
	["infra_vps_units", vpsUnits],
	["app_tools_load", appToolsLoad],
	["lead_roster_status", rosterStatus],
	["lead_doctor", doctor],
	["lead_brief", brief],
	["lead_receipt_check", receiptCheck],
	["lsp_diagnostics", lspDiagnostics],
	["sys_lsp_diagnostics", sysLspDiagnostics],
	["lsp_definition", lspDefinition],
	["lsp_references", lspReferences],
	["lsp_hover", lspHover],
	["lsp_symbols", lspSymbols],
	["lsp_status", lspStatus],
]);
