/**
 * CONTINUUM extension-package sub-discovery provider.
 *
 * When a user configures an extension via `extensions:` (in settings) or
 * `--extension`/`-e` (on the CLI), the docs promise that the package's
 * sibling directories — `skills/`, `hooks/pre|post/`, `tools/`, `commands/`,
 * `rules/`, `prompts/`, and `.mcp.json` — are picked up by continuum's standard
 * discovery surfaces. The native `continuum` provider in `builtin.ts` only walks
 * `.continuum/` and `~/.continuum/agent/`, so without this provider those sub-trees are
 * silently ignored.
 *
 * Provider priority is set below the native `continuum` provider (100) so an
 * extension package never shadows the user's own `.continuum/` configuration on
 * dedup.
 *
 * @see ./continuum-extension-roots.ts
 * @see ../../docs/extension-loading.md
 */
import * as path from "node:path";
import { logger, tryParseJson } from "@swcstudio/continuum-utils";
import { registerProvider } from "../capability";
import { readDirEntries, readFile } from "../capability/fs";
import { type Hook, hookCapability } from "../capability/hook";
import { type MCPServer, mcpCapability } from "../capability/mcp";
import { type Prompt, promptCapability } from "../capability/prompt";
import { type Rule, ruleCapability } from "../capability/rule";
import { type Skill, skillCapability } from "../capability/skill";
import { type SlashCommand, slashCommandCapability } from "../capability/slash-command";
import { type CustomTool, toolCapability } from "../capability/tool";
import type { LoadContext, LoadResult } from "../capability/types";
import { legacyProviderAllowed } from "./agent-plugin-format";
import {
	discoverRuleFromMarkdown,
	createSourceMeta,
	CUSTOM_TOOL_EXTENSIONS,
	customToolFromFile,
	expandEnvVarsDeep,
	loadFilesFromDir,
	mergeLoadResults,
	parseMcpPlatforms,
	parseRequestIdFormat,
	scanSkillsFromDir,
} from "./helpers";
import { listContinuumExtensionRoots, type ContinuumExtensionRoot } from "./continuum-extension-roots";
import { resolvePluginStdioPaths } from "./substitute-plugin-root";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const PROVIDER_ID = "omp-plugins"; // rename:keep
const DISPLAY_NAME = "Continuum Extension Packages";
const DESCRIPTION =
	"Sub-discovery (skills, hooks, tools, commands, rules, prompts, .mcp.json) inside extension packages";
const PRIORITY = 90;

/**
 * Extension roots this legacy provider may process for a given surface. Roots
 * whose root `plugin.json` targets the Agent Plugins standard keep their
 * portable components (skills, MCP) exclusive to the `agent-plugins` provider;
 * fatally invalid Agent Plugins packages are skipped entirely.
 */
async function allowedRoots(ctx: LoadContext, surface: "skills" | "mcp" | "other"): Promise<ContinuumExtensionRoot[]> {
	const roots = await listContinuumExtensionRoots(ctx);
	const flags = await Promise.all(roots.map(root => legacyProviderAllowed(root.path, surface)));
	return roots.filter((_, i) => flags[i]);
}

// =============================================================================
// Skills
// =============================================================================

async function loadSkills(ctx: LoadContext): Promise<LoadResult<Skill>> {
	const roots = await allowedRoots(ctx, "skills");
	const results = await Promise.all(
		roots.map(root =>
			scanSkillsFromDir(ctx, {
				dir: path.join(root.path, "skills"),
				providerId: PROVIDER_ID,
				level: root.level,
				requireDescription: true,
				pluginName: root.name,
			}),
		),
	);
	return mergeLoadResults(results);
}

// =============================================================================
// Slash Commands
// =============================================================================

async function loadSlashCommands(ctx: LoadContext): Promise<LoadResult<SlashCommand>> {
	const roots = await allowedRoots(ctx, "other");
	const results = await Promise.all(
		roots.map(root =>
			loadFilesFromDir<SlashCommand>(ctx, path.join(root.path, "commands"), PROVIDER_ID, root.level, {
				extensions: ["md"],
				transform: (name, content, filePath, source) => ({
					name: name.replace(/\.md$/, ""),
					path: filePath,
					content,
					level: root.level,
					_source: source,
				}),
			}),
		),
	);
	return mergeLoadResults(results);
}

// =============================================================================
// Rules
// =============================================================================

async function loadRules(ctx: LoadContext): Promise<LoadResult<Rule>> {
	const roots = await allowedRoots(ctx, "other");
	const results = await Promise.all(
		roots.map(root =>
			loadFilesFromDir<Rule>(ctx, path.join(root.path, "rules"), PROVIDER_ID, root.level, {
				extensions: ["md", "mdc"],
				transform: (name, content, filePath, source) =>
					discoverRuleFromMarkdown(name, content, filePath, source, { stripNamePattern: /\.(md|mdc)$/ }),
			}),
		),
	);
	return mergeLoadResults(results);
}

// =============================================================================
// Prompts
// =============================================================================

async function loadPrompts(ctx: LoadContext): Promise<LoadResult<Prompt>> {
	const roots = await allowedRoots(ctx, "other");
	const results = await Promise.all(
		roots.map(root =>
			loadFilesFromDir<Prompt>(ctx, path.join(root.path, "prompts"), PROVIDER_ID, root.level, {
				extensions: ["md"],
				transform: (name, content, filePath, source) => ({
					name: name.replace(/\.md$/, ""),
					path: filePath,
					content,
					_source: source,
				}),
			}),
		),
	);
	return mergeLoadResults(results);
}

// =============================================================================
// Hooks
// =============================================================================

const HOOK_TYPES: ReadonlyArray<"pre" | "post"> = ["pre", "post"];

async function loadHooks(ctx: LoadContext): Promise<LoadResult<Hook>> {
	const roots = await allowedRoots(ctx, "other");
	const tasks: Array<{ root: ContinuumExtensionRoot; hookType: "pre" | "post" }> = [];
	each(roots, root => {
		each(HOOK_TYPES, hookType => {
			tasks.push({ root, hookType });
		});
	});
	const results = await Promise.all(
		tasks.map(({ root, hookType }) =>
			loadFilesFromDir<Hook>(ctx, path.join(root.path, "hooks", hookType), PROVIDER_ID, root.level, {
				transform: (name, _content, filePath, source) => {
					const baseName = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name;
					const tool = baseName === "*" ? "*" : baseName;
					return {
						name,
						path: filePath,
						type: hookType,
						tool,
						level: root.level,
						_source: source,
					};
				},
			}),
		),
	);
	return mergeLoadResults(results);
}

// =============================================================================
// Custom Tools
// =============================================================================

async function loadTools(ctx: LoadContext): Promise<LoadResult<CustomTool>> {
	const roots = await allowedRoots(ctx, "other");
	const perRoot = await Promise.all(
		roots.map(async root => {
			const toolsDir = path.join(root.path, "tools");
			const [filesResult, entries] = await Promise.all([
				loadFilesFromDir<CustomTool>(ctx, toolsDir, PROVIDER_ID, root.level, {
					extensions: CUSTOM_TOOL_EXTENSIONS,
					transform: (name, content, filePath, source) =>
						customToolFromFile(name, content, filePath, source, root.level),
				}),
				readDirEntries(toolsDir),
			]);

			// `<tools>/<name>/index.ts` sub-directory tools, mirroring `builtin.ts:loadTools`.
			const indexCandidates = entries
				.filter(e => !e.name.startsWith(".") && e.isDirectory())
				.map(e => path.join(toolsDir, e.name, "index.ts"));
			const indexContents = await Promise.all(indexCandidates.map(p => readFile(p)));
			const indexItems: CustomTool[] = [];
			{
				let cursor = 0;
				const spin = (i: number, budget: number): Break | undefined => {
					if (!(i < indexCandidates.length)) return BREAK;
					if (indexContents[i] === null) {
						if (budget === 0) {
							cursor = i + 1;
							return;
						}
						return spin(i + 1, budget - 1);
					}
					const indexPath = indexCandidates[i];
					const toolName = path.basename(path.dirname(indexPath));
					indexItems.push({
						name: toolName,
						path: indexPath,
						description: `${toolName} custom tool`,
						level: root.level,
						_source: createSourceMeta(PROVIDER_ID, indexPath, root.level),
					});

					if (budget === 0) {
						cursor = i + 1;
						return;
					}
					return spin(i + 1, budget - 1);
				};
				unfold(() => spin(cursor, 64));
			}

			return { filesResult, indexItems };
		}),
	);

	const items: CustomTool[] = [];
	const warnings: string[] = [];
	each(perRoot, ({ filesResult, indexItems }) => {
		items.push(...filesResult.items, ...indexItems);
		if (filesResult.warnings) warnings.push(...filesResult.warnings);
	});
	return { items, warnings };
}

// =============================================================================
// MCP Servers
// =============================================================================

const MCP_FILENAMES = [".mcp.json", "mcp.json"] as const;

interface RawMcpServer {
	enabled?: boolean;
	timeout?: number;
	requestIdFormat?: unknown;
	instructions?: unknown;
	platforms?: unknown;
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	cwd?: string;
	url?: string;
	headers?: Record<string, string>;
	auth?: MCPServer["auth"];
	oauth?: MCPServer["oauth"];
	type?: MCPServer["transport"];
}

async function loadMCPServers(ctx: LoadContext): Promise<LoadResult<MCPServer>> {
	const roots = await allowedRoots(ctx, "mcp");
	const items: MCPServer[] = [];
	const warnings: string[] = [];

	const tasks: Array<{ root: ContinuumExtensionRoot; mcpPath: string }> = [];
	each(roots, root => {
		each(MCP_FILENAMES, filename => {
			tasks.push({ root, mcpPath: path.join(root.path, filename) });
		});
	});
	const contents = await Promise.all(tasks.map(({ mcpPath }) => readFile(mcpPath)));

	{
		let cursor2 = 0;
		const spin2 = (i: number, budget2: number): Break | undefined => {
			if (!(i < tasks.length)) return BREAK;
			const raw = contents[i];
			if (raw === null) {
				if (budget2 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin2(i + 1, budget2 - 1);
			}
			const { root, mcpPath } = tasks[i];

			const parsed = tryParseJson<{ mcpServers?: Record<string, unknown> }>(raw);
			if (!parsed) {
				warnings.push(`[continuum-plugins] Invalid JSON in ${mcpPath}`);
				logger.warn(`[continuum-plugins] Invalid JSON in ${mcpPath}`);
				{
					if (budget2 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin2(i + 1, budget2 - 1);
				}
			}
			const servers = expandEnvVarsDeep(parsed.mcpServers, {
				CLAUDE_PLUGIN_ROOT: root.path,
				CONTINUUM_PLUGIN_ROOT: root.path,
				OMP_PLUGIN_ROOT: root.path, // rename:keep
			});
			if (!servers || typeof servers !== "object" || Array.isArray(servers)) {
				if (budget2 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin2(i + 1, budget2 - 1);
			}

			each(Object.entries(servers), ([serverName, serverCfg]) => {
				if (!serverCfg || typeof serverCfg !== "object" || Array.isArray(serverCfg)) return;
				const cfg = serverCfg as RawMcpServer;
				if (typeof cfg.command !== "string" && typeof cfg.url !== "string") {
					warnings.push(
						`[continuum-plugins] Skipping MCP server "${serverName}" in ${mcpPath}: missing command or url`,
					);
					return;
				}
				// Root relative command/cwd at the plugin's config directory, not the
				// session cwd (MCP stdio spawning resolves relative values there).
				const rooted = resolvePluginStdioPaths({ command: cfg.command, cwd: cfg.cwd }, root.path);
				// Report a dropped value, as the native and standalone loaders do: a
				// typo would otherwise silently revert the id encoding or re-enable
				// the server's instructions.
				const requestIdFormat = parseRequestIdFormat(cfg.requestIdFormat);
				if (requestIdFormat === undefined && cfg.requestIdFormat != null) {
					logger.warn(
						`[continuum-plugins] MCP server "${serverName}" in ${mcpPath}: invalid requestIdFormat ${JSON.stringify(cfg.requestIdFormat)}, ignoring`,
					);
				}
				const instructions = typeof cfg.instructions === "boolean" ? cfg.instructions : undefined;
				if (instructions === undefined && cfg.instructions != null) {
					logger.warn(
						`[continuum-plugins] MCP server "${serverName}" in ${mcpPath}: invalid instructions ${JSON.stringify(cfg.instructions)}, ignoring`,
					);
				}
				const platforms = parseMcpPlatforms(cfg.platforms);
				if (platforms === undefined && cfg.platforms != null) {
					logger.warn(
						`[continuum-plugins] MCP server "${serverName}" in ${mcpPath}: invalid platforms ${JSON.stringify(cfg.platforms)}, ignoring`,
					);
				}
				items.push({
					name: serverName,
					...(cfg.enabled !== undefined && { enabled: cfg.enabled }),
					...(cfg.timeout !== undefined && { timeout: cfg.timeout }),
					...(requestIdFormat !== undefined && { requestIdFormat }),
					...(instructions !== undefined && { instructions }),
					...(platforms !== undefined && { platforms }),
					...(rooted.command !== undefined && { command: rooted.command }),
					...(cfg.args !== undefined && { args: cfg.args }),
					...(cfg.env !== undefined && { env: cfg.env }),
					...(rooted.cwd !== undefined && { cwd: rooted.cwd }),
					...(cfg.url !== undefined && { url: cfg.url }),
					...(cfg.headers !== undefined && { headers: cfg.headers }),
					...(cfg.auth !== undefined && { auth: cfg.auth }),
					...(cfg.oauth !== undefined && { oauth: cfg.oauth }),
					...(cfg.type !== undefined && { transport: cfg.type }),
					_source: createSourceMeta(PROVIDER_ID, mcpPath, root.level),
				});
			});

			if (budget2 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin2(i + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}

	return { items, warnings };
}

// =============================================================================
// Provider Registration
// =============================================================================

registerProvider<Skill>(skillCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadSkills,
});

registerProvider<SlashCommand>(slashCommandCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadSlashCommands,
});

registerProvider<Rule>(ruleCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadRules,
});

registerProvider<Prompt>(promptCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadPrompts,
});

registerProvider<Hook>(hookCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadHooks,
});

registerProvider<CustomTool>(toolCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadTools,
});

registerProvider<MCPServer>(mcpCapability.id, {
	id: PROVIDER_ID,
	displayName: DISPLAY_NAME,
	description: DESCRIPTION,
	priority: PRIORITY,
	load: loadMCPServers,
});
