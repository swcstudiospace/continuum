import { isReadableUrlPath, readSelectorRangeStart } from "./read";
import type { OutputMeta } from "../output-meta-format";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Display metadata for fetch tool results. */
export interface ReadUrlToolDetails {
	kind: "url";
	url: string;
	finalUrl: string;
	contentType: string;
	method: string;
	raw?: boolean;
	truncated: boolean;
	notes: string[];
	meta?: OutputMeta;
}

// =============================================================================
// TUI Rendering
// =============================================================================

/** Restore the double slash in a collapsed HTTP URL scheme. */
export function repairCollapsedScheme(value: string): string {
	const m = value.match(/^(https?):\/(?!\/)/i);
	return m ? `${m[1]}://${value.slice(m[0].length)}` : value;
}

/** Recognize a valid raw, tail, or line-range URL selector token. */
function isUrlSelectorToken(token: string): boolean {
	if (token.toLowerCase() === "raw") return true;
	if (/^-\d+$/.test(token)) return Number.parseInt(token.slice(1), 10) > 0;
	return readSelectorRangeStart(token) !== undefined;
}

/**
 * Peel one or more selector tokens off the right of a URL string. Walks back through
 * trailing `:tok` segments while each token (a) looks like a selector and (b) leaves
 * behind a string that still parses as a URL. Returns selectors left-to-right so callers
 * can apply them in source order.
 */
export function tryExtractEmbeddedUrlSelector(readPath: string): { path: string; sels: string[] } | null {
	let basePath = readPath;
	const sels: string[] = [];
	{
		const spin2 = (budget: number): Break | undefined => {
			const lastColonIndex = basePath.lastIndexOf(":");
			if (lastColonIndex <= 0) return BREAK;

			const candidate = basePath.slice(lastColonIndex + 1);
			const remainder = basePath.slice(0, lastColonIndex);
			if (!isReadableUrlPath(remainder)) return BREAK;
			if (!isUrlSelectorToken(candidate)) return BREAK;

			try {
				new URL(
					remainder.startsWith("http://") || remainder.startsWith("https://") ? remainder : `https://${remainder}`,
				);
			} catch {
				return BREAK;
			}

			// A comma list repeated its colon (`:5-10,:20-30`): fold the earlier chunks into one list.
			let list = candidate;
			let base = remainder;
			{
				const spin = (budget2: number): Break | undefined => {
					if (!(list.toLowerCase() !== "raw")) return BREAK;
					const colon = base.lastIndexOf(":");
					const head = base.slice(colon + 1);
					if (colon <= 0 || !head.endsWith(",") || !isUrlSelectorToken(`${head}${list}`)) return BREAK;
					if (!isReadableUrlPath(base.slice(0, colon))) return BREAK;
					list = `${head}${list}`;
					base = base.slice(0, colon);

					return budget2 === 0 ? undefined : spin(budget2 - 1);
				};
				unfold(() => spin(64));
			}

			sels.unshift(list);
			basePath = base;

			return budget === 0 ? undefined : spin2(budget - 1);
		};
		unfold(() => spin2(64));
	}
	if (sels.length === 0) return null;
	return { path: basePath, sels };
}
