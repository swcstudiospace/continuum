import type { Edit } from "../rename";

/** `scripts/continuum/` is excluded from the line rules (it names the upstream remote), so its old names are fixed here. */
const KERNEL = "@swcstudio/continuum-kernel";

export const edits: Edit[] = [
	{
		path: "scripts/continuum/check-no-loops.ts",
		find: 'import { each, first, unfold } from "@oh-my-pi/pi-continuum/unfold";',
		replace: `import { each, first, unfold } from "${KERNEL}/unfold";`,
	},
	{
		path: "scripts/continuum/check-no-loops.ts",
		find: '".omp/{tools,skills}/**/*.{ts,js,py}",',
		replace: '".continuum/{tools,skills}/**/*.{ts,js,py}",',
	},
	{
		path: "scripts/continuum/check-no-loops.ts",
		find: "Use @oh-my-pi/pi-continuum (unfold, first, drive, generate) instead of a loop.",
		replace: `Use ${KERNEL} (unfold, first, drive, generate) instead of a loop.`,
	},
	{
		path: "scripts/continuum/codemod.ts",
		find: " * Rewrites loop statements in TypeScript sources into `@oh-my-pi/pi-continuum`\n * calls. Run it after merging upstream omp, then format and typecheck.",
		replace: ` * Rewrites loop statements in TypeScript sources into \`${KERNEL}\`\n * calls. Run it after merging upstream, then format and typecheck.`,
	},
	{
		path: "scripts/continuum/codemod.ts",
		find: 'import { unfold } from "@oh-my-pi/pi-continuum/unfold";',
		replace: `import { unfold } from "${KERNEL}/unfold";`,
	},
	{
		path: "scripts/continuum/codemod.ts",
		find: 'const KERNEL = "@oh-my-pi/pi-continuum/unfold";',
		replace: `const KERNEL = "${KERNEL}/unfold";`,
	},
	{
		path: "scripts/continuum/fix-narrowing.ts",
		find: 'import { each, unfold } from "@oh-my-pi/pi-continuum/unfold";',
		replace: `import { each, unfold } from "${KERNEL}/unfold";`,
	},
	{
		path: "scripts/continuum/codemod.test.ts",
		find: 'Bun.resolveSync("@oh-my-pi/pi-continuum/unfold", import.meta.dir)',
		replace: `Bun.resolveSync("${KERNEL}/unfold", import.meta.dir)`,
	},
	{
		path: "scripts/continuum/codemod.test.ts",
		find: "source.replace('\"@oh-my-pi/pi-continuum/unfold\"', kernelPath)",
		replace: `source.replace('"${KERNEL}/unfold"', kernelPath)`,
	},
	{
		path: "scripts/continuum/codemod.test.ts",
		find: "'import { first as findFirst } from \"@oh-my-pi/pi-continuum/unfold\";',",
		replace: `'import { first as findFirst } from "${KERNEL}/unfold";',`,
	},
];

export const newFiles: { path: string; content: string }[] = [];
