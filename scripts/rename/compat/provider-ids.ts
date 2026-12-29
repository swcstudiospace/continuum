import type { Edit } from "../rename";

/** `disabledProviders` in a user's settings may name providers by their old ids. */
export const edits: Edit[] = [
	{
		path: "packages/coding-agent/src/capability/index.ts",
		find: "function providerSet(ids: readonly string[]): ReadonlySet<string> {\n\treturn ids.length ? new Set(ids) : emptyProviderSet;\n}",
		replace:
			'/** Ids a provider was renamed from, as saved settings may still list them. */\nconst RENAMED_PROVIDERS: Record<string, string> = { "omp-managed": "continuum-managed" }; // rename:keep\n\nfunction providerSet(ids: readonly string[]): ReadonlySet<string> {\n\treturn ids.length ? new Set(ids.map(id => RENAMED_PROVIDERS[id] ?? id)) : emptyProviderSet;\n}',
	},
];

export const newFiles: { path: string; content: string }[] = [];
