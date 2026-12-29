// Keeps content written for omp/pi working: legacy extension scopes and basenames, the `omp` manifest key,
// plugin directory and root variable, persisted ids and markers, recordings and browser storage keys.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	{
		path: "packages/browser-relay/extension/messages.ts",
		find: 'export const SHORTCUTS_KEY = "omp.shortcuts";',
		replace: 'export const SHORTCUTS_KEY = "omp.shortcuts"; // rename:keep',
	},
	{
		path: "packages/browser-relay/extension/messages.ts",
		find: 'export const SUGGESTIONS_KEY = "omp.suggestions";',
		replace: 'export const SUGGESTIONS_KEY = "omp.suggestions"; // rename:keep',
	},
	{
		path: "packages/browser-relay/extension/messages.ts",
		find: 'export const SETTINGS_KEY = "omp.settings";',
		replace: 'export const SETTINGS_KEY = "omp.settings"; // rename:keep',
	},
	{
		path: "packages/browser-relay/extension/panel/app.tsx",
		find: 'const RECENT_DIRS_KEY = "omp.recentDirs";',
		replace: 'const RECENT_DIRS_KEY = "omp.recentDirs"; // rename:keep',
	},
	{
		path: "packages/coding-agent/scripts/legacy-pi-virtual-module.ts",
		find: "\t/** Directory of the package under the `@oh-my-pi` scope in an npm install (`agent` ships as `pi-agent-core`). */",
		replace:
			"\t/** Directory of the package under the `@swcstudio` scope in an npm install (`agent` ships as `continuum-agent-core`). */",
	},
	{
		path: "packages/coding-agent/scripts/legacy-pi-virtual-module.ts",
		find: '\t{ dir: "agent", npmDir: "pi-agent-core", identifier: "PiAgentCore", rootShim: null, rootWildcard: null },\n\t{ dir: "ai", npmDir: "pi-ai", identifier: "PiAi", rootShim: "legacy-pi-ai-shim.ts", rootWildcard: null },\n\t{ dir: "catalog", npmDir: "pi-catalog", identifier: "PiCatalog", rootShim: null, rootWildcard: "flat" },',
		replace:
			'\t{ dir: "agent", npmDir: "continuum-agent-core", identifier: "PiAgentCore", rootShim: null, rootWildcard: null },\n\t{ dir: "ai", npmDir: "continuum-ai", identifier: "PiAi", rootShim: "legacy-pi-ai-shim.ts", rootWildcard: null },\n\t{ dir: "catalog", npmDir: "continuum-catalog", identifier: "PiCatalog", rootShim: null, rootWildcard: "flat" },',
	},
	{
		path: "packages/coding-agent/scripts/legacy-pi-virtual-module.ts",
		find: '\t\tnpmDir: "pi-coding-agent",',
		replace: '\t\tnpmDir: "continuum-coding-agent",',
	},
	{
		path: "packages/coding-agent/scripts/legacy-pi-virtual-module.ts",
		find: '\t{ dir: "natives", npmDir: "pi-natives", identifier: "PiNatives", rootShim: null, rootWildcard: null },',
		replace:
			'\t{ dir: "natives", npmDir: "continuum-natives", identifier: "PiNatives", rootShim: null, rootWildcard: null },',
	},
	{
		path: "packages/coding-agent/scripts/legacy-pi-virtual-module.ts",
		find: '\t{ dir: "ui", npmDir: "pi-tui", identifier: "PiUi", rootShim: null, rootWildcard: "nested" },\n\t{ dir: "utils", npmDir: "pi-utils", identifier: "PiUtils", rootShim: null, rootWildcard: "flat" },',
		replace:
			'\t{ dir: "ui", npmDir: "continuum-tui", identifier: "PiUi", rootShim: null, rootWildcard: "nested" },\n\t{ dir: "utils", npmDir: "continuum-utils", identifier: "PiUtils", rootShim: null, rootWildcard: "flat" },',
	},
	{
		path: "packages/coding-agent/scripts/legacy-pi-virtual-module.ts",
		find: '\t{ dir: "omptype", npmDir: "omptype", identifier: "OmpType", rootShim: null, rootWildcard: "flat" },',
		replace:
			'\t{ dir: "schema", npmDir: "continuum-schema", identifier: "ContinuumType", rootShim: null, rootWildcard: "flat" },',
	},
	{
		path: "packages/coding-agent/scripts/legacy-pi-virtual-module.ts",
		find: "\tconst specifier = `@oh-my-pi/${pkg.npmDir}`;",
		replace: "\tconst specifier = `@swcstudio/${pkg.npmDir}`;",
	},
	{
		path: "packages/coding-agent/src/commands/clip.ts",
		find: '\t\t"continuum clip /tmp/omp-recordings/2026-09-22T10-00-00-1a2b3c4d.ompcast",',
		replace: '\t\t"continuum clip /tmp/continuum-recordings/2026-09-22T10-00-00-1a2b3c4d.ompcast", // rename:keep',
	},
	{
		path: "packages/coding-agent/src/commands/play.ts",
		find: '\t\t"continuum play /tmp/omp-recordings/2026-09-22T10-00-00-1a2b3c4d.ompcast -s 2 -i 1",',
		replace:
			'\t\t"continuum play /tmp/continuum-recordings/2026-09-22T10-00-00-1a2b3c4d.ompcast -s 2 -i 1", // rename:keep',
	},
	{
		path: "packages/coding-agent/src/discovery/agent-plugin-format.ts",
		find: '\tif ((await readFile(path.join(rootPath, ".omp-plugin", "plugin.json"))) !== null) return false;',
		replace:
			'\tif ((await readFile(path.join(rootPath, ".continuum-plugin", "plugin.json"))) !== null) return false;\n\tif ((await readFile(path.join(rootPath, ".omp-plugin", "plugin.json"))) !== null) return false; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/discovery/claude-plugins.ts",
		find: '\t\t\tpath.join(root.path, ".omp-plugin", "marketplace.json"),',
		replace:
			'\t\t\tpath.join(root.path, ".continuum-plugin", "marketplace.json"),\n\t\t\tpath.join(root.path, ".omp-plugin", "marketplace.json"), // rename:keep',
	},
	{
		path: "packages/coding-agent/src/discovery/claude-plugins.ts",
		find: '\t\t\t[".omp-plugin", ".claude-plugin"],',
		replace: '\t\t\t[".continuum-plugin", ".omp-plugin", ".claude-plugin"], // rename:keep',
	},
	{
		path: "packages/coding-agent/src/discovery/claude-plugins.ts",
		find: "\t\t\tOMP_PLUGIN_ROOT: rootPath,",
		replace: "\t\t\tCONTINUUM_PLUGIN_ROOT: rootPath,\n\t\t\tOMP_PLUGIN_ROOT: rootPath, // rename:keep",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\tconst pkg = tryParseJson<{ omp?: ExtensionModuleManifest; pi?: ExtensionModuleManifest }>(content);\n\tconst manifest = pkg?.omp ?? pkg?.pi;",
		replace:
			"\tconst pkg = tryParseJson<{ continuum?: ExtensionModuleManifest; omp?: ExtensionModuleManifest; pi?: ExtensionModuleManifest }>(content); // rename:keep\n\tconst manifest = pkg?.continuum ?? pkg?.omp ?? pkg?.pi; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/discovery/omp-plugins.ts",
		find: 'const PROVIDER_ID = "omp-plugins";',
		replace: 'const PROVIDER_ID = "omp-plugins"; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/discovery/omp-plugins.ts",
		find: "\t\t\t\tOMP_PLUGIN_ROOT: root.path,",
		replace: "\t\t\t\tCONTINUUM_PLUGIN_ROOT: root.path,\n\t\t\t\tOMP_PLUGIN_ROOT: root.path, // rename:keep",
	},
	{
		path: "packages/coding-agent/src/discovery/substitute-plugin-root.ts",
		find: 'const OMP_VAR = "$" + "{OMP_PLUGIN_ROOT}";',
		replace:
			'const CONTINUUM_VAR = "$" + "{CONTINUUM_PLUGIN_ROOT}";\nconst OMP_VAR = "$" + "{OMP_PLUGIN_ROOT}"; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/discovery/substitute-plugin-root.ts",
		find: "\t\treturn value.replaceAll(CLAUDE_VAR, rootPath).replaceAll(OMP_VAR, rootPath) as T;",
		replace:
			"\t\treturn value.replaceAll(CLAUDE_VAR, rootPath).replaceAll(CONTINUUM_VAR, rootPath).replaceAll(OMP_VAR, rootPath) as T; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/custom-tools/loader.ts",
		find: '\t\t...(ambient ? {} : { providers: ["omp-plugins"] }),',
		replace: '\t\t...(ambient ? {} : { providers: ["omp-plugins"] }), // rename:keep',
	},
	{
		path: "packages/coding-agent/src/extensibility/extensions/directory-resolution.ts",
		find: "\tconst manifest = isRecord(pkg) ? (pkg.omp ?? pkg.pi) : undefined;",
		replace: "\tconst manifest = isRecord(pkg) ? (pkg.continuum ?? pkg.omp ?? pkg.pi) : undefined; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: 'const CANONICAL_PI_SCOPE = "@oh-my-pi";',
		replace: 'const CANONICAL_PI_SCOPE = "@swcstudio";',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: 'const PI_SCOPE_ALIASES = ["oh-my-pi", "mariozechner", "earendil-works"] as const;',
		replace:
			'const PI_SCOPE_ALIASES = ["swcstudio", "oh-my-pi", "mariozechner", "earendil-works"] as const; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: 'const PI_PACKAGE_NAMES = [\n\t"pi-agent-core",\n\t"pi-ai",\n\t"pi-catalog",\n\t"pi-coding-agent",\n\t"pi-natives",\n\t"pi-tui",\n\t"pi-utils",\n\t"omptype",\n] as const;',
		replace:
			'const PI_PACKAGE_NAMES = [\n\t"continuum-agent-core",\n\t"continuum-ai",\n\t"continuum-catalog",\n\t"continuum-coding-agent",\n\t"continuum-natives",\n\t"continuum-tui",\n\t"continuum-utils",\n\t"continuum-schema",\n\t"continuum-kernel",\n\t"continuum-stats",\n\t// Names extensions written for omp/pi still import. rename:keep\n\t"pi-agent-core", // rename:keep\n\t"pi-ai", // rename:keep\n\t"pi-catalog", // rename:keep\n\t"pi-coding-agent", // rename:keep\n\t"pi-natives", // rename:keep\n\t"pi-tui", // rename:keep\n\t"pi-utils", // rename:keep\n\t"omptype", // rename:keep\n\t"pi-continuum", // rename:keep\n\t"omp-stats", // rename:keep\n] as const;\n\n/** Old package basenames mapped to the host package that now provides them. */\nconst LEGACY_PI_BASENAMES: Readonly<Record<string, string>> = {\n\t"pi-agent-core": "continuum-agent-core", // rename:keep\n\t"pi-ai": "continuum-ai", // rename:keep\n\t"pi-catalog": "continuum-catalog", // rename:keep\n\t"pi-coding-agent": "continuum-coding-agent", // rename:keep\n\t"pi-natives": "continuum-natives", // rename:keep\n\t"pi-tui": "continuum-tui", // rename:keep\n\t"pi-utils": "continuum-utils", // rename:keep\n\tomptype: "continuum-schema", // rename:keep\n\t"pi-continuum": "continuum-kernel", // rename:keep\n\t"omp-stats": "continuum-stats", // rename:keep\n};',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: '\t`^@(?:${PI_SCOPE_ALIASES.filter(scope => scope !== "oh-my-pi").join("|")})/pi-tui(?:/.*)?$`,',
		replace:
			'\t`^@(?:${PI_SCOPE_ALIASES.filter(scope => scope !== "swcstudio" && scope !== "oh-my-pi").join("|")})/pi-tui(?:/.*)?$`, // rename:keep',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: "const HOST_PI_TUI_SUBPATH_PREFIX = `${CANONICAL_PI_SCOPE}/pi-tui/`;",
		replace: "const HOST_PI_TUI_SUBPATH_PREFIX = `${CANONICAL_PI_SCOPE}/continuum-tui/`;",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: '\t["pi-ai/utils/oauth", "pi-ai/oauth"],\n\t["pi-ai/utils/oauth/", "pi-ai/oauth/"],\n\t["pi-ai/compat", "pi-ai"],',
		replace:
			'\t["continuum-ai/utils/oauth", "continuum-ai/oauth"],\n\t["continuum-ai/utils/oauth/", "continuum-ai/oauth/"],\n\t["continuum-ai/compat", "continuum-ai"],',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: '\t["pi-tui/thinking", "pi-coding-agent/thinking/levels"],\n\t["pi-tui/fuzzy", "pi-coding-agent/utils/fuzzy"],\n\t["pi-tui/lang-from-path", "pi-coding-agent/utils/lang-from-path"],\n\t["pi-tui/ttyid", "pi-coding-agent/utils/ttyid"],\n\t["pi-tui/vim", "pi-coding-agent/ui/composer/vim"],\n\t["pi-tui/loop-sampler", "pi-tui/diag/loop-sampler"],\n\t["pi-tui/loop-watchdog", "pi-tui/diag/loop-watchdog"],',
		replace:
			'\t["continuum-tui/thinking", "continuum-coding-agent/thinking/levels"],\n\t["continuum-tui/fuzzy", "continuum-coding-agent/utils/fuzzy"],\n\t["continuum-tui/lang-from-path", "continuum-coding-agent/utils/lang-from-path"],\n\t["continuum-tui/ttyid", "continuum-coding-agent/utils/ttyid"],\n\t["continuum-tui/vim", "continuum-coding-agent/ui/composer/vim"],\n\t["continuum-tui/loop-sampler", "continuum-tui/diag/loop-sampler"],\n\t["continuum-tui/loop-watchdog", "continuum-tui/diag/loop-watchdog"],',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: "\t? bundledModuleVirtualSpecifier(`${CANONICAL_PI_SCOPE}/pi-ai`)",
		replace: "\t? bundledModuleVirtualSpecifier(`${CANONICAL_PI_SCOPE}/continuum-ai`)",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: "\t? bundledModuleVirtualSpecifier(`${CANONICAL_PI_SCOPE}/pi-coding-agent`)",
		replace: "\t? bundledModuleVirtualSpecifier(`${CANONICAL_PI_SCOPE}/continuum-coding-agent`)",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: "\t\t[`${CANONICAL_PI_SCOPE}/pi-ai`]: LEGACY_PI_AI_SHIM_PATH,\n\t\t[`${CANONICAL_PI_SCOPE}/pi-coding-agent`]: LEGACY_PI_CODING_AGENT_SHIM_PATH,",
		replace:
			"\t\t[`${CANONICAL_PI_SCOPE}/continuum-ai`]: LEGACY_PI_AI_SHIM_PATH,\n\t\t[`${CANONICAL_PI_SCOPE}/continuum-coding-agent`]: LEGACY_PI_CODING_AGENT_SHIM_PATH,",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/legacy-pi-compat.ts",
		find: "\tconst rest = specifier.slice(slashIdx + 1);",
		replace:
			"\tconst rest = specifier.slice(slashIdx + 1).replace(/^[^/]+/, name => LEGACY_PI_BASENAMES[name] ?? name);",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/loader.ts",
		find: " * `home` controls which `<plugins>/omp-plugins.lock.json` is read — pass it",
		replace: " * `home` controls which `<plugins>/omp-plugins.lock.json` is read — pass it // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/loader.ts",
		find: " * `<root>/package.json#dependencies`, and `<root>/omp-plugins.lock.json#plugins`.",
		replace: " * `<root>/package.json#dependencies`, and `<root>/omp-plugins.lock.json#plugins`. // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/loader.ts",
		find: '\tconst lockPath = path.join(root, "omp-plugins.lock.json");',
		replace: '\tconst lockPath = path.join(root, "omp-plugins.lock.json"); // rename:keep',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/loader.ts",
		find: "\t\tlet pluginPkg: { version: string; omp?: PluginManifest; pi?: PluginManifest };",
		replace:
			"\t\tlet pluginPkg: { version: string; continuum?: PluginManifest; omp?: PluginManifest; pi?: PluginManifest }; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/loader.ts",
		find: "\t\t\tmanifest = pluginPkg.omp || pluginPkg.pi;",
		replace: "\t\t\tmanifest = pluginPkg.continuum || pluginPkg.omp || pluginPkg.pi; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/loader.ts",
		find: " * `package.json#dependencies` and `omp-plugins.lock.json#plugins`. Project",
		replace: " * `package.json#dependencies` and `omp-plugins.lock.json#plugins`. Project // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\tomp?: PluginManifest;",
		replace: "\tcontinuum?: PluginManifest;\n\tomp?: PluginManifest; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\t\tconst manifest: PluginManifest = pluginPkg.omp || pluginPkg.pi || { version: pluginPkg.version };",
		replace:
			"\t\tconst manifest: PluginManifest = pluginPkg.continuum || pluginPkg.omp || pluginPkg.pi || { version: pluginPkg.version }; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\t\t\tlet pkg: { name: string; version: string; omp?: PluginManifest; pi?: PluginManifest };",
		replace:
			"\t\t\tlet pkg: { name: string; version: string; continuum?: PluginManifest; omp?: PluginManifest; pi?: PluginManifest }; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\t\t\tconst manifest: PluginManifest = pkg.omp || pkg.pi || { version: pkg.version };",
		replace:
			"\t\t\tconst manifest: PluginManifest = pkg.continuum || pkg.omp || pkg.pi || { version: pkg.version }; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\t * dependencies plus `omp-plugins.lock.json`, and resolves the package from",
		replace: "\t * dependencies plus `omp-plugins.lock.json`, and resolves the package from // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: '\t\t\tthis.#readRuntimeConfigAt(path.join(projectRoot, "omp-plugins.lock.json")),',
		replace: '\t\t\tthis.#readRuntimeConfigAt(path.join(projectRoot, "omp-plugins.lock.json")), // rename:keep',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\t\tlet pkg: { name?: string; version: string; omp?: PluginManifest; pi?: PluginManifest };",
		replace:
			"\t\tlet pkg: { name?: string; version: string; continuum?: PluginManifest; omp?: PluginManifest; pi?: PluginManifest }; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\n\t\tconst manifest: PluginManifest = pkg.omp || pkg.pi || { version: pkg.version };",
		replace:
			"\n\t\tconst manifest: PluginManifest = pkg.continuum || pkg.omp || pkg.pi || { version: pkg.version }; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\t\t\tlet pluginPkg: { version: string; description?: string; omp?: PluginManifest; pi?: PluginManifest };",
		replace:
			"\t\t\tlet pluginPkg: { version: string; description?: string; continuum?: PluginManifest; omp?: PluginManifest; pi?: PluginManifest }; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/manager.ts",
		find: "\t\t\tconst hasManifest = !!(pluginPkg.omp || pluginPkg.pi);\n\t\t\tconst manifest: PluginManifest | undefined = pluginPkg.omp || pluginPkg.pi;",
		replace:
			"\t\t\tconst hasManifest = !!(pluginPkg.continuum || pluginPkg.omp || pluginPkg.pi); // rename:keep\n\t\t\tconst manifest: PluginManifest | undefined = pluginPkg.continuum || pluginPkg.omp || pluginPkg.pi; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/marketplace/fetcher.ts",
		find: 'const CATALOG_RELATIVE_PATHS: readonly string[] = [".omp-plugin/marketplace.json", ".claude-plugin/marketplace.json"];',
		replace:
			'const CATALOG_RELATIVE_PATHS: readonly string[] = [\n\t".continuum-plugin/marketplace.json",\n\t".omp-plugin/marketplace.json", // rename:keep\n\t".claude-plugin/marketplace.json",\n];',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/marketplace/manager.ts",
		find: '\t\treturn path.join(this.#runtimeRoot(scope), "omp-plugins.lock.json");',
		replace: '\t\treturn path.join(this.#runtimeRoot(scope), "omp-plugins.lock.json"); // rename:keep',
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/types.ts",
		find: "// Runtime Config Types (stored in omp-plugins.lock.json)",
		replace: "// Runtime Config Types (stored in omp-plugins.lock.json) // rename:keep",
	},
	{
		path: "packages/coding-agent/src/extensibility/plugins/types.ts",
		find: " * Runtime configuration persisted to omp-plugins.lock.json.",
		replace: " * Runtime configuration persisted to omp-plugins.lock.json. // rename:keep",
	},
	{
		path: "packages/coding-agent/src/modes/components/extensions/state-manager.ts",
		find: 'const PACKAGE_MODULE_PROVIDER = "omp-plugins";',
		replace: 'const PACKAGE_MODULE_PROVIDER = "omp-plugins"; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/session/transcript/messages.ts",
		find: 'export const SILENT_ABORT_MARKER = "__omp.silent_abort__";',
		replace: 'export const SILENT_ABORT_MARKER = "__omp.silent_abort__"; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/stream/clip-upload.ts",
		find: "\t/** `.ompcast` file contents. */",
		replace: "\t/** `.ompcast` file contents. */ // rename:keep",
	},
	{
		path: "packages/coding-agent/src/stream/player.ts",
		find: " * Terminal playback for `.ompcast` session recordings (`omp play`).",
		replace: " * Terminal playback for `.ompcast` session recordings (`continuum play`). // rename:keep",
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: " * File format (`.ompcast`, JSON Lines, asciicast-like):",
		replace: " * File format (`.ompcast`, JSON Lines, asciicast-like): // rename:keep",
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: ' * {"ompcast":1,"cols":120,"rows":40,"title":"pi","createdAt":"2026-09-22T10:00:00.000Z"}',
		replace:
			' * {"ompcast":1,"cols":120,"rows":40,"title":"pi","createdAt":"2026-09-22T10:00:00.000Z"} // rename:keep',
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: 'export const RECORDING_EXTENSION = ".ompcast";',
		replace: 'export const RECORDING_EXTENSION = ".ompcast"; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: "\tompcast: number;",
		replace: "\tompcast: number; // rename:keep",
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: "/** Fresh, sortable recording path for one session: `<recordingsDir>/<utc-stamp>-<session>.ompcast`. */",
		replace:
			"/** Fresh, sortable recording path for one session: `<recordingsDir>/<utc-stamp>-<session>.ompcast`. */ // rename:keep",
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: '\tif (!isRecordingHeader(header)) throw new Error("not a Continuum recording (missing ompcast header)");\n\tif (header.ompcast !== RECORDING_VERSION) throw new Error(`unsupported recording version ${header.ompcast}`);',
		replace:
			'\tif (!isRecordingHeader(header)) throw new Error("not a Continuum recording (missing ompcast header)"); // rename:keep\n\tif (header.ompcast !== RECORDING_VERSION) throw new Error(`unsupported recording version ${header.ompcast}`); // rename:keep',
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: '\t\ttypeof header.ompcast === "number" &&',
		replace: '\t\ttypeof header.ompcast === "number" && // rename:keep',
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: "/** Records one interactive session's painted screen to an `.ompcast` file. */",
		replace: "/** Records one interactive session's painted screen to an `.ompcast` file. */ // rename:keep",
	},
	{
		path: "packages/coding-agent/src/stream/recording.ts",
		find: "\t\t\tompcast: RECORDING_VERSION,",
		replace: "\t\t\tompcast: RECORDING_VERSION, // rename:keep",
	},
	{
		path: "packages/coding-agent/src/task/discovery.ts",
		find: '\t\t(isProviderEnabled("omp-plugins") ? PluginAgentSources.OmpPackages : PluginAgentSources.None) |',
		replace:
			'\t\t(isProviderEnabled("omp-plugins") ? PluginAgentSources.ContinuumPackages : PluginAgentSources.None) | // rename:keep',
	},
	{
		path: "packages/coding-agent/src/task/structured-subagent.ts",
		find: '\tconst policy = [isProviderEnabled("omp-plugins"), isProviderEnabled("claude-plugins")].join(",");',
		replace:
			'\tconst policy = [isProviderEnabled("omp-plugins"), isProviderEnabled("claude-plugins")].join(","); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/cli/auth-services-broken-extensions.test.ts",
		find: 'test.each(["package.json", "omp-plugins.lock.json"])(',
		replace: 'test.each(["package.json", "omp-plugins.lock.json"])( // rename:keep',
	},
	{
		path: "packages/coding-agent/test/discovery/disabled-extensions.test.ts",
		find: '\t\tdisableProvider("omp-plugins");',
		replace: '\t\tdisableProvider("omp-plugins"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/discovery/disabled-extensions.test.ts",
		find: '\t\t\t\t["extension-module:hello", hello, "omp-plugins", "project", "active"],',
		replace: '\t\t\t\t["extension-module:hello", hello, "omp-plugins", "project", "active"], // rename:keep',
	},
	{
		path: "packages/coding-agent/test/discovery/disabled-extensions.test.ts",
		find: '\t\t\tenableProvider("omp-plugins");',
		replace: '\t\t\tenableProvider("omp-plugins"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: 'import { TempDir } from "@oh-my-pi/pi-utils";',
		replace: 'import { TempDir } from "@swcstudio/continuum-utils";',
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: '\t"pi-agent-core",\n\t"pi-ai",\n\t"pi-catalog",\n\t"pi-coding-agent",\n\t"pi-natives",\n\t"pi-tui",\n\t"pi-utils",\n\t"omptype",',
		replace:
			'\t"continuum-agent-core",\n\t"continuum-ai",\n\t"continuum-catalog",\n\t"continuum-coding-agent",\n\t"continuum-natives",\n\t"continuum-tui",\n\t"continuum-utils",\n\t"continuum-schema",',
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: '\tconst packageDir = temp.join("node_modules/@oh-my-pi/pi-coding-agent");\n\tconst scopeDir = nested ? path.join(packageDir, "node_modules/@oh-my-pi") : temp.join("node_modules/@oh-my-pi");',
		replace:
			'\tconst packageDir = temp.join("node_modules/@swcstudio/continuum-coding-agent");\n\tconst scopeDir = nested ? path.join(packageDir, "node_modules/@swcstudio") : temp.join("node_modules/@swcstudio");',
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: "\t\t\t\tname: `@oh-my-pi/${npmDir}`,",
		replace: "\t\t\t\tname: `@swcstudio/${npmDir}`,",
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: '\t\t\tJSON.stringify({ name: "@oh-my-pi/pi-coding-agent", version: "0.0.0", exports: { ".": "./src/index.ts" } }),',
		replace:
			'\t\t\tJSON.stringify({ name: "@swcstudio/continuum-coding-agent", version: "0.0.0", exports: { ".": "./src/index.ts" } }),',
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: '\t\t\t\t"@oh-my-pi/pi-agent-core",\n\t\t\t\t"@oh-my-pi/pi-agent-core/oauth",\n\t\t\t\t"@oh-my-pi/pi-agent-core/sub/helper",',
		replace:
			'\t\t\t\t"@swcstudio/continuum-agent-core",\n\t\t\t\t"@swcstudio/continuum-agent-core/oauth",\n\t\t\t\t"@swcstudio/continuum-agent-core/sub/helper",',
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: '\t\texpect(entries.find(entry => entry.key === "@oh-my-pi/pi-ai")?.importSpecifier).toBe(',
		replace: '\t\texpect(entries.find(entry => entry.key === "@swcstudio/continuum-ai")?.importSpecifier).toBe(',
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: "\t\t\t\t'export const loadAgent = BUNDLED_PI_MODULE_LOADERS[\"@oh-my-pi/pi-agent-core\"];',\n\t\t\t\t'export const loadOauth = BUNDLED_PI_MODULE_LOADERS[\"@oh-my-pi/pi-agent-core/oauth\"];',",
		replace:
			"\t\t\t\t'export const loadAgent = BUNDLED_PI_MODULE_LOADERS[\"@swcstudio/continuum-agent-core\"];',\n\t\t\t\t'export const loadOauth = BUNDLED_PI_MODULE_LOADERS[\"@swcstudio/continuum-agent-core/oauth\"];',",
	},
	{
		path: "packages/coding-agent/test/extensibility/legacy-pi-package-layout.test.ts",
		find: '\t\texpect(await result.outputs[0]?.text()).toContain(`${nested ? "nested" : "hoisted"}:pi-agent-core`);',
		replace:
			'\t\texpect(await result.outputs[0]?.text()).toContain(`${nested ? "nested" : "hoisted"}:continuum-agent-core`);',
	},
	{
		path: "packages/coding-agent/test/helpers/Ucodingagen30.ts",
		find: '\tawait Bun.write(path.join(root, "omp-plugins.lock.json"), JSON.stringify({ plugins, settings: {} }));',
		replace:
			'\tawait Bun.write(path.join(root, "omp-plugins.lock.json"), JSON.stringify({ plugins, settings: {} })); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/helpers/tcodingagen39-plugin-install.ts",
		find: '\t\tenv.lockfile = path.join(env.root, "omp-plugins.lock.json");',
		replace: '\t\tenv.lockfile = path.join(env.root, "omp-plugins.lock.json"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\tspyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(root, "omp-plugins.lock.json"));',
		replace:
			'\tspyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(root, "omp-plugins.lock.json")); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\tconst lock = (dir = root) => Bun.file(path.join(dir, "omp-plugins.lock.json")).json();',
		replace:
			'\tconst lock = (dir = root) => Bun.file(path.join(dir, "omp-plugins.lock.json")).json(); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\t\t\tput(path.join(runtimeDir, "omp-plugins.lock.json"), {',
		replace: '\t\t\tput(path.join(runtimeDir, "omp-plugins.lock.json"), { // rename:keep',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), current => {',
		replace: '\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), current => { // rename:keep',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\t\texpect(fs.existsSync(path.join(userPlugins, "omp-plugins.lock.json"))).toBe(false);',
		replace: '\t\texpect(fs.existsSync(path.join(userPlugins, "omp-plugins.lock.json"))).toBe(false); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\t\tawait installHelloIn("user");\n\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), config => {\n\t\t\tsetField(config.plugins as Json, "ghost", { version: "3.0.0", enabledFeatures: null, enabled: true });',
		replace:
			'\t\tawait installHelloIn("user");\n\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), config => { // rename:keep\n\t\t\tsetField(config.plugins as Json, "ghost", { version: "3.0.0", enabledFeatures: null, enabled: true });',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\t\tawait installHelloIn("user");\n\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), config => {\n\t\t\tsetField(config.plugins as Json, "ghost", { version: "1.0.0", enabledFeatures: null, enabled: true });',
		replace:
			'\t\tawait installHelloIn("user");\n\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), config => { // rename:keep\n\t\t\tsetField(config.plugins as Json, "ghost", { version: "1.0.0", enabledFeatures: null, enabled: true });',
	},
	{
		path: "packages/coding-agent/test/marketplace/manager.test.ts",
		find: '\t\tawait installHelloIn("user");\n\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), config => {\n\t\t\tconfig.settings = { "@vendor/hello": { color: "blue" } };',
		replace:
			'\t\tawait installHelloIn("user");\n\t\tawait editJson(path.join(root, "omp-plugins.lock.json"), config => { // rename:keep\n\t\t\tconfig.settings = { "@vendor/hello": { color: "blue" } };',
	},
	{
		path: "packages/coding-agent/test/pi-scope-aliases.test.ts",
		find: '\t\t["@oh-my-pi", "pi-utils", "logger"],\n\t\t["@oh-my-pi", "pi-coding-agent", "isToolCallEventType"],',
		replace:
			'\t\t["@oh-my-pi", "pi-utils", "logger"], // rename:keep\n\t\t["@oh-my-pi", "pi-coding-agent", "isToolCallEventType"], // rename:keep',
	},
	{
		path: "packages/coding-agent/test/pi-scope-aliases.test.ts",
		find: "\t\tconst canonical = Bun.resolveSync(`@oh-my-pi/${module}`, import.meta.dir);",
		replace:
			'\t\tconst canonical = Bun.resolveSync(`@swcstudio/${module.replace(/^pi-/, "continuum-")}`, import.meta.dir);',
	},
	{
		path: "packages/coding-agent/test/plugin-config.test.ts",
		find: '\t\tlockfile = path.join(userDir, "omp-plugins.lock.json");',
		replace: '\t\tlockfile = path.join(userDir, "omp-plugins.lock.json"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-config.test.ts",
		find: '\t\t\tpath.join(dir, "omp-plugins.lock.json"),',
		replace: '\t\t\tpath.join(dir, "omp-plugins.lock.json"), // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-doctor-version-drift.test.ts",
		find: "// Regression for #11090: `omp-plugins.lock.json` can diverge from the package",
		replace: "// Regression for #11090: `omp-plugins.lock.json` can diverge from the package // rename:keep",
	},
	{
		path: "packages/coding-agent/test/plugin-doctor-version-drift.test.ts",
		find: '\t\tvi.spyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(pluginsDir, "omp-plugins.lock.json"));',
		replace:
			'\t\tvi.spyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(pluginsDir, "omp-plugins.lock.json")); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-doctor-version-drift.test.ts",
		find: '\t\t\tpath.join(pluginsDir, "omp-plugins.lock.json"),',
		replace: '\t\t\tpath.join(pluginsDir, "omp-plugins.lock.json"), // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-dry-run.test.ts",
		find: '\t\tspyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(pluginsDir, "omp-plugins.lock.json"));',
		replace:
			'\t\tspyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(pluginsDir, "omp-plugins.lock.json")); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-loader.test.ts",
		find: '\tawait writeJson(path.join(pluginsDir, "omp-plugins.lock.json"), {',
		replace: '\tawait writeJson(path.join(pluginsDir, "omp-plugins.lock.json"), { // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-loader.test.ts",
		find: '\t\tspyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(pluginsDir, "omp-plugins.lock.json"));',
		replace:
			'\t\tspyOn(piUtils, "getPluginsLockfile").mockReturnValue(path.join(pluginsDir, "omp-plugins.lock.json")); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-lockfile-permissions.test.ts",
		find: '\tlockfile = dir.join("omp-plugins.lock.json");',
		replace: '\tlockfile = dir.join("omp-plugins.lock.json"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/plugin-upgrade-multiple.test.ts",
		find: '\tvi.spyOn(piUtils, "getPluginsLockfile").mockReturnValue(dir.join("plugins", "omp-plugins.lock.json"));',
		replace:
			'\tvi.spyOn(piUtils, "getPluginsLockfile").mockReturnValue(dir.join("plugins", "omp-plugins.lock.json")); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/slash-commands/plugins.test.ts",
		find: '\t\tlockPath = path.join(pluginsDir, "omp-plugins.lock.json");',
		replace: '\t\tlockPath = path.join(pluginsDir, "omp-plugins.lock.json"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/stream/player.test.ts",
		find: "postmortem.installProcessHandlers();\nconst recording = {\n\theader: {\n\t\tompcast: 1,\n\t\tcols: 80,\n\t\trows: 24,",
		replace:
			"postmortem.installProcessHandlers();\nconst recording = {\n\theader: {\n\t\tompcast: 1, // rename:keep\n\t\tcols: 80,\n\t\trows: 24,",
	},
	{
		path: "packages/coding-agent/test/stream/player.test.ts",
		find: 'const beforeListeners = process.stdout.rawListeners("resize").length;\nconst recording = {\n\theader: {\n\t\tompcast: 1,\n\t\tcols: 80,\n\t\trows: 24,',
		replace:
			'const beforeListeners = process.stdout.rawListeners("resize").length;\nconst recording = {\n\theader: {\n\t\tompcast: 1, // rename:keep\n\t\tcols: 80,\n\t\trows: 24,',
	},
	{
		path: "packages/coding-agent/test/stream/player.test.ts",
		find: 'Object.defineProperty(process, "stdout", { configurable: true, value: target });\nconst recording = {\n\theader: {\n\t\tompcast: 1,\n\t\tcols: 80,\n\t\trows: 24,',
		replace:
			'Object.defineProperty(process, "stdout", { configurable: true, value: target });\nconst recording = {\n\theader: {\n\t\tompcast: 1, // rename:keep\n\t\tcols: 80,\n\t\trows: 24,',
	},
	{
		path: "packages/coding-agent/test/task/create-memo.test.ts",
		find: '\t\t\tcfgDisabledProviders.override(session.settings, ["omp-plugins"]);',
		replace: '\t\t\tcfgDisabledProviders.override(session.settings, ["omp-plugins"]); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/task/discovery.test.ts",
		find: '\t\tenableProvider("omp-plugins");',
		replace: '\t\tenableProvider("omp-plugins"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/task/discovery.test.ts",
		find: '\t\tif (!enabled) disableProvider("omp-plugins");',
		replace: '\t\tif (!enabled) disableProvider("omp-plugins"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/task/structured-subagent.test.ts",
		find: '\t\tenableProvider("omp-plugins");',
		replace: '\t\tenableProvider("omp-plugins"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/task/structured-subagent.test.ts",
		find: '\t\t\tconst pluginsEnabled = isProviderEnabled("omp-plugins");',
		replace: '\t\t\tconst pluginsEnabled = isProviderEnabled("omp-plugins"); // rename:keep',
	},
	{
		path: "packages/coding-agent/test/task/structured-subagent.test.ts",
		find: '\t\t\tdisableProvider("omp-plugins");',
		replace: '\t\t\tdisableProvider("omp-plugins"); // rename:keep',
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "/** Plugin lock file (~/.omp/plugins/omp-plugins.lock.json). */",
		replace: "/** Plugin lock file (~/.continuum/plugins/omp-plugins.lock.json). */ // rename:keep",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: '\treturn path.join(getPluginsDir(home), "omp-plugins.lock.json");',
		replace: '\treturn path.join(getPluginsDir(home), "omp-plugins.lock.json"); // rename:keep',
	},
	{
		path: "packages/wire/src/stream.ts",
		find: " * `POST /api/clips` answer. The body is an `.ompcast` recording (optionally",
		replace: " * `POST /api/clips` answer. The body is an `.ompcast` recording (optionally // rename:keep",
	},
];

export const newFiles: { path: string; content: string }[] = [
	{
		path: "packages/coding-agent/test/extensibility/legacy-extension-compat.test.ts",
		content:
			'// Extensions written for omp/pi must keep loading: the old manifest key and the old import scope.\nimport { expect, it } from "bun:test";\nimport * as path from "node:path";\nimport { resolveExtensionDirectory } from "@swcstudio/continuum-coding-agent/extensibility/extensions/directory-resolution";\nimport { loadExtensions } from "@swcstudio/continuum-coding-agent/extensibility/extensions/loader";\nimport { TempDir } from "@swcstudio/continuum-utils";\n\nit("loads an extension declared under the omp manifest key that imports the old package names", async () => { // rename:keep\n\tusing dir = TempDir.createSync("legacy-extension-compat-");\n\tconst root = dir.join("legacy-extension");\n\tawait Bun.write(\n\t\tpath.join(root, "package.json"),\n\t\tJSON.stringify({ name: "legacy-extension", omp: { extensions: ["./src/main.ts"] } }), // rename:keep\n\t);\n\tawait Bun.write(\n\t\tpath.join(root, "src", "main.ts"),\n\t\t[\n\t\t\t\'import { AuthStorage } from "@oh-my-pi/pi-coding-agent";\', // rename:keep\n\t\t\t"export default function () {",\n\t\t\t\'\\tif (typeof AuthStorage.create !== "function") throw new Error("legacy import did not resolve");\',\n\t\t\t"}",\n\t\t].join("\\n"),\n\t);\n\n\tconst { files } = resolveExtensionDirectory(root, { indexNames: ["index.ts"], isScanFile: name => name.endsWith(".ts") });\n\tconst result = await loadExtensions(files, dir.path());\n\n\texpect(result.errors).toEqual([]);\n\texpect(result.extensions).toHaveLength(1);\n});\n',
	},
];
