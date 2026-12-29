/**
 * Where shaped lines came from: each line of a shaped (or scored) text matched to the line of the original it is,
 * so per-line scores and the kept/hidden split can be reported over the original's own lines.
 */

/** A gap the line cap left (`…[+N chars: line K]`). A Git path can have a second one, around the changed directory. */
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const CAPPED = / …\[\+[\d,]+ chars: line \d+\]/;
/** How far past the last match a capped line's original is looked for. */
const CAP_SCAN = 4_096;

/** Each distinct line of `base` and its indexes, ascending. */
export function lineIndex(base: readonly string[]): Map<string, number[]> {
	const index = new Map<string, number[]>();
	base.forEach((line, i) => {
		const hits = index.get(line);
		if (hits) hits.push(i);
		else index.set(line, [i]);
	});
	return index;
}

/** The first of the ascending `hits` at or after `from`, or -1. */
function firstFrom(hits: readonly number[], from: number): number {
	let lo = 0;
	let hi = hits.length;
	{
		const spin = (budget: number): Break | undefined => {
			if (!(lo < hi)) return BREAK;
			const mid = (lo + hi) >> 1;
			if (hits[mid] < from) lo = mid + 1;
			else hi = mid;

			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return lo < hits.length ? hits[lo] : -1;
}

/**
 * The first index at or after `from` of the `base` line that `line` is: equal to it, or capped from it. -1 for none.
 * `index` is {@link lineIndex} of `base`.
 */
export function matchLine(base: readonly string[], index: Map<string, number[]>, line: string, from: number): number {
	const hits = index.get(line);
	const at = hits ? firstFrom(hits, from) : -1;
	if (at >= 0) return at;
	const shown = line.split(CAPPED);
	if (shown.length === 1) return -1;
	// The gaps' counts are not compared: hidden text may have been normalized (e.g. NumPy scalars) before capping.
	const original = new RegExp(`^${shown.map(part => RegExp.escape(part)).join(".+")}$`, "s");
	const end = Math.min(base.length, from + CAP_SCAN);
	{
		let cursor2 = from;
		const spin2 = (j: number, budget2: number): Returned<number> | Break | undefined => {
			if (!(j < end)) return BREAK;
			if (original.test(base[j])) return returning(j);
			if (budget2 === 0) {
				cursor2 = j + 1;
				return;
			}
			return spin2(j + 1, budget2 - 1);
		};
		{
			const walked = unfold(() => spin2(cursor2, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return -1;
}

/**
 * The index in `base` of each of `lines`, matched in order (each match after the previous one), or null for a line
 * that is none of them (a marker, a note, a rewritten line). Shaping only drops and replaces runs of lines, so the
 * nearest equal line after the last match is the one a kept line was copied from.
 */
export function alignLines(
	base: readonly string[],
	lines: readonly string[],
	index: Map<string, number[]> = lineIndex(base),
): (number | null)[] {
	const out = Array.from<number | null>({ length: lines.length }).fill(null);
	let cursor = 0;
	{
		let i = 0;
		const spin3 = (budget3: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const at = matchLine(base, index, lines[i], cursor);
			if (at < 0) {
				i++;
				return budget3 === 0 ? undefined : spin3(budget3 - 1);
			}
			out[i] = at;
			cursor = at + 1;

			i++;
			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}
	return out;
}
