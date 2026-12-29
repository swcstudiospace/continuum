// Persisted user data written under the earlier names: banks, git config keys, shell blocks, skill
// frontmatter, marker files, queued events and provider-side key names stay readable.
// Anchors are exact BASE text; `rename:keep` lines hold the legacy names that must survive.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	{
		path: "packages/coding-agent/src/hindsight/bank.ts",
		find: 'import { logger } from "@oh-my-pi/pi-utils";',
		replace: 'import { getConfigDirName, LEGACY_CONFIG_DIR_NAME, logger } from "@oh-my-pi/pi-utils";',
	},
	{
		path: "packages/coding-agent/src/hindsight/bank.ts",
		find: 'const DEFAULT_BANK_NAME = "omp";',
		replace:
			'const DEFAULT_BANK_NAME = "continuum";\n/** Default bank of earlier releases: installs still on their config root keep reaching its memories. */\nconst LEGACY_BANK_NAME = "omp"; // rename:keep',
	},
	{
		path: "packages/coding-agent/src/hindsight/bank.ts",
		find: "\tconst base = config.bankId?.trim() || DEFAULT_BANK_NAME;",
		replace:
			"\tconst base =\n\t\tconfig.bankId?.trim() || (getConfigDirName() === LEGACY_CONFIG_DIR_NAME ? LEGACY_BANK_NAME : DEFAULT_BANK_NAME);",
	},
	{
		path: "packages/coding-agent/src/tools/gh-pr-checkout.ts",
		find: "\tconst [headRef, pushRemote, remote, prUrl, maintainerCanModifyValue, isCrossRepositoryValue] = await Promise.all([\n\t\trepository.configGet(`${configPrefix}ompPrHeadRef`, signal),\n\t\trepository.configGet(`${configPrefix}pushRemote`, signal),\n\t\trepository.configGet(`${configPrefix}remote`, signal),\n\t\trepository.configGet(`${configPrefix}ompPrUrl`, signal),\n\t\trepository.configGet(`${configPrefix}ompPrMaintainerCanModify`, signal),\n\t\trepository.configGet(`${configPrefix}ompPrIsCrossRepository`, signal),\n\t]);\n",
		replace:
			'\t// Branches checked out by releases under the earlier name carry that spelling of the PR keys.\n\tconst prConfig = async (field: string) =>\n\t\t(await repository.configGet(`${configPrefix}continuumPr${field}`, signal)) ??\n\t\t(await repository.configGet(`${configPrefix}ompPr${field}`, signal)); // rename:keep\n\tconst [headRef, pushRemote, remote, prUrl, maintainerCanModifyValue, isCrossRepositoryValue] = await Promise.all([\n\t\tprConfig("HeadRef"),\n\t\trepository.configGet(`${configPrefix}pushRemote`, signal),\n\t\trepository.configGet(`${configPrefix}remote`, signal),\n\t\tprConfig("Url"),\n\t\tprConfig("MaintainerCanModify"),\n\t\tprConfig("IsCrossRepository"),\n\t]);\n',
	},
	{
		path: "packages/coding-agent/src/cli/profile-alias.ts",
		find: 'function upsertBlock(content: string, aliasName: string, body: string[]): string {\n\tconst start = `# >>> omp profile alias: ${aliasName} >>>`;\n\tconst end = `# <<< omp profile alias: ${aliasName} <<<`;\n\tconst block = [start, ...body, end].join("\\n");\n\tconst startIndex = content.indexOf(start);\n\tif (startIndex === -1) {\n\t\tconst trimmed = content.replace(/\\s*$/, "");\n\t\treturn `${trimmed}${trimmed ? "\\n\\n" : ""}${block}\\n`;\n\t}\n\tconst endIndex = content.indexOf(end, startIndex + start.length);\n\tif (endIndex === -1) {\n\t\tthrow new Error(\n\t\t\t`Found "${start}" without a matching "${end}" in the shell config. ` +\n',
		replace:
			'function upsertBlock(content: string, aliasName: string, body: string[]): string {\n\tconst start = `# >>> continuum profile alias: ${aliasName} >>>`;\n\tconst end = `# <<< continuum profile alias: ${aliasName} <<<`;\n\tconst block = [start, ...body, end].join("\\n");\n\t// A block written under the earlier name is replaced in place, never duplicated.\n\tlet found = start;\n\tlet foundEnd = end;\n\tif (!content.includes(start)) {\n\t\tconst legacy = `# >>> omp profile alias: ${aliasName} >>>`; // rename:keep\n\t\tif (content.includes(legacy)) {\n\t\t\tfound = legacy;\n\t\t\tfoundEnd = `# <<< omp profile alias: ${aliasName} <<<`; // rename:keep\n\t\t}\n\t}\n\tconst startIndex = content.indexOf(found);\n\tif (startIndex === -1) {\n\t\tconst trimmed = content.replace(/\\s*$/, "");\n\t\treturn `${trimmed}${trimmed ? "\\n\\n" : ""}${block}\\n`;\n\t}\n\tconst endIndex = content.indexOf(foundEnd, startIndex + found.length);\n\tif (endIndex === -1) {\n\t\tthrow new Error(\n\t\t\t`Found "${found}" without a matching "${foundEnd}" in the shell config. ` +\n',
	},
	{
		path: "packages/coding-agent/src/cli/profile-alias.ts",
		find: '\tconst suffix = content.slice(endIndex + end.length).replace(/^\\n?/, "");',
		replace: '\tconst suffix = content.slice(endIndex + foundEnd.length).replace(/^\\n?/, "");',
	},
	{
		path: "packages/coding-agent/src/cli/profile-alias.ts",
		find: "\tconst configPath = spec.configPath({ homeDir, platform, env });\n\tconst command = options.command ?? DEFAULT_ALIAS_COMMAND;\n\tconst current = await (options.readFile ?? readProfileAliasConfigFile)(configPath);\n",
		replace:
			'\tlet configPath = spec.configPath({ homeDir, platform, env });\n\tconst command = options.command ?? DEFAULT_ALIAS_COMMAND;\n\tconst read = options.readFile ?? readProfileAliasConfigFile;\n\tlet current = await read(configPath);\n\tif (shell === "fish") {\n\t\t// conf.d is sourced in name order, so a block left in the earlier file would override this one: rewrite it there.\n\t\tconst legacyPath = `${path.posix.dirname(configPath)}/omp-profiles.fish`; // rename:keep\n\t\tconst legacy = await read(legacyPath);\n\t\tif (legacy.includes(` profile alias: ${aliasName} >>>`)) {\n\t\t\tconfigPath = legacyPath;\n\t\t\tcurrent = legacy;\n\t\t}\n\t}\n',
	},
	{
		path: "packages/coding-agent/src/autolearn/managed-skills.ts",
		find: 'export const MANAGED_SKILL_PROVENANCE_KEY = "x-omp-provenance";\n',
		replace:
			'export const MANAGED_SKILL_PROVENANCE_KEY = "x-continuum-provenance";\n/** The key of skills written by earlier releases; read so their provenance survives the next update. */\nconst LEGACY_PROVENANCE_KEY = "x-omp-provenance"; // rename:keep\n',
	},
	{
		path: "packages/coding-agent/src/autolearn/managed-skills.ts",
		find: "\tconst raw = frontmatter[MANAGED_SKILL_PROVENANCE_KEY];",
		replace: "\tconst raw = frontmatter[MANAGED_SKILL_PROVENANCE_KEY] ?? frontmatter[LEGACY_PROVENANCE_KEY];",
	},
	{
		path: "packages/coding-agent/src/task/isolation-ownership.ts",
		find: 'export const ISOLATION_OWNER_FILE = ".omp-isolation-owner.json";\n',
		replace:
			'export const ISOLATION_OWNER_FILE = ".continuum-isolation-owner.json";\n// Markers of sandboxes made by earlier releases, which may still be running or mounted.\nconst LEGACY_ISOLATION_OWNER_FILE = ".omp-isolation-owner.json"; // rename:keep\nconst LEGACY_RETAINED_BACKEND_FILE = ".omp-retained-backend.json"; // rename:keep\n\n/** `dir/current`, or `dir/legacy` when only that one exists. */\nasync function markerPath(dir: string, current: string, legacy: string): Promise<string> {\n\tconst file = path.join(dir, current);\n\tif (await Bun.file(file).exists()) return file;\n\tconst old = path.join(dir, legacy);\n\treturn (await Bun.file(old).exists()) ? old : file;\n}\n\n/** The ownership marker of the sandbox at `baseDir`, under whichever name it was written. */\nexport function isolationOwnerPath(baseDir: string): Promise<string> {\n\treturn markerPath(baseDir, ISOLATION_OWNER_FILE, LEGACY_ISOLATION_OWNER_FILE);\n}\n',
	},
	{
		path: "packages/coding-agent/src/task/isolation-ownership.ts",
		find: "\t\tdecoded = await Bun.file(path.join(baseDir, ISOLATION_OWNER_FILE)).json();",
		replace: "\t\tdecoded = await Bun.file(await isolationOwnerPath(baseDir)).json();",
	},
	{
		path: "packages/coding-agent/src/task/isolation-ownership.ts",
		find: "\tconst sidecar = path.join(dir, RETAINED_BACKEND_FILE);",
		replace: "\tconst sidecar = await markerPath(dir, RETAINED_BACKEND_FILE, LEGACY_RETAINED_BACKEND_FILE);",
	},
	{
		path: "packages/coding-agent/src/worktree/git-managed.ts",
		find: 'import { hasLiveIsolationOwner, ISOLATION_OWNER_FILE, readRetainedMountBackend } from "../task/isolation-ownership";',
		replace:
			'import { hasLiveIsolationOwner, isolationOwnerPath, readRetainedMountBackend } from "../task/isolation-ownership";',
	},
	{
		path: "packages/coding-agent/src/worktree/git-managed.ts",
		find: "\tlet isIsolation = await Bun.file(path.join(dir, ISOLATION_OWNER_FILE)).exists();",
		replace: "\tlet isIsolation = await Bun.file(await isolationOwnerPath(dir)).exists();",
	},
	{
		path: "packages/coding-agent/src/ovnfs/task-record.ts",
		find: 'export const OVNFS_CHECKOUT_FILE = ".omp-ovnfs-checkout.json";\n',
		replace:
			'export const OVNFS_CHECKOUT_FILE = ".continuum-ovnfs-checkout.json";\n/** Record name of earlier releases, whose leftover checkouts still need removing. */\nconst LEGACY_CHECKOUT_FILE = ".omp-ovnfs-checkout.json"; // rename:keep\n',
	},
	{
		path: "packages/coding-agent/src/ovnfs/task-record.ts",
		find: "\t\trecord = await Bun.file(path.join(dir, OVNFS_CHECKOUT_FILE)).json();",
		replace:
			"\t\tlet file = path.join(dir, OVNFS_CHECKOUT_FILE);\n\t\tif (!(await Bun.file(file).exists())) file = path.join(dir, LEGACY_CHECKOUT_FILE);\n\t\trecord = await Bun.file(file).json();",
	},
	{
		path: "packages/coding-agent/src/ghidra/install.ts",
		find: 'const READY_MARKER = ".omp-ready";\n',
		replace:
			'const READY_MARKER = ".continuum-ready";\n/** Marker of installs made by earlier releases; accepted so Ghidra and the JDK are not downloaded again. */\nconst LEGACY_READY_MARKER = ".omp-ready"; // rename:keep\nasync function isMarkedReady(dir: string): Promise<boolean> {\n\treturn (\n\t\t(await Bun.file(path.join(dir, READY_MARKER)).exists()) ||\n\t\t(await Bun.file(path.join(dir, LEGACY_READY_MARKER)).exists())\n\t);\n}\n',
	},
	{
		path: "packages/coding-agent/src/ghidra/install.ts",
		find: "!(await Bun.file(path.join(installDir, READY_MARKER)).exists()) ||",
		replace: "!(await isMarkedReady(installDir)) ||",
	},
	{
		path: "packages/coding-agent/src/ghidra/install.ts",
		find: "if ((await Bun.file(path.join(dir, READY_MARKER)).exists()) && (await isSuitableJdk(jdkHome(dir))))",
		replace: "if ((await isMarkedReady(dir)) && (await isSuitableJdk(jdkHome(dir))))",
	},
	{
		path: "packages/coding-agent/src/hindsight/outbox.ts",
		find: "const EVENT_FILE = /^omp-retain-[a-f0-9]{32}\\.json$/;",
		replace:
			"// Also matches retains queued by earlier releases, so they are still delivered.\nconst EVENT_FILE = /^(?:continuum|omp)-retain-[a-f0-9]{32}\\.json$/; // rename:keep",
	},
	{
		path: "packages/ai/src/registry/oauth/zai.ts",
		find: 'const KEY_NAME = "oh-my-pi";',
		replace:
			'const KEY_NAME = "continuum";\n/** Key name earlier releases created; reused so sign-in does not mint a second key. */\nconst LEGACY_KEY_NAME = "oh-my-pi"; // rename:keep',
	},
	{
		path: "packages/ai/src/registry/oauth/zai.ts",
		find: ".find(key => key?.name === KEY_NAME);",
		replace: ".find(\n\t\tkey => key?.name === KEY_NAME || key?.name === LEGACY_KEY_NAME,\n\t);",
	},
];

export const newFiles: { path: string; content: string }[] = [
	{
		path: "packages/coding-agent/test/profile-alias-legacy.test.ts",
		content:
			'import { describe, expect, it } from "bun:test";\nimport { installProfileAlias } from "../src/cli/profile-alias";\n\nconst legacyBlock = [\n\t"# >>> omp profile alias: work >>>", // rename:keep\n\t"stale definition",\n\t"# <<< omp profile alias: work <<<", // rename:keep\n].join("\\n");\n\nasync function install(shellPath: string, files: Map<string, string>) {\n\tconst result = await installProfileAlias({\n\t\tprofile: "work",\n\t\taliasName: "work",\n\t\tshellPath,\n\t\tplatform: "linux",\n\t\thomeDir: "/home/me",\n\t\tenv: {},\n\t\treadFile: async filePath => files.get(filePath) ?? "",\n\t\twriteFile: async (filePath, content) => {\n\t\t\tfiles.set(filePath, content);\n\t\t},\n\t});\n\treturn result.configPath;\n}\n\ndescribe("profile alias blocks written under the earlier name", () => {\n\tit("replaces the block in place instead of appending a second one", async () => {\n\t\tconst files = new Map([["/home/me/.bashrc", `before\\n\\n${legacyBlock}\\n\\nafter\\n`]]);\n\t\tawait install("/bin/bash", files);\n\t\tconst content = files.get("/home/me/.bashrc") ?? "";\n\t\texpect(content).not.toContain("stale definition");\n\t\texpect(content.match(/profile alias: work >>>/g)).toHaveLength(1);\n\t\texpect(content.startsWith("before\\n\\n")).toBe(true);\n\t\texpect(content.endsWith("\\n\\nafter\\n")).toBe(true);\n\t});\n\n\tit("keeps rewriting the earlier fish file, which would otherwise override the new one", async () => {\n\t\tconst legacyPath = "/home/me/.config/fish/conf.d/omp-profiles.fish"; // rename:keep\n\t\tconst files = new Map([[legacyPath, `${legacyBlock}\\n`]]);\n\t\texpect(await install("/usr/bin/fish", files)).toBe(legacyPath);\n\t\texpect(await install("/usr/bin/fish", files)).toBe(legacyPath);\n\t\texpect([...files.keys()]).toEqual([legacyPath]);\n\t\texpect(files.get(legacyPath)).not.toContain("stale definition");\n\t});\n});\n',
	},
];
