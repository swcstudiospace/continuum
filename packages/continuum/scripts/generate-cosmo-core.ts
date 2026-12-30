/**
 * Generator for the Cosmo core port's data modules (W5, phase 15).
 *
 * Two legs, both writing into `packages/continuum/src/cosmo-core/`:
 *
 * - **skills leg** — walks the ported skills pack
 *   (`packages/continuum/skills/`, extracted byte-identical from Cosmo
 *   at the frozen baseline `14fe4039`, `cosmo_host/priv/skills`) and
 *   emits `skills-index.ts`: every pack file with its sha256, and the
 *   363 SKILL.json entries by `<group>/<name>` id.
 * - **manifest leg** — reads the phase-15 port manifest
 *   (`.planning/phases/15-cosmo-core-integration/15-PORT-MANIFEST.json`)
 *   and emits `manifest.ts`: the 130-tool roster merged with the
 *   host's approval-required set (38, from `KeptTools` at the frozen
 *   baseline), the production served/prepared split (105/25, the
 *   connector record of 2026-12-30), and the W5 route table below.
 *
 * Usage: `bun scripts/generate-cosmo-core.ts [repoRoot]`
 * (default: the repo root, resolved from this script's location).
 * Loop-free, per the repo gate — iteration is recursion + combinators.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";

const repoRoot = process.argv[2] ?? path.join(import.meta.dir, "..", "..", "..");
const packDir = path.join(repoRoot, "packages", "continuum", "skills");
const outDir = path.join(repoRoot, "packages", "continuum", "src", "cosmo-core");
const censusPath = path.join(repoRoot, ".planning", "phases", "15-cosmo-core-integration", "15-PORT-MANIFEST.json");

// ---------------------------------------------------------------- skills leg

interface PackFile {
	readonly path: string;
	readonly sha256: string;
	readonly bytes: number;
}

async function walk(dir: string, acc: readonly string[]): Promise<readonly string[]> {
	const entries = await fs.readdir(dir, { withFileTypes: true });
	return entries.reduce<Promise<readonly string[]>>(async (pending, entry) => {
		const done = await pending;
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return walk(full, done);
		return entry.isFile() ? [...done, full] : done;
	}, Promise.resolve(acc));
}

async function skillsLeg(): Promise<void> {
	const files = await walk(packDir, []);
	const packFiles = await Promise.all(
		files
			.map(full => path.relative(packDir, full).split(path.sep).join("/"))
			.filter(rel => rel !== ".gitattributes")
			.sort()
			.map(async (rel): Promise<PackFile> => {
				const data = await fs.readFile(path.join(packDir, rel));
				return { path: rel, sha256: createHash("sha256").update(data).digest("hex"), bytes: data.length };
			}),
	);
	const skills = packFiles
		.filter(file => file.path.endsWith("/SKILL.json"))
		.map(file => {
			const [group, name] = file.path.split("/");
			return {
				id: `${group}/${name}`,
				group: group ?? "",
				name: name ?? "",
				path: file.path,
				sha256: file.sha256,
				bytes: file.bytes,
			};
		})
		.sort((a, b) => a.id.localeCompare(b.id));
	if (skills.length !== 363) throw new Error(`skills leg: expected 363 SKILL.json, found ${skills.length}`);
	if (packFiles.length !== 529) throw new Error(`skills leg: expected 529 pack files, found ${packFiles.length}`);
	const header = `/** GENERATED — do not edit by hand.
 *
 * Index of the ported Cosmo skills pack (\`packages/continuum/skills/\`),
 * extracted byte-identical from Cosmo at the frozen port baseline
 * \`14fe4039acca1a6cf86ae14a232fc3709b18bfa0\` (\`cosmo_host/priv/skills\`).
 * sha256 values are over the committed file bytes; the pack directory
 * carries a \`.gitattributes\` freeze (\`* -text\`) so the bytes — and
 * therefore these hashes — survive checkout unchanged.
 * Regenerate: scripts/generate-cosmo-core.ts (skills leg).
 */

export interface SkillIndexEntry {
	readonly id: string;
	readonly group: string;
	readonly name: string;
	readonly path: string;
	readonly sha256: string;
	readonly bytes: number;
}

export interface PackFileEntry {
	readonly path: string;
	readonly sha256: string;
	readonly bytes: number;
}

`;
	await fs.writeFile(
		path.join(outDir, "skills-index.ts"),
		`${header}export const SKILL_INDEX: readonly SkillIndexEntry[] = ${JSON.stringify(skills, null, "\t")};\n\nexport const PACK_FILES: readonly PackFileEntry[] = ${JSON.stringify(packFiles, null, "\t")};\n`,
	);
	console.log(`skills leg: ${skills.length} skills, ${packFiles.length} pack files`);
}

// -------------------------------------------------------------- manifest leg

const APPROVAL = new Set(
	`lead_event_emit lead_intake_next lead_intake_ack lead_graph_register
lead_graph_state lead_bus_start sys_cache sys_contract_propose qua_receipt_approve
qua_contract_ack cron_job_create cron_job_remove ult_track_complete ult_session_mark
substrate_graph_claim substrate_graph_release substrate_graph_complete checkpoint
book_fulfil_submit store_listing_submit agentos_fs_write agentos_fs_move
agentos_fs_remove agentos_exec mcp_call mcp_tools dap_stop a2a_send
web_vercel_promote web_vercel_rollback infra_railway_redeploy skill_manage
manage_skill harness_upsert harness_delete harness_refine harness_rollback
app_tools_load`
		.split(/\s+/)
		.filter(Boolean),
);

const PREPARED = new Set(
	`infra_railway_status infra_railway_logs infra_railway_variable_names
infra_railway_redeploy infra_tailscale_status infra_vps_units web_preview_check
web_vercel_deployments web_vercel_promote web_vercel_rollback sys_lsp_diagnostics
skill_view skill_manage manage_skill harness_get harness_list harness_upsert
harness_delete harness_refine harness_rollback a2a_discover a2a_task a2a_send
mcp_tools app_tools_load`
		.split(/\s+/)
		.filter(Boolean),
);

const NATIVE: Readonly<Record<string, readonly [string, string]>> = {
	skill_read: [
		"pack",
		"The skills pack ports as data (W5); reading it is a native data operation over the ported pack.",
	],
	skill_view: [
		"pack",
		"Authoring reads operate on skills-as-data, which ports as data; native over the ported pack. Not served by the current host release — the port makes it live in the Harness.",
	],
	harness_get: [
		"pack",
		"Authoring reads operate on skills-as-data, which ports as data; native over the ported pack. Not served by the current host release — the port makes it live in the Harness.",
	],
	harness_list: [
		"pack",
		"Authoring reads operate on skills-as-data, which ports as data; native over the ported pack index. Not served by the current host release — the port makes it live in the Harness.",
	],
	web_fetch: ["web", "Transport-level data operation; native fetch in the Harness."],
	web_extract: ["web", "Transport-level data operation; native fetch + extraction in the Harness."],
	web_search: [
		"web",
		"Native structured refusal: no search backend is configured for the Harness — the same refused-by-configuration posture the host surface carries today. Recorded, never faked.",
	],
	qua_gates_run: [
		"gates",
		"Gate semantics port: the runner executes the Harness's own gates (loop gate, package typecheck, package tests), not Cosmo's tree.",
	],
	qua_secret_scan: ["gates", "Gate semantics port: secret-shape scan over the Harness tree."],
	qua_supply_chain_check: [
		"gates",
		"Gate semantics port: supply-chain check over the Harness package set (lockfile presence, non-registry specifiers).",
	],
	infra_db_health: [
		"data-plane",
		"The Harness's database is its W2 data plane; health is a native SELECT 1 over the continuum_harness namespace.",
	],
	infra_tailscale_status: [
		"estate-cli",
		"Estate ops read: native `tailscale status --json` on the Harness host. Not served by the current host release — the port makes it live in the Harness.",
	],
	infra_vps_units: [
		"estate-cli",
		"Estate ops read: native unit listing on the Harness host. Not served by the current host release — the port makes it live in the Harness.",
	],
	app_tools_load: [
		"registry",
		"Dynamic tool-pack mounting adapts to the Harness tool registry — this registry. Approval-gated, as on the host.",
	],
	lead_roster_status: [
		"desk",
		"Desk read over the Harness's own roster state: the W3 boot connections + W2 data plane namespace.",
	],
	lead_doctor: [
		"desk",
		"Desk read: Harness-side health checks over the registry, the ported pack's integrity, and the data plane.",
	],
	lead_brief: ["desk", "Desk read composed from the Harness roster + doctor state."],
	lead_receipt_check: [
		"desk",
		"Desk read over the W2 ledger's continuum_receipts — the Harness's own receipt store, where this dispatch records its calls.",
	],
};

const CONNECTION: Readonly<Record<string, readonly [string, string]>> = {
	ult_sessions_list: [
		"ultrathink",
		"Rides the Ultrathink connection (W3): the MCP's confirmed `ultrathink_sessions` tool over the W3 mTLS pipeline shape.",
	],
	mcp_call: [
		"mcp",
		"MCP client call adapted to the Harness's connection surface (ultrathink/substrate MCP transports from W3). Approval-gated, as on the host.",
	],
	mcp_tools: [
		"mcp",
		"MCP tool listing adapted to the Harness's connection surface. Approval-gated, as on the host. Not served by the current host release — the port makes it live in the Harness.",
	],
};

const HOST_BASIS: Readonly<Record<string, string>> = {
	books: "Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
	storefront:
		"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
	bounded_compute:
		"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
	agentos:
		"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
	desk_core:
		"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
	lsp_tools:
		"Host surface: TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2) and the Harness's LSP client lives in coding-agent, which depends on this package — a continuum-native LSP client over a spawned server is W7 work.",
	a2a: "Host surface: no A2A peer surface exists in the Harness yet. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
	ops: "Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
	authoring:
		"Host surface: authoring writes belong to the host's canonical pack until the release flip; reads are native over the ported pack. The writes are not served by the current host release (prepared) — live proof is FLIP-PROOF.",
};

const ULT_BASIS =
	"Host surface: the host's ult reads aggregate the Ultrathink connection; only `ultrathink_sessions` has a confirmed direct MCP tool name (W3), so this read rides the host's ult surface.";
const GRAPH_BASIS =
	"Host surface: graph writes ride the host's admitted surface in W5 (the W3 substrate connection carries planning reads); approval gate enforced in this registry.";
const HOST_BASIS_BY_NAME: Readonly<Record<string, string>> = {
	ult_status: ULT_BASIS,
	ult_ship_assess: ULT_BASIS,
	ult_session_get: ULT_BASIS,
	omega_capacity: "Host surface: fleet/capacity state lives host-side.",
	durable_status: "Host surface: scheduler/durability state lives host-side.",
	cron_jobs_list: "Host surface: the scheduler's job state lives host-side.",
	cron_job_create:
		"Host surface: scheduler writes ride the host's admitted scheduler surface in W5; approval gate enforced in this registry.",
	cron_job_remove:
		"Host surface: scheduler writes ride the host's admitted scheduler surface in W5; approval gate enforced in this registry.",
	ult_track_complete: "Host surface: rides the host's ult surface in W5; approval gate enforced in this registry.",
	ult_session_mark: "Host surface: rides the host's ult surface in W5; approval gate enforced in this registry.",
	substrate_graph_claim: GRAPH_BASIS,
	substrate_graph_release: GRAPH_BASIS,
	substrate_graph_complete: GRAPH_BASIS,
	substrate_graph_heartbeat:
		"Host surface: graph writes ride the host's admitted surface in W5 (the W3 substrate connection carries planning reads).",
	forge_run:
		"Host surface: CosmoHost.Forge is the forge (ADAPT subsystem); the Harness consumes its served surface in W5. Native forge wiring is FLIP-PROOF for W7.",
	dispatch:
		"Host surface in W5: the Session Provider seam (phase 14, the claude-session provider) is dispatch's Harness home; native seam wiring is FLIP-PROOF for W7.",
	dap_stop: "Host surface: the Harness debugger surface is the host's in W5. Approval-gated, as on the host.",
};

const PREPARED_FLIP =
	"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.";
const BOOK_STOREFRONT_FLIP =
	"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.";
const FORGE_DISPATCH_FLIP =
	"Native wiring (Session Provider seam / Harness forge surface) lands with the W7 deployment step; W5 proves the served surface through the port.";

interface CensusTool {
	readonly name: string;
	readonly group: string;
	readonly host_home: string;
	readonly classification: string;
	readonly wave: string;
	readonly reason: string;
}

async function manifestLeg(): Promise<void> {
	const census = JSON.parse(await fs.readFile(censusPath, "utf8")) as {
		tools: CensusTool[];
		skill_groups: unknown;
		subsystems: unknown;
	};
	const tools = census.tools.map(tool => {
		const native = NATIVE[tool.name];
		const connection = CONNECTION[tool.name];
		const route = native ? "native" : connection ? "connection" : "host";
		const routeBasis = native
			? native[1]
			: connection
				? connection[1]
				: (HOST_BASIS_BY_NAME[tool.name] ??
					HOST_BASIS[tool.group] ??
					"Host surface: consumed through the live Cosmo host surface (no reimplementation).");
		const surface = native ? native[0] : connection ? connection[0] : undefined;
		const flipProof = PREPARED.has(tool.name)
			? PREPARED_FLIP
			: route === "host" && (tool.group === "books" || tool.group === "storefront")
				? BOOK_STOREFRONT_FLIP
				: tool.name === "forge_run" || tool.name === "dispatch"
					? FORGE_DISPATCH_FLIP
					: undefined;
		return {
			name: tool.name,
			group: tool.group,
			hostHome: tool.host_home,
			classification: tool.classification,
			reason: tool.reason,
			route,
			routeBasis,
			approvalRequired: APPROVAL.has(tool.name),
			hostServed: !PREPARED.has(tool.name),
			...(surface ? { surface } : {}),
			...(flipProof ? { flipProof } : {}),
		};
	});
	if (tools.length !== 130) throw new Error(`manifest leg: expected 130 tools, found ${tools.length}`);
	if (APPROVAL.size !== 38) throw new Error(`manifest leg: approval set ${APPROVAL.size} != 38`);
	if (PREPARED.size !== 25) throw new Error(`manifest leg: prepared set ${PREPARED.size} != 25`);
	const doc = {
		frozenBaseline: "14fe4039acca1a6cf86ae14a232fc3709b18bfa0",
		generatedFrom:
			".planning/phases/15-cosmo-core-integration/15-PORT-MANIFEST.json (W1 census) + KeptTools @approval_required at the frozen baseline + the connector served/prepared record of 2026-12-30",
		tools,
		skillGroups: census.skill_groups,
		subsystems: census.subsystems,
	};
	const header = `/** GENERATED — do not edit by hand.
 *
 * The Cosmo core port manifest as data: every tool of Cosmo's frozen
 * roster (130, baseline \`14fe4039\`), its census classification
 * (PORTABLE / ADAPT / HOST-BOUND), its W5 route (native / connection /
 * host) with the basis for that route, the host's approval-required
 * set (38, from \`KeptTools.approval_required_tools()\` at the frozen
 * baseline), and whether the current production release serves it
 * (105 served / 25 prepared — the connector record of 2026-12-30).
 * Regenerate: scripts/generate-cosmo-core.ts (manifest leg).
 */

export interface CosmoToolEntry {
	readonly name: string;
	readonly group: string;
	readonly hostHome: string;
	readonly classification: "PORTABLE" | "ADAPT" | "HOST-BOUND";
	readonly reason: string;
	readonly route: "native" | "connection" | "host";
	readonly routeBasis: string;
	readonly surface?: string;
	readonly approvalRequired: boolean;
	readonly hostServed: boolean;
	readonly flipProof?: string;
}

export interface CosmoSkillGroup {
	readonly group: string;
	readonly count: number;
	readonly path: string;
	readonly classification: string;
	readonly wave: string;
	readonly reason: string;
}

export interface CosmoSubsystem {
	readonly name: string;
	readonly classification: string;
	readonly wave: string;
	readonly reason: string;
}

export interface CosmoCoreManifest {
	readonly frozenBaseline: string;
	readonly generatedFrom: string;
	readonly tools: readonly CosmoToolEntry[];
	readonly skillGroups: readonly CosmoSkillGroup[];
	readonly subsystems: readonly CosmoSubsystem[];
}

`;
	await fs.writeFile(
		path.join(outDir, "manifest.ts"),
		`${header}export const COSMO_CORE_MANIFEST: CosmoCoreManifest = ${JSON.stringify(doc, null, "\t")};\n`,
	);
	console.log(`manifest leg: ${tools.length} tools`);
}

await skillsLeg();
await manifestLeg();
