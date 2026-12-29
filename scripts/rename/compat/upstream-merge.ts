// scripts/continuum/upstream-merge.ts merges upstream oh-my-pi, which keeps the old names: it has to rename
// both upstream revisions before merging, or nearly every file conflicts. `scripts/continuum/` is excluded from
// the line rules, so the text below is final.
import type { Edit } from "../rename";

const SCRIPT = "scripts/continuum/upstream-merge.ts";
const TEST = "scripts/continuum/upstream-merge.test.ts";

export const edits: Edit[] = [
	{
		path: SCRIPT,
		find: " * Each file upstream changed is merged three ways with `git merge-file`:\n * base = codemod(old), theirs = codemod(new), ours = the working-tree file, so\n * upstream code is never rewritten by hand twice.",
		replace:
			" * Both upstream revisions are first rewritten with the Continuum rename\n * (`scripts/rename`), and files this fork removed are ignored. Each file\n * upstream changed is then merged three ways with `git merge-file`:\n * base = codemod(old), theirs = codemod(new), ours = the working-tree file, so\n * upstream code is never rewritten by hand twice.",
	},
	{
		path: SCRIPT,
		find: 'import { each, eachAsync } from "@oh-my-pi/pi-continuum/unfold";\n',
		replace:
			'import { each, eachAsync } from "@swcstudio/continuum-kernel/unfold";\nimport { deletePaths } from "../rename/compat/distribution";\nimport { renameTree } from "../rename/rename";\n',
	},
	{
		path: SCRIPT,
		find: "const SIGILL_EXIT = 132;\n",
		replace:
			"const SIGILL_EXIT = 132;\n/** Upstream files this fork no longer ships; upstream's changes to them are dropped. */\nconst REMOVED: ReadonlySet<string> = new Set(deletePaths);\n",
	},
	{
		path: SCRIPT,
		find: "\tconst changes = await changedFiles(root, oldRev, newRev);\n",
		replace:
			"\t// Upstream's trees under this fork's names; git takes a tree wherever the revisions are used below.\n\tconst [oldTree, newTree] = await Promise.all(\n\t\t[oldRev, newRev].map(async rev => (await renameTree(rev, { compat: false, repo: root })).tree),\n\t);\n\tconst changes = (await changedFiles(root, oldTree!, newTree!)).filter(change => !REMOVED.has(change.from));\n",
	},
	{
		path: SCRIPT,
		find: '\tconst [before, after] = await Promise.all([convert("old", oldRev), convert("new", newRev)]);\n',
		replace: '\tconst [before, after] = await Promise.all([convert("old", oldTree!), convert("new", newTree!)]);\n',
	},
	{
		path: TEST,
		find: '\tit("applies a mode-only upstream change to the codemodded file", async () => {\n',
		replace:
			'\tit("renames upstream\'s names before merging and leaves removed files removed", async () => {\n\t\tconst installer = path.join(repo, "scripts/install.sh");\n\t\tawait Bun.write(installer, "echo one\\n");\n\t\tconst before = await commit(upstream("omp", ""));\n\t\tawait Bun.write(installer, "echo two\\n");\n\t\tconst after = await commit(upstream("omp!", ""));\n\t\tawait fs.rm(installer);\n\t\tawait Bun.write(path.join(repo, FILE), await fork(upstream("continuum", ""), text => text));\n\n\t\texpect(await merge(before, after)).toMatchObject({ code: 0 });\n\t\texpect(await Bun.file(path.join(repo, FILE)).text()).toContain(\'"continuum!"\');\n\t\texpect(await Bun.file(installer).exists()).toBe(false);\n\t}, 60_000);\n\n\tit("applies a mode-only upstream change to the codemodded file", async () => {\n',
	},
];

export const newFiles: { path: string; content: string }[] = [];
