/**
 * Row moves for terminals without synchronized output.
 *
 * Such a terminal may show any prefix of a frame's bytes, so a frame whose
 * rows moved must not repaint through them (a row would show beside its
 * stale copy). Instead the rows that survive are shifted into place with
 * DL/IL, and only rows that still differ are rewritten: every intermediate
 * screen is the previous one shifted, never a duplicate.
 */

/** One step on a screen region (rows relative to the region top). */
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export type ShiftStep =
	/** Delete `count` lines at `row` (rows below move up, blanks enter at the bottom). */
	| { readonly kind: "delete"; readonly row: number; readonly count: number }
	/** Insert `count` blank lines at `row` (rows below move down, the bottom ones fall off). */
	| { readonly kind: "insert"; readonly row: number; readonly count: number }
	/** Blank `row`: a stale copy of a row about to be written elsewhere. */
	| { readonly kind: "clear"; readonly row: number }
	/** Write the target row. */
	| { readonly kind: "write"; readonly row: number };

/** Matched (current index, target index) pairs: a longest common subsequence of the non-blank rows. */
function matchRows(current: readonly string[], target: readonly string[]): [number, number][] {
	const n = current.length;
	const m = target.length;
	// LCS lengths of current[i..] and target[j..], flattened at i * (m + 1) + j.
	const lengths = new Uint16Array((n + 1) * (m + 1));
	// Filled from the last row and column back, so every cell reads cells already filled.
	current.reduceRight((_, row, i) => {
		target.reduceRight((_, other, j) => {
			const at = i * (m + 1) + j;
			const below = at + m + 1;
			lengths[at] =
				row !== "" && row === other ? lengths[below + 1]! + 1 : Math.max(lengths[below]!, lengths[at + 1]!);
			return 0;
		}, 0);
		return 0;
	}, 0);
	const pairs: [number, number][] = [];
	let i = 0;
	let j = 0;
	{
		const spin3 = (budget3: number): Break | undefined => {
			if (!(i < n && j < m)) return BREAK;
			if (current[i] !== "" && current[i] === target[j]) {
				pairs.push([i, j]);
				i++;
				j++;
			} else if (lengths[(i + 1) * (m + 1) + j]! >= lengths[i * (m + 1) + j + 1]!) i++;
			else j++;

			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}
	return pairs;
}

/**
 * Plan the steps from `current` to `target` (equal lengths: the region's
 * rows from its top to the screen bottom). With `topIsScreenTop` no line is
 * ever deleted at region row 0: some terminals (Terminal.app) archive a
 * line deleted on the screen's first row into scrollback; a row that must
 * move up to row 0 is deleted from below it and rewritten there instead.
 * With `avoidDuplicates` a stale copy of a row further down is cleared before
 * the row is written, so no intermediate screen shows it twice; a frame the
 * terminal presents atomically (synchronized output) can skip that.
 */
export function planShift(
	current: readonly string[],
	target: readonly string[],
	{ topIsScreenTop, avoidDuplicates }: { readonly topIsScreenTop: boolean; readonly avoidDuplicates: boolean },
): ShiftStep[] {
	const length = target.length;
	// Simulated region: indexes into `current`, -1 for a blank row.
	const sim: number[] = current.map((_, index) => index);
	const steps: ShiftStep[] = [];
	const fill = (): void => {
		{
			const spin4 = (budget4: number): Break | undefined => {
				if (!(sim.length < length)) return BREAK;
				sim.push(-1);
				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			};
			unfold(() => spin4(64));
		}
	};
	each(matchRows(current, target), ([from, to]) => {
		const at = sim.indexOf(from);
		if (at < 0) return; // pushed off the bottom by an earlier insert
		if (at > to && to === 0 && topIsScreenTop) {
			// Delete rows 1..at (the row itself included); row 0 is rewritten below.
			sim.splice(1, at);
			fill();
			steps.push({ kind: "delete", row: 1, count: at });
		} else if (at > to) {
			sim.splice(to, at - to);
			fill();
			steps.push({ kind: "delete", row: to, count: at - to });
		} else if (at < to) {
			sim.splice(at, 0, ...Array.from({ length: to - at }, () => -1));
			sim.length = length;
			steps.push({ kind: "insert", row: at, count: to - at });
		}
	});
	const shown = (row: number): string => (sim[row]! < 0 ? "" : current[sim[row]!]!);
	{
		let cursor = 0;
		const spin6 = (row: number, budget5: number): Break | undefined => {
			if (!(row < length)) return BREAK;
			const text = target[row]!;
			if (shown(row) === text) {
				if (budget5 === 0) {
					cursor = row + 1;
					return;
				}
				return spin6(row + 1, budget5 - 1);
			}
			if (avoidDuplicates) {
				// A stale copy of this text further down goes first, so it never shows twice.
				{
					let other = row + 1;
					const spin5 = (budget6: number): Break | undefined => {
						if (!(other < length && text !== "")) return BREAK;
						if (shown(other) === text && target[other] !== text) {
							steps.push({ kind: "clear", row: other });
							sim[other] = -1;
						}

						other++;
						return budget6 === 0 ? undefined : spin5(budget6 - 1);
					};
					unfold(() => spin5(64));
				}
			}
			steps.push({ kind: "write", row });

			if (budget5 === 0) {
				cursor = row + 1;
				return;
			}
			return spin6(row + 1, budget5 - 1);
		};
		unfold(() => spin6(cursor, 64));
	}
	return steps;
}

/**
 * Detect a dominant vertical scroll within a sub-region `[top..bottom]` of equal-height screens.
 * Returns `{ top, bottom, delta }` (positive `delta` = content moved down, use `IL`;
 * negative `delta` = content moved up, use `DL`), or `undefined` when repainting is cheaper.
 */
export function planRegionScroll(
	current: readonly string[],
	target: readonly string[],
): { readonly top: number; readonly bottom: number; readonly delta: number } | undefined {
	const height = Math.min(current.length, target.length);
	let top = -1;
	let bottom = -1;
	let diffs = 0;
	{
		let cursor2 = 0;
		const spin7 = (i: number, budget7: number): Break | undefined => {
			if (!(i < height)) return BREAK;
			if (current[i] !== target[i]) {
				if (top === -1) top = i;
				bottom = i;
				diffs++;
			}

			if (budget7 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin7(i + 1, budget7 - 1);
		};
		unfold(() => spin7(cursor2, 64));
	}
	const span = bottom - top + 1;
	if (top < 0 || span < 4 || diffs < 4) return undefined;

	const maxShift = Math.floor(span / 2);
	const indexMap = new Map<string, number[]>();
	{
		let cursor3 = top;
		const spin8 = (i: number, budget8: number): Break | undefined => {
			if (!(i <= bottom)) return BREAK;
			const row = current[i]!;
			if (row === "") {
				if (budget8 === 0) {
					cursor3 = i + 1;
					return;
				}
				return spin8(i + 1, budget8 - 1);
			}
			let list = indexMap.get(row);
			if (!list) {
				list = [i];
				indexMap.set(row, list);
			} else if (list.length < 4) {
				list.push(i);
			}

			if (budget8 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin8(i + 1, budget8 - 1);
		};
		unfold(() => spin8(cursor3, 64));
	}

	const votes = new Map<number, number>();
	let bestDelta = 0;
	let bestVotes = 0;
	{
		let cursor4 = top;
		const spin9 = (j: number, budget9: number): Break | undefined => {
			if (!(j <= bottom)) return BREAK;
			const row = target[j]!;
			if (row === "") {
				if (budget9 === 0) {
					cursor4 = j + 1;
					return;
				}
				return spin9(j + 1, budget9 - 1);
			}
			const indices = indexMap.get(row);
			if (!indices) {
				if (budget9 === 0) {
					cursor4 = j + 1;
					return;
				}
				return spin9(j + 1, budget9 - 1);
			}
			each(indices, i => {
				const delta = j - i;
				if (delta === 0 || Math.abs(delta) > maxShift) return;
				const count = (votes.get(delta) ?? 0) + 1;
				votes.set(delta, count);
				if (count > bestVotes) {
					bestVotes = count;
					bestDelta = delta;
				}
			});

			if (budget9 === 0) {
				cursor4 = j + 1;
				return;
			}
			return spin9(j + 1, budget9 - 1);
		};
		unfold(() => spin9(cursor4, 64));
	}

	if (bestVotes < Math.max(4, Math.floor(span / 3))) return undefined;
	return { top, bottom, delta: bestDelta };
}
