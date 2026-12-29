/**
 * The shaping cuts: runs of lines the agent has already seen, and windows of the lines Spotlight ranks highest within
 * a character budget. A window says why it showed or hid each line ({@link SpotlightReason}) and what it spent, for the result's
 * trace.
 */
import { reasonShows, type SpotlightReason } from "../../tools/details/spotlight";
import { MARKER, norm, pairKey, WITNESS_CHARS } from "./lines";
import type { SourcePeak } from "./view";
import type { Seen } from "./state";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

/**
 * Runs of ≥ `run` lines already seen in any of `seen`, in the order a text there holds them: each line came right
 * after the one before it in one text (short lines inside a run count only so), and a run starts and ends on a seen
 * line. A line dropped, moved or changed between two passages splits them. A line `keep` marks never counts as seen
 * and ends any run it is in. Neighbouring qualified runs share a marker, including an isolated brace or short block
 * opener between them; novel text such as a changed status stays visible.
 */
export function witnessedRuns(
	lines: readonly string[],
	seen: readonly Seen[],
	run: number,
	keep?: readonly boolean[],
): boolean[] {
	const mask = Array.from<boolean>({ length: lines.length }).fill(false);
	if (!seen.some(s => s.lines.size)) return mask;
	const keys = lines.map(norm);
	const seenLine = (key: string) => seen.some(s => s.lines.has(key));
	const seenPair = (pair: string) => seen.some(s => s.pairs.has(pair));
	const open = (i: number) => !keep?.[i] && !MARKER.test(lines[i]);
	{
		let i = 0;
		const spin2 = (budget2: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			{
				if (!open(i) || !seenLine(keys[i])) {
					i++;
					return budget2 === 0 ? undefined : spin2(budget2 - 1);
				}
				let last = i;
				let count = 1;
				// A pair names two lines of a seen text, so a line it reaches is seen or short.
				{
					let cursor = i + 1;
					const spin = (j: number, budget3: number): Break | undefined => {
						if (!(j < lines.length && open(j))) return BREAK;
						if (!seenPair(pairKey(keys[j - 1], keys[j]))) return BREAK;
						if (!seenLine(keys[j])) {
							if (budget3 === 0) {
								cursor = j + 1;
								return;
							}
							return spin(j + 1, budget3 - 1);
						}
						count++;
						last = j;

						if (budget3 === 0) {
							cursor = j + 1;
							return;
						}
						return spin(j + 1, budget3 - 1);
					};
					unfold(() => spin(cursor, 64));
				}
				if (count >= run) {
					const gap = keys[i - 1];
					if (
						mask[i - 2] &&
						open(i - 1) &&
						(BARE.test(gap) || (gap.length < WITNESS_CHARS && (!gap || gap.endsWith("{"))))
					) {
						mask[i - 1] = true;
					}
					mask.fill(true, i, last + 1);
				}
				i = last + 1;
			}
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	return mask;
}

/** Knobs of the valve window ({@link frameLines}). */
export interface WindowKnobs {
	budget: number;
	/** Lines shown on each side of a chosen line. */
	ctx: number;
	/** First and last lines reserved before ranking. */
	head: number;
	tail: number;
	/** Per line, its pipe table ({@link tableOf}): a row is priced and shown with the table's structure. */
	table: readonly number[];
	/** The Git file header each line needs, including both paths of a change. */
	diff?: readonly (DiffHeader | undefined)[];
	/** Per line, the section label it sits under ({@link labelsOf}). */
	labels?: readonly number[];
	/** Lines that may be chosen on their score (default: every open line); the frame and neighbours still show. */
	pick?: readonly boolean[];
	/** Peaks ranked in the original file, paired with their enclosing signature rows in this view. */
	source?: readonly SourcePeak[];
	/** Absent for unscored or uniform results, whose ordinary selection is final. */
	passages?: {
		peaks: readonly number[];
		named(line: number): boolean;
		/** Only unstructured results may spend extra space from the preview's savings. */
		previewChars?: number;
	};
}

/**
 * Which lines a window shows and why: `s` head, tail and markers, `a` chosen on its score, `c` a neighbour of a
 * chosen line or a lone gap filled, `b` hidden by the budget (`r`: already seen, never chosen). `used` is the
 * characters the window counted against its budget, `last` its last line chosen on score and what that cost.
 */
export interface Window {
	why: SpotlightReason[];
	budget: number;
	used: number;
	last?: { item: number; chars: number };
}

/** The density part shown in traces; the independent peak reserve uses the inspector's unsmoothed heat. */
export const DENSITY_PARTS = ["Spotlight ÷ length^¼"];

/** Ascending source-score order shared by peak selection and window density. */
export function scoreOrder(scores: readonly (number | null)[]): number[] {
	return [...scores.keys()].sort((a, b) => (scores[a] ?? 0) - (scores[b] ?? 0));
}

/** Density for the lexical window and its ascending score order, reused to find peaks without a second sort. */
export function rankLines(lines: readonly string[], scores: readonly (number | null)[]) {
	const order = scoreOrder(scores);
	const density = Array.from<number>({ length: lines.length });
	const denominator = Math.max(1, lines.length - 1);
	each(order.entries(), ([place, i]) => {
		density[i] = lines[i].trim() ? place / denominator / (lines[i].length + 1) ** 0.25 : -1;
	});
	return { density, order };
}

/** One gap marker's cost, roughly. */
const FRAME_MARKER = 40;
/** A line of brackets and separators alone (`{`, `};`, `)`), after any read prefix (`12|`, `12:`): no context. */
const BARE = /^\s*(?:\d+(?:#\w+)?[|:])?\s*[{}()[\];,]+\s*$/;

/** Context around a line, looking through a brace to the signature it belongs to. */
function neighborhood(lines: readonly string[], i: number, reach = 1): [number, number] {
	if (!reach) return [i, i];
	let lo = Math.max(0, i - reach);
	let hi = Math.min(lines.length - 1, i + reach);
	{
		const spin3 = (budget4: number): Break | undefined => {
			if (!(lo > 0 && BARE.test(lines[lo]))) return BREAK;
			lo--;
			return budget4 === 0 ? undefined : spin3(budget4 - 1);
		};
		unfold(() => spin3(64));
	}
	{
		const spin4 = (budget5: number): Break | undefined => {
			if (!(hi + 1 < lines.length && BARE.test(lines[hi]))) return BREAK;
			hi++;
			return budget5 === 0 ? undefined : spin4(budget5 - 1);
		};
		unfold(() => spin4(64));
	}
	return [lo, hi];
}

/** Price of the visible text plus one marker per contiguous omission. */
function footprint(width: readonly number[], why: readonly SpotlightReason[]): number {
	let chars = 0;
	{
		let cursor2 = 0;
		const spin5 = (i: number, budget6: number): Break | undefined => {
			if (!(i < why.length)) return BREAK;
			if (reasonShows(why[i])) chars += width[i] + 1;
			else if (i === 0 || reasonShows(why[i - 1])) chars += FRAME_MARKER;

			if (budget6 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin5(i + 1, budget6 - 1);
		};
		unfold(() => spin5(cursor2, 64));
	}
	return chars;
}

/**
 * Price of showing the hidden (`b`) lines of `unit` (ascending): their text plus the change in gap markers, as
 * {@link footprint} counts them. With `source`, only the lines it shows are priced.
 */
function marginal(
	width: readonly number[],
	why: readonly SpotlightReason[],
	unit: readonly number[],
	source?: readonly SpotlightReason[],
): number {
	const n = why.length;
	let cost = 0;
	let previous = -2;
	each(unit, j => {
		if (why[j] !== "b" || (source && !reasonShows(source[j]))) return;
		const left = j === 0 || previous === j - 1 || reasonShows(why[j - 1]);
		const right = j === n - 1 || reasonShows(why[j + 1]);
		cost += width[j] + 1 + (left === right ? (left ? -FRAME_MARKER : FRAME_MARKER) : 0);
		previous = j;
	});
	return cost;
}

/** A Markdown-style heading line (`# dir/`, `## file.ts`, `### Section`) and its level. */
const HEADING = /^(#{1,6}) \S/;
/** A pipe table's rule, under its column names (`| --- | ---: |`). */
const TABLE_RULE = /^\|(?:\s*:?---+:?\s*\|)+$/;

/**
 * Per line, the column-names line of the pipe table it belongs to; -1 outside tables. A table is its rows and its
 * structure: a Markdown heading right over it (blank lines between) that titles it, its column names and the rule
 * under them. Column names with no rows under them make no table.
 */
export function tableOf(lines: readonly string[]): number[] {
	const table = Array.from<number>({ length: lines.length }).fill(-1);
	let names = -1;
	{
		let i = 0;
		const spin7 = (budget7: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const row = lines[i].trim();
			if (!row.startsWith("|")) names = -1;
			else if (i && TABLE_RULE.test(row) && lines[i - 1].trimStart().startsWith("|")) names = i - 1;
			else if (names >= 0) {
				// The first row claims the structure over it.
				if (table[names + 1] !== names) {
					let title = names - 1;
					{
						const spin6 = (budget8: number): Break | undefined => {
							if (!(title >= 0 && !lines[title].trim())) return BREAK;
							title--;
							return budget8 === 0 ? undefined : spin6(budget8 - 1);
						};
						unfold(() => spin6(64));
					}
					table.fill(names, title >= 0 && HEADING.test(lines[title]) ? title : names, names + 2);
				}
				table[i] = names;
			}

			i++;
			return budget7 === 0 ? undefined : spin7(budget7 - 1);
		};
		unfold(() => spin7(64));
	}
	return table;
}

/**
 * Whether line `i` is a table's structure ({@link tableOf}): its title, the blank lines under it, column names or rule.
 * Structure says what the rows hold, so it is never chosen on its own: it shows, and is charged, with a row.
 */
export function tableStructure(table: readonly number[], i: number): boolean {
	const names = table[i];
	return names >= 0 && i <= names + 1;
}

interface DiffHeader {
	start: number;
	end: number;
}

const DIFF_METADATA =
	/^(?:index [\da-f]+\.\.[\da-f]+(?: [0-7]{6})?|(?:dis)?similarity index \d{1,3}%|(?:new file|deleted file|old|new) mode [0-7]{6}|(?:rename|copy) (?:from|to) .+)$/;

/** A Git file's paths belong together, even when a previous call showed them but not the change under them. */
export function diffHeaders(lines: readonly string[], witnessed: boolean[]): (DiffHeader | undefined)[] | undefined {
	const first = lines.findIndex(line => line.startsWith("diff --git "));
	if (first < 0) return undefined;
	const headers = Array.from<DiffHeader | undefined>({ length: lines.length });
	let header: DiffHeader | undefined;
	let allSeen = false;
	let remaining = 0;
	let binaryBlocks = 0;
	{
		let i = first;
		const spin9 = (budget9: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			if (lines[i].startsWith("diff --git ")) {
				let end = i;
				// At most two modes, similarity, two rename/copy paths and an index line.
				{
					const spin8 = (budget10: number): Break | undefined => {
						if (!(end - i < 6 && DIFF_METADATA.test(lines[end + 1] ?? ""))) return BREAK;
						end++;
						return budget10 === 0 ? undefined : spin8(budget10 - 1);
					};
					unfold(() => spin8(64));
				}
				// Only a pair before the hunk names files. A deletion and addition inside it can also read `---` / `+++`.
				if (lines[end + 1]?.startsWith("--- ") && lines[end + 2]?.startsWith("+++ ")) end += 2;
				if (lines[end + 1]?.startsWith("Binary files ") || lines[end + 1] === "GIT binary patch") end++;
				header = { start: i, end };
				allSeen = true;
				remaining = 0;
				binaryBlocks = 0;
			} else if (header && i > header.end) {
				// A following command (e.g. git status --short) can start with a patch prefix too.
				const line = lines[i];
				if (lines[header.end] === "GIT binary patch") {
					// Forward and reverse blocks each have a size line, base85 rows and a blank terminator.
					if (i === header.end + 1 || lines[i - 1] === "") {
						if (binaryBlocks < 2 && /^(?:literal|delta) \d+$/.test(line)) binaryBlocks++;
						else header = undefined;
					} else if (line && !/^[A-Za-z](?:[!-~]{5}){1,13}$/.test(line)) header = undefined;
				} else if (line.startsWith("@@ ")) {
					// Context consumes a line on both sides, additions and deletions on just one.
					const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
					if (hunk) remaining = Number(hunk[1] ?? 1) + Number(hunk[2] ?? 1);
					else header = undefined;
				} else if (remaining > 0 && (line[0] === "+" || line[0] === "-")) {
					remaining--;
				} else if (remaining > 0 && (line[0] === " " || line === "")) {
					// diff.suppressBlankEmpty omits the space on empty context lines.
					remaining -= 2;
				} else if (!line.startsWith("\\ ")) {
					header = undefined;
				}
			}
			if (!header) {
				i++;
				return budget9 === 0 ? undefined : spin9(budget9 - 1);
			}
			headers[i] = header;
			if (allSeen && !witnessed[i]) {
				witnessed.fill(false, header.start, header.end + 1);
				allSeen = false;
			}

			i++;
			return budget9 === 0 ? undefined : spin9(budget9 - 1);
		};
		unfold(() => spin9(64));
	}
	return headers;
}

/** The line a script prints above a section (`== a.ts`), or `head` and `tail` above each file (`==> a.log <==`). */
const LABEL = /^={2,}>? ?[^\s=>]/;

/**
 * Per line, the label of the section it sits under (a label's own is itself); -1 for blank lines and lines above the
 * first label. A label an earlier result showed is far from the new lines it names here, so it no longer counts as seen.
 */
export function labelsOf(lines: readonly string[], witnessed: boolean[]): number[] | undefined {
	let label = -1;
	const labels = lines.map((line, i) => {
		if (LABEL.test(line)) label = i;
		if (label < 0 || !line.trim()) return -1;
		if (!witnessed[i]) witnessed[label] = false;
		return label;
	});
	return label < 0 ? undefined : labels;
}

/**
 * The lines showing `lo..hi` takes, ascending: section label, file or table headers above the range, then the range,
 * completing any file header it ends in. Unlike column names, a file name can itself be what the call asks for.
 */
function passage({ table, diff, labels }: WindowKnobs, lo: number, hi: number): number[] {
	const unit: number[] = [];
	let label = -1;
	{
		let cursor3 = lo;
		const spin10 = (j: number, budget11: number): Break | undefined => {
			if (!(labels && label < 0 && j <= hi)) return BREAK;
			label = labels[j];
			if (budget11 === 0) {
				cursor3 = j + 1;
				return;
			}
			return spin10(j + 1, budget11 - 1);
		};
		unfold(() => spin10(cursor3, 64));
	}
	if (label >= 0 && label < lo) unit.push(label);
	const first = diff?.[lo];
	if (first) {
		let cursor4 = first.start;
		const spin11 = (j: number, budget12: number): Break | undefined => {
			if (!(j < lo && j <= first.end)) return BREAK;
			unit.push(j);
			if (budget12 === 0) {
				cursor4 = j + 1;
				return;
			}
			return spin11(j + 1, budget12 - 1);
		};
		unfold(() => spin11(cursor4, 64));
	}
	const last = diff?.[hi];
	if (last && last.end > hi) hi = last.end;
	{
		let cursor5 = lo;
		const spin14 = (j: number, budget13: number): Break | undefined => {
			if (!(j <= hi)) return BREAK;
			const names = table[j];
			if (names < 0 || j <= names + 1) {
				if (budget13 === 0) {
					cursor5 = j + 1;
					return;
				}
				return spin14(j + 1, budget13 - 1);
			}
			let top = names;
			{
				const spin12 = (budget14: number): Break | undefined => {
					if (!(top > 0 && table[top - 1] === names)) return BREAK;
					top--;
					return budget14 === 0 ? undefined : spin12(budget14 - 1);
				};
				unfold(() => spin12(64));
			}
			{
				let cursor6 = top;
				const spin13 = (s: number, budget15: number): Break | undefined => {
					if (!(s < lo && s <= names + 1)) return BREAK;
					unit.push(s);
					if (budget15 === 0) {
						cursor6 = s + 1;
						return;
					}
					return spin13(s + 1, budget15 - 1);
				};
				unfold(() => spin13(cursor6, 64));
			}
			return BREAK;
		};
		unfold(() => spin14(cursor5, 64));
	}
	{
		let cursor7 = lo;
		const spin15 = (j: number, budget16: number): Break | undefined => {
			if (!(j <= hi)) return BREAK;
			unit.push(j);
			if (budget16 === 0) {
				cursor7 = j + 1;
				return;
			}
			return spin15(j + 1, budget16 - 1);
		};
		unfold(() => spin15(cursor7, 64));
	}
	return unit;
}

/**
 * The valve's frame within `budget`. `width[i]` is line i's shown size; lines with `skip` set (already seen) are never
 * chosen. The first and last open lines first, then best-first by `scores` with neighbours; a table row brings its
 * table's structure, charged with it.
 */
export function frameLines(
	width: readonly number[],
	lines: readonly string[],
	skip: readonly boolean[],
	scores: readonly number[],
	k: WindowKnobs,
): Window {
	const n = lines.length;
	const why = Array.from({ length: n }, (_, i): SpotlightReason => (skip[i] ? "r" : "b"));
	const open = [...lines.keys()].filter(i => !skip[i]);
	let used = 0;
	let last: Window["last"];
	const take = (i: number, reason: SpotlightReason) => {
		if (why[i] !== "b") return;
		why[i] = reason;
		used += width[i] + 1;
	};
	const hidden = (unit: readonly number[]) => {
		let chars = 0;
		each(unit, j => {
			if (why[j] === "b") chars += width[j] + 1;
		});
		return chars;
	};
	const head = open.slice(0, k.head);
	const tail = open.slice(-k.tail);
	// A frame row can bring a long label: leave a third of the window to the lines the call asks for and their labels.
	const frameBudget = k.labels ? (k.budget * 2) / 3 : k.budget;
	// Reserve unrelated output, the last line first, before a long rename can spend its share of the frame.
	each([...tail.toReversed(), ...head], i => {
		if (k.diff?.[i]) return;
		const unit = passage(k, i, i);
		if (k.labels && used + hidden(unit) > frameBudget) return;
		each(unit, j => {
			take(j, "s");
		});
	});
	if (k.diff) {
		each([...head, ...tail], i => {
			if (!k.diff![i] || why[i] !== "b") return;
			const unit = passage(k, i, i);
			if (used + hidden(unit) > frameBudget) return;
			each(unit, j => {
				take(j, "s");
			});
		});
	}
	const order = open
		.filter(i => why[i] === "b" && lines[i].trim() && k.pick?.[i] !== false && !tableStructure(k.table, i))
		.sort((a, b) => scores[b] - scores[a] || a - b);
	firstKernel(order, i => {
		if (why[i] !== "b") return;
		let unit = passage(k, ...neighborhood(lines, i, k.ctx));
		let cost = FRAME_MARKER + hidden(unit);
		if (used + cost > k.budget) {
			unit = passage(k, i, i);
			cost = FRAME_MARKER + hidden(unit);
			if (used + cost > k.budget) return;
		}
		each(unit, j => {
			take(j, j === i ? "a" : tableStructure(k.table, j) ? "s" : "c");
		});
		used += FRAME_MARKER;
		last = { item: i, chars: cost };
		if (used >= k.budget) return BREAK;
	});
	fillSmallGaps(width, why);
	const compact: Window = { why, used, last, budget: k.budget };
	let chosen = compact;
	if (k.passages?.peaks.length) {
		const { named, previewChars } = k.passages;
		// A table's structure shows with its rows, never as a passage of its own.
		const peaks = k.passages.peaks.filter(i => !tableStructure(k.table, i));
		if (previewChars !== undefined && coverHotPassages(compact, lines, width, k, peaks, previewChars)) {
			return compact;
		}
		chosen = exchangePassages(compact, lines, width, k, scores, peaks, named);
	}
	if (k.source?.length) chosen = sourcePassages(chosen, lines, width, scores, k.source, k.passages?.peaks, k.labels);
	if (chosen !== compact) {
		{
			let i = 0;
			const spin16 = (budget17: number): Break | undefined => {
				if (!(i < n)) return BREAK;
				if (skip[i] && chosen.why[i] === "b") chosen.why[i] = "r";
				i++;
				return budget17 === 0 ? undefined : spin16(budget17 - 1);
			};
			unfold(() => spin16(64));
		}
	}
	return chosen;
}

/**
 * The outline already paid for a skeleton. Exchange its visible text for source-ranked passages, buying the
 * center, its immediate neighbours and its enclosing declaration as one unit. Shared rows are charged once.
 */
function sourcePassages(
	compact: Window,
	lines: readonly string[],
	width: readonly number[],
	priority: readonly number[],
	peaks: readonly SourcePeak[],
	viewPeaks?: readonly number[],
	labels?: readonly number[],
): Window {
	const prior = compact.why;
	const n = prior.length;
	const bounds = (i: number): [number, number] => [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
	const complete = (p: SourcePeak) => {
		const [lo, hi] = bounds(p.line);
		{
			let i = lo;
			{
				const walked = unfold(() => {
					if (!(i <= hi)) return BREAK;
					if (prior[i] === "b") return returning(false);
					i++;
				});
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		{
			let i = p.head;
			{
				const walked1 = unfold(() => {
					if (!(i <= p.headEnd)) return BREAK;
					if (!reasonShows(prior[i])) return returning(false);
					i++;
				});
				if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
			}
		}
		return true;
	};
	if (peaks.every(complete)) return compact;

	const owner = new Map(peaks.map(p => [p.line, p]));
	const why = prior.map((r): SpotlightReason => (r === "r" ? "r" : "b"));
	let last: Window["last"];
	let used = FRAME_MARKER;
	let limit = compact.budget;
	// Price new rows and the change in the number of hidden runs, regardless of insertion order.
	const pending = new Map<number, SpotlightReason>();
	const offer = (lo: number, hi: number, center: number, source?: readonly SpotlightReason[]) => {
		pending.clear();
		// A source peak may also be restored as an incumbent seed: its qualifier is not optional there either.
		if (owner.has(center)) {
			const [before, after] = bounds(center);
			{
				let cursor8 = before;
				const spin17 = (j: number, budget18: number): Break | undefined => {
					if (!(j <= after)) return BREAK;
					if (why[j] === "b") pending.set(j, "c");
					if (budget18 === 0) {
						cursor8 = j + 1;
						return;
					}
					return spin17(j + 1, budget18 - 1);
				};
				unfold(() => spin17(cursor8, 64));
			}
		}
		{
			let cursor9 = lo;
			const spin18 = (i: number, budget19: number): Break | undefined => {
				if (!(i <= hi)) return BREAK;
				if (why[i] === "r" || (source && !reasonShows(source[i]))) {
					if (budget19 === 0) {
						cursor9 = i + 1;
						return;
					}
					return spin18(i + 1, budget19 - 1);
				}
				if (why[i] === "b") pending.set(i, source?.[i] ?? (i === center ? "a" : "c"));

				if (budget19 === 0) {
					cursor9 = i + 1;
					return;
				}
				return spin18(i + 1, budget19 - 1);
			};
			unfold(() => spin18(cursor9, 64));
		}
		// A neighbour may itself belong to a different declaration, or a signature may itself have scored hot.
		each(pending.keys(), i => {
			const p = owner.get(i);
			if (p) {
				let cursor10 = p.head;
				const spin19 = (j: number, budget20: number): Break | undefined => {
					if (!(j <= p.headEnd)) return BREAK;
					if (!reasonShows(why[j]) && !pending.has(j)) pending.set(j, "s");

					if (budget20 === 0) {
						cursor10 = j + 1;
						return;
					}
					return spin19(j + 1, budget20 - 1);
				};
				unfold(() => spin19(cursor10, 64));
			}
		});
		if (labels) {
			each(pending.keys(), i => {
				const label = labels[i];
				if (label >= 0 && why[label] === "b" && !pending.has(label)) pending.set(label, "s");
			});
		}
		let cost = 0;
		each(pending.keys(), i => {
			const left = i === 0 || reasonShows(why[i - 1]) || pending.has(i - 1);
			const right = i + 1 === n || reasonShows(why[i + 1]);
			cost += width[i] + 1 + (left === right ? (left ? -FRAME_MARKER : FRAME_MARKER) : 0);
		});
		if (used + cost > limit) return false;
		each(pending, ([i, reason]) => {
			why[i] = reason;
		});
		if (pending.get(center) === "a") last = { item: center, chars: Math.max(width[center] + 1, cost) };
		used += cost;
		return true;
	};
	let visibleChars = 0;
	let gaps = 0;
	const retained: number[] = [];
	{
		let cursor11 = 0;
		const spin20 = (i: number, budget21: number): Break | undefined => {
			if (!(i < n)) return BREAK;
			if (!reasonShows(prior[i])) {
				if (!i || reasonShows(prior[i - 1])) gaps++;
				{
					if (budget21 === 0) {
						cursor11 = i + 1;
						return;
					}
					return spin20(i + 1, budget21 - 1);
				}
			}
			visibleChars += width[i] + 1;
			retained.push(i);
			if (prior[i] === "s" || priority[i] >= 20) offer(i, i, i, prior);

			if (budget21 === 0) {
				cursor11 = i + 1;
				return;
			}
			return spin20(i + 1, budget21 - 1);
		};
		unfold(() => spin20(cursor11, 64));
	}
	// Fragmented source snippets need more gap markers. Pay those from the previous window's text allowance.
	limit = Math.max(used, Math.min(limit, visibleChars + gaps * (FRAME_MARKER / 2)));
	each(peaks, p => {
		if (complete(p)) offer(...bounds(p.line), p.line, prior);
	});
	const bids: { line: number; price: number }[] = [];
	const bid = (line: number, head: number, headEnd: number) => {
		const [lo, hi] = bounds(line);
		let price = 0;
		{
			let cursor12 = head;
			const spin21 = (j: number, budget22: number): Break | undefined => {
				if (!(j <= headEnd)) return BREAK;
				if (!reasonShows(why[j])) price += width[j] + 1;
				if (budget22 === 0) {
					cursor12 = j + 1;
					return;
				}
				return spin21(j + 1, budget22 - 1);
			};
			unfold(() => spin21(cursor12, 64));
		}
		{
			let cursor13 = lo;
			const spin22 = (j: number, budget23: number): Break | undefined => {
				if (!(j <= hi)) return BREAK;
				if ((j < head || j > headEnd) && why[j] === "b") price += width[j] + 1;
				if (budget23 === 0) {
					cursor13 = j + 1;
					return;
				}
				return spin22(j + 1, budget23 - 1);
			};
			unfold(() => spin22(cursor13, 64));
		}
		if (price) bids.push({ line, price: bids.length ? price : 0 });
	};
	each(peaks, p => {
		bid(p.line, p.head, p.headEnd);
	});
	each(viewPeaks ?? [], i => {
		if (!owner.has(i)) bid(i, i, i);
	});
	each(
		bids.sort((a, b) => a.price - b.price),
		({ line }) => {
			offer(...bounds(line), line);
		},
	);
	retained.sort((a, b) => Number(prior[b] === "a") - Number(prior[a] === "a") || priority[b] - priority[a]);
	each(retained, i => {
		if (why[i] !== "b") return;
		if (
			(MARKER.test(lines[i]) || prior[i] === "c") &&
			!(i > 0 && reasonShows(why[i - 1])) &&
			!(i + 1 < n && reasonShows(why[i + 1]))
		)
			return;
		if (!offer(...neighborhood(lines, i, prior[i] === "a" ? 1 : 0), i, prior)) offer(i, i, i, prior);
	});
	return { why, last, used, budget: compact.budget };
}

/**
 * Complete missing peak passages by trading out ordinary text, not by growing the window. Keep the prior frame,
 * visible targets and already-shown context of visible peaks. At most half the priced window pays for new text;
 * any leftover space goes back to the compact selection, not unrelated new lines. A table's structure stays only
 * with a row that needs it.
 */
function exchangePassages(
	initial: Window,
	lines: readonly string[],
	width: readonly number[],
	k: WindowKnobs,
	scores: readonly number[],
	peaks: readonly number[],
	named: (line: number) => boolean,
): Window {
	const prior = initial.why;
	const n = lines.length;
	const why = prior.map((reason): SpotlightReason => (reason === "r" ? "r" : "b"));
	const restore = (unit: readonly number[]) => {
		each(unit, j => {
			if (reasonShows(prior[j])) why[j] = prior[j];
		});
	};
	const retained: number[] = [];
	{
		let cursor14 = 0;
		const spin23 = (i: number, budget24: number): Break | undefined => {
			if (!(i < n)) return BREAK;
			if (!reasonShows(prior[i]) || tableStructure(k.table, i)) {
				if (budget24 === 0) {
					cursor14 = i + 1;
					return;
				}
				return spin23(i + 1, budget24 - 1);
			}
			retained.push(i);
			if (named(i)) restore(passage(k, ...neighborhood(lines, i, prior[i] === "a" ? 1 : 0)));
			else if (prior[i] === "s") restore(passage(k, i, i));

			if (budget24 === 0) {
				cursor14 = i + 1;
				return;
			}
			return spin23(i + 1, budget24 - 1);
		};
		unfold(() => spin23(cursor14, 64));
	}
	const bids: { line: number; unit: number[]; priority: number }[] = [];
	each(peaks, line => {
		const unit = passage(k, ...neighborhood(lines, line));
		if (reasonShows(prior[line])) restore(unit);
		let missing = 0;
		each(unit, j => {
			if (prior[j] === "b") missing += width[j] + 1;
		});
		// Give the highest-ranked missing passage first refusal; then prefer cheap completions, breaking ties by rank.
		if (missing) bids.push({ line, unit, priority: bids.length ? missing : 0 });
	});
	if (!bids.length) return initial;
	const limit = Math.min(footprint(width, prior), initial.budget);
	let used = footprint(width, why);
	if (used >= limit) return initial;

	let newChars = 0;
	let last = initial.last;
	each(
		bids.sort((a, b) => a.priority - b.priority),
		({ line, unit }) => {
			let fresh = 0;
			each(unit, j => {
				if (why[j] === "b" && prior[j] === "b") fresh += width[j] + 1;
			});
			if (!fresh || newChars + fresh > limit / 2) return;
			const cost = marginal(width, why, unit);
			if (used + cost > limit) return;
			newChars += fresh;
			used += cost;
			if (why[line] === "b") last = { item: line, chars: Math.max(width[line] + 1, cost) };
			each(unit, j => {
				if (why[j] !== "b") return;
				why[j] = reasonShows(prior[j]) ? prior[j] : j === line ? "a" : tableStructure(k.table, j) ? "s" : "c";
			});
		},
	);
	if (!newChars) return initial;
	retained.sort((a, b) => Number(prior[b] === "a") - Number(prior[a] === "a") || scores[b] - scores[a]);
	each(retained, i => {
		if (reasonShows(why[i])) return;
		// A context line whose whole passage is gone need not start a new island.
		if (prior[i] === "c" && !(i > 0 && reasonShows(why[i - 1])) && !(i + 1 < n && reasonShows(why[i + 1]))) return;
		let unit = passage(k, ...neighborhood(lines, i, prior[i] === "a" ? 1 : 0));
		let cost = marginal(width, why, unit, prior);
		if (used + cost > limit) {
			unit = passage(k, i, i);
			cost = marginal(width, why, unit, prior);
			if (used + cost > limit) return;
		}
		restore(unit);
		used += cost;
	});
	return { why, used, budget: initial.budget, last: last && why[last.item] === "a" ? last : undefined };
}

/** Rendered width at which a missed peak justifies checking the larger allowance. */
const MIN_PEAK_WIDTH = 4 * FRAME_MARKER;
/** Delimiters may supply context; they do not qualify as independent evidence. */
const SEPARATOR = /^(?:```[\w-]*|[{}()[\];,.*|:=+\-•…`\s]*)$/;

/** An island containing nothing but gap decoration can be merged into the surrounding omission. */
const DECORATION = /^(?:\.{3}|…|- •|---)?$/;

/** Fold a shown island containing only dividers into its surrounding gap, after structural context is complete. */
export function foldDividers(window: Window, lines: readonly string[]): void {
	{
		let i = 0;
		const spin25 = (budget25: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			{
				if (!reasonShows(window.why[i])) {
					i++;
					return budget25 === 0 ? undefined : spin25(budget25 - 1);
				}
				let j = i;
				let empty = true;
				{
					const spin24 = (budget26: number): Break | undefined => {
						if (!(j < lines.length && reasonShows(window.why[j]))) return BREAK;
						if (empty && (window.why[j] === "s" || !DECORATION.test(lines[j].trim()))) empty = false;
						j++;

						return budget26 === 0 ? undefined : spin24(budget26 - 1);
					};
					unfold(() => spin24(64));
				}
				if (empty) {
					window.why.fill("b", i, j);
					if (window.last && window.last.item >= i && window.last.item < j) delete window.last;
				}
				i = j;
			}
			return budget25 === 0 ? undefined : spin25(budget25 - 1);
		};
		unfold(() => spin25(64));
	}
}

/** Scorable, unseen content in the inspector's highest heat bucket; equal scores share a percentile. */
export function peakLines(
	lines: readonly string[],
	skip: readonly boolean[] | undefined,
	spot: readonly (number | null)[],
	order: readonly number[],
): number[] {
	const scored = order.filter(i => spot[i] !== null);
	const peaks: number[] = [];
	{
		let end = scored.length;
		const spin28 = (budget27: number): Break | undefined => {
			if (!(end > 0)) return BREAK;
			let a = end - 1;
			{
				const spin26 = (budget28: number): Break | undefined => {
					if (!(a > 0 && spot[scored[a - 1]] === spot[scored[end - 1]])) return BREAK;
					a--;
					return budget28 === 0 ? undefined : spin26(budget28 - 1);
				};
				unfold(() => spin26(64));
			}
			const rank = scored.length === 1 ? 1 : (a + end - 1) / (2 * (scored.length - 1));
			if (Math.round(9 * rank) !== 9) return BREAK;
			{
				let cursor15 = a;
				const spin27 = (j: number, budget29: number): Break | undefined => {
					if (!(j < end)) return BREAK;
					const i = scored[j];
					if (skip?.[i] || MARKER.test(lines[i]) || SEPARATOR.test(norm(lines[i]))) {
						if (budget29 === 0) {
							cursor15 = j + 1;
							return;
						}
						return spin27(j + 1, budget29 - 1);
					}
					peaks.push(i);

					if (budget29 === 0) {
						cursor15 = j + 1;
						return;
					}
					return spin27(j + 1, budget29 - 1);
				};
				unfold(() => spin27(cursor15, 64));
			}
			end = a;

			return budget27 === 0 ? undefined : spin28(budget27 - 1);
		};
		unfold(() => spin28(64));
	}
	return peaks;
}

/** Try to cover every peak without evictions under the bounded large-preview allowance; leave no partial expansion. */
function coverHotPassages(
	window: Window,
	lines: readonly string[],
	width: readonly number[],
	k: WindowKnobs,
	peaks: readonly number[],
	previewChars: number,
): boolean {
	if (!peaks.some(i => window.why[i] === "b" && width[i] >= MIN_PEAK_WIDTH)) return false;
	const ceiling = Math.min(2 * window.budget, Math.floor(previewChars / 6));
	let used = footprint(width, window.why);
	if (ceiling <= used) return false;
	const added: number[] = [];
	let last = window.last;
	{
		const walked2 = firstKernel(peaks, (i): Returned<boolean> | undefined => {
			const unit = passage(k, ...neighborhood(lines, i));
			if (!unit.some(j => window.why[j] === "b")) return;
			const cost = marginal(width, window.why, unit);
			if (used + cost > ceiling) {
				each(added, j => {
					window.why[j] = "b";
				});
				return returning(false);
			}
			if (window.why[i] === "b") last = { item: i, chars: Math.max(width[i] + 1, cost) };
			each(unit, j => {
				if (window.why[j] !== "b") return;
				added.push(j);
				window.why[j] = j === i ? "a" : tableStructure(k.table, j) ? "s" : "c";
			});
			used += cost;
		});
		if (walked2) return walked2.value;
	}
	window.used = used;
	window.last = last;
	window.budget = Math.max(window.budget, used);
	return true;
}

/**
 * Shows each hidden run of one line, or of two lines with at most two markers' worth of text, between shown lines
 * (`c`): such a run costs about what its marker does. A gap and an already-seen fragment are runs of their own; runs
 * again after later steps (commit headers) split runs into fragments.
 */
export function fillSmallGaps(width: readonly number[], why: (SpotlightReason | undefined)[]): void {
	const shows = (i: number) => {
		const reason = why[i];
		return reason === undefined || reasonShows(reason);
	};
	const n = why.length;
	{
		let cursor16 = 1;
		const spin32 = (i: number, budget30: number): Break | undefined => {
			if (!(i < n - 1)) return BREAK;
			{
				if (shows(i) || !shows(i - 1)) {
					if (budget30 === 0) {
						cursor16 = i + 1;
						return;
					}
					return spin32(i + 1, budget30 - 1);
				}
				const seen = why[i] === "r";
				let j = i;
				{
					const spin29 = (budget31: number): Break | undefined => {
						if (!(j < n && j - i < 2 && !shows(j) && (why[j] === "r") === seen)) return BREAK;
						j++;
						return budget31 === 0 ? undefined : spin29(budget31 - 1);
					};
					unfold(() => spin29(64));
				}
				if (j >= n || !shows(j)) {
					if (budget30 === 0) {
						cursor16 = i + 1;
						return;
					}
					return spin32(i + 1, budget30 - 1);
				}
				let chars = 0;
				{
					let cursor17 = i;
					const spin30 = (g: number, budget32: number): Break | undefined => {
						if (!(g < j)) return BREAK;
						chars += width[g] + 1;
						if (budget32 === 0) {
							cursor17 = g + 1;
							return;
						}
						return spin30(g + 1, budget32 - 1);
					};
					unfold(() => spin30(cursor17, 64));
				}
				if (j - i > 1 && chars > FRAME_MARKER * 2) {
					if (budget30 === 0) {
						cursor16 = i + 1;
						return;
					}
					return spin32(i + 1, budget30 - 1);
				}
				{
					let g = i;
					const spin31 = (budget33: number): Break | undefined => {
						if (!(g < j)) return BREAK;
						why[g] = "c";
						g++;
						return budget33 === 0 ? undefined : spin31(budget33 - 1);
					};
					unfold(() => spin31(64));
				}
			}
			if (budget30 === 0) {
				cursor16 = i + 1;
				return;
			}
			return spin32(i + 1, budget30 - 1);
		};
		unfold(() => spin32(cursor16, 64));
	}
}

/**
 * Shows the headings for kept lines, as structure (`s`): `grep` and `glob` group their lines under `# dir/` and
 * `## file` headings, and a Markdown result its paragraphs under sections, so a line shown without them names nothing.
 * Blank lines pull no heading. Only lines hidden by rank or budget (`b`) are shown; `undefined` counts as shown. A
 * table row's title and column names come with it from the window ({@link frameLines}).
 */
export function keepHeadings(lines: readonly string[], why: (SpotlightReason | undefined)[]): void {
	const shows = (i: number) => {
		const reason = why[i];
		return reason === undefined || reasonShows(reason);
	};
	// The headings open above the current line, outermost first.
	const open: { line: number; level: number }[] = [];
	{
		let cursor18 = 0;
		const spin34 = (i: number, budget34: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const heading = HEADING.exec(lines[i]);
			if (heading) {
				const level = heading[1].length;
				{
					const spin33 = (budget35: number): Break | undefined => {
						if (!(open.length && open[open.length - 1].level >= level)) return BREAK;
						open.pop();
						return budget35 === 0 ? undefined : spin33(budget35 - 1);
					};
					unfold(() => spin33(64));
				}
			}
			if (shows(i) && lines[i].trim()) {
				each(open, h => {
					if (why[h.line] === "b") why[h.line] = "s";
				});
			}
			if (heading) open.push({ line: i, level: heading[1].length });

			if (budget34 === 0) {
				cursor18 = i + 1;
				return;
			}
			return spin34(i + 1, budget34 - 1);
		};
		unfold(() => spin34(cursor18, 64));
	}
}

/** A `git log` commit's first line, the header lines under it, and its `--stat` total. */
export const COMMIT = /^commit [0-9a-f]{7,40}\b/;
const COMMIT_HEADER = /^(?:Merge|Author|AuthorDate|Commit|CommitDate|Date):/;
const STAT_TOTAL = /^ \d+ files? changed\b/;

/**
 * Shows, as structure (`s`), the record of the commit every shown line of `git log` output sits under: its header
 * (`commit`, `Merge:`, `Author:`, `Date:` lines), subject, and `--stat` total. A stat line, message or lone `Date:`
 * shown without them names no commit. Lines hidden by rank or budget (`b`) and as already seen (`r`) are shown: a
 * header an earlier result showed is far from the lines it names here. A section label ({@link labelsOf}) ends the
 * commit above it. Output without commit lines is left as it is.
 */
export function keepCommitHeaders(
	lines: readonly string[],
	why: (SpotlightReason | undefined)[],
	labels?: readonly number[],
): void {
	const shows = (i: number) => {
		const reason = why[i];
		return reason === undefined || reasonShows(reason);
	};
	const open = (i: number) => {
		if (why[i] === "b" || why[i] === "r") why[i] = "s";
	};
	const ends = (i: number) => COMMIT.test(lines[i]) || labels?.[i] === i;
	let header = -1;
	let pulled = -1;
	{
		let cursor19 = 0;
		const spin38 = (i: number, budget36: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			if (ends(i)) {
				header = COMMIT.test(lines[i]) ? i : -1;
				{
					if (budget36 === 0) {
						cursor19 = i + 1;
						return;
					}
					return spin38(i + 1, budget36 - 1);
				}
			}
			if (header < 0 || header === pulled || !lines[i].trim() || !shows(i)) {
				if (budget36 === 0) {
					cursor19 = i + 1;
					return;
				}
				return spin38(i + 1, budget36 - 1);
			}
			let h = header;
			{
				const spin35 = (budget37: number): Break | undefined => {
					if (!(h === header || COMMIT_HEADER.test(lines[h] ?? ""))) return BREAK;
					open(h);
					h++;
					return budget37 === 0 ? undefined : spin35(budget37 - 1);
				};
				unfold(() => spin35(64));
			}
			{
				const spin36 = (budget38: number): Break | undefined => {
					if (!(h < lines.length && !lines[h].trim())) return BREAK;
					h++;
					return budget38 === 0 ? undefined : spin36(budget38 - 1);
				};
				unfold(() => spin36(64));
			}
			// The section can end before the commit's subject.
			if (labels?.[h] === h) {
				if (budget36 === 0) {
					cursor19 = i + 1;
					return;
				}
				return spin38(i + 1, budget36 - 1);
			}
			if (h < lines.length && !COMMIT.test(lines[h])) open(h);
			{
				let cursor20 = h + 1;
				const spin37 = (end: number, budget39: number): Break | undefined => {
					if (!(end < lines.length && !ends(end))) return BREAK;
					if (!STAT_TOTAL.test(lines[end])) {
						if (budget39 === 0) {
							cursor20 = end + 1;
							return;
						}
						return spin37(end + 1, budget39 - 1);
					}
					open(end);
					return BREAK;
				};
				unfold(() => spin37(cursor20, 64));
			}
			pulled = header;

			if (budget36 === 0) {
				cursor19 = i + 1;
				return;
			}
			return spin38(i + 1, budget36 - 1);
		};
		unfold(() => spin38(cursor19, 64));
	}
}

/** A line with its numbers blanked: lines of one shape say the same thing with other counts. */
export function lineShape(line: string): string {
	return line.replace(/\d+/g, "N");
}

/**
 * Fewest open lines; the share of them the uniform shapes must cover together; the most shapes, each holding at least
 * its share of the lines, for output to read as uniform.
 */
const UNIFORM_LINES = 50;
const UNIFORM_SHARE = 0.95;
const UNIFORM_SHAPES = 3;
const UNIFORM_SHAPE_SHARE = 0.05;

/**
 * Output that repeats one to {@link UNIFORM_SHAPES} line shapes (`sync batch N: wrote N rows … ok`; table rows
 * whose status is `ok`, `shipped` or `packed`): the shapes, most common first; which open lines inside the run (from
 * the first line of a shape to the last) have none of them; and which open lines lie outside it (a table's header, a
 * closing summary). Undefined unless at least {@link UNIFORM_LINES} non-blank open lines exist and the shapes cover
 * {@link UNIFORM_SHARE} of them; blank lines and markers neither count nor differ.
 */
export function uniformShape(
	lines: readonly string[],
	skip: readonly boolean[],
): { shapes: string[]; differs: boolean[]; edges: boolean[] } | undefined {
	const counted = (i: number) => !skip[i] && lines[i].trim() !== "" && !MARKER.test(lines[i]);
	const count = new Map<string, number>();
	let open = 0;
	{
		let cursor21 = 0;
		const spin39 = (i: number, budget40: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			if (!counted(i)) {
				if (budget40 === 0) {
					cursor21 = i + 1;
					return;
				}
				return spin39(i + 1, budget40 - 1);
			}
			open++;
			const shape = lineShape(lines[i]);
			count.set(shape, (count.get(shape) ?? 0) + 1);

			if (budget40 === 0) {
				cursor21 = i + 1;
				return;
			}
			return spin39(i + 1, budget40 - 1);
		};
		unfold(() => spin39(cursor21, 64));
	}
	if (open < UNIFORM_LINES) return undefined;
	const shapes: string[] = [];
	let covered = 0;
	firstKernel(
		[...count].sort((a, b) => b[1] - a[1]),
		([shape, n]) => {
			if (covered >= open * UNIFORM_SHARE || shapes.length === UNIFORM_SHAPES || n < open * UNIFORM_SHAPE_SHARE)
				return BREAK;
			shapes.push(shape);
			covered += n;
		},
	);
	if (covered < open * UNIFORM_SHARE) return undefined;
	const kept = new Set(shapes);
	const shaped = lines.map((l, i) => counted(i) && kept.has(lineShape(l)));
	const from = shaped.indexOf(true);
	const to = shaped.lastIndexOf(true);
	return {
		shapes,
		differs: lines.map((_, i) => counted(i) && !shaped[i] && i > from && i < to),
		edges: lines.map((_, i) => counted(i) && (i < from || i > to)),
	};
}

/** Unified diff text (`git diff`, a `.patch` read back): a hunk header and a file header. */
export function isDiff(lines: readonly string[]): boolean {
	return lines.some(l => /^@@ -\d/.test(l)) && lines.some(l => /^(?:diff --git |\+\+\+ |--- a\/)/.test(l));
}

/**
 * A picture or matrix: at least 10 non-blank lines, 60% of them of one length (±1, at least 8), drawn from at most
 * 16 distinct non-space characters. Any line subset of one is meaningless.
 */
export function isGrid(lines: readonly string[]): boolean {
	const rows = lines.filter(l => l.trim());
	if (rows.length < 10) return false;
	const count = new Map<number, number>();
	each(rows, l => {
		count.set(l.length, (count.get(l.length) ?? 0) + 1);
	});
	let mode = 0;
	let best = 0;
	each(count, ([len, n]) => {
		const near = n + (count.get(len - 1) ?? 0) + (count.get(len + 1) ?? 0);
		if (near > best) {
			best = near;
			mode = len;
		}
	});
	if (best < rows.length * 0.6 || mode < 8) return false;
	const chars = new Set<string>();
	each(rows, l => {
		if (Math.abs(l.length - mode) <= 1)
			each(l, ch => {
				if (ch !== " ") chars.add(ch);
			});
	});
	return chars.size <= 16;
}
