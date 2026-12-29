// Legacy environment names: exported alongside the current ones to child processes and hooks, and read where
// startup adoption (`paths-env.ts`) does not reach. Anchors are exact BASE text.
import type { Edit } from "../rename";

export const edits: Edit[] = [
	{
		path: "packages/coding-agent/src/eval/py/runtime.ts",
		find: 'const DEFAULT_ENV_ALLOW_PREFIXES = ["LC_", "XDG_", "PI_"];',
		replace: 'const DEFAULT_ENV_ALLOW_PREFIXES = ["LC_", "XDG_", "CONTINUUM_", "PI_"];',
	},
	{
		path: "docs/python-repl.md",
		find: "- Allow-prefixes: `LC_`, `XDG_`, `PI_`",
		replace: "- Allow-prefixes: `LC_`, `XDG_`, `CONTINUUM_`, `PI_`",
	},
	{
		path: "docs/environment-variables.md",
		find: "Python subprocess filtering denies common API keys and allows safe base variables plus `LC_`, `XDG_`, and `PI_` prefixes. Extend the allowlist with the `eval.envPassthrough.names` and `eval.envPassthrough.prefixes` settings; the API-key denylist still wins.",
		replace:
			"Python subprocess filtering denies common API keys and allows safe base variables plus `LC_`, `XDG_`, `CONTINUUM_`, and `PI_` prefixes. Extend the allowlist with the `eval.envPassthrough.names` and `eval.envPassthrough.prefixes` settings; the API-key denylist still wins.",
	},
	{
		path: "docs/environment-variables.md",
		find: "Additional rule inside each `.env` file: every `OMP_*` key is mirrored to its `PI_*` alias, and that mirrored value replaces a same-file `PI_*` value. This mirroring applies to parsed dotenv files, not arbitrary variables inherited from the parent process.",
		replace:
			"Variables of earlier releases are still read, from the process environment at startup and from each `.env` file: an unset `CONTINUUM_X` is filled from `OMP_X`, else from `PI_X`, and an explicit `CONTINUUM_X` wins. OpenMP's own `OMP_*` variables are left alone. <!-- rename:keep -->",
	},
	{
		path: "packages/coding-agent/src/exec/bash-executor.ts",
		find: '\tPI_SESSION_ID: string;\n\tPI_SESSION_FILE: string;\n} {\n\treturn { PI_SESSION_ID: session.id ?? "", PI_SESSION_FILE: session.file ?? "" };',
		replace:
			'\tPI_SESSION_ID: string;\n\tPI_SESSION_FILE: string;\n\tPI_SESSION_ID: string; // rename:keep\n\tPI_SESSION_FILE: string; // rename:keep\n} {\n\tconst id = session.id ?? "";\n\tconst file = session.file ?? "";\n\treturn {\n\t\tPI_SESSION_ID: id,\n\t\tPI_SESSION_FILE: file,\n\t\tPI_SESSION_ID: id, // rename:keep\n\t\tPI_SESSION_FILE: file, // rename:keep\n\t};',
	},
	{
		path: "packages/coding-agent/src/tools/bash.ts",
		find: "\t\t\tPI_TOOL_CALL_ID: toolCallId,",
		replace: "\t\t\tPI_TOOL_CALL_ID: toolCallId,\n\t\t\tPI_TOOL_CALL_ID: toolCallId, // rename:keep",
	},
	{
		path: "packages/coding-agent/src/eval/shell-bridge.ts",
		find: '\t\t\tPI_TOOL_CALL_ID: options.parentToolCallId ?? "",',
		replace:
			'\t\t\tPI_TOOL_CALL_ID: options.parentToolCallId ?? "",\n\t\t\tPI_TOOL_CALL_ID: options.parentToolCallId ?? "", // rename:keep',
	},
	{
		path: "packages/coding-agent/src/eval/executor-base.ts",
		find: '\t"PI_SESSION_FILE",',
		replace: '\t"PI_SESSION_FILE",\n\t"PI_SESSION_FILE", // rename:keep',
	},
	{
		path: "packages/coding-agent/src/eval/executor-base.ts",
		find: "\t\tif (options.sessionFile) patch.PI_SESSION_FILE = options.sessionFile;",
		replace:
			"\t\tif (options.sessionFile) {\n\t\t\tpatch.PI_SESSION_FILE = options.sessionFile;\n\t\t\tpatch.PI_SESSION_FILE = options.sessionFile; // rename:keep\n\t\t}",
	},
	{
		path: "packages/coding-agent/src/eval/executor-base.ts",
		find: "\t\tPI_SESSION_FILE: options.sessionFile ?? null,",
		replace:
			"\t\tPI_SESSION_FILE: options.sessionFile ?? null,\n\t\tPI_SESSION_FILE: options.sessionFile ?? null, // rename:keep",
	},
	{
		path: "packages/coding-agent/src/eval/py/runner.py",
		find: '    "PI_SESSION_FILE",',
		replace: '    "PI_SESSION_FILE",\n    "PI_SESSION_FILE",  # rename:keep',
	},
	{
		path: "packages/utils/src/procmgr.ts",
		find: '\t\tOMPCODE: "1",',
		replace: '\t\tOMPCODE: "1",\n\t\tOMPCODE: "1", // rename:keep',
	},
	{
		path: "crates/vcs/src/git/mutate.rs",
		find: 'const SESSION_HOOK_ENV: [(&str, &str); 3] =\n\t[("GIT_EDITOR", ":"), ("OMPCODE", "1"), ("CLAUDECODE", "1")];',
		replace:
			'const SESSION_HOOK_ENV: [(&str, &str); 4] = [\n\t("GIT_EDITOR", ":"),\n\t("OMPCODE", "1"),\n\t("OMPCODE", "1"), // rename:keep\n\t("CLAUDECODE", "1"),\n];',
	},
	{
		path: "crates/vcs/src/git/mutate.rs",
		find: '\t\t\t.env("PI_TOOL_CALL_ID", &session.tool_call_id)\n',
		replace:
			'\t\t\t.env("PI_TOOL_CALL_ID", &session.tool_call_id)\n\t\t\t.env("PI_SESSION_ID", &session.session_id) // rename:keep\n\t\t\t.env("PI_SESSION_FILE", &session.session_file) // rename:keep\n\t\t\t.env("PI_TOOL_CALL_ID", &session.tool_call_id) // rename:keep\n',
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\n\tprocess.env.PI_CODING_AGENT_DIR = dir;\n",
		replace: "\n\tprocess.env.PI_CODING_AGENT_DIR = dir;\n\tprocess.env.PI_CODING_AGENT_DIR = dir; // rename:keep\n",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\n\t\tprocess.env.PI_CODING_AGENT_DIR = dirs.agentDir;\n",
		replace:
			"\n\t\tprocess.env.PI_CODING_AGENT_DIR = dirs.agentDir;\n\t\tprocess.env.PI_CODING_AGENT_DIR = dirs.agentDir; // rename:keep\n",
	},
	{
		path: "packages/utils/src/dirs.ts",
		find: "\n\t\t\tprocess.env.PI_CODING_AGENT_DIR = preProfileAgentDirEnv;\n",
		replace:
			"\n\t\t\tprocess.env.PI_CODING_AGENT_DIR = preProfileAgentDirEnv;\n\t\t\tprocess.env.PI_CODING_AGENT_DIR = preProfileAgentDirEnv; // rename:keep\n",
	},
	{
		path: "packages/coding-agent/src/modes/controllers/command-controller.ts",
		find: '\t\tif (value) assignments.push(`${name}=${value}`);\n\t\telse unset.push("-u", name);',
		replace:
			'\t\tif (value) assignments.push(`${name}=${value}`);\n\t\telse unset.push("-u", name);\n\t\tif (!name.startsWith("CONTINUUM_")) return;\n\t\t// A multiplexer server\'s stale legacy spelling would be adopted by the child, or read by its hooks.\n\t\teach(["OMP_", "PI_"], prefix => { // rename:keep\n\t\t\tconst legacy = `${prefix}${name.slice("CONTINUUM_".length)}`;\n\t\t\tif (!(legacy in scope)) unset.push("-u", legacy);\n\t\t});',
	},
	{
		path: "packages/coding-agent/src/modes/controllers/command-controller.ts",
		find: "\t\t\t\t\tPI_CODING_AGENT_DIR: this.ctx.settings.getAgentDir(),",
		replace:
			"\t\t\t\t\tPI_CODING_AGENT_DIR: this.ctx.settings.getAgentDir(),\n\t\t\t\t\tPI_CODING_AGENT_DIR: this.ctx.settings.getAgentDir(), // rename:keep",
	},
	{
		path: "packages/coding-agent/test/modes/controllers/fork-command.test.ts",
		find: '\t\t\t\t\tPI_PROFILE: "stale-server-profile",',
		replace: '\t\t\t\t\tPI_PROFILE: "stale-server-profile", // rename:keep',
	},
	{
		path: "packages/coding-agent/test/agent-session-bash-session-ownership.test.ts",
		find: '\t\t\tPI_SESSION_FILE: session.sessionManager.getSessionFile() ?? "",',
		replace:
			'\t\t\tPI_SESSION_FILE: session.sessionManager.getSessionFile() ?? "",\n\t\t\tPI_SESSION_ID: session.sessionManager.getSessionId(), // rename:keep\n\t\t\tPI_SESSION_FILE: session.sessionManager.getSessionFile() ?? "", // rename:keep',
	},
	{
		path: "packages/coding-agent/scripts/continuum",
		find: 'if [ "${OMP_JITDUMP:-}" = 1 ]; then',
		replace: 'if [ "${CONTINUUM_JITDUMP:-${OMP_JITDUMP:-}}" = 1 ]; then # rename:keep',
	},
	{
		path: "packages/coding-agent/scripts/continuum",
		find: 'case ",${PI_TIMING:-}," in',
		replace: 'case ",${CONTINUUM_TIMING:-${OMP_TIMING:-${PI_TIMING:-}}}," in # rename:keep',
	},
	{
		path: "Dockerfile",
		find: "    ': \"${PI_ROOT:=/work/pi}\"' \\",
		replace: "    ': \"${PI_ROOT:=/work/pi}\"' \\\n    'CONTINUUM_ROOT=${PI_ROOT:-$CONTINUUM_ROOT} # rename:keep' \\",
	},
	{
		path: "crates/shell/src/git/mod.rs",
		find: '\t\t\tsmart_worktree: flag_on(var("PI_SMART_GIT")),\n\t\t\tguard:          flag_on(var("PI_GIT_GUARD")),',
		replace:
			'\t\t\tsmart_worktree: flag_on(var("CONTINUUM_SMART_GIT").or_else(|| var("PI_SMART_GIT"))), // rename:keep\n\t\t\tguard:          flag_on(var("CONTINUUM_GIT_GUARD").or_else(|| var("PI_GIT_GUARD"))), // rename:keep',
	},
	{
		path: "crates/builtins/src/perl/cli.rs",
		find: "/// Run the program on the `perl` found on the shell's `PATH` instead of this",
		replace:
			'/// Whether the perl fallback switch, under either spelling, forbids [`defer`].\nfn fallback_disabled(host: &Host) -> bool {\n\thost.var("CONTINUUM_PERL_FALLBACK")\n\t\t.or_else(|| host.var("OMP_PERL_FALLBACK")) // rename:keep\n\t\t== Some("0")\n}\n\n/// Run the program on the `perl` found on the shell\'s `PATH` instead of this',
	},
	{
		path: "crates/builtins/src/perl/cli.rs",
		find: '|| host.var("OMP_PERL_FALLBACK") == Some("0") ||',
		replace: "|| fallback_disabled(host) ||",
	},
	{
		path: "crates/builtins/src/perl/cli.rs",
		find: 'let mut deferrable = host.var("OMP_PERL_FALLBACK") != Some("0");',
		replace: "let mut deferrable = !fallback_disabled(host);",
	},
];

export const newFiles: { path: string; content: string }[] = [];
