import type { Tool } from "@swcstudio/continuum-ai";
import { type Returned, first, returning } from "@swcstudio/continuum-kernel/unfold";

/**
 * Exact registry names shadow wire aliases; an alias must have exactly one claimant.
 * Availability is a caller concern: disabled entries still shadow names and count toward ambiguity.
 */
export function resolveToolWireName<T extends Pick<Tool, "name" | "customWireName">>(
	tools: ReadonlyMap<string, T>,
	name: string,
): T | undefined {
	const exact = tools.get(name);
	if (exact) return exact;
	let resolved: T | undefined;
	{
		const walked = first(tools.values(), (tool): Returned<T | undefined> | undefined => {
			if (tool.customWireName !== name) return;
			if (resolved) return returning(undefined);
			resolved = tool;
		});
		if (walked) return walked.value;
	}
	return resolved;
}
