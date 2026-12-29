/** The hosted viewer resolves its canonical Marked import to the preloaded dependency. */
import type { Marked as MarkedConstructor } from "@swcstudio/continuum-utils/marked";

declare global {
	var continuumMarkdown: { Marked: typeof MarkedConstructor };
}

export const Marked = globalThis.continuumMarkdown.Marked;
