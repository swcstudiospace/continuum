import { parseHTML } from "@swcstudio/continuum-utils/dom";

/** How many elements of `html` match `selector`. */
export function countElements(html: string, selector: string): number {
	return parseHTML(`<html><body>${html}</body></html>`).document.querySelectorAll(selector).length;
}
