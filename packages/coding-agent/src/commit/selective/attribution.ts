/**
 * Line-level ownership of a file's uncommitted changes, reconstructed from recorded edit snapshots.
 *
 * The caller describes the file's history as a chain of {@link Step}s from its HEAD content to its
 * worktree content: recorded edits carry the editing agent's id, and the stretches no record
 * explains carry a pseudo-actor ({@link PRE}, {@link GAP}, {@link TAIL}, {@link UNRECORDED}).
 * {@link attribute} replays the chain over a line list that keeps deleted lines as tombstones, so
 * every HEAD line and every worktree line keeps a position in one total order. That order is
 * what lets {@link buildContent} rebuild "HEAD plus only these changes" without patch offsets.
 *
 * {@link classify} then decides, for a set of agents in scope, which change lines are theirs,
 * which belong to someone else, and which need a human (or agent) decision.
 *
 * @example
 * ```ts
 * const edits = [{ actor: "AuthLoader", before: toLines(before), after: toLines(after) }];
 * const attribution = attribute(head, historySteps(head, edits, work), work);
 * const { status } = classify(attribution, new Set(["AuthLoader"]));
 * const committed = fromLines(buildContent(attribution, new Set(attribution.ops.filter(op => status[op.id] === "own").map(op => op.id))));
 * ```
 */
import { type DiffRun, diffLineRunsWithin } from "@swcstudio/continuum-natives";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	iterate,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

/** Lines already in the file (relative to HEAD) before its first recorded edit. */
export const PRE = "~pre";
/** Lines changed between two recorded edits by nobody on record (another process, a script, a formatter). */
export const GAP = "~gap";
/** Lines changed after the last recorded edit by nobody on record. */
export const TAIL = "~tail";
/** Lines of a file no record covers at all. */
export const UNRECORDED = "~none";
/** A net change whose ownership the edit replay cannot separate from already committed lines. */
export const REORDERED = "~reordered";
/** Inserter of lines present in HEAD. */
const HEAD = "~head";
/** Largest HEAD-side × worktree-side item product a cancellation window aligns; larger ones stay as replayed. */
const PAIRING_BUDGET = 250_000;
/**
 * Added plus removed lines up to which {@link changedRegions} diffs exactly. Myers takes
 * `O((N + M) · D)` synchronously on the JS thread, so an unbounded diff of a rewritten
 * generated file (≈190k lines) blocks input and timers for minutes; at this budget it
 * gives up within ~100 ms and the differing middle becomes one replaced block.
 */
const MAX_DIFF_EDITS = 4096;

/** True for the pseudo-actors that stand for "no recorded edit explains this". */
export function isPseudoActor(actor: string): boolean {
	return actor.startsWith("~");
}

/** Split file content into lines; `null` (absent file) has no lines, `""` has one empty line. */
export function toLines(text: string | null): string[] {
	return text === null ? [] : text.split("\n");
}

/** Inverse of {@link toLines}. */
export function fromLines(lines: readonly string[]): string | null {
	return lines.length === 0 ? null : lines.join("\n");
}

/** One content transition in a file's history. `before` must equal the previous step's `after`. */
export interface Step {
	/** Agent id, or a pseudo-actor. */
	actor: string;
	before: readonly string[];
	after: readonly string[];
}

/** A change line of the file's HEAD → worktree difference. */
export interface ChangeOp {
	/** Index into {@link Attribution.ops}. */
	id: number;
	kind: "+" | "-";
	text: string;
	/** Actor that inserted (`+`) or deleted (`-`) the line. */
	by: string;
	/** For `+`: actors whose lines this insertion replaced within its step; empty for pure insertions. */
	over: readonly string[];
	/** Actors whose replacement must be selected to locate this insertion. */
	placementDependencies?: readonly string[];
}

/** A contiguous region of change lines between unchanged HEAD lines. */
export interface Hunk {
	ops: ChangeOp[];
	/** 0-based HEAD line index where the region starts. */
	headStart: number;
	headCount: number;
	/** 0-based worktree line index where the region starts. */
	workStart: number;
	workCount: number;
}

interface Item {
	text: string;
	alive: boolean;
	/** HEAD line index for lines that are (or were) HEAD lines. */
	head?: number;
	/**
	 * Projection onto HEAD. Lines of one replacement share its interval, not arbitrary subintervals.
	 * A later insertion at its edge or inside it records placementDependencies ([] for an exact gap).
	 */
	span?: { start?: number; end?: number; placementDependencies?: readonly string[] };
	by: string;
	over: readonly string[];
	deletedBy?: string;
	/** Op id once ops are derived. */
	op?: number;
}

/** Result of {@link attribute}: ordered change ops plus the line order needed to rebuild content. */
export interface Attribution {
	readonly ops: readonly ChangeOp[];
	readonly hunks: readonly Hunk[];
	readonly items: readonly Item[];
}

/** A changed region between two line lists: `a[i1, i2)` became `b[j1, j2)`. */
export interface Region {
	i1: number;
	i2: number;
	j1: number;
	j2: number;
}

function linesEqual(a: readonly string[], b: readonly string[]): boolean {
	if (a === b) return true;
	if (a.length !== b.length) return false;
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Returned<boolean> | Break | undefined => {
			if (!(i < a.length)) return BREAK;
			if (a[i] !== b[i]) return returning(false);

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return true;
}

/** One recorded edit of a file, as content snapshots. */
export interface RecordedEdit {
	actor: string;
	before: readonly string[];
	after: readonly string[];
}

/**
 * Chain a file's recorded edits into contiguous {@link Step}s from `head` to `work`, filling the
 * stretches no record explains with {@link PRE}, {@link GAP}, and {@link TAIL} steps. A file
 * with no edits becomes one {@link UNRECORDED} step. Edits up to the latest recorded snapshot
 * equal to `head` are skipped: HEAD already holds them (they were committed meanwhile).
 */
export function historySteps(head: readonly string[], edits: readonly RecordedEdit[], work: readonly string[]): Step[] {
	const steps: Step[] = [];
	let current = head;
	{
		let cursor2 = firstUncommitted(head, edits);
		const spin2 = (index: number, budget2: number): Break | undefined => {
			if (!(index < edits.length)) return BREAK;
			const edit = edits[index];
			if (!linesEqual(current, edit.before)) {
				steps.push({ actor: index === 0 ? PRE : GAP, before: current, after: edit.before });
			}
			if (!linesEqual(edit.before, edit.after))
				steps.push({ actor: edit.actor, before: edit.before, after: edit.after });
			current = edit.after;

			if (budget2 === 0) {
				cursor2 = index + 1;
				return;
			}
			return spin2(index + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
	if (!linesEqual(current, work)) {
		steps.push({ actor: edits.length === 0 ? UNRECORDED : TAIL, before: current, after: work });
	}
	return steps;
}

/** Index of the first edit past the latest recorded snapshot equal to `head`; 0 when none is. */
function firstUncommitted(head: readonly string[], edits: readonly RecordedEdit[]): number {
	{
		let cursor3 = edits.length - 1;
		const spin3 = (index: number, budget3: number): Returned<number> | Break | undefined => {
			if (!(index >= 0)) return BREAK;
			if (linesEqual(edits[index].after, head)) return returning(index + 1);
			if (linesEqual(edits[index].before, head)) return returning(index);

			if (budget3 === 0) {
				cursor3 = index - 1;
				return;
			}
			return spin3(index - 1, budget3 - 1);
		};
		{
			const walked1 = unfold(() => spin3(cursor3, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return 0;
}

/**
 * Distant replacements can leave nearly the entire file between the first and last edit.
 * With d mismatches, replacing in place costs d deletions and d insertions. No shortest
 * script can therefore match lines more than d positions apart. If none of the mismatches
 * can match in that band, all other lines must pair in order, even among duplicates.
 */
function sparseReplacements(
	a: readonly string[],
	b: readonly string[],
	start: number,
	end: number,
): Region[] | undefined {
	const regions: Region[] = [];
	let d = 0;
	{
		let cursor4 = start;
		const spin4 = (i: number, budget4: number): Returned<Region[] | undefined> | Break | undefined => {
			if (!(i < end)) return BREAK;
			if (a[i] === b[i]) {
				if (budget4 === 0) {
					cursor4 = i + 1;
					return;
				}
				return spin4(i + 1, budget4 - 1);
			}
			d++;
			// Limit the band checks to linear work. Leave denser changes to the general diff.
			if (d * d > end - start) return returning(undefined);
			const last = regions.at(-1);
			if (last?.i2 === i) last.i2 = last.j2 = i + 1;
			else regions.push({ i1: i, i2: i + 1, j1: i, j2: i + 1 });

			if (budget4 === 0) {
				cursor4 = i + 1;
				return;
			}
			return spin4(i + 1, budget4 - 1);
		};
		{
			const walked2 = unfold(() => spin4(cursor4, 64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	{
		const walked5 = firstKernel(regions, ({ i1, i2 }): Returned<Region[] | undefined> | undefined => {
			{
				let cursor5 = i1;
				const spin6 = (i: number, budget5: number): Returned<Region[] | undefined> | Break | undefined => {
					if (!(i < i2)) return BREAK;
					// Myers has consumed the prefix, but an ambiguous match can extend into the suffix.
					const stop = Math.min(a.length, i + d + 1);
					{
						let cursor6 = Math.max(start, i - d);
						const spin5 = (j: number, budget6: number): Returned<Region[] | undefined> | Break | undefined => {
							if (!(j < stop)) return BREAK;
							if (a[i] === b[j] || b[i] === a[j]) return returning(undefined);

							if (budget6 === 0) {
								cursor6 = j + 1;
								return;
							}
							return spin5(j + 1, budget6 - 1);
						};
						{
							const walked3 = unfold(() => spin5(cursor6, 64));
							if (walked3 !== undefined && walked3 !== BREAK) return walked3;
						}
					}

					if (budget5 === 0) {
						cursor5 = i + 1;
						return;
					}
					return spin6(i + 1, budget5 - 1);
				};
				{
					const walked4 = unfold(() => spin6(cursor5, 64));
					if (walked4 !== undefined && walked4 !== BREAK) return walked4;
				}
			}
		});
		if (walked5) return walked5.value;
	}
	return regions;
}

/**
 * Changed regions between two line lists, in order (equal runs omitted). A middle needing more
 * than {@link MAX_DIFF_EDITS} added or removed lines is one region.
 */
export function changedRegions(a: readonly string[], b: readonly string[]): Region[] {
	if (a === b) return [];
	// Myers matches the common prefix before exploring any edits.
	const shorter = Math.min(a.length, b.length);
	let start = 0;
	{
		const spin7 = (budget7: number): Break | undefined => {
			if (!(start < shorter && a[start] === b[start])) return BREAK;
			start++;
			return budget7 === 0 ? undefined : spin7(budget7 - 1);
		};
		unfold(() => spin7(64));
	}
	if (start === shorter) {
		return a.length === b.length ? [] : [{ i1: start, i2: a.length, j1: start, j2: b.length }];
	}

	let i2 = a.length;
	let j2 = b.length;
	{
		const spin8 = (budget8: number): Break | undefined => {
			if (!(i2 > start && j2 > start && a[i2 - 1] === b[j2 - 1])) return BREAK;
			i2--;
			j2--;

			return budget8 === 0 ? undefined : spin8(budget8 - 1);
		};
		unfold(() => spin8(64));
	}
	if (i2 === j2) {
		const replacements = sparseReplacements(a, b, start, i2);
		if (replacements) return replacements;
	}
	const seen = new Set<string>();
	{
		let cursor7 = start;
		const spin9 = (i: number, budget9: number): Break | undefined => {
			if (!(i < i2)) return BREAK;
			seen.add(a[i]);
			if (budget9 === 0) {
				cursor7 = i + 1;
				return;
			}
			return spin9(i + 1, budget9 - 1);
		};
		unfold(() => spin9(cursor7, 64));
	}
	let shared = false;
	{
		let cursor8 = start;
		const spin10 = (j: number, budget10: number): Break | undefined => {
			if (!(j < j2 && !shared)) return BREAK;
			shared = seen.has(b[j]);
			if (budget10 === 0) {
				cursor8 = j + 1;
				return;
			}
			return spin10(j + 1, budget10 - 1);
		};
		unfold(() => spin10(cursor8, 64));
	}
	if (i2 < a.length) {
		{
			let cursor9 = start;
			const spin11 = (j: number, budget11: number): Break | undefined => {
				if (!(j < j2)) return BREAK;
				seen.add(b[j]);
				if (budget11 === 0) {
					cursor9 = j + 1;
					return;
				}
				return spin11(j + 1, budget11 - 1);
			};
			unfold(() => spin11(cursor9, 64));
		}
		// Trim the suffix only at a line absent from both middles. A match across that
		// boundary must skip its first suffix line and cannot tie matching the whole suffix.
		// Keep any ambiguous repeated lines in the diff so Myers still picks their positions.
		{
			const spin12 = (budget12: number): Break | undefined => {
				if (!(i2 < a.length && seen.has(a[i2]))) return BREAK;
				shared = true;
				i2++;
				j2++;

				return budget12 === 0 ? undefined : spin12(budget12 - 1);
			};
			unfold(() => spin12(64));
		}
	}
	// Without a possible match in the middle, every edit script is one changed region.
	if (!shared) return [{ i1: start, i2, j1: start, j2 }];
	const old = (start === 0 && i2 === a.length ? a : a.slice(start, i2)).join("\n");
	const now = (start === 0 && j2 === b.length ? b : b.slice(start, j2)).join("\n");
	const runs = diffLineRunsWithin(old, now, MAX_DIFF_EDITS);
	return runs ? runRegions(runs, start) : [{ i1: start, i2, j1: start, j2 }];
}

/**
 * {@link changedRegions} when the lists differ by at most `maxEdits` added or removed lines;
 * `undefined` for a larger rewrite, whose exact diff takes time quadratic in its size.
 */
export function changedRegionsWithin(
	a: readonly string[],
	b: readonly string[],
	maxEdits: number,
): Region[] | undefined {
	const trivial = emptySideRegions(a, b);
	if (trivial) return trivial;
	const runs = diffLineRunsWithin(a.join("\n"), b.join("\n"), maxEdits);
	return runs ? runRegions(runs) : undefined;
}

/** Regions when either list has no lines, which joined text cannot tell from one empty line. */
function emptySideRegions(a: readonly string[], b: readonly string[]): Region[] | undefined {
	if (a.length > 0 && b.length > 0) return undefined;
	return a.length === 0 && b.length === 0 ? [] : [{ i1: 0, i2: a.length, j1: 0, j2: b.length }];
}

function runRegions(runs: readonly DiffRun[], start = 0): Region[] {
	const regions: Region[] = [];
	let i = start;
	let j = start;
	let open: Region | undefined;
	each(runs, run => {
		if (!run.added && !run.removed) {
			if (open) regions.push(open);
			open = undefined;
			i += run.count;
			j += run.count;
			return;
		}
		open ??= { i1: i, i2: i, j1: j, j2: j };
		if (run.removed) {
			i += run.count;
			open.i2 = i;
		} else {
			j += run.count;
			open.j2 = j;
		}
	});
	if (open) regions.push(open);
	return regions;
}

/** Replay a boundary insertion around any HEAD lines already committed there. */
function replayRegions(
	items: readonly Item[],
	aliveAt: readonly number[],
	headLength: number,
	step: Step,
	visit: (region: Region & { leftAt: number; rightAt: number }) => void,
): void {
	each(changedRegions(step.before, step.after), region => {
		let leftAt = region.i1 === 0 ? -1 : aliveAt[region.i1 - 1];
		const rightAt = region.i2 === aliveAt.length ? items.length : aliveAt[region.i2];
		let next = region.j1;
		const left = items[leftAt];
		const right = items[rightAt];
		if (region.i1 === region.i2 && (left?.span || right?.span)) {
			const start = headEnd(left);
			const end = headStart(right, headLength);
			// Only a forward gap can contain committed lines between these neighbours. A
			// replacement's own tombstones (possibly with identical text) are outside it.
			const deleted: number[] = [];
			if (start !== undefined && end !== undefined && start < end) {
				{
					let cursor10 = leftAt + 1;
					const spin13 = (i: number, budget13: number): Break | undefined => {
						if (!(i < rightAt)) return BREAK;
						const { head, deletedBy } = items[i];
						if (head !== undefined && head >= start && head < end && (deletedBy === PRE || deletedBy === GAP)) {
							deleted.push(i);
						}

						if (budget13 === 0) {
							cursor10 = i + 1;
							return;
						}
						return spin13(i + 1, budget13 - 1);
					};
					unfold(() => spin13(cursor10, 64));
				}
			}
			if (deleted.length && deleted.length * (region.j2 - next) <= PAIRING_BUDGET) {
				const old = deleted.map(i => items[i].text);
				const changes = changedRegions(old, step.after.slice(next, region.j2));
				// The gaps between changes (including the trailing gap) restore committed lines.
				let i = 0;
				let j = next;
				const gap = (n: number): void => {
					const change = changes[n];
					const stop = change?.i1 ?? deleted.length;
					if (i < stop) {
						if (next < j) visit({ ...region, j1: next, j2: j, leftAt, rightAt: deleted[i] });
						next = j + (stop - i);
						{
							const spin14 = (budget14: number): Break | undefined => {
								if (!(i < stop)) return BREAK;
								items[deleted[i++]].alive = true;
								return budget14 === 0 ? undefined : spin14(budget14 - 1);
							};
							unfold(() => spin14(64));
						}
						leftAt = deleted[i - 1];
					}
					if (change) {
						i = change.i2;
						j = region.j1 + change.j2;
					}
				};
				iterate(
					0 as number,
					n => n <= changes.length,
					n => n + 1,
					gap,
				);
			}
		}
		if (next < region.j2 || region.i1 < region.i2) visit({ ...region, j1: next, leftAt, rightAt });
	});
}

function headEnd(left: Item | undefined): number | undefined {
	return !left ? 0 : left.head !== undefined ? left.head + 1 : left.span?.end;
}

function headStart(right: Item | undefined, headLength: number): number | undefined {
	return !right ? headLength : (right.head ?? right.span?.start);
}

/**
 * Replay `steps` over `head` and derive the HEAD → `work` change ops with their actors.
 * `headMoved`: a commit changed the file after its first recorded edit, so the {@link PRE} step
 * may undo committed lines rather than replay uncommitted ones.
 * @throws when the chain is not contiguous (a step's `before` differs from the running content)
 * or does not end at `work` — both mean the caller assembled the history wrongly.
 */
export function attribute(
	head: readonly string[],
	steps: readonly Step[],
	work: readonly string[],
	headMoved = false,
): Attribution {
	let items: Item[] = head.map((text, index) => ({ text, alive: true, head: index, by: HEAD, over: [] }));
	const aliveAt: number[] = [];
	steps.forEach((step, stepIndex) => {
		let live = 0;
		let index = 0;
		{
			const spin15 = (budget15: number): Break | undefined => {
				if (!(index < items.length)) return BREAK;
				const item = items[index];
				if (!item.alive) {
					index++;
					return budget15 === 0 ? undefined : spin15(budget15 - 1);
				}
				if (item.text !== step.before[live]) return BREAK;
				aliveAt[live++] = index;

				index++;
				return budget15 === 0 ? undefined : spin15(budget15 - 1);
			};
			unfold(() => spin15(64));
		}
		if (index !== items.length || live !== step.before.length) {
			throw new Error(`attribution chain broken at step ${stepIndex} (${step.actor})`);
		}
		aliveAt.length = live;
		const insertions: Array<{ at: number; items: Item[] }> = [];
		let addedCount = 0;
		replayRegions(items, aliveAt, head.length, step, region => {
			const over = new Set<string>();
			let dependencies: Set<string> | undefined;
			let orderedInsertion = region.i1 < region.i2;
			{
				let cursor11 = region.i1;
				const spin16 = (n: number, budget16: number): Break | undefined => {
					if (!(n < region.i2)) return BREAK;
					const item = items[aliveAt[n]];
					if (item.span?.placementDependencies) {
						each(item.span.placementDependencies, actor => {
							(dependencies ??= new Set()).add(actor);
						});
					} else {
						orderedInsertion = false;
					}
					item.alive = false;
					item.deletedBy = step.actor;
					over.add(item.by);

					if (budget16 === 0) {
						cursor11 = n + 1;
						return;
					}
					return spin16(n + 1, budget16 - 1);
				};
				unfold(() => spin16(cursor11, 64));
			}
			if (region.j2 === region.j1) return;
			let at = region.rightAt;
			let start: number | undefined;
			let end: number | undefined;
			if (region.i1 < region.i2) {
				const first = items[aliveAt[region.i1]];
				const last = items[aliveAt[region.i2 - 1]];
				start = first.head ?? first.span?.start;
				end = last.head !== undefined ? last.head + 1 : last.span?.end;
				at = aliveAt[region.i2 - 1] + 1;
			} else {
				const leftAt = region.leftAt;
				const left = items[leftAt];
				const right = items[at];
				if (left?.span || right?.span) {
					orderedInsertion = true;
					const leftEnd = headEnd(left);
					const rightStart = headStart(right, head.length);
					if (leftEnd !== undefined && leftEnd === rightStart) {
						// The two worktree neighbours meet at this HEAD gap. Keep the insertion on the
						// same side of the old body as it was on the new body.
						start = end = leftEnd;
						{
							let cursor12 = leftAt + 1;
							const spin17 = (i: number, budget17: number): Break | undefined => {
								if (!(i < at)) return BREAK;
								const headLine = items[i].head;
								if (headLine !== undefined && headLine >= leftEnd) {
									at = i;
									return BREAK;
								}

								if (budget17 === 0) {
									cursor12 = i + 1;
									return;
								}
								return spin17(i + 1, budget17 - 1);
							};
							unfold(() => spin17(cursor12, 64));
						}
					} else {
						// No single gap in HEAD: selecting the insertion depends on its surrounding edit.
						dependencies = new Set();
						each([left, right], neighbour => {
							if (!neighbour?.span) return;
							dependencies!.add(neighbour.by);
							each(neighbour.span.placementDependencies ?? [], actor => {
								dependencies!.add(actor);
							});
						});
						if (rightStart !== undefined && leftEnd !== undefined) {
							start = Math.min(rightStart, leftEnd);
							end = Math.max(rightStart, leftEnd);
						}
					}
				}
			}
			const actors = [...over];
			const placementDependencies = dependencies ? [...dependencies] : orderedInsertion ? [] : undefined;
			const span =
				placementDependencies || (start !== undefined && end !== undefined)
					? { start, end, placementDependencies }
					: undefined;
			const added = step.after.slice(region.j1, region.j2).map((text): Item => ({
				text,
				alive: true,
				by: step.actor,
				over: actors,
				span,
			}));
			insertions.push({ at, items: added });
			addedCount += added.length;
		});
		// Shift each intervening run once, backwards so no unread items get overwritten.
		// Spreading a large insertion into splice would overflow the argument stack.
		let end = items.length;
		items.length += addedCount;
		{
			let cursor13 = insertions.length - 1;
			const spin19 = (n: number, budget18: number): Break | undefined => {
				if (!(n >= 0)) return BREAK;
				const { at, items: added } = insertions[n];
				items.copyWithin(at + addedCount, at, end);
				addedCount -= added.length;
				{
					let i = 0;
					const spin18 = (budget19: number): Break | undefined => {
						if (!(i < added.length)) return BREAK;
						items[at + addedCount + i] = added[i];
						i++;
						return budget19 === 0 ? undefined : spin18(budget19 - 1);
					};
					unfold(() => spin18(64));
				}
				end = at;

				if (budget18 === 0) {
					cursor13 = n - 1;
					return;
				}
				return spin19(n - 1, budget18 - 1);
			};
			unfold(() => spin19(cursor13, 64));
		}
		items = cancelReinsertions(items);
	});
	const alive = items.filter(item => item.alive).map(item => item.text);
	if (!linesEqual(alive, work)) throw new Error("attribution chain does not end at the worktree content");
	const replay = deriveOps(items);
	// After HEAD advances independently, crossing equal lines can strand a deletion and its
	// reinsertion in different hunks. Selecting just one would commit a change neither side made.
	// A file that was only dirty before recording began has no committed lines to strand.
	if (!headMoved || steps[0]?.actor !== PRE || replay.ops.length === Math.abs(work.length - head.length)) {
		return replay;
	}
	return reconcileNetHunks(head, work, replay, changedRegions(head, work));
}

/** Keep a replayed hunk only where it spans exactly a net HEAD → worktree hunk and adds no line
 * a disputed hunk deletes (or deletes one it adds); offer every other net hunk whole, for explicit
 * review. Matching op counts or repeated text is not proof of who wrote a line. */
function reconcileNetHunks(
	head: readonly string[],
	work: readonly string[],
	replay: Attribution,
	regions: readonly Region[],
): Attribution {
	const byRange = new Map(replay.hunks.map(hunk => [`${hunk.headStart}:${hunk.workStart}`, hunk]));
	const kept = regions.map(r => {
		const hunk = byRange.get(`${r.i1}:${r.j1}`);
		return hunk && hunk.headCount === r.i2 - r.i1 && hunk.workCount === r.j2 - r.j1 ? hunk : undefined;
	});
	if (regions.length === replay.hunks.length && kept.every(hunk => hunk !== undefined)) return replay;
	// A kept hunk could pair a line with its stranded twin in a disputed hunk: a kept `+A` whose
	// `-A` goes to review, or a kept `-A` whose `+A` does. Such a hunk is disputed too. A line both
	// add (or both delete) is no twin, so shared blank lines and braces leave kept hunks alone.
	// Each pass disputes at least one more hunk, so this runs at most `regions.length` times.
	const disputedRemoved = new Set<string>();
	const disputedAdded = new Set<string>();
	const dispute = (r: Region) => {
		{
			let cursor14 = r.i1;
			const spin20 = (i: number, budget20: number): Break | undefined => {
				if (!(i < r.i2)) return BREAK;
				disputedRemoved.add(head[i]);
				if (budget20 === 0) {
					cursor14 = i + 1;
					return;
				}
				return spin20(i + 1, budget20 - 1);
			};
			unfold(() => spin20(cursor14, 64));
		}
		{
			let cursor15 = r.j1;
			const spin21 = (j: number, budget21: number): Break | undefined => {
				if (!(j < r.j2)) return BREAK;
				disputedAdded.add(work[j]);
				if (budget21 === 0) {
					cursor15 = j + 1;
					return;
				}
				return spin21(j + 1, budget21 - 1);
			};
			unfold(() => spin21(cursor15, 64));
		}
	};
	regions.forEach((r, n) => {
		if (!kept[n]) dispute(r);
	});
	unfold(() => {
		let grew = false;
		regions.forEach((r, n) => {
			if (kept[n]?.ops.some(op => (op.kind === "+" ? disputedRemoved : disputedAdded).has(op.text))) {
				kept[n] = undefined;
				dispute(r);
				grew = true;
			}
		});
		return grew ? undefined : BREAK;
	});
	const sources = replay.items.filter(item => item.op !== undefined);
	const result: Item[] = [];
	const base = { by: HEAD, over: [] };
	let i = 0;
	regions.forEach((r, n) => {
		{
			const spin22 = (budget22: number): Break | undefined => {
				if (!(i < r.i1)) return BREAK;
				result.push({ ...base, text: head[i], head: i, alive: true });
				i++;
				return budget22 === 0 ? undefined : spin22(budget22 - 1);
			};
			unfold(() => spin22(64));
		}
		const hunk = kept[n];
		if (hunk) {
			each(hunk.ops, op => {
				result.push(sources[op.id]);
			});
			i = r.i2;
			return;
		}
		{
			const spin23 = (budget23: number): Break | undefined => {
				if (!(i < r.i2)) return BREAK;
				result.push({ ...base, text: head[i], head: i, alive: false, deletedBy: REORDERED });
				i++;
				return budget23 === 0 ? undefined : spin23(budget23 - 1);
			};
			unfold(() => spin23(64));
		}
		{
			let cursor16 = r.j1;
			const spin24 = (j: number, budget24: number): Break | undefined => {
				if (!(j < r.j2)) return BREAK;
				result.push({ ...base, text: work[j], by: REORDERED, alive: true });
				if (budget24 === 0) {
					cursor16 = j + 1;
					return;
				}
				return spin24(j + 1, budget24 - 1);
			};
			unfold(() => spin24(cursor16, 64));
		}
	});
	{
		const spin25 = (budget25: number): Break | undefined => {
			if (!(i < head.length)) return BREAK;
			result.push({ ...base, text: head[i], head: i, alive: true });
			i++;
			return budget25 === 0 ? undefined : spin25(budget25 - 1);
		};
		unfold(() => spin25(64));
	}
	return deriveOps(result);
}

/** An unchanged HEAD line: present in HEAD and alive in the current content. */
function isAnchor(item: Item): boolean {
	return item.alive && item.head !== undefined;
}

/**
 * Turn a deleted HEAD line and an identical re-inserted line back into an unchanged HEAD line.
 * Happens when HEAD moved to include content the recorded history deleted and re-added (e.g. part
 * of the work was committed meanwhile, possibly only some of it). Run after every step, so a later
 * step that deletes the line again is recorded as that step's deletion of a HEAD line.
 *
 * A separately recorded insertion at a replacement boundary partitions these windows: identical
 * text beyond that boundary belongs to another edit and must not consume part of the insertion.
 *
 * Pairs are sought within each region between HEAD anchors, and across the anchors between two
 * regions when those may be what keeps a pair apart: the steps' diffs can place the same block at
 * different spots among repeated lines (`return;`, `}`), leaving its deletion before an anchor
 * and its re-insertion after it.
 */
function cancelReinsertions(items: Item[]): Item[] {
	const out: Item[] = [];
	let index = 0;
	{
		const spin30 = (budget26: number): Break | undefined => {
			if (!(index < items.length)) return BREAK;
			{
				if (isAnchor(items[index]) || isOrderedInsertion(items[index])) {
					out.push(items[index++]);
					return budget26 === 0 ? undefined : spin30(budget26 - 1);
				}
				const start = index;
				let end = regionEnd(items, start);
				const window = tally(items, start, end);
				{
					const spin28 = (budget27: number): Break | undefined => {
						if (!(end < items.length && window.texts.has(items[end].text))) return BREAK;
						{
							let next = end;
							{
								const spin26 = (budget28: number): Break | undefined => {
									if (!(next < items.length && isAnchor(items[next]))) return BREAK;
									next++;
									return budget28 === 0 ? undefined : spin26(budget28 - 1);
								};
								unfold(() => spin26(64));
							}
							if (next === items.length || isOrderedInsertion(items[next])) return BREAK;
							const nextEnd = regionEnd(items, next);
							const region = tally(items, next, nextEnd);
							// Pairing across the anchors shifts their first onto a line before it and their last onto
							// one after them; without such lines every anchor keeps pairing with itself.
							if (!region.texts.has(items[next - 1].text)) return BREAK;
							const anchors = next - end;
							const headCount = window.head + anchors + region.head;
							const workCount = window.work + anchors + region.work;
							if (headCount * workCount > PAIRING_BUDGET) return BREAK;
							window.head = headCount;
							window.work = workCount;
							{
								let cursor17 = end;
								const spin27 = (n: number, budget29: number): Break | undefined => {
									if (!(n < next)) return BREAK;
									window.texts.add(items[n].text);
									if (budget29 === 0) {
										cursor17 = n + 1;
										return;
									}
									return spin27(n + 1, budget29 - 1);
								};
								unfold(() => spin27(cursor17, 64));
							}
							each(region.texts, text => {
								window.texts.add(text);
							});
							end = nextEnd;
						}
						return budget27 === 0 ? undefined : spin28(budget27 - 1);
					};
					unfold(() => spin28(64));
				}
				// Distinct texts cannot pair. Most replay windows are single-line replacements.
				if (window.head && window.work && window.texts.size < window.head + window.work) {
					settleWindow(items, start, end, out);
				} else {
					{
						let cursor18 = start;
						const spin29 = (i: number, budget30: number): Break | undefined => {
							if (!(i < end)) return BREAK;
							out.push(items[i]);
							if (budget30 === 0) {
								cursor18 = i + 1;
								return;
							}
							return spin29(i + 1, budget30 - 1);
						};
						unfold(() => spin29(cursor18, 64));
					}
				}
				index = end;
			}
			return budget26 === 0 ? undefined : spin30(budget26 - 1);
		};
		unfold(() => spin30(64));
	}
	return out;
}

/** A separately recorded insertion is not a restoration of identical text across its boundary. */
function isOrderedInsertion(item: Item): boolean {
	return item.alive && item.span?.placementDependencies !== undefined;
}

/** End of the run before the next HEAD anchor or separately positioned insertion. */
function regionEnd(items: readonly Item[], start: number): number {
	let end = start;
	{
		const spin31 = (budget31: number): Break | undefined => {
			if (!(end < items.length && !isAnchor(items[end]) && !isOrderedInsertion(items[end]))) return BREAK;
			end++;
			return budget31 === 0 ? undefined : spin31(budget31 - 1);
		};
		unfold(() => spin31(64));
	}
	return end;
}

/** HEAD-side and worktree-side item counts of `items[start, end)`, and the texts of those items. */
function tally(items: readonly Item[], start: number, end: number): { head: number; work: number; texts: Set<string> } {
	const counts = { head: 0, work: 0, texts: new Set<string>() };
	{
		let cursor19 = start;
		const spin32 = (index: number, budget32: number): Break | undefined => {
			if (!(index < end)) return BREAK;
			const item = items[index];
			if (item.head !== undefined) counts.head++;
			if (item.alive) counts.work++;
			if (item.head !== undefined || item.alive) counts.texts.add(item.text);

			if (budget32 === 0) {
				cursor19 = index + 1;
				return;
			}
			return spin32(index + 1, budget32 - 1);
		};
		unfold(() => spin32(cursor19, 64));
	}
	return counts;
}

/**
 * Append `items[start, end)` to `out` with each deleted HEAD line paired to an identical
 * re-inserted line restored as one HEAD anchor. Anchors inside the window stay anchors but may
 * take over an equal HEAD line next to them, letting the pairs they separated meet. Every other
 * item moves between the restored anchors it falls between on its own side (HEAD order for
 * deleted HEAD lines, worktree order for the rest), so an unpaired deletion keeps its HEAD
 * position and a later step re-adding that line lands in the same region.
 */
function settleWindow(items: readonly Item[], start: number, end: number, out: Item[]): void {
	const headSide: Item[] = [];
	const workSide: Item[] = [];
	let deleted = false;
	let inserted = false;
	{
		let cursor20 = start;
		const spin33 = (index: number, budget33: number): Break | undefined => {
			if (!(index < end)) return BREAK;
			const item = items[index];
			if (item.head !== undefined) {
				headSide.push(item);
				deleted ||= !item.alive;
			}
			if (item.alive) {
				workSide.push(item);
				inserted ||= item.head === undefined;
			}

			if (budget33 === 0) {
				cursor20 = index + 1;
				return;
			}
			return spin33(index + 1, budget33 - 1);
		};
		unfold(() => spin33(cursor20, 64));
	}
	const pairs =
		deleted && inserted && headSide.length * workSide.length <= PAIRING_BUDGET ? alignSides(headSide, workSide) : [];
	if (pairs.length === 0) {
		{
			let cursor21 = start;
			const spin34 = (index: number, budget34: number): Break | undefined => {
				if (!(index < end)) return BREAK;
				out.push(items[index]);
				if (budget34 === 0) {
					cursor21 = index + 1;
					return;
				}
				return spin34(index + 1, budget34 - 1);
			};
			unfold(() => spin34(cursor21, 64));
		}
		return;
	}
	// segments[n] holds the unpaired items before restored anchor n; paired deletions are dropped.
	// Anchors always pair on both sides (see alignSides), so they leave only through their worktree side.
	const segments: Item[][] = Array.from({ length: pairs.length + 1 }, () => []);
	let headAt = 0;
	let workAt = 0;
	{
		let cursor22 = start;
		const spin35 = (index: number, budget35: number): Break | undefined => {
			if (!(index < end)) return BREAK;
			const item = items[index];
			if (item.head !== undefined) {
				if (pairs[headAt]?.[0] === item) headAt++;
				else segments[headAt].push(item);
			}
			if (item.alive) {
				if (pairs[workAt]?.[1] === item) workAt++;
				else if (item.head === undefined) segments[workAt].push(item);
			} else if (item.head === undefined) segments[workAt].push(item);

			if (budget35 === 0) {
				cursor22 = index + 1;
				return;
			}
			return spin35(index + 1, budget35 - 1);
		};
		unfold(() => spin35(cursor22, 64));
	}
	// An anchor can be the HEAD side of one pair and the worktree side of an earlier one.
	const heads = pairs.map(([del]) => del.head);
	pairs.forEach(([, add], n) => {
		each(segments[n], item => {
			out.push(item);
		});
		// The line is HEAD's now: editing it later must not count as building on its old inserter's work.
		add.head = heads[n];
		add.span = undefined;
		add.by = HEAD;
		out.push(add);
	});
	each(segments[pairs.length], item => {
		out.push(item);
	});
}

/**
 * Order-preserving pairs of equal-text HEAD-side and worktree-side items that cancel the most
 * changes while every anchor stays paired on both sides, with itself or an equal neighbour.
 * Weighting each anchor side above any count of cancellations makes keeping them all paired
 * (always possible: each anchor with itself) take precedence.
 */
function alignSides(head: readonly Item[], work: readonly Item[]): Array<[Item, Item]> {
	const anchorWeight = Math.min(head.length, work.length) + 1;
	const weight = (a: Item, b: Item) => 1 + (a.alive ? anchorWeight : 0) + (b.head !== undefined ? anchorWeight : 0);
	const table = Array.from({ length: head.length + 1 }, () => new Int32Array(work.length + 1));
	{
		let i = head.length - 1;
		const spin37 = (budget36: number): Break | undefined => {
			if (!(i >= 0)) return BREAK;
			{
				let j = work.length - 1;
				const spin36 = (budget37: number): Break | undefined => {
					if (!(j >= 0)) return BREAK;
					const skip = Math.max(table[i + 1][j], table[i][j + 1]);
					table[i][j] =
						head[i].text === work[j].text ? Math.max(skip, table[i + 1][j + 1] + weight(head[i], work[j])) : skip;

					j--;
					return budget37 === 0 ? undefined : spin36(budget37 - 1);
				};
				unfold(() => spin36(64));
			}

			i--;
			return budget36 === 0 ? undefined : spin37(budget36 - 1);
		};
		unfold(() => spin37(64));
	}
	const pairs: Array<[Item, Item]> = [];
	let i = 0;
	let j = 0;
	{
		const spin38 = (budget38: number): Break | undefined => {
			if (!(i < head.length && j < work.length)) return BREAK;
			if (head[i].text === work[j].text && table[i][j] === table[i + 1][j + 1] + weight(head[i], work[j])) {
				pairs.push([head[i], work[j]]);
				i++;
				j++;
			} else if (table[i + 1][j] >= table[i][j + 1]) i++;
			else j++;

			return budget38 === 0 ? undefined : spin38(budget38 - 1);
		};
		unfold(() => spin38(64));
	}
	return pairs;
}

function deriveOps(items: Item[]): Attribution {
	const ops: ChangeOp[] = [];
	const hunks: Hunk[] = [];
	let headLine = 0;
	let workLine = 0;
	let hunk: Hunk | undefined;
	each(items, item => {
		const anchor = isAnchor(item);
		const deletedHead = !item.alive && item.head !== undefined;
		const inserted = item.alive && item.head === undefined;
		if (anchor) {
			hunk = undefined;
			headLine++;
			workLine++;
			return;
		}
		if (!deletedHead && !inserted) return;
		if (!hunk) {
			hunk = { ops: [], headStart: headLine, headCount: 0, workStart: workLine, workCount: 0 };
			hunks.push(hunk);
		}
		const op: ChangeOp = deletedHead
			? {
					id: ops.length,
					kind: "-",
					text: item.text,
					by: item.deletedBy ?? UNRECORDED,
					over: [],
				}
			: {
					id: ops.length,
					kind: "+",
					text: item.text,
					by: item.by,
					over: item.over,
					placementDependencies: item.span?.placementDependencies,
				};
		item.op = op.id;
		ops.push(op);
		hunk.ops.push(op);
		if (deletedHead) {
			headLine++;
			hunk.headCount++;
		} else {
			workLine++;
			hunk.workCount++;
		}
	});
	return { ops, hunks, items };
}

/** Lines of HEAD with only the `selected` change ops applied, in recorded line order. */
export function buildContent(attribution: Attribution, selected: ReadonlySet<number>): string[] {
	const lines: string[] = [];
	each(attribution.items, item => {
		if (item.op === undefined) {
			if (item.alive && item.head !== undefined) lines.push(item.text);
			return;
		}
		const isSelected = selected.has(item.op);
		// A deleted HEAD line stays unless its deletion is selected; an added line appears only when selected.
		if (item.alive ? isSelected : !isSelected) lines.push(item.text);
	});
	return lines;
}

/** Ownership verdict for one change op relative to a scope. */
export type OpStatus = "own" | "other" | "review";

/** Why an op is not plainly own/other; drives the review explanation shown to the agent. */
export type ReviewReason =
	| { kind: "reordered" }
	/** An in-scope agent edited lines that out-of-scope actors added and never committed. */
	| { kind: "entangled"; with: readonly string[] }
	/** The insertion is inside a replacement with no corresponding gap in HEAD. */
	| { kind: "placement"; with: readonly string[] }
	/** An out-of-scope actor rewrote lines that in-scope agents wrote. */
	| { kind: "rewritten"; by: string }
	/** Shares a hunk with an op that needs review, so selecting it alone could split one change. */
	| { kind: "hunk" };

/** Per-op verdicts of {@link classify}. */
export interface Classification {
	status: OpStatus[];
	/** Set for every op whose status is `review`. */
	reasons: Map<number, ReviewReason>;
}

/**
 * Decide which change ops belong to the agents in `scope`.
 *
 * - Own: inserted or deleted by a scope agent.
 * - Review: a scope agent rewrote or inserted inside uncommitted work outside the scope, or
 *   someone outside the scope (another agent, or an unrecorded change such as a formatter) rewrote
 *   scope lines. Any review op puts its whole hunk in review.
 * - Other: everything else, including every change no recorded edit explains.
 */
export function classify(attribution: Attribution, scope: ReadonlySet<string>): Classification {
	const status: OpStatus[] = attribution.ops.map(() => "other");
	const reasons = new Map<number, ReviewReason>();
	const inScope = (actor: string) => scope.has(actor);
	each(attribution.hunks, hunk => {
		let review = false;
		each(hunk.ops, op => {
			if (op.by === REORDERED) {
				status[op.id] = "review";
				reasons.set(op.id, { kind: "reordered" });
				review = true;
				return;
			}
			if (inScope(op.by) && op.placementDependencies?.length) {
				const missing = op.placementDependencies.filter(actor => !inScope(actor));
				if (missing.length > 0) {
					status[op.id] = "review";
					reasons.set(op.id, { kind: "placement", with: missing });
					review = true;
					return;
				}
			}
			if (inScope(op.by)) {
				const foreign = op.over.filter(actor => actor !== HEAD && !inScope(actor));
				if (foreign.length > 0) {
					status[op.id] = "review";
					reasons.set(op.id, { kind: "entangled", with: [...new Set(foreign)] });
					review = true;
				} else {
					status[op.id] = "own";
				}
				return;
			}
			if (op.kind === "+" && op.over.some(inScope)) {
				status[op.id] = "review";
				reasons.set(op.id, { kind: "rewritten", by: op.by });
				review = true;
			}
		});
		if (!review) return;
		each(hunk.ops, op => {
			if (status[op.id] === "review") return;
			status[op.id] = "review";
			reasons.set(op.id, { kind: "hunk" });
		});
	});
	return { status, reasons };
}
