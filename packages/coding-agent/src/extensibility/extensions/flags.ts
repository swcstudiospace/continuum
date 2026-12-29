import type { Extension, ExtensionFlag } from "./types";
import { each } from "@swcstudio/continuum-kernel/unfold";

/** Collect registered CLI flags in binding order; the last registration wins. */
export function aggregateExtensionFlags(extensions: readonly Extension[]): Map<string, ExtensionFlag> {
	const allFlags = new Map<string, ExtensionFlag>();
	each(extensions, extension => {
		each(extension.flags, ([name, flag]) => {
			allFlags.set(name, flag);
		});
	});
	return allFlags;
}
