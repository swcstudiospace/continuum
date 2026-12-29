/**
 * Builtin Provider (.continuum)
 *
 * Primary provider for CONTINUUM native configs. Supports all capabilities.
 */
import * as path from "node:path";
import { emit, end, generateAsync } from "@swcstudio/continuum-kernel/generate";
import {
	configBaseDir,
	getAgentDir,
	getBaseConfigRoot,
	getProjectAgentDir,
	logger,
	normalizePathForComparison,
	parseFrontmatter,
	relativePathWithinRoot,
	resolveConfigDirName,
	tryParseJson,
} from "@swcstudio/continuum-utils";
import { YAML } from "bun";
import { getManagedSkillsDir, MANAGED_SKILLS_PROVIDER_ID } from "../autolearn/managed-skills";
import { registerProvider } from "../capability";
import { type ContextFile, contextFileCapability } from "../capability/context-file";
import { type ExtensionModule, extensionModuleCapability } from "../capability/extension-module";
import { readDirEntries, readFile } from "../capability/fs";
import { type Hook, hookCapability } from "../capability/hook";
import { type Instruction, instructionCapability } from "../capability/instruction";
import { type MCPServer, mcpCapability } from "../capability/mcp";
import { type ModelInstructionFile, modelInstructionCapability } from "../capability/model-instruction";
import { type Prompt, promptCapability } from "../capability/prompt";
import { type Rule, ruleCapability } from "../capability/rule";
import { type Settings, settingsCapability } from "../capability/settings";
import { type Skill, skillCapability } from "../capability/skill";
import { type SlashCommand, slashCommandCapability } from "../capability/slash-command";
import { type SystemPrompt, systemPromptCapability } from "../capability/system-prompt";
import { type CustomTool, toolCapability } from "../capability/tool";
import type { LoadContext, LoadResult } from "../capability/types";
import { expandTilde } from "../tools/path-utils";
import { parseModelInstructionFile } from "../session/model-instructions";
import {
	discoverRuleFromMarkdown,
	createSourceMeta,
	CUSTOM_TOOL_EXTENSIONS,
	customToolFromFile,
	discoverExtensionModulePaths,
	expandEnvVarsDeep,
	getExtensionNameFromPath,
	getProjectDiscoveryCeilings,
	isForeignUserConfigRoot,
	isUserConfigRoot,
	loadFilesFromDir,
	mergeLoadResults,
	parseMcpPlatforms,
	parseRequestIdFormat,
	scanSkillsFromDir,
} from "./helpers";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	eachAsync,
	forAwait,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

const PROVIDER_ID = "native";
const DISPLAY_NAME = "Continuum";
const DESCRIPTION = "Native Continuum configuration from ~/.continuum and .continuum/";
const PRIORITY = 100;

/** One folder dialect read with the native layout: Continuum's own, or an earlier harness's. */
interface ConfigRoot {
	readonly id: string;
	readonly displayName: string;
	readonly description: string;
	readonly priority: number;
	/** The project config dir under `dir`, or `undefined` when this root has none of its own there. */
	projectDir(dir: string): string | undefined;
	/** The user agent dir, or `undefined` when this root does not apply to the load. */
	userDir(ctx: LoadContext): string | undefined;
}

const NATIVE_ROOT: ConfigRoot = {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	projectDir: dir => getProjectAgentDir(dir),
	// Native user config is profile-scoped: getAgentDir() points at the active
	// profile's agent dir (~/.continuum/profiles/<name>/agent), like sessions and MCP.
	// A load that carries its own agentDir (an SDK session created with one) reads that dir.
	userDir: ctx => ctx.agentDir ?? getAgentDir(),
};

/**
 * `.omp/` and `.pi/` stay readable beside `.continuum/`, below it in priority, so a name defined
 * in both is Continuum's. Nothing is ever written there.
 */
function legacyRoot(id: string, dirName: string, priority: number): ConfigRoot {
	const distinct = (own: string, native: string): string | undefined =>
		normalizePathForComparison(own) === normalizePathForComparison(native) ? undefined : own;
	return {
		id,
		displayName: `${dirName} folder`,
		description: `Configuration from ${dirName}/ and ~/${dirName}/agent, read beside .continuum`,
		priority,
		// Where `.continuum/` is absent the native root already resolves to the legacy folder.
		projectDir: dir => distinct(path.join(dir, dirName), getProjectAgentDir(dir)),
		userDir: ctx => {
			const agentDir = getAgentDir();
			// A caller's own agent dir is an isolated load: no user folder of ours or theirs.
			if (ctx.agentDir !== undefined && distinct(ctx.agentDir, agentDir) !== undefined) return undefined;
			// The same place under the legacy home root: `agent`, or `profiles/<name>/agent`.
			const relative = relativePathWithinRoot(getBaseConfigRoot(), agentDir);
			return relative === null ? undefined : distinct(path.join(ctx.home, dirName, relative), agentDir);
		},
	};
}

const LEGACY_ROOTS: readonly ConfigRoot[] = [
	legacyRoot("omp-dir", ".omp", 95), // rename:keep
	legacyRoot("pi-dir", ".pi", 90),
];
/** Every folder dialect, highest priority first. */
const CONFIG_ROOTS: readonly ConfigRoot[] = [NATIVE_ROOT, ...LEGACY_ROOTS];
/** Provider ids that load from a Continuum-layout folder. */
export const CONFIG_ROOT_PROVIDERS: readonly string[] = CONFIG_ROOTS.map(root => root.id);

async function ifNonEmptyDir(...seg: string[]): Promise<string | null> {
	let dir = path.join(...seg);
	const entries = await readDirEntries(dir);
	if (entries.length > 0) {
		if (!path.isAbsolute(dir)) {
			dir = path.resolve(dir);
		}
		return dir;
	}
	return null;
}

/** The user dir for loaders whose native root follows the active profile, not a caller's agent dir. */
function profileUserDir(ctx: LoadContext, root: ConfigRoot): string | undefined {
	return root === NATIVE_ROOT ? getAgentDir() : root.userDir(ctx);
}

async function getConfigDirs(
	ctx: LoadContext,
	root: ConfigRoot,
): Promise<Array<{ dir: string; level: "user" | "project" }>> {
	const result: Array<{ dir: string; level: "user" | "project" }> = [];

	const own =
		normalizePathForComparison(ctx.cwd) === normalizePathForComparison(ctx.home)
			? undefined
			: root.projectDir(ctx.cwd);
	const projectDir = own && (await ifNonEmptyDir(own));
	if (projectDir) result.push({ dir: projectDir, level: "project" });
	const agentDir = root.userDir(ctx);
	const userDir = agentDir && (await ifNonEmptyDir(agentDir));
	if (userDir) {
		result.push({ dir: userDir, level: "user" });
	}

	return result;
}

/** Project ancestors through an inclusive stop directory, but never home or temporary-root ceilings. */
export function getAncestorDirs(cwd: string, stopAt?: string | null): Array<{ dir: string; depth: number }> {
	const ancestors: Array<{ dir: string; depth: number }> = [];
	const ceilings = getProjectDiscoveryCeilings();
	let current = path.resolve(cwd);
	const stop = stopAt ? normalizePathForComparison(stopAt) : null;
	let depth = 0;
	{
		const spin = (budget: number): Break | undefined => {
			const normalized = normalizePathForComparison(current);
			if (ceilings.has(normalized)) return BREAK;
			ancestors.push({ dir: current, depth });
			if (stop && normalized === stop) return BREAK;
			const parent = path.dirname(current);
			if (parent === current) return BREAK;
			current = parent;
			depth++;

			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return ancestors;
}

/** Skip user config roots without stopping the project walk at those directories. */
export function getProjectAncestorDirs(ctx: LoadContext): AsyncGenerator<{ dir: string; depth: number }> {
	let home = "";
	let ancestors: Array<{ dir: string; depth: number }> | undefined;
	let at = 0;
	return generateAsync(async () => {
		if (!ancestors) {
			home = normalizePathForComparison(ctx.home);
			ancestors = getAncestorDirs(ctx.cwd, ctx.repoRoot ?? ctx.home);
		}
		const ancestor = ancestors[at++];
		if (!ancestor) return end();
		if (normalizePathForComparison(ancestor.dir) === home || isUserConfigRoot(ancestor.dir)) return undefined;
		if (!ctx.repoRoot && (await isForeignUserConfigRoot(ancestor.dir, resolveConfigDirName(ancestor.dir))))
			return undefined;
		return emit(ancestor);
	});
}

/**
 * Nearest `.continuum/` between cwd and the repo root. The home directory is never a
 * project: `~/.continuum` is the user config root, so a cwd under home (temp dirs on
 * Windows, scratch folders) must not load its SYSTEM.md/RULES.md/AGENTS.md as
 * project config — that also bypasses an overridden agent dir or profile.
 */
async function findNearestProjectConfigDir(
	ctx: LoadContext,
	root: ConfigRoot,
): Promise<{ dir: string; depth: number } | null> {
	{
		const walked = await forAwait(
			getProjectAncestorDirs(ctx),
			async (ancestor): Promise<Returned<{ dir: string; depth: number } | null> | undefined> => {
				const own = root.projectDir(ancestor.dir);
				const configDir = own && (await ifNonEmptyDir(own));
				if (configDir) return returning({ dir: configDir, depth: ancestor.depth });
			},
		);
		if (walked) return walked.value;
	}
	return null;
}

// MCP
async function loadMCPServers(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<MCPServer>> {
	const items: MCPServer[] = [];
	const warnings: string[] = [];

	const parseMcpServers = (content: string, path: string, level: "user" | "project"): MCPServer[] => {
		const result: MCPServer[] = [];
		const data = tryParseJson<{ mcpServers?: Record<string, unknown> }>(content);
		if (!data?.mcpServers) return result;

		const expanded = expandEnvVarsDeep(data.mcpServers);
		each(Object.entries(expanded), ([serverName, config]) => {
			const serverConfig = config as Record<string, unknown>;

			// Validate enabled: coerce string "true"/"false", warn on other types
			let enabled: boolean | undefined;
			if (serverConfig.enabled === undefined || serverConfig.enabled === null) {
				enabled = undefined;
			} else if (typeof serverConfig.enabled === "boolean") {
				enabled = serverConfig.enabled;
			} else if (typeof serverConfig.enabled === "string") {
				const lower = serverConfig.enabled.toLowerCase();
				if (lower === "false" || lower === "0") enabled = false;
				else if (lower === "true" || lower === "1") enabled = true;
				else {
					logger.warn(`MCP server "${serverName}": invalid enabled value "${serverConfig.enabled}", ignoring`);
					enabled = undefined;
				}
			} else {
				logger.warn(`MCP server "${serverName}": invalid enabled type ${typeof serverConfig.enabled}, ignoring`);
				enabled = undefined;
			}

			// Validate timeout: coerce numeric strings, warn on invalid
			let timeout: number | undefined;
			if (serverConfig.timeout === undefined || serverConfig.timeout === null) {
				timeout = undefined;
			} else if (typeof serverConfig.timeout === "number") {
				if (Number.isFinite(serverConfig.timeout) && serverConfig.timeout >= 0) {
					timeout = serverConfig.timeout;
				} else {
					logger.warn(`MCP server "${serverName}": invalid timeout ${serverConfig.timeout}, ignoring`);
					timeout = undefined;
				}
			} else if (typeof serverConfig.timeout === "string") {
				const parsed = Number(serverConfig.timeout);
				if (Number.isFinite(parsed) && parsed >= 0) {
					timeout = parsed;
				} else {
					logger.warn(`MCP server "${serverName}": invalid timeout "${serverConfig.timeout}", ignoring`);
					timeout = undefined;
				}
			} else {
				logger.warn(`MCP server "${serverName}": invalid timeout type ${typeof serverConfig.timeout}, ignoring`);
				timeout = undefined;
			}

			// Validate requestIdFormat: only the two documented encodings
			const requestIdFormat = parseRequestIdFormat(serverConfig.requestIdFormat);
			if (requestIdFormat === undefined && serverConfig.requestIdFormat != null) {
				logger.warn(
					`MCP server "${serverName}": invalid requestIdFormat ${JSON.stringify(serverConfig.requestIdFormat)}, ignoring`,
				);
			}

			const instructions = typeof serverConfig.instructions === "boolean" ? serverConfig.instructions : undefined;
			if (instructions === undefined && serverConfig.instructions != null) {
				logger.warn(
					`MCP server "${serverName}": invalid instructions ${JSON.stringify(serverConfig.instructions)}, ignoring`,
				);
			}

			const platforms = parseMcpPlatforms(serverConfig.platforms);
			if (platforms === undefined && serverConfig.platforms != null) {
				logger.warn(
					`MCP server "${serverName}": invalid platforms ${JSON.stringify(serverConfig.platforms)}, ignoring`,
				);
			}

			result.push({
				name: serverName,
				enabled,
				timeout,
				requestIdFormat,
				instructions,
				platforms,
				command: serverConfig.command as string | undefined,
				args: serverConfig.args as string[] | undefined,
				env: serverConfig.env as Record<string, string> | undefined,
				cwd: serverConfig.cwd as string | undefined,
				url: serverConfig.url as string | undefined,
				headers: serverConfig.headers as Record<string, string> | undefined,
				auth: serverConfig.auth as
					| {
							type: "oauth" | "apikey";
							credentialId?: string;
							tokenUrl?: string;
							clientId?: string;
							clientSecret?: string;
					  }
					| undefined,
				oauth: serverConfig.oauth as
					| {
							clientId?: string;
							clientSecret?: string;
							redirectUri?: string;
							callbackPort?: number;
							callbackPath?: string;
							prompt?: string;
					  }
					| undefined,
				transport: serverConfig.type as "stdio" | "sse" | "http" | undefined,
				_source: createSourceMeta(root.id, path, level),
			});
		});
		return result;
	};

	// User scope tracks the active profile (not ctx.home) for the native root, so it
	// stays in sync with getMCPConfigPath("user") and the /mcp config writer.
	// At home, a legacy project folder is the user's own home folder, not a project's.
	const atHome = normalizePathForComparison(ctx.cwd) === normalizePathForComparison(ctx.home);
	const projectDir = atHome && root !== NATIVE_ROOT ? undefined : root.projectDir(ctx.cwd);
	const userAgentDir = profileUserDir(ctx, root);
	const paths = [
		...(projectDir ? [{ dir: projectDir, level: "project" as const }] : []),
		...(userAgentDir ? [{ dir: userAgentDir, level: "user" as const }] : []),
	].flatMap(({ dir, level }) => [
		{ path: path.join(dir, "mcp.json"), level },
		{ path: path.join(dir, ".mcp.json"), level },
	]);

	const contents = await Promise.allSettled(
		paths.map(async p => {
			const content = await readFile(p.path);
			if (content) {
				return { path: p.path, content, level: p.level };
			}
			return null;
		}),
	);

	each(contents, result => {
		if (result.status === "fulfilled" && result.value) {
			const { path, content, level } = result.value;
			items.push(...parseMcpServers(content, path, level));
		}
	});

	return { items, warnings };
}

// System Prompt (SYSTEM.md, SYSTEM_TEMPLATE.md)
async function loadSystemPrompt(ctx: LoadContext): Promise<LoadResult<SystemPrompt>> {
	const items: SystemPrompt[] = [];
	const warnings: string[] = [];

	const load = async (filePath: string, level: "user" | "project", kind: "text" | "template"): Promise<void> => {
		const content = await readFile(filePath);
		if (!content) return;
		if (kind === "template" && !content.trim()) {
			warnings.push(`Ignoring empty system prompt template at ${filePath}`);
			return;
		}
		items.push({ path: filePath, content, kind, level, _source: createSourceMeta(PROVIDER_ID, filePath, level) });
	};

	// Project entries first: dedupe is first-wins, so a project literal or
	// template claims its key before a same-scope user file can survive.
	const nearestProjectConfigDir = await findNearestProjectConfigDir(ctx, NATIVE_ROOT);
	if (nearestProjectConfigDir) {
		await load(path.join(nearestProjectConfigDir.dir, "SYSTEM.md"), "project", "text");
		await load(path.join(nearestProjectConfigDir.dir, "SYSTEM_TEMPLATE.md"), "project", "template");
	}
	await load(path.join(getAgentDir(), "SYSTEM.md"), "user", "text");
	await load(path.join(getAgentDir(), "SYSTEM_TEMPLATE.md"), "user", "template");

	return { items, warnings };
}

registerProvider<SystemPrompt>(systemPromptCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: "Custom system prompt from SYSTEM.md and SYSTEM_TEMPLATE.md",
	priority: PRIORITY,
	load: loadSystemPrompt,
});

// Skills
async function loadSkills(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<Skill>> {
	// Walk up from cwd finding .continuum/skills/ in ancestors (closest first). Home is
	// the user config root, never a project (see findNearestProjectConfigDir).
	const projectScans: Promise<LoadResult<Skill>>[] = [];
	await forAwait(getProjectAncestorDirs(ctx), async ({ dir }) => {
		const own = root.projectDir(dir);
		if (!own) return;
		projectScans.push(
			scanSkillsFromDir(ctx, {
				dir: path.join(own, "skills"),
				providerId: root.id,
				level: "project",
				requireDescription: true,
			}),
		);
	});

	// User-level scan from the root's agent dir (~/.continuum/agent/skills/ for the native one)
	const userAgentDir = profileUserDir(ctx, root);
	const userScans = userAgentDir
		? [
				scanSkillsFromDir(ctx, {
					dir: path.join(userAgentDir, "skills"),
					providerId: root.id,
					level: "user",
					requireDescription: true,
				}),
			]
		: [];

	const results = await Promise.all([...projectScans, ...userScans]);
	return mergeLoadResults(results);
}

// Managed skills (auto-learn) are a SEPARATE provider at the lowest skill
// priority, so an authored skill of the same name from ANY other provider wins
// the capability-level priority dedup. Discovery is unconditional (an empty
// managed dir is a no-op); only writing/nudging is gated by `autolearn.enabled`.
const MANAGED_SKILLS_PRIORITY = 5;
async function loadManagedSkills(ctx: LoadContext): Promise<LoadResult<Skill>> {
	return scanSkillsFromDir(ctx, {
		dir: getManagedSkillsDir(),
		providerId: MANAGED_SKILLS_PROVIDER_ID,
		level: "user",
		requireDescription: true,
	});
}

registerProvider<Skill>(skillCapability.id, {
	id: MANAGED_SKILLS_PROVIDER_ID,
	displayName: "Managed Skills (auto-learn)",
	description: "Auto-generated managed skills from ~/.continuum/agent/managed-skills",
	priority: MANAGED_SKILLS_PRIORITY,
	load: loadManagedSkills,
});

// Slash Commands
async function loadSlashCommands(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<SlashCommand>> {
	const items: SlashCommand[] = [];
	const warnings: string[] = [];

	await eachAsync(await getConfigDirs(ctx, root), async ({ dir, level }) => {
		const commandsDir = path.join(dir, "commands");
		const result = await loadFilesFromDir<SlashCommand>(ctx, commandsDir, root.id, level, {
			extensions: ["md"],
			transform: (name, content, path, source) => ({
				name: name.replace(/\.md$/, ""),
				path,
				content,
				level,
				_source: source,
			}),
		});
		items.push(...result.items);
		if (result.warnings) warnings.push(...result.warnings);
	});

	return { items, warnings };
}

// Rules
async function loadRules(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<Rule>> {
	const items: Rule[] = [];
	const warnings: string[] = [];

	await eachAsync(await getConfigDirs(ctx, root), async ({ dir, level }) => {
		const rulesDir = path.join(dir, "rules");
		const result = await loadFilesFromDir<Rule>(ctx, rulesDir, root.id, level, {
			extensions: ["md", "mdc"],
			transform: (name, content, path, source) =>
				discoverRuleFromMarkdown(name, content, path, source, { stripNamePattern: /\.(md|mdc)$/ }),
		});
		items.push(...result.items);
		if (result.warnings) warnings.push(...result.warnings);
	});

	// Top-level RULES.md is a sticky always-apply rule. Documented in
	// https://omp.sh/docs/context-files: its full body is carried on every
	// request (system-prompt text, or image frames under snapcompact
	// system-prompt imaging) so it keeps its hold across long sessions.
	// User scope:    <agentDir>/RULES.md (~/.continuum/agent/RULES.md by default)
	// Project scope: nearest .continuum/RULES.md walking up from cwd to repoRoot
	const agentDir = root.userDir(ctx);
	const userRule = agentDir ? await loadStickyRulesFile(path.join(agentDir, "RULES.md"), "user", root) : null;
	if (userRule) items.push(userRule);

	const nearestProjectConfigDir = await findNearestProjectConfigDir(ctx, root);
	if (nearestProjectConfigDir) {
		const projectRulesFile = path.join(nearestProjectConfigDir.dir, "RULES.md");
		const projectRule = await loadStickyRulesFile(projectRulesFile, "project", root);
		if (projectRule) items.push(projectRule);
	}

	return { items, warnings };
}

/**
 * Read a top-level `RULES.md` and synthesize an always-apply rule.
 * Returns null when the file is absent or empty so callers can short-circuit.
 */
async function loadStickyRulesFile(
	filePath: string,
	level: "user" | "project",
	root: ConfigRoot,
): Promise<Rule | null> {
	const content = await readFile(filePath);
	if (!content) return null;
	const source = createSourceMeta(root.id, filePath, level);
	const ruleName = level === "project" ? "RULES@project" : "RULES";
	const rule = discoverRuleFromMarkdown("RULES.md", content, filePath, source, { ruleName });
	if (!rule) return null;
	// Force alwaysApply regardless of frontmatter — the whole point of RULES.md
	// is that its body is carried on every request instead of degrading to an
	// on-demand rulebook entry.
	return { ...rule, alwaysApply: true };
}

// Prompts
async function loadPrompts(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<Prompt>> {
	const items: Prompt[] = [];
	const warnings: string[] = [];

	await eachAsync(await getConfigDirs(ctx, root), async ({ dir, level }) => {
		const promptsDir = path.join(dir, "prompts");
		const result = await loadFilesFromDir<Prompt>(ctx, promptsDir, root.id, level, {
			extensions: ["md"],
			transform: (name, content, path, source) => ({
				name: name.replace(/\.md$/, ""),
				path,
				content,
				_source: source,
			}),
		});
		items.push(...result.items);
		if (result.warnings) warnings.push(...result.warnings);
	});

	return { items, warnings };
}

// Extension Modules
async function loadExtensionModules(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<ExtensionModule>> {
	const items: ExtensionModule[] = [];
	const warnings: string[] = [];

	const resolveExtensionPath = (rawPath: string): string => {
		const expanded = expandTilde(rawPath, ctx.home);
		if (path.isAbsolute(expanded)) {
			return expanded;
		}
		return path.resolve(configBaseDir(ctx.cwd), expanded);
	};

	const createExtensionModule = (extPath: string, level: "user" | "project"): ExtensionModule => ({
		name: getExtensionNameFromPath(extPath),
		path: extPath,
		level,
		_source: createSourceMeta(root.id, extPath, level),
	});

	const configDirs = await getConfigDirs(ctx, root);

	const [discoveredResults, settingsResults] = await Promise.all([
		Promise.all(configDirs.map(({ dir }) => discoverExtensionModulePaths(ctx, path.join(dir, "extensions")))),
		Promise.all(configDirs.map(({ dir }) => readFile(path.join(dir, "settings.json")))),
	]);

	{
		let cursor = 0;
		const spin2 = (i: number, budget2: number): Break | undefined => {
			if (!(i < configDirs.length)) return BREAK;
			const { level } = configDirs[i];
			each(discoveredResults[i], extPath => {
				items.push(createExtensionModule(extPath, level));
			});

			if (budget2 === 0) {
				cursor = i + 1;
				return;
			}
			return spin2(i + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor, 64));
	}

	const settingsExtensions: Array<{
		resolvedPath: string;
		settingsPath: string;
		level: "user" | "project";
	}> = [];

	{
		let cursor2 = 0;
		const spin3 = (i: number, budget3: number): Break | undefined => {
			if (!(i < configDirs.length)) return BREAK;
			const { dir, level } = configDirs[i];
			const settingsContent = settingsResults[i];
			if (!settingsContent) {
				if (budget3 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin3(i + 1, budget3 - 1);
			}

			const settingsPath = path.join(dir, "settings.json");
			const settingsData = tryParseJson<{ extensions?: unknown }>(settingsContent);
			const extensions = settingsData?.extensions;
			if (!Array.isArray(extensions)) {
				if (budget3 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin3(i + 1, budget3 - 1);
			}

			each(extensions, entry => {
				if (typeof entry !== "string") {
					warnings.push(`Invalid extension path in ${settingsPath}: ${String(entry)}`);
					return;
				}
				settingsExtensions.push({
					resolvedPath: resolveExtensionPath(entry),
					settingsPath,
					level,
				});
			});

			if (budget3 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin3(i + 1, budget3 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}

	const [entriesResults, fileContents] = await Promise.all([
		Promise.all(settingsExtensions.map(({ resolvedPath }) => readDirEntries(resolvedPath))),
		Promise.all(settingsExtensions.map(({ resolvedPath }) => readFile(resolvedPath))),
	]);

	const dirDiscoveryPromises: Array<{
		promise: Promise<string[]>;
		level: "user" | "project";
	}> = [];

	{
		let cursor3 = 0;
		const spin4 = (i: number, budget4: number): Break | undefined => {
			if (!(i < settingsExtensions.length)) return BREAK;
			const { resolvedPath, level } = settingsExtensions[i];
			const entries = entriesResults[i];
			const content = fileContents[i];

			if (entries.length > 0) {
				dirDiscoveryPromises.push({
					promise: discoverExtensionModulePaths(ctx, resolvedPath),
					level,
				});
			} else if (content !== null) {
				items.push(createExtensionModule(resolvedPath, level));
			} else {
				warnings.push(`Extension path not found: ${resolvedPath}`);
			}

			if (budget4 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin4(i + 1, budget4 - 1);
		};
		unfold(() => spin4(cursor3, 64));
	}

	const dirDiscoveryResults = await Promise.all(dirDiscoveryPromises.map(d => d.promise));
	{
		let cursor4 = 0;
		const spin5 = (i: number, budget5: number): Break | undefined => {
			if (!(i < dirDiscoveryPromises.length)) return BREAK;
			const { level } = dirDiscoveryPromises[i];
			each(dirDiscoveryResults[i], extPath => {
				items.push(createExtensionModule(extPath, level));
			});

			if (budget5 === 0) {
				cursor4 = i + 1;
				return;
			}
			return spin5(i + 1, budget5 - 1);
		};
		unfold(() => spin5(cursor4, 64));
	}

	return { items, warnings };
}

// Instructions
async function loadInstructions(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<Instruction>> {
	const items: Instruction[] = [];
	const warnings: string[] = [];

	await eachAsync(await getConfigDirs(ctx, root), async ({ dir, level }) => {
		const instructionsDir = path.join(dir, "instructions");
		const result = await loadFilesFromDir<Instruction>(ctx, instructionsDir, root.id, level, {
			extensions: ["md"],
			transform: (name, content, path, source) => {
				const { frontmatter, body } = parseFrontmatter(content, { source: path });
				return {
					name: name.replace(/\.instructions\.md$/, "").replace(/\.md$/, ""),
					path,
					content: body,
					applyTo: frontmatter.applyTo as string | undefined,
					_source: source,
				};
			},
		});
		items.push(...result.items);
		if (result.warnings) warnings.push(...result.warnings);
	});

	return { items, warnings };
}

// Model instructions
async function loadModelInstructionFiles(ctx: LoadContext): Promise<LoadResult<ModelInstructionFile>> {
	const items: ModelInstructionFile[] = [];
	const warnings: string[] = [];

	await eachAsync(await getConfigDirs(ctx, NATIVE_ROOT), async ({ dir, level }) => {
		const instructionsDir = path.join(dir, "model-instructions");
		// Cached listing: sessions without the folder skip the glob scan on every prompt rebuild.
		if ((await readDirEntries(instructionsDir)).length === 0) return;
		const result = await loadFilesFromDir<ModelInstructionFile>(ctx, instructionsDir, PROVIDER_ID, level, {
			extensions: ["md"],
			transform: (name, content, filePath, source) => {
				try {
					return {
						name: name.replace(/\.md$/, ""),
						path: filePath,
						...parseModelInstructionFile(content, filePath),
						_source: source,
					};
				} catch (error) {
					warnings.push(error instanceof Error ? error.message : String(error));
					return null;
				}
			},
		});
		items.push(...result.items);
		if (result.warnings) warnings.push(...result.warnings);
	});

	return { items, warnings };
}

registerProvider<ModelInstructionFile>(modelInstructionCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadModelInstructionFiles,
});

// Hooks
async function loadHooks(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<Hook>> {
	const items: Hook[] = [];

	const configDirs = await getConfigDirs(ctx, root);
	const hookTypes = ["pre", "post"] as const;

	const typeDirRequests: Array<{
		typeDir: string;
		hookType: (typeof hookTypes)[number];
		level: "user" | "project";
	}> = [];

	each(configDirs, ({ dir, level }) => {
		each(hookTypes, hookType => {
			typeDirRequests.push({
				typeDir: path.join(dir, "hooks", hookType),
				hookType,
				level,
			});
		});
	});

	const typeEntriesResults = await Promise.all(typeDirRequests.map(({ typeDir }) => readDirEntries(typeDir)));

	{
		let cursor5 = 0;
		const spin6 = (i: number, budget6: number): Break | undefined => {
			if (!(i < typeDirRequests.length)) return BREAK;
			const { typeDir, hookType, level } = typeDirRequests[i];
			const typeEntries = typeEntriesResults[i];

			each(typeEntries, entry => {
				if (entry.name.startsWith(".")) return;
				// `readDirEntries` is a plain `readdir(withFileTypes)` and reports a symlink as
				// a link, not a file, so linking a shared hook into the hooks dir would drop it
				// silently. Match the extension loader and accept links here.
				if (!entry.isFile() && !entry.isSymbolicLink()) return;

				const hookPath = path.join(typeDir, entry.name);
				const baseName = entry.name.includes(".") ? entry.name.slice(0, entry.name.lastIndexOf(".")) : entry.name;
				const tool = baseName === "*" ? "*" : baseName;

				items.push({
					name: entry.name,
					path: hookPath,
					type: hookType,
					tool,
					level,
					_source: createSourceMeta(root.id, hookPath, level),
				});
			});

			if (budget6 === 0) {
				cursor5 = i + 1;
				return;
			}
			return spin6(i + 1, budget6 - 1);
		};
		unfold(() => spin6(cursor5, 64));
	}

	return { items, warnings: [] };
}

// Custom Tools
async function loadTools(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<CustomTool>> {
	const items: CustomTool[] = [];
	const warnings: string[] = [];

	const configDirs = await getConfigDirs(ctx, root);
	const entriesResults = await Promise.all(configDirs.map(({ dir }) => readDirEntries(path.join(dir, "tools"))));

	const fileLoadPromises: Array<Promise<{ items: CustomTool[]; warnings?: string[] }>> = [];
	const subDirCandidates: Array<{
		indexPath: string;
		entryName: string;
		level: "user" | "project";
	}> = [];

	{
		let cursor6 = 0;
		const spin7 = (i: number, budget7: number): Break | undefined => {
			if (!(i < configDirs.length)) return BREAK;
			const { dir, level } = configDirs[i];
			const toolEntries = entriesResults[i];
			if (toolEntries.length === 0) {
				if (budget7 === 0) {
					cursor6 = i + 1;
					return;
				}
				return spin7(i + 1, budget7 - 1);
			}

			const toolsDir = path.join(dir, "tools");

			fileLoadPromises.push(
				loadFilesFromDir<CustomTool>(ctx, toolsDir, root.id, level, {
					extensions: CUSTOM_TOOL_EXTENSIONS,
					transform: (name, content, filePath, source) =>
						customToolFromFile(name, content, filePath, source, level),
				}),
			);

			each(toolEntries, entry => {
				if (entry.name.startsWith(".")) return;
				// A linked shared tool package reports as a link, not a directory; the index.ts
				// probe below narrows it back to a real directory.
				if (!entry.isDirectory() && !entry.isSymbolicLink()) return;

				subDirCandidates.push({
					indexPath: path.join(toolsDir, entry.name, "index.ts"),
					entryName: entry.name,
					level,
				});
			});

			if (budget7 === 0) {
				cursor6 = i + 1;
				return;
			}
			return spin7(i + 1, budget7 - 1);
		};
		unfold(() => spin7(cursor6, 64));
	}

	const [fileResults, indexContents] = await Promise.all([
		Promise.all(fileLoadPromises),
		Promise.all(subDirCandidates.map(({ indexPath }) => readFile(indexPath))),
	]);

	each(fileResults, result => {
		items.push(...result.items);
		if (result.warnings) warnings.push(...result.warnings);
	});

	{
		let cursor7 = 0;
		const spin8 = (i: number, budget8: number): Break | undefined => {
			if (!(i < subDirCandidates.length)) return BREAK;
			const indexContent = indexContents[i];
			if (indexContent !== null) {
				const { indexPath, entryName, level } = subDirCandidates[i];
				items.push({
					name: entryName,
					path: indexPath,
					description: `${entryName} custom tool`,
					level,
					_source: createSourceMeta(root.id, indexPath, level),
				});
			}

			if (budget8 === 0) {
				cursor7 = i + 1;
				return;
			}
			return spin8(i + 1, budget8 - 1);
		};
		unfold(() => spin8(cursor7, 64));
	}

	return { items, warnings };
}

// Settings
async function loadSettings(ctx: LoadContext): Promise<LoadResult<Settings>> {
	const items: Settings[] = [];
	const warnings: string[] = [];

	const parseYamlSettings = (content: string, filePath: string): Record<string, unknown> | null => {
		try {
			const data = YAML.parse(content);
			if (!data || typeof data !== "object" || Array.isArray(data)) return {};
			return data as Record<string, unknown>;
		} catch {
			warnings.push(`Failed to parse ${filePath}`);
			return null;
		}
	};

	await eachAsync(await getConfigDirs(ctx, NATIVE_ROOT), async ({ dir, level }) => {
		const settingsPath = path.join(dir, "settings.json");
		const settingsContent = await readFile(settingsPath);
		if (settingsContent) {
			const data = tryParseJson<Record<string, unknown>>(settingsContent);
			if (data) {
				items.push({
					path: settingsPath,
					data,
					level,
					_source: createSourceMeta(PROVIDER_ID, settingsPath, level),
				});
			} else {
				warnings.push(`Failed to parse ${settingsPath}`);
			}
		}

		const configPath = path.join(dir, "config.yml");
		const configContent = await readFile(configPath);
		if (!configContent) return;

		const data = parseYamlSettings(configContent, configPath);
		if (!data) return;

		items.push({
			path: configPath,
			data,
			level,
			_source: createSourceMeta(PROVIDER_ID, configPath, level),
		});
	});

	return { items, warnings };
}

registerProvider<Settings>(settingsCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadSettings,
});

// Context Files (AGENTS.md)
async function loadContextFiles(ctx: LoadContext, root: ConfigRoot): Promise<LoadResult<ContextFile>> {
	const items: ContextFile[] = [];
	const warnings: string[] = [];

	const userAgentDir = profileUserDir(ctx, root);
	const userPath = userAgentDir && path.join(userAgentDir, "AGENTS.md");
	const userContent = userPath ? await readFile(userPath) : null;
	if (userPath && userContent) {
		items.push({
			path: userPath,
			content: userContent,
			level: "user",
			_source: createSourceMeta(root.id, userPath, "user"),
		});
	}

	const nearestProjectConfigDir = await findNearestProjectConfigDir(ctx, root);
	if (nearestProjectConfigDir) {
		const projectPath = path.join(nearestProjectConfigDir.dir, "AGENTS.md");
		const projectContent = await readFile(projectPath);
		if (projectContent) {
			items.push({
				path: projectPath,
				content: projectContent,
				level: "project",
				depth: nearestProjectConfigDir.depth,
				_source: createSourceMeta(root.id, projectPath, "project"),
			});
			return { items, warnings };
		}
	}
	return { items, warnings };
}

/** Register one root-aware loader for every folder dialect. */
function registerRoots<T>(
	capabilityId: string,
	load: (ctx: LoadContext, root: ConfigRoot) => Promise<LoadResult<T>>,
): void {
	each(CONFIG_ROOTS, root => {
		registerProvider<T>(capabilityId, {
			id: root.id,
			displayName: root.displayName,
			description: root.description,
			priority: root.priority,
			load: ctx => load(ctx, root),
		});
	});
}

registerRoots<MCPServer>(mcpCapability.id, loadMCPServers);
registerRoots<Skill>(skillCapability.id, loadSkills);
registerRoots<SlashCommand>(slashCommandCapability.id, loadSlashCommands);
registerRoots<Rule>(ruleCapability.id, loadRules);
registerRoots<Prompt>(promptCapability.id, loadPrompts);
registerRoots<ExtensionModule>(extensionModuleCapability.id, loadExtensionModules);
registerRoots<Instruction>(instructionCapability.id, loadInstructions);
registerRoots<Hook>(hookCapability.id, loadHooks);
registerRoots<CustomTool>(toolCapability.id, loadTools);
registerRoots<ContextFile>(contextFileCapability.id, loadContextFiles);
