import type { Edit } from "../rename";

/**
 * Code that means the old name on purpose: cleanup of the old `omp` link, outside tools that know this
 * agent only as `omp` (Herdr, Warp), and the Ghidra project name that holds saved analysis annotations.
 */
const KEEP = "rename:keep";

export const edits: Edit[] = [
	{
		path: "scripts/link-continuum.sh",
		find: '# Earlier setups also linked `omp` to this checkout\'s old wrapper. Remove only\n# that link; any other `omp` (upstream Oh My Pi) is left alone.\nold_link=$global_bin/omp\nif [ -L "$old_link" ] && [ "$(readlink "$old_link")" = "$repo_root/packages/coding-agent/scripts/omp" ]; then',
		replace: `# Earlier setups also linked \`omp\` to this checkout's old wrapper. Remove only # ${KEEP}\n# that link; any other \`omp\` (upstream Oh My Pi) is left alone. ${KEEP}\nold_link=$global_bin/omp # ${KEEP}\nif [ -L "$old_link" ] && [ "$(readlink "$old_link")" = "$repo_root/packages/coding-agent/scripts/omp" ]; then # ${KEEP}`,
	},
	{
		path: "scripts/setup.ts",
		find: " * remove the `omp` link earlier setups made to this checkout.",
		replace: ` * remove the \`omp\` link earlier setups made to this checkout. ${KEEP}`,
	},
	{
		path: "scripts/setup.ts",
		find: '\tconst oldLink = path.join(globalBin, "omp");\n\ttry {\n\t\tif (fs.readlinkSync(oldLink) === path.join(scriptsDir, "omp")) {',
		replace: `\tconst oldLink = path.join(globalBin, "omp"); // ${KEEP}\n\ttry {\n\t\tif (fs.readlinkSync(oldLink) === path.join(scriptsDir, "omp")) { // ${KEEP}`,
	},
	{
		path: "packages/coding-agent/src/cli.ts",
		find: '/** Herdr recognizes this agent only by omp\'s process name. */\nconst PROCESS_NAME = process.env.HERDR_ENV === "1" ? "omp" : CLI_NAME;',
		replace: `/** Herdr recognizes this agent only by the process name \`omp\`. ${KEEP} */\nconst PROCESS_NAME = process.env.HERDR_ENV === "1" ? "omp" : CLI_NAME; // ${KEEP}`,
	},
	{
		path: "packages/coding-agent/scripts/continuum",
		find: "# agent as `omp`. The macOS shell can present that name while running the",
		replace: `# agent as \`omp\`. The macOS shell can present that name while running the # ${KEEP}`,
	},
	{
		path: "packages/coding-agent/scripts/continuum",
		find: '\t\texec -a omp bun "$@"',
		replace: `\t\texec -a omp bun "$@" # ${KEEP}`,
	},
	{
		path: "packages/coding-agent/src/modes/warp-events.ts",
		find: '\t\t\t\t// Warp resolves this via CLIAgent.command_prefix(); OhMyPi is "omp".\n\t\t\t\tagent: "omp",',
		replace: `\t\t\t\t// Warp resolves this via CLIAgent.command_prefix(), which knows this agent as "omp". ${KEEP}\n\t\t\t\tagent: "omp", // ${KEEP}`,
	},
	{
		path: "packages/coding-agent/test/modes/warp-events.test.ts",
		find: 'return { v: 1, agent: "omp", session_id: sessionId,',
		replace: `return { v: 1, agent: "omp" /* Warp's name; ${KEEP} */, session_id: sessionId,`,
	},
	{
		path: "packages/coding-agent/src/disasm/backend.ts",
		find: '\t\tdatabaseName: () => "omp.gpr",',
		replace: `\t\tdatabaseName: () => "omp.gpr", // Holds saved annotations; ${KEEP}`,
	},
	{
		path: "packages/coding-agent/src/ghidra/worker.py",
		find: 'lock_path = str(ProjectLocator(project_directory, "omp").getProjectLockFile())',
		replace: `lock_path = str(ProjectLocator(project_directory, "omp").getProjectLockFile())  # ${KEEP}`,
	},
	{
		path: "packages/coding-agent/src/ghidra/worker.py",
		find: 'PROJECT = pyghidra.open_project(project_directory, "omp", create=True)',
		replace: `PROJECT = pyghidra.open_project(project_directory, "omp", create=True)  # ${KEEP}`,
	},
];

export const newFiles: { path: string; content: string }[] = [];
