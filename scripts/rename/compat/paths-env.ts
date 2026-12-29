// Config-root, project-dir and environment-variable compatibility with releases that used the earlier names.
// Generated anchors are exact BASE text; `rename:keep` lines hold the legacy names that must survive.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	{
		path: "packages/utils/src/dirs.ts",
		find: 'import * as fs from "node:fs";\nimport * as os from "node:os";',
		replace:
			'// Side effect, ahead of every import that reads the environment: imports legacy OMP_/PI_ variables. rename:keep\nimport "./legacy-env";\nimport * as fs from "node:fs";\nimport * as os from "node:os";',
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: '/** On-disk identity (XDG directory, log file names). Kept from omp so existing installs keep their data. */\nexport const STORAGE_NAME: string = "omp";',
		replace:
			'/** On-disk identity (XDG directory, log file names). */\nexport const STORAGE_NAME: string = "continuum";\n/** {@link STORAGE_NAME} of earlier releases: its XDG directory stays in use while no current one exists. */\nexport const LEGACY_STORAGE_NAME: string = "omp"; // rename:keep',
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: '/** Config directory name (e.g. ".omp") */\nexport const CONFIG_DIR_NAME: string = ".omp";',
		replace:
			'/** Config directory name. */\nexport const CONFIG_DIR_NAME: string = ".continuum";\n/** {@link CONFIG_DIR_NAME} of earlier releases: stays in use while no current directory exists. */\nexport const LEGACY_CONFIG_DIR_NAME: string = ".omp"; // rename:keep\n\n/**\n * The config directory name in force under `base` (the home or a project directory): the current name\n * when that directory exists, else an existing legacy one, else the current name. Nothing is moved.\n */\nexport function resolveConfigDirName(base: string): string {\n\tif (fs.existsSync(path.join(base, CONFIG_DIR_NAME))) return CONFIG_DIR_NAME;\n\treturn fs.existsSync(path.join(base, LEGACY_CONFIG_DIR_NAME)) ? LEGACY_CONFIG_DIR_NAME : CONFIG_DIR_NAME;\n}\n\n/** The app directory under an XDG base: the current name, or the legacy one while only that exists. */\nexport function resolveStorageRoot(xdgHome: string): string {\n\tconst current = path.join(xdgHome, STORAGE_NAME);\n\tif (fs.existsSync(current)) return current;\n\tconst legacy = path.join(xdgHome, LEGACY_STORAGE_NAME);\n\treturn fs.existsSync(legacy) ? legacy : current;\n}',
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: 'const PROFILE_ENV_KEYS = ["OMP_PROFILE", "PI_PROFILE"] as const;',
		replace:
			'/** The profile variable and its legacy spellings. Clearing clears all, so no child re-imports a stale one. */\nconst PROFILE_ENV_KEYS = [\n\t"CONTINUUM_PROFILE",\n\t"OMP_PROFILE", // rename:keep\n\t"PI_PROFILE", // rename:keep\n] as const;\n/** The agent dir override and its legacy spellings, cleared together for the same reason. */\nconst CODING_AGENT_DIR_ENV_KEYS = [\n\t"CONTINUUM_CODING_AGENT_DIR",\n\t"OMP_CODING_AGENT_DIR", // rename:keep\n\t"PI_CODING_AGENT_DIR", // rename:keep\n] as const;',
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "/**\n * Resolve the active profile from the two profile env vars. `OMP_PROFILE` is the\n * canonical variable and takes precedence; `PI_PROFILE` is the legacy\n * compatibility fallback, consulted only when `OMP_PROFILE` is undefined. An\n * explicitly-empty `OMP_PROFILE` therefore selects the default profile rather\n * than silently inheriting `PI_PROFILE`. Delegates validation/normalization to\n * {@link normalizeProfileName} (which throws on a syntactically invalid value).\n */\nexport function resolveProfileEnv(omp: string | undefined, pi: string | undefined): string | undefined {\n\treturn normalizeProfileName(omp !== undefined ? omp : pi);\n}\n\nfunction getProfileFromEnv(): string | undefined {\n\treturn resolveProfileEnv(process.env.OMP_PROFILE, process.env.PI_PROFILE);\n}\n\n",
		replace:
			"function getProfileFromEnv(): string | undefined {\n\treturn normalizeProfileName(process.env.OMP_PROFILE);\n}\n\n",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\t\treturn normalizeProfileName(process.env.PI_PROFILE);",
		replace: "\t\treturn normalizeProfileName(process.env.PI_PROFILE); // rename:keep",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: '/** Get the config directory name relative to home (e.g. ".omp" or PI_CONFIG_DIR override). */\nexport function getConfigDirName(): string {\n\treturn process.env.PI_CONFIG_DIR || CONFIG_DIR_NAME;\n}',
		replace:
			"/** The home config dir name, decided once per home so a directory created later cannot switch roots. */\nlet homeConfigDir: { home: string; name: string } | undefined;\n\n/** Get the config directory name relative to home (the PI_CONFIG_DIR override, else {@link resolveConfigDirName}). */\nexport function getConfigDirName(): string {\n\tconst override = process.env.PI_CONFIG_DIR;\n\tif (override) return override;\n\tconst home = os.homedir();\n\tif (homeConfigDir?.home !== home) homeConfigDir = { home, name: resolveConfigDirName(home) };\n\treturn homeConfigDir.name;\n}",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\t\t\t\t\tconst appRoot = path.join(value, STORAGE_NAME);\n\t\t\t\t\tif (profile) {",
		replace: "\t\t\t\t\tconst appRoot = resolveStorageRoot(value);\n\t\t\t\t\tif (profile) {",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\t\t\t\tconst appRoot = path.join(value, STORAGE_NAME);\n\t\t\t\treturn fs.existsSync(appRoot) ? appRoot : undefined;",
		replace:
			"\t\t\t\tconst appRoot = resolveStorageRoot(value);\n\t\t\t\treturn fs.existsSync(appRoot) ? appRoot : undefined;",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: " * `PI_PROFILE` that was bypassed because `OMP_PROFILE` explicitly selected the",
		replace: " * `PI_PROFILE` that was bypassed because `CONTINUUM_PROFILE` explicitly selected the (rename:keep)",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: 'const AGENT_DIR_ENV_KEYS = ["PI_CODING_AGENT_DIR", ...PROFILE_ENV_KEYS] as const;',
		replace: "const AGENT_DIR_ENV_KEYS = [...CODING_AGENT_DIR_ENV_KEYS, ...PROFILE_ENV_KEYS] as const;",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: " * resolver, the pre-profile `PI_CODING_AGENT_DIR` snapshot, and the\n * `PI_CODING_AGENT_DIR`/`OMP_PROFILE`/`PI_PROFILE` env values — and return a",
		replace:
			" * resolver, the pre-profile `PI_CODING_AGENT_DIR` snapshot, and the\n * {@link AGENT_DIR_ENV_KEYS} env values — and return a",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\t\tprocess.env.OMP_PROFILE = activeProfile;\n\t\tprocess.env.PI_PROFILE = activeProfile;",
		replace:
			"\t\tprocess.env.OMP_PROFILE = activeProfile;\n\t\t// The lower-priority hint readPiProfileFromEnvSafe uses in a child that selects the default profile.\n\t\tprocess.env.PI_PROFILE = activeProfile; // rename:keep",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\t\t\tdelete process.env.PI_CODING_AGENT_DIR;\n\t\t} else {",
		replace:
			"\t\t\teach(CODING_AGENT_DIR_ENV_KEYS, key => {\n\t\t\t\tdelete process.env[key];\n\t\t\t});\n\t\t} else {",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "/** Get the project-local config directory (.omp). */\nexport function getProjectAgentDir(cwd: string = getProjectDir()): string {\n\treturn path.join(cwd, CONFIG_DIR_NAME);\n}",
		replace:
			"/** Get the project-local config directory: see {@link resolveConfigDirName}. */\nexport function getProjectAgentDir(cwd: string = getProjectDir()): string {\n\treturn path.join(cwd, resolveConfigDirName(cwd));\n}",
	},
	{
		path: "packages/utils/src/index.ts",
		find: 'import { each, forInKeys } from "@oh-my-pi/pi-continuum/unfold";',
		replace: 'import "./legacy-env";\nimport { each, forInKeys } from "@oh-my-pi/pi-continuum/unfold";',
	},
	{
		path: "packages/utils/src/env.ts",
		find: 'import { homeDir, launchProjectDir } from "./dotenv-pin";',
		replace:
			'import { homeDir, launchProjectDir } from "./dotenv-pin";\nimport { adoptLegacyEnv } from "./legacy-env";',
	},
	{
		path: "packages/utils/src/env.ts",
		find: " * only shell-identifier names and spawn-safe values before mirroring valid\n * `OMP_` variables to their `PI_` aliases.",
		replace:
			" * only shell-identifier names and spawn-safe values before filling unset `CONTINUUM_`\n * names from their legacy spellings ({@link adoptLegacyEnv}).",
	},
	{
		path: "packages/utils/src/env.ts",
		find: '\t// OMP_ overrides PI_\n\teach(forInKeys(result), k => {\n\t\tif (k.startsWith("OMP_")) {\n\t\t\tresult[`PI_${k.slice(4)}`] = result[k];\n\t\t}\n\t});\n\n\treturn result;',
		replace: "\tadoptLegacyEnv(result);\n\treturn result;",
	},
	{
		path: "packages/coding-agent/src/cli.ts",
		find: "\tresolveProfileEnv,\n\tsetProfile,",
		replace: "\tsetProfile,",
	},
	{
		path: "packages/coding-agent/src/cli.ts",
		find: "\t\t\tconst inherited = resolveProfileEnv(process.env.OMP_PROFILE, process.env.PI_PROFILE);",
		replace: "\t\t\tconst inherited = normalizeProfileName(process.env.OMP_PROFILE);",
	},
	{
		path: "packages/coding-agent/src/cli.ts",
		find: "\t\t\t// No explicit --profile: activate any OMP_PROFILE/PI_PROFILE inherited",
		replace: "\t\t\t// No explicit --profile: activate any OMP_PROFILE inherited",
	},
	{
		path: "packages/coding-agent/src/cli.ts",
		find: "\t\t\tsetProfile(resolveProfileEnv(process.env.OMP_PROFILE, process.env.PI_PROFILE));",
		replace: "\t\t\tsetProfile(normalizeProfileName(process.env.OMP_PROFILE));",
	},
	{
		path: "packages/coding-agent/src/modes/controllers/command-controller.ts",
		find: "\t\t\t\t\tPI_PROFILE: activeProfile,",
		replace: "\t\t\t\t\tPI_PROFILE: activeProfile, // rename:keep",
	},
	{
		path: "packages/coding-agent/src/cli/commands/init-xdg.ts",
		find: 'import { STORAGE_NAME } from "@oh-my-pi/pi-utils";',
		replace: 'import { resolveStorageRoot } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/cli/commands/init-xdg.ts",
		find: "\t\tpath.join(dataHome, STORAGE_NAME),\n\t\tpath.join(stateHome, STORAGE_NAME),\n\t\tpath.join(cacheHome, STORAGE_NAME),",
		replace:
			"\t\tresolveStorageRoot(dataHome),\n\t\tresolveStorageRoot(stateHome),\n\t\tresolveStorageRoot(cacheHome),",
	},
	{
		path: "packages/coding-agent/src/debug/report-bundle.ts",
		find: "\tSTORAGE_NAME,\n\tgetLogPath,",
		replace: "\tSTORAGE_NAME,\n\tLEGACY_STORAGE_NAME,\n\tgetLogPath,",
	},
	{
		path: "packages/coding-agent/src/debug/report-bundle.ts",
		find: "const LOG_FILE_PATTERN = new RegExp(`^${STORAGE_NAME}\\\\.",
		replace: "const LOG_FILE_PATTERN = new RegExp(`^(?:${STORAGE_NAME}|${LEGACY_STORAGE_NAME})\\\\.",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\tgetConfigDirName,\n\tgetPluginsDir,",
		replace: "\tgetPluginsDir,",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\tparseFrontmatter,\n\tpathIsWithin,",
		replace: "\tparseFrontmatter,\n\tpathIsWithin,\n\tresolveConfigDirName,",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\tconst configDir = normalizePathForComparison(path.join(root, SOURCE_PATHS.native.projectDir));",
		replace: "\tconst configDir = normalizePathForComparison(path.join(root, resolveConfigDirName(root)));",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\t// Existing .omp/ directories still win, even above the git root, except foreign user roots.\n\tconst configDirName = SOURCE_PATHS.native.projectDir;\n",
		replace: "\t// Existing .omp/ directories still win, even above the git root, except foreign user roots.\n",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\t\t\ttry {\n\t\t\t\tconst stat = await fs.promises.stat(path.join(dir, configDirName));",
		replace:
			"\t\t\tconst configDirName = resolveConfigDirName(dir);\n\t\t\ttry {\n\t\t\t\tconst stat = await fs.promises.stat(path.join(dir, configDirName));",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\tconst current = path.join(root, SOURCE_PATHS.native.projectDir);",
		replace: "\tconst current = path.join(root, resolveConfigDirName(root));",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\tconst name = getConfigDirName();\n\tif (name === SOURCE_PATHS.native.projectDir) return undefined;",
		replace: "\tconst name = process.env.PI_CONFIG_DIR;\n\tif (!name || name === CONFIG_DIR_NAME) return undefined;",
	},
	{
		path: "packages/coding-agent/src/discovery/helpers.ts",
		find: "\tconst configDirName = SOURCE_PATHS.native.projectDir;\n\t// A cwd containing",
		replace: "\tconst configDirName = resolveConfigDirName(cwd);\n\t// A cwd containing",
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: "\tconfigBaseDir,\n\tgetAgentDir,\n\tlogger,",
		replace: "\tconfigBaseDir,\n\tgetAgentDir,\n\tgetProjectAgentDir,\n\tlogger,",
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: '\tparseFrontmatter,\n\ttryParseJson,\n} from "@oh-my-pi/pi-utils";',
		replace: '\tparseFrontmatter,\n\tresolveConfigDirName,\n\ttryParseJson,\n} from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: "\tSOURCE_PATHS,\n\tscanSkillsFromDir,",
		replace: "\tscanSkillsFromDir,",
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: "const PATHS = SOURCE_PATHS.native;\n\n",
		replace: "",
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: ": await ifNonEmptyDir(ctx.cwd, PATHS.projectDir);",
		replace: ": await ifNonEmptyDir(getProjectAgentDir(ctx.cwd));",
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: "isForeignUserConfigRoot(ancestor.dir, PATHS.projectDir)",
		replace: "isForeignUserConfigRoot(ancestor.dir, resolveConfigDirName(ancestor.dir))",
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: "\t\t\t\tconst configDir = await ifNonEmptyDir(ancestor.dir, PATHS.projectDir);",
		replace: "\t\t\t\tconst configDir = await ifNonEmptyDir(getProjectAgentDir(ancestor.dir));",
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: '\t\t{ path: path.join(ctx.cwd, PATHS.projectDir, "mcp.json"), level: "project" as const },\n\t\t{ path: path.join(ctx.cwd, PATHS.projectDir, ".mcp.json"), level: "project" as const },',
		replace:
			'\t\t{ path: path.join(getProjectAgentDir(ctx.cwd), "mcp.json"), level: "project" as const },\n\t\t{ path: path.join(getProjectAgentDir(ctx.cwd), ".mcp.json"), level: "project" as const },',
	},
	{
		path: "packages/coding-agent/src/discovery/builtin.ts",
		find: '\t\t\t\tdir: path.join(dir, PATHS.projectDir, "skills"),',
		replace: '\t\t\t\tdir: path.join(getProjectAgentDir(dir), "skills"),',
	},
	{
		path: "packages/coding-agent/src/discovery/skillshare.ts",
		find: 'import { getAgentDir, isEnoent, logger, parseFrontmatter } from "@oh-my-pi/pi-utils";',
		replace:
			'import { getAgentDir, getProjectAgentDir, isEnoent, logger, parseFrontmatter } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/discovery/skillshare.ts",
		find: 'import { createSourceMeta, SOURCE_PATHS } from "./helpers";',
		replace: 'import { createSourceMeta } from "./helpers";',
	},
	{
		path: "packages/coding-agent/src/discovery/skillshare.ts",
		find: "path.join(dir, SOURCE_PATHS.native.projectDir, SKILLS_LOCK_FILE)",
		replace: "path.join(getProjectAgentDir(dir), SKILLS_LOCK_FILE)",
	},
	{
		path: "packages/coding-agent/src/discovery/omp-extension-roots.ts",
		find: "\tgetAgentDir,\n\tisEnoent,",
		replace: "\tgetAgentDir,\n\tgetProjectAgentDir,\n\tisEnoent,",
	},
	{
		path: "packages/coding-agent/src/discovery/omp-extension-roots.ts",
		find: '\t\tproject: path.join(ctx.cwd, ".omp"),',
		replace: "\t\tproject: getProjectAgentDir(ctx.cwd),",
	},
	{
		path: "packages/coding-agent/src/config.ts",
		find: 'import { CONFIG_DIR_NAME, getAgentDir, getProjectDir, isProjectTrusted } from "@oh-my-pi/pi-utils";',
		replace: 'import { getAgentDir, getProjectAgentDir, getProjectDir, isProjectTrusted } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/config.ts",
		find: "\t\tconst resolvedPath = path.resolve(cwd, CONFIG_DIR_NAME, subpath);",
		replace: "\t\tconst resolvedPath = path.resolve(getProjectAgentDir(cwd), subpath);",
	},
	{
		path: "packages/coding-agent/src/config.ts",
		find: "\t\t\tconst candidate = path.join(currentDir, CONFIG_DIR_NAME, subpath);",
		replace: "\t\t\tconst candidate = path.join(getProjectAgentDir(currentDir), subpath);",
	},
	{
		path: "packages/coding-agent/src/modes/controllers/omfg-controller.ts",
		find: 'import { CONFIG_DIR_NAME, prompt } from "@oh-my-pi/pi-utils";',
		replace: 'import { getProjectAgentDir, prompt } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/modes/controllers/omfg-controller.ts",
		find: 'path.join(this.ctx.sessionManager.getCwd(), CONFIG_DIR_NAME, "rules", `${ruleName}.md`)',
		replace: 'path.join(getProjectAgentDir(this.ctx.sessionManager.getCwd()), "rules", `${ruleName}.md`)',
	},
	{
		path: "packages/coding-agent/src/advisor/watchdog.ts",
		find: 'import { getAgentDir, isEnoent, isProjectTrusted, logger, prompt } from "@oh-my-pi/pi-utils";',
		replace:
			'import {\n\tCONFIG_DIR_NAME,\n\tgetAgentDir,\n\tgetProjectAgentDir,\n\tisEnoent,\n\tisProjectTrusted,\n\tLEGACY_CONFIG_DIR_NAME,\n\tlogger,\n\tprompt,\n} from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/advisor/watchdog.ts",
		find: '\t\t\teach(filenames, filename => {\n\t\t\t\tcandidates.add(path.resolve(current, ".omp", filename));',
		replace:
			"\t\t\tconst configDir = getProjectAgentDir(current);\n\t\t\teach(filenames, filename => {\n\t\t\t\tcandidates.add(path.resolve(configDir, filename));",
	},
	{
		path: "packages/coding-agent/src/advisor/watchdog.ts",
		find: '\t\t\tconst ownerDir = baseName === ".omp" ? path.dirname(parent) : parent;',
		replace:
			"\t\t\tconst inConfigDir = baseName === CONFIG_DIR_NAME || baseName === LEGACY_CONFIG_DIR_NAME;\n\t\t\tconst ownerDir = inConfigDir ? path.dirname(parent) : parent;",
	},
	{
		path: "packages/coding-agent/src/advisor/watchdog.ts",
		find: '\t\t\tif (isUser || !ownerBaseName.startsWith(".") || baseName === ".omp") {',
		replace: '\t\t\tif (isUser || !ownerBaseName.startsWith(".") || inConfigDir) {',
	},
	{
		path: "packages/coding-agent/src/secrets/index.ts",
		find: 'import { getSecretPlaceholderKeyPath, isEnoent, isProjectTrusted, logger } from "@oh-my-pi/pi-utils";',
		replace:
			'import {\n\tgetProjectAgentDir,\n\tgetSecretPlaceholderKeyPath,\n\tisEnoent,\n\tisProjectTrusted,\n\tlogger,\n} from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/secrets/index.ts",
		find: '\tconst projectPath = path.join(cwd, ".omp", "secrets.yml");',
		replace: '\tconst projectPath = path.join(getProjectAgentDir(cwd), "secrets.yml");',
	},
	{
		path: "packages/coding-agent/src/cli/agents-cli.ts",
		find: 'import { getAgentDir, getProjectDir, isEnoent } from "@oh-my-pi/pi-utils";',
		replace: 'import { getAgentDir, getProjectAgentDir, getProjectDir, isEnoent } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/cli/agents-cli.ts",
		find: '\t\treturn path.resolve(getProjectDir(), ".omp", "agents");',
		replace: '\t\treturn path.join(getProjectAgentDir(), "agents");',
	},
	{
		path: "packages/coding-agent/src/ratchet/ratchet.ts",
		find: 'import { isEnoent, isRecord, pathExists } from "@oh-my-pi/pi-utils";',
		replace: 'import { getProjectAgentDir, isEnoent, isRecord, pathExists } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/ratchet/ratchet.ts",
		find: 'export const RATCHET_ROOT = path.join(".omp", "ratchet");\n',
		replace: "",
	},
	{
		path: "packages/coding-agent/src/ratchet/ratchet.ts",
		find: "\treturn path.join(cwd, RATCHET_ROOT, flow);",
		replace: '\treturn path.join(getProjectAgentDir(cwd), "ratchet", flow);',
	},
	{
		path: "packages/coding-agent/src/tools/browser/storage-state.ts",
		find: 'import { isRecord, untilAborted } from "@oh-my-pi/pi-utils";',
		replace: 'import { isRecord, resolveConfigDirName, untilAborted } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/tools/browser/storage-state.ts",
		find: ': path.join(os.homedir(), ".omp", "browser-state", `${fileName}.json`);',
		replace: ': path.join(os.homedir(), resolveConfigDirName(os.homedir()), "browser-state", `${fileName}.json`);',
	},
	{
		path: "packages/coding-agent/src/ui/overlays/panels/extensions-data.ts",
		find: 'import { normalizePathForComparison } from "@oh-my-pi/pi-utils";',
		replace:
			'import { CONFIG_DIR_NAME, LEGACY_CONFIG_DIR_NAME, normalizePathForComparison } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/ui/overlays/panels/extensions-data.ts",
		find: '\tconst omp = parts.lastIndexOf(".omp");\n\tconst parent = omp > 0 ? parts[omp - 1] : undefined;',
		replace:
			"\tconst configDir = Math.max(parts.lastIndexOf(CONFIG_DIR_NAME), parts.lastIndexOf(LEGACY_CONFIG_DIR_NAME));\n\tconst parent = configDir > 0 ? parts[configDir - 1] : undefined;",
	},
	{
		path: "packages/coding-agent/src/session/session-anonymizer.ts",
		find: '\t".omp": true,\n',
		replace: '\t".omp": true,\n\t".omp": true, // rename:keep\n',
	},
	{
		path: "packages/natives/native/loader-state.js",
		find: '\tif (xdgDataHome && fs.existsSync(path.join(xdgDataHome, "omp"))) {\n\t\treturn path.join(xdgDataHome, "omp", "natives");\n\t}\n\treturn path.join(os.homedir(), ".omp", "natives");',
		replace:
			'\tif (xdgDataHome && fs.existsSync(path.join(xdgDataHome, "continuum"))) {\n\t\treturn path.join(xdgDataHome, "continuum", "natives");\n\t}\n\tif (xdgDataHome && fs.existsSync(path.join(xdgDataHome, "omp"))) { // rename:keep\n\t\treturn path.join(xdgDataHome, "omp", "natives"); // rename:keep\n\t}\n\t// An existing legacy root stays in use: creating the current one here would hide its data.\n\tconst current = path.join(os.homedir(), ".continuum");\n\tconst legacy = path.join(os.homedir(), ".omp"); // rename:keep\n\treturn path.join(!fs.existsSync(current) && fs.existsSync(legacy) ? legacy : current, "natives");',
	},
	{
		path: "packages/coding-agent/scripts/continuum",
		find: "launch_dir=${OMP_DEV_LAUNCH_DIR:-${HOME}/.omp/.dev-cwd}",
		replace:
			'config_dir=${HOME}/.continuum\n# An existing legacy root stays in use: creating the current one would hide its data.\n[ -d "$config_dir" ] || [ ! -d "${HOME}/.omp" ] || config_dir=${HOME}/.omp # rename:keep\nlaunch_dir=${CONTINUUM_DEV_LAUNCH_DIR:-${OMP_DEV_LAUNCH_DIR:-${config_dir}/.dev-cwd}} # rename:keep',
	},
	{
		path: "packages/coding-agent/scripts/continuum",
		find: "\tBUN_JSC_jitDumpDirectory=${HOME}/.omp/jitdump",
		replace: "\tBUN_JSC_jitDumpDirectory=${config_dir}/jitdump",
	},
	{
		path: "crates/natives/src/crash_handler.rs",
		find: 'const DEFAULT_CONFIG_DIR: &str = ".omp";',
		replace:
			'const DEFAULT_CONFIG_DIR: &str = ".continuum";\n/// `DEFAULT_CONFIG_DIR` of earlier releases.\nconst LEGACY_CONFIG_DIR: &str = ".omp"; // rename:keep',
	},
	{
		path: "crates/natives/src/crash_handler.rs",
		find: 'const APP_NAME: &str = "omp";\n',
		replace:
			'const APP_NAME: &str = "continuum";\n/// `APP_NAME` of earlier releases.\n#[cfg(any(target_os = "linux", target_os = "macos"))]\nconst LEGACY_APP_NAME: &str = "omp"; // rename:keep\n',
	},
	{
		path: "crates/natives/src/crash_handler.rs",
		find: "fn resolve_logs_dir(\n\thome: &Path,",
		replace:
			"/// The config directory name in force under `home`: the current one, unless only\n/// the legacy one exists (`resolveConfigDirName` in `packages/utils/src/dirs.ts`).\npub(crate) fn default_config_dir_name(home: &Path) -> &'static str {\n\tif !home.join(DEFAULT_CONFIG_DIR).exists() && home.join(LEGACY_CONFIG_DIR).exists() {\n\t\tLEGACY_CONFIG_DIR\n\t} else {\n\t\tDEFAULT_CONFIG_DIR\n\t}\n}\n\nfn resolve_logs_dir(\n\thome: &Path,",
	},
	{
		path: "crates/natives/src/crash_handler.rs",
		find: '\t\t.unwrap_or_else(|| OsStr::new(DEFAULT_CONFIG_DIR));\n\tlet base = config_root_dir(home, config_dir);\n\tbase.join("logs")',
		replace:
			'\t\t.unwrap_or_else(|| OsStr::new(default_config_dir_name(home)));\n\tlet base = config_root_dir(home, config_dir);\n\tbase.join("logs")',
	},
	{
		path: "crates/natives/src/crash_handler.rs",
		find: '\t\t.unwrap_or_else(|| OsStr::new(DEFAULT_CONFIG_DIR));\n\tlet base = config_root_dir(home, config_dir);\n\tbase.join("agent")',
		replace:
			'\t\t.unwrap_or_else(|| OsStr::new(default_config_dir_name(home)));\n\tlet base = config_root_dir(home, config_dir);\n\tbase.join("agent")',
	},
	{
		path: "crates/natives/src/crash_handler.rs",
		find: "\tomp_dir_exists: impl FnOnce(&Path) -> bool,",
		replace: "\tomp_dir_exists: impl Fn(&Path) -> bool,",
	},
	{
		path: "crates/natives/src/crash_handler.rs",
		find: "\tlet omp_dir = Path::new(xdg).join(APP_NAME);\n\tif !omp_dir_exists(&omp_dir) {\n\t\treturn None;\n\t}",
		replace:
			"\tlet mut omp_dir = Path::new(xdg).join(APP_NAME);\n\tif !omp_dir_exists(&omp_dir) {\n\t\tomp_dir = Path::new(xdg).join(LEGACY_APP_NAME);\n\t\tif !omp_dir_exists(&omp_dir) {\n\t\t\treturn None;\n\t\t}\n\t}",
	},
	{
		path: "crates/natives/src/oauth_callback/mod.rs",
		find: '\t\t.join(".omp")\n\t\t.join("oauth")',
		replace: '\t\t.join(crate::crash_handler::default_config_dir_name(home))\n\t\t.join("oauth")',
	},
	{
		path: "crates/natives/src/oauth_callback/darwin.rs",
		find: '\t\t.unwrap_or(".omp");',
		replace: "\t\t.unwrap_or_else(|| crate::crash_handler::default_config_dir_name(&context.home));",
	},
	{
		path: "packages/utils/test/profiles.test.ts",
		find: "\tresolveProfileEnv,\n",
		replace: "",
	},
	{
		path: "packages/utils/test/profiles.test.ts",
		find: 'it.each([\n\t["work-2.0_a", "other", "work-2.0_a"],\n\t[undefined, "work", "work"],\n\t["", "work", undefined],\n\t["   ", "work", undefined],\n\t["default", "work", undefined],\n\t[undefined, undefined, undefined],\n] as const)("resolves OMP_PROFILE=%j before PI_PROFILE=%j", (primary, legacy, expected) => {\n\texpect(resolveProfileEnv(primary, legacy)).toBe(expected);\n});\n\n',
		replace: "",
	},
	{
		path: "packages/utils/test/profiles.test.ts",
		find: '\t\t\t\tOMP_PROFILE: ompProfile,\n\t\t\t\tPI_PROFILE: "work",',
		replace: '\t\t\t\tOMP_PROFILE: ompProfile,\n\t\t\t\tPI_PROFILE: "work", // rename:keep',
	},
	{
		path: "packages/utils/test/profiles.test.ts",
		find: '\t\t\t\tOMP_PROFILE: "work",\n\t\t\t\tPI_PROFILE: "work",',
		replace: '\t\t\t\tOMP_PROFILE: "work",\n\t\t\t\tPI_PROFILE: "work", // rename:keep',
	},
	{
		path: "packages/utils/test/env.test.ts",
		find: "\t\t\t\tOMP_PROFILE: undefined,\n\t\t\t\tPI_PROFILE: undefined,",
		replace: "\t\t\t\tOMP_PROFILE: undefined,\n\t\t\t\tPI_PROFILE: undefined, // rename:keep",
	},
	{
		path: "packages/utils/test/logger-contract.test.ts",
		find: '\t\t\t\tPI_PROFILE: "",\n',
		replace: "",
	},
	{
		path: "packages/utils/test/env.test.ts",
		find: 'drops malformed entries and mirrors OMP_ to PI_"',
		replace: 'drops malformed entries and fills CONTINUUM_ from legacy names"',
	},
	{
		path: "packages/utils/test/env.test.ts",
		find: '\t\t\t"OMP_FEATURE=enabled",',
		replace: '\t\t\t"OMP_FEATURE=enabled", // rename:keep',
	},
	{
		path: "packages/utils/test/env.test.ts",
		find: '\t\tOMP_FEATURE: "enabled",\n\t\tPI_FEATURE: "enabled",',
		replace: '\t\tOMP_FEATURE: "enabled", // rename:keep\n\t\tCONTINUUM_FEATURE: "enabled",',
	},
];

export const newFiles: { path: string; content: string }[] = [
	{
		path: "packages/utils/src/legacy-env.ts",
		content:
			'/**\n * Environment variables of earlier releases: `OMP_X` and `PI_X` fill an unset `CONTINUUM_X`, `OMP_X`\n * winning. `./dirs` and the package index import this module first, so the current names are in place\n * before anything reads the environment. OpenMP\'s own `OMP_*` variables are left alone.\n */\nimport { BREAK, each, first, returning } from "@swcstudio/continuum-kernel/unfold";\nimport { ffi } from "./bun/builtin";\n\n/** Variables the OpenMP specification defines; they configure an OpenMP runtime, not this program. */\nconst OPENMP_ENV_NAMES: ReadonlySet<string> = new Set([\n\t"OMP_AFFINITY_FORMAT",\n\t"OMP_ALLOCATOR",\n\t"OMP_AVAILABLE_DEVICES",\n\t"OMP_CANCELLATION",\n\t"OMP_DEBUG",\n\t"OMP_DEFAULT_DEVICE",\n\t"OMP_DISPLAY_AFFINITY",\n\t"OMP_DISPLAY_ENV",\n\t"OMP_DYNAMIC",\n\t"OMP_MAX_ACTIVE_LEVELS",\n\t"OMP_MAX_TASK_PRIORITY",\n\t"OMP_NESTED",\n\t"OMP_NUM_TEAMS",\n\t"OMP_NUM_THREADS",\n\t"OMP_PLACES",\n\t"OMP_PROC_BIND",\n\t"OMP_SCHEDULE",\n\t"OMP_STACKSIZE",\n\t"OMP_TARGET_OFFLOAD",\n\t"OMP_TEAMS_THREAD_LIMIT",\n\t"OMP_THREAD_LIMIT",\n\t"OMP_TOOL",\n\t"OMP_TOOL_LIBRARIES",\n\t"OMP_TOOL_VERBOSE_INIT",\n\t"OMP_WAIT_POLICY",\n]);\n\n/** Legacy prefixes, highest precedence first. */\nconst LEGACY_PREFIXES = ["OMP_", "PI_"] as const;\n\n/** Set each unset `CONTINUUM_X` in `env` from its legacy spelling; returns the names it set. */\nexport function adoptLegacyEnv(env: Record<string, string | undefined>): string[] {\n\tconst adopted: string[] = [];\n\tconst names = Object.keys(env);\n\teach(LEGACY_PREFIXES, prefix => {\n\t\teach(names, name => {\n\t\t\tif (!name.startsWith(prefix) || OPENMP_ENV_NAMES.has(name)) return;\n\t\t\tconst current = `CONTINUUM_${name.slice(prefix.length)}`;\n\t\t\tif (env[current] !== undefined || env[name] === undefined) return;\n\t\t\tenv[current] = env[name];\n\t\t\tadopted.push(current);\n\t\t});\n\t});\n\treturn adopted;\n}\n\n/**\n * Write `names` into the libc environment: Bun keeps `process.env` writes to itself, so native code\n * reading `getenv` would not see them.\n */\nfunction setNativeEnv(names: readonly string[]): void {\n\tconst sonames = process.platform === "darwin" ? ["libSystem.B.dylib"] : ["libc.so.6", "libc.so"];\n\tfirst(sonames, soname => {\n\t\ttry {\n\t\t\tconst libc = ffi.dlopen(soname, {\n\t\t\t\tsetenv: { args: [ffi.FFIType.ptr, ffi.FFIType.ptr, ffi.FFIType.i32], returns: ffi.FFIType.i32 },\n\t\t\t}) as { symbols: { setenv(...args: unknown[]): number }; close(): void };\n\t\t\ttry {\n\t\t\t\teach(names, name => {\n\t\t\t\t\tconst key = Buffer.from(`${name}\\0`, "utf8");\n\t\t\t\t\tconst value = Buffer.from(`${process.env[name]}\\0`, "utf8");\n\t\t\t\t\tlibc.symbols.setenv(ffi.ptr(key), ffi.ptr(value), 1);\n\t\t\t\t});\n\t\t\t} finally {\n\t\t\t\tlibc.close();\n\t\t\t}\n\t\t\treturn returning(BREAK);\n\t\t} catch {\n\t\t\t// bun:ffi unavailable or this soname missing; try the next candidate.\n\t\t}\n\t});\n}\n\nconst adopted = adoptLegacyEnv(process.env);\nif (adopted.length > 0 && process.platform !== "win32" && ffi.isAvailable) setNativeEnv(adopted);\n',
	},
	{
		path: "packages/utils/test/legacy-compat.test.ts",
		content:
			'import { describe, expect, it } from "bun:test";\nimport * as fs from "node:fs";\nimport * as os from "node:os";\nimport * as path from "node:path";\nimport { pathToFileURL } from "node:url";\n\nconst dirsUrl = JSON.stringify(pathToFileURL(path.join(import.meta.dir, "..", "src", "dirs.ts")).href);\n\n/** Runs `body` in a fresh process whose environment holds only `env`, after importing `dirs`. */\nfunction probe(home: string, env: Record<string, string>, body: string): unknown {\n\tconst script = `const dirs = await import(${dirsUrl});\\n${body}`;\n\tconst child = Bun.spawnSync([process.execPath, "--no-env-file", "--eval", script], {\n\t\tcwd: home,\n\t\tenv: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, ...env },\n\t});\n\tif (child.exitCode !== 0) throw new Error(child.stderr.toString());\n\treturn JSON.parse(child.stdout.toString());\n}\n\nfunction tempHome(...existing: string[]): string {\n\tconst home = fs.mkdtempSync(path.join(os.tmpdir(), "continuum-compat-"));\n\texisting.forEach(dir => fs.mkdirSync(path.join(home, dir), { recursive: true }));\n\treturn home;\n}\n\ndescribe("config root", () => {\n\tconst report = `process.stdout.write(JSON.stringify([dirs.getConfigRootDir(), dirs.getProjectAgentDir(process.cwd())]));`;\n\n\tit.each([\n\t\t{ existing: [], expected: ".continuum" },\n\t\t{ existing: [".omp"], expected: ".omp" },\n\t\t{ existing: [".omp", ".continuum"], expected: ".continuum" },\n\t])("is $expected when $existing exist", ({ existing, expected }) => {\n\t\tconst home = tempHome(...existing);\n\t\ttry {\n\t\t\tconst dir = path.join(fs.realpathSync(home), expected);\n\t\t\tconst [root, project] = probe(home, {}, report) as string[];\n\t\t\texpect([fs.realpathSync(path.dirname(root)), path.basename(root)]).toEqual([path.dirname(dir), expected]);\n\t\t\texpect(path.basename(project)).toBe(expected);\n\t\t} finally {\n\t\t\tfs.rmSync(home, { recursive: true, force: true });\n\t\t}\n\t});\n});\n\ndescribe("legacy environment variables", () => {\n\tit("fill unset CONTINUUM_ names, OMP_ before PI_, without touching OpenMP variables", () => {\n\t\tconst home = tempHome();\n\t\ttry {\n\t\t\tconst result = probe(\n\t\t\t\thome,\n\t\t\t\t{\n\t\t\t\t\tOMP_BOTH: "omp",\n\t\t\t\t\tPI_BOTH: "pi",\n\t\t\t\t\tPI_ONLY: "pi",\n\t\t\t\t\tOMP_SET: "legacy",\n\t\t\t\t\tCONTINUUM_SET: "current",\n\t\t\t\t\tOMP_NUM_THREADS: "3",\n\t\t\t\t},\n\t\t\t\t`const e = process.env;\n\t\t\t\tprocess.stdout.write(JSON.stringify([e.CONTINUUM_BOTH, e.CONTINUUM_ONLY, e.CONTINUUM_SET, e.CONTINUUM_NUM_THREADS ?? null]));`,\n\t\t\t);\n\t\t\texpect(result).toEqual(["omp", "pi", "current", null]);\n\t\t} finally {\n\t\t\tfs.rmSync(home, { recursive: true, force: true });\n\t\t}\n\t});\n\n\tit.skipIf(process.platform !== "linux")("reach native getenv", () => {\n\t\tconst home = tempHome();\n\t\ttry {\n\t\t\tconst result = probe(\n\t\t\t\thome,\n\t\t\t\t{ OMP_NATIVE_PROBE: "seen" },\n\t\t\t\t`const { dlopen, FFIType, ptr } = await import("bun:ffi");\n\t\t\t\tconst libc = dlopen("libc.so.6", { getenv: { args: [FFIType.ptr], returns: FFIType.cstring } });\n\t\t\t\tconst value = libc.symbols.getenv(ptr(Buffer.from("CONTINUUM_NATIVE_PROBE\\\\0")));\n\t\t\t\tprocess.stdout.write(JSON.stringify(String(value)));`,\n\t\t\t);\n\t\t\texpect(result).toBe("seen");\n\t\t} finally {\n\t\t\tfs.rmSync(home, { recursive: true, force: true });\n\t\t}\n\t});\n});\n',
	},
];
