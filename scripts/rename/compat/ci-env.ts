// Upstream tests whose meaning the rename changes: two profile spellings collapse into one name, and a hash
// taken over a renamed path gets a new value. Anchors are exact BASE text.
import type { Edit } from "../rename";

const PROFILE_CLI_TEST = "packages/coding-agent/test/profile-cli.test.ts";
const SSH_CONTROL_TEST = "packages/coding-agent/test/ssh-control-path.test.ts";

export const edits: Edit[] = [
	{
		path: PROFILE_CLI_TEST,
		find: "\t\t\tPI_PROFILE: undefined,\n",
		replace: "\t\t\tPI_PROFILE: undefined, // rename:keep\n",
	},
	{
		path: PROFILE_CLI_TEST,
		find: 'const ENV_KEYS = ["PI_CONFIG_DIR", "OMP_PROFILE", "PI_PROFILE", "PI_CODING_AGENT_DIR"] as const;',
		replace:
			'const ENV_KEYS = [\n\t"PI_CONFIG_DIR",\n\t"OMP_PROFILE",\n\t"PI_PROFILE", // rename:keep\n\t"PI_CODING_AGENT_DIR",\n] as const;',
	},
	{
		// Renamed, this would delete the variable the line above has just set.
		path: PROFILE_CLI_TEST,
		find: "\t\t\tdelete process.env.PI_PROFILE;\n",
		replace: "\t\t\tdelete process.env.PI_PROFILE; // rename:keep\n",
	},
	// sha256("501\0/Users/arthur/.continuum/profiles/upstream/ssh-control"), the renamed `longProfile`.
	{
		path: SSH_CONTROL_TEST,
		find: 'expect(fallback).toBe("/tmp/omp-5434354bc38f9a50fbbd");',
		replace: 'expect(fallback).toBe("/tmp/omp-bf1c3172460d4fc234da");',
	},
	{
		path: SSH_CONTROL_TEST,
		find: 'const dir = shared ? "/tmp/omp-5434354bc38f9a50fbbd" : canonicalDir;',
		replace: 'const dir = shared ? "/tmp/omp-bf1c3172460d4fc234da" : canonicalDir;',
	},
];

export const newFiles: { path: string; content: string }[] = [];
