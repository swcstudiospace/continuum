import type { Edit } from "../rename";

/** Continuum publishes nothing to npm, so upstream's package names leave these sentences. */
const NPM_DISCLAIMERS: readonly (readonly [path: string, find: string, replace: string])[] = [
	[
		"docs/sdk.md",
		"; the `@oh-my-pi/pi-coding-agent` package on npm is upstream Oh My Pi, not Continuum.",
		"; Continuum does not publish to npm.",
	],
	[
		"docs/user-facing-packages.md",
		"public `@oh-my-pi/omptype`; `bun add @oh-my-pi/omptype` installs upstream Oh My Pi's npm release, not this checkout's source.",
		"`@oh-my-pi/omptype`, not published to npm; use it from this checkout.",
	],
	[
		"docs/user-facing-packages.md",
		"public `@oh-my-pi/snapcompact`; `bun add @oh-my-pi/snapcompact` installs upstream Oh My Pi's npm release, not this checkout's source;",
		"`@oh-my-pi/snapcompact`, not published to npm; use it from this checkout;",
	],
	[
		"docs/user-facing-packages.md",
		"`bun add --global @oh-my-pi/pi-mnemopi` installs upstream Oh My Pi's npm release, not this checkout's source.",
		"It is not published to npm.",
	],
	[
		"packages/agent/README.md",
		"Continuum does not publish to npm: `@oh-my-pi/pi-agent-core`, `@oh-my-pi/pi-catalog` on the npm registry are upstream Oh My Pi's.",
		"Continuum does not publish to npm.",
	],
	[
		"packages/ai/README.md",
		"Continuum does not publish to npm: `@oh-my-pi/pi-ai`, `@oh-my-pi/pi-catalog` on the npm registry are upstream Oh My Pi's.",
		"Continuum does not publish to npm.",
	],
	[
		"packages/catalog/README.md",
		"Continuum does not publish to npm: `@oh-my-pi/pi-catalog` on the npm registry is upstream Oh My Pi's.",
		"Continuum does not publish to npm.",
	],
	[
		"packages/omptype/README.md",
		"Continuum does not publish to npm: `@oh-my-pi/omptype` on the npm registry is upstream Oh My Pi's.",
		"Continuum does not publish to npm.",
	],
	[
		"packages/snapcompact/README.md",
		"Continuum does not publish to npm: `@oh-my-pi/snapcompact` on the npm registry is upstream Oh My Pi's.",
		"Continuum does not publish to npm.",
	],
	[
		"packages/utils/README.md",
		"Continuum does not publish to npm: `@oh-my-pi/pi-utils` on the npm registry is upstream Oh My Pi's.",
		"Continuum does not publish to npm.",
	],
	[
		"site/src/routes/docs/pages/sdk.mdx",
		"The `@oh-my-pi/*` packages on npm are upstream Oh My Pi builds, not Continuum.",
		"Continuum does not publish to npm.",
	],
	[
		"packages/metaharness/README.md",
		"`published` = upstream Oh My Pi's npm `@oh-my-pi/pi-coding-agent`, not Continuum",
		"`published` = npm `@oh-my-pi/pi-coding-agent` (nothing published yet)",
	],
];

/** `@oh-my-pi/${pkg}` where `pkg` already starts with `pi-`: the scope rule would double the prefix. */
const PREFIXED_TEMPLATES: readonly (readonly [path: string, find: string, replace: string])[] = [
	[
		"packages/metaharness/src/tb/agent.ts",
		"https://registry.npmjs.org/@oh-my-pi/${pkg}/-/",
		"https://registry.npmjs.org/@swcstudio/${pkg}/-/",
	],
	["packages/metaharness/src/tb/agent.ts", "Fetching @oh-my-pi/${pkg}@", "Fetching @swcstudio/${pkg}@"],
	[
		"packages/metaharness/src/tb/agent.ts",
		"`@oh-my-pi/${pkg}@${version} tarball",
		"`@swcstudio/${pkg}@${version} tarball",
	],
];

/**
 * Hand fixes that become necessary once every name is Continuum's: the updater targets Continuum's own
 * packages (none published yet), so text describing upstream releases would be false.
 */
export const edits: Edit[] = [
	...[...NPM_DISCLAIMERS, ...PREFIXED_TEMPLATES].map(([path, find, replace]) => ({ path, find, replace })),
	{
		// The hidden `__omp_worker_auto_update` argv reached the updater without the release gate.
		path: "packages/coding-agent/src/cli/auto-update.ts",
		find: "export async function runAutoUpdateWorker(): Promise<never> {\n\tconst file = statePath();",
		replace:
			"export async function runAutoUpdateWorker(): Promise<never> {\n\tif (!(await canSelfUpdate())) process.exit(0);\n\tconst file = statePath();",
	},
	{
		path: "packages/coding-agent/src/cli/update-cli.ts",
		find: "/** The command upstream releases install; this updater only installs those. */",
		replace: "/** The command releases install. */",
	},
	{
		path: "packages/coding-agent/src/cli/update-cli.ts",
		find: "/**\n * Continuum source install for recovery instructions: upstream installers\n * would install Oh My Pi instead.\n */",
		replace: "/** Continuum source install, for recovery instructions. */",
	},
	{
		path: "packages/coding-agent/src/cli/managed-install.ts",
		find: "/**\n * Continuum publishes no release downloads yet. The updater's release sources are upstream Oh My\n * Pi's, so installing from them would replace Continuum with it.\n */",
		replace: "/** Continuum publishes no releases yet, so the updater has nothing to install. */",
	},
	{
		path: "site/src/routes/docs/pages/install.mdx",
		find: "\nThe installers and packages published for [Oh My Pi](https://github.com/can1357/oh-my-pi), the upstream project, install Oh My Pi, not Continuum.\n",
		replace: "",
	},
	{
		path: "CONTRIBUTING.md",
		find: "`git pull && bun setup`; do not run `continuum update` on a source checkout (it\nlooks for upstream releases).",
		replace: "`git pull && bun setup`; on a source checkout `continuum update` only reminds you\nof that command.",
	},
	{
		path: ".github/workflows/continuum.yml",
		find: "# bun-cache-warm.yml stay unchanged (so upstream merges are clean) and are\n# disabled in this repository: their main-branch jobs need upstream's runners\n# and publish to upstream's registries.",
		replace:
			"# bun-cache-warm.yml are renamed with the rest of the tree and stay disabled in\n# this repository: their main-branch jobs need upstream's runners.",
	},
];

export const newFiles: { path: string; content: string }[] = [];
