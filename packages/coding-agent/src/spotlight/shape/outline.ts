/**
 * Code outlines keep the declaration skeleton and spend their body allowance on named bodies and source-ranked
 * passages. Each passage carries its enclosing signature to the final window. The remaining folds name exact file
 * coordinates both for the agent's readback markers and for the session's fold recovery state.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { SpotlightReason } from "../../tools/details/spotlight";
import { countNewlines } from "@swcstudio/continuum-utils";
import { fileLines, readTargets, resolveTarget, SOURCE_PATH } from "./command";
import { bump, noteRank, noteWhy, type Origin, type Run, scoreLines, shifted, spanShares } from "./run";
import { type LineRun, renderFolds, type SourcePeak, type View } from "./view";
import { peakLines, scoreOrder } from "./window";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	eachAsync,
	first as firstKernel,
	returning,
	unfold,
	unfoldAsync,
} from "@swcstudio/continuum-kernel/unfold";

/** Outline knobs, tuned by replaying outlined reads against later recoveries and their turn cost. */
const MIN_WINDOW = 200;
const TARGET_SHARE = 0.2;
const KEEP_SHARE = 0.15;
/** Bodies shorter than this never fold: folding a five-line body costs as much in markers as the body. */
const MIN_FOLD = 6;
/** A folded body opens at this share of the window's best block. */
const KEEP_CUT = 0.5;
/** Lines either side of its hottest line the best block shows when the keep budget cannot hold it whole. */
const HOT_REACH = 10;
/** Folded containers larger than this always unfold one level, so member signatures show. */
const OPEN_ALWAYS = 200;
/** An outline hiding less than this share of the window is not worth its markers: the window is shown whole. */
const MIN_HIDDEN = 0.2;
/** Names shorter than this are too generic to count as named in the conversation. */
const MIN_NAME = 4;
/** The part an outline ranks bodies by: its block's hottest line as a share of the window's hottest block. */
const OUTLINE_PARTS = ["Spotlight, block ÷ best block"];

/** One foldable block: a header line and its more-indented body (`from`–`to`). 0-based window indexes. */
interface FoldBlock extends LineRun {
	head: number;
	children: FoldBlock[];
	name: string;
}

const BLOCK_NAME =
	/(?:def|class|function\*?|interface|enum|type|const|let|var|async\s+def)\s+([A-Za-z_$][\w$]*)|([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(|([A-Za-z_$][\w$]*)\s*[:=]\s*(?:async\s*)?(?:\(|function)/;

/** Indentation width: a space counts 1, a tab 4. */
function indentOf(line: string): number {
	let n = 0;
	firstKernel(line, ch => {
		if (ch === " ") n++;
		else if (ch === "\t") n += 4;
		else return BREAK;
	});
	return n;
}

/** Lines a multi-line signature may span above the line that closes it and opens the body. */
const SIGNATURE_LINES = 20;

/** A declaration's signature rows and last body row, nested under its lexical owner. */
interface Signature extends LineRun {
	end: number;
	parent?: Signature;
}

/** Find the name above a closing multi-line signature or the brace below a C declaration. */
function signatureStart(lines: readonly string[], ind: readonly number[], head: number): number {
	if (!/^\s*(?:[)\]]|\{\s*$)/.test(lines[head]) || BLOCK_NAME.test(lines[head])) return head;
	{
		let cursor2 = head - 1;
		const spin = (k: number, budget2: number): Returned<number> | Break | undefined => {
			if (!(k >= Math.max(0, head - SIGNATURE_LINES))) return BREAK;
			if (!lines[k].trim() || ind[k] > ind[head]) {
				if (budget2 === 0) {
					cursor2 = k - 1;
					return;
				}
				return spin(k - 1, budget2 - 1);
			}
			if (ind[k] < ind[head]) return BREAK;
			if (BLOCK_NAME.test(lines[k])) return returning(k);
			if (!/^\s*[)\]]/.test(lines[k])) return BREAK;

			if (budget2 === 0) {
				cursor2 = k - 1;
				return;
			}
			return spin(k - 1, budget2 - 1);
		};
		{
			const walked = unfold(() => spin(cursor2, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return head;
}

/** Innermost declaration enclosing a source row. Declarations are ordered by the end of their signatures. */
function enclosingSignature(signatures: readonly Signature[], line: number): Signature | undefined {
	let lo = 0,
		hi = signatures.length;
	{
		const spin2 = (budget3: number): Break | undefined => {
			if (!(lo < hi)) return BREAK;
			const mid = (lo + hi) >>> 1;
			if (signatures[mid].to <= line) lo = mid + 1;
			else hi = mid;

			return budget3 === 0 ? undefined : spin2(budget3 - 1);
		};
		unfold(() => spin2(64));
	}
	const next = signatures[lo];
	if (next && next.from <= line) return next;
	let found = signatures[lo - 1];
	{
		const spin3 = (budget4: number): Returned<Signature | undefined> | Break | undefined => {
			if (!(found && line > found.end)) return BREAK;
			if (!found.parent) return returning(undefined);
			found = found.parent;

			return budget4 === 0 ? undefined : spin3(budget4 - 1);
		};
		{
			const walked1 = unfold(() => spin3(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return found;
}

/**
 * Indentation blocks of `lines` (any language): a non-blank line followed by more-indented lines heads a block whose
 * body runs while lines are blank or more indented. A Python docstring at the top of a body stays with the header
 * (whole when ≤ 3 lines, else its first line). Bodies shorter than {@link MIN_FOLD} don't fold; their children lift.
 */
function foldBlocks(lines: readonly string[], signatures: Signature[]): FoldBlock[] {
	const blank = lines.map(l => l.trim() === "");
	const ind = lines.map(indentOf);
	const build = (from: number, to: number, parentIndent: number, parent?: Signature): FoldBlock[] => {
		const out: FoldBlock[] = [];
		{
			let i = from;
			const spin7 = (budget5: number): Break | undefined => {
				if (!(i <= to)) return BREAK;
				if (blank[i] || ind[i] <= parentIndent - 1) {
					i++;
					return budget5 === 0 ? undefined : spin7(budget5 - 1);
				}
				let j = i + 1;
				{
					const spin4 = (budget6: number): Break | undefined => {
						if (!(j <= to && blank[j])) return BREAK;
						j++;
						return budget6 === 0 ? undefined : spin4(budget6 - 1);
					};
					unfold(() => spin4(64));
				}
				if (j > to || ind[j] <= ind[i]) {
					i++;
					return budget5 === 0 ? undefined : spin7(budget5 - 1);
				}
				let end = j;
				{
					let cursor3 = j;
					const spin5 = (k: number, budget7: number): Break | undefined => {
						if (!(k <= to)) return BREAK;
						if (blank[k]) {
							if (budget7 === 0) {
								cursor3 = k + 1;
								return;
							}
							return spin5(k + 1, budget7 - 1);
						}
						if (ind[k] > ind[i]) end = k;
						else return BREAK;

						if (budget7 === 0) {
							cursor3 = k + 1;
							return;
						}
						return spin5(k + 1, budget7 - 1);
					};
					unfold(() => spin5(cursor3, 64));
				}
				let bodyFrom = i + 1;
				const first = lines[j]?.trim() ?? "";
				if (/^[rRuUbB]{0,2}("""|''')/.test(first)) {
					const at = first.search(/("""|''')/);
					const quote = first.slice(at, at + 3);
					let close = j;
					if (first.indexOf(quote) === first.lastIndexOf(quote)) {
						close = j + 1;
						{
							const spin6 = (budget8: number): Break | undefined => {
								if (!(close < end && !lines[close].includes(quote))) return BREAK;
								close++;
								return budget8 === 0 ? undefined : spin6(budget8 - 1);
							};
							unfold(() => spin6(64));
						}
					}
					bodyFrom = close - j + 1 <= 3 ? close + 1 : j + 1;
				}
				const start = signatureStart(lines, ind, i);
				const name = BLOCK_NAME.exec(lines[start])?.slice(1).find(Boolean) ?? "";
				let owner = parent;
				const header = lines[start].trimStart();
				const declaration =
					/\b(?:def|fn|func|function|class|struct|interface|trait|enum)\b|=>/.test(header) ||
					(header.includes("(") &&
						!/^(?:\}\s*)?(?:if|for|while|switch|catch|with|match|else|elif|except|return|throw|raise|yield|case|let|const|var)\b/.test(
							header,
						));
				if (name && declaration) {
					owner = { from: start, to: i, end, parent };
					signatures.push(owner);
				}
				const children = build(bodyFrom, end, ind[i] + 1, owner);
				if (end - bodyFrom + 1 >= MIN_FOLD) {
					out.push({ head: i, from: bodyFrom, to: end, children, name });
				} else out.push(...children);
				i = end;

				i++;
				return budget5 === 0 ? undefined : spin7(budget5 - 1);
			};
			unfold(() => spin7(64));
		}
		return out;
	};
	return build(0, lines.length - 1, 0);
}

/**
 * The run of `b`'s body around its hottest line: the non-blank lines next to it, at most {@link HOT_REACH} either side.
 * Undefined when Spotlight scored no line of the body.
 */
function hotRun(content: readonly string[], scores: readonly (number | null)[], b: FoldBlock): LineRun | undefined {
	let hot = -1;
	let top = Number.NEGATIVE_INFINITY;
	{
		let cursor4 = b.from;
		const spin8 = (i: number, budget9: number): Break | undefined => {
			if (!(i <= b.to)) return BREAK;
			const s = scores[i] ?? null;
			if (s !== null && s > top) {
				top = s;
				hot = i;
			}

			if (budget9 === 0) {
				cursor4 = i + 1;
				return;
			}
			return spin8(i + 1, budget9 - 1);
		};
		unfold(() => spin8(cursor4, 64));
	}
	if (hot < 0) return undefined;
	let from = hot;
	{
		const spin9 = (budget10: number): Break | undefined => {
			if (!(from > Math.max(b.from, hot - HOT_REACH) && content[from - 1].trim() !== "")) return BREAK;
			from--;
			return budget10 === 0 ? undefined : spin9(budget10 - 1);
		};
		unfold(() => spin9(64));
	}
	let to = hot;
	{
		const spin10 = (budget11: number): Break | undefined => {
			if (!(to < Math.min(b.to, hot + HOT_REACH) && content[to + 1].trim() !== "")) return BREAK;
			to++;
			return budget11 === 0 ? undefined : spin10(budget11 - 1);
		};
		unfold(() => spin10(64));
	}
	return { from, to };
}

/** An outlined window: the view to show and the spans (1-based file lines) it folded. */
export interface Outline {
	view: View;
	folded: [number, number][];
}

/**
 * Outline of a printed code window. `content` is the window's source lines, `shown` the same lines as printed
 * (prefixes kept), `first` the 1-based file line of `content[0]`, `origin` where its lines are in the run's base
 * (for the heat; `null`: nowhere). Undefined when the window is too short, has no blocks, or the outline would hide
 * too little.
 */
export async function outlineWindow(
	run: Run,
	content: readonly string[],
	shown: readonly string[],
	first: number,
	origin: Origin | null,
): Promise<Outline | undefined> {
	const n = content.length;
	if (n < MIN_WINDOW) return undefined;
	const signatures: Signature[] = [];
	const roots = foldBlocks(content, signatures);
	if (!roots.length) return undefined;
	const size = (r: LineRun) => r.to - r.from + 1;
	const folded = new Set<FoldBlock>(roots);
	let visible = n - roots.reduce((s, b) => s + size(b) - 1, 0);
	const target = TARGET_SHARE * n;
	// Unfold largest first: containers over OPEN_ALWAYS lines always open one level; others while the outline stays
	// under twice the target (then the target).
	{
		const spin11 = (budget12: number): Break | undefined => {
			const candidates = [...folded].filter(b => b.children.length).sort((a, b) => size(b) - size(a));
			let opened = false;
			firstKernel(candidates, b => {
				const after = visible + (size(b) - 1) - b.children.reduce((s, c) => s + size(c) - 1, 0);
				if (after > (visible < target ? 2 * target : target) && size(b) <= OPEN_ALWAYS) return;
				folded.delete(b);
				each(b.children, c => {
					folded.add(c);
				});
				visible = after;
				opened = true;
				return BREAK;
			});
			if (!opened) return BREAK;

			return budget12 === 0 ? undefined : spin11(budget12 - 1);
		};
		unfold(() => spin11(64));
	}
	const leaves = [...folded];
	const score = new Map<FoldBlock, number>();
	each(leaves, b => {
		if (b.name.length >= MIN_NAME && run.state.names.has(b.name)) score.set(b, 2);
	});
	const named = new Set(score.keys());
	let share: Map<FoldBlock, number> | undefined;
	let scores: (number | null)[] | null = null;
	if (leaves.some(b => !score.has(b))) {
		scores = await scoreLines(run, content, origin);
		// Every leaf's share, so a named block can be the window's best; only unnamed ones take theirs. Without
		// scores the unnamed bodies stay folded: the skeleton plus what the conversation names.
		if (scores) {
			const shares = spanShares(
				scores,
				leaves.map(b => ({ from: b.head, to: b.to })),
			);
			share = new Map(leaves.map((b, k) => [b, shares[k]]));
		}
		each(leaves, b => {
			if (!score.has(b)) score.set(b, share?.get(b) ?? 0);
		});
	}
	const budget = Math.floor(KEEP_SHARE * n);
	const why = Array.from<SpotlightReason>({ length: n }).fill("s");
	each(leaves, b => {
		why.fill("f", b.from, b.to + 1);
	});
	let kept = 0;
	const reveal = (from: number, to: number, reason: SpotlightReason) => {
		{
			let i = from;
			const spin12 = (budget13: number): Break | undefined => {
				if (!(i <= to)) return BREAK;
				if (why[i] !== "f") {
					i++;
					return budget13 === 0 ? undefined : spin12(budget13 - 1);
				}
				why[i] = reason;
				kept++;

				i++;
				return budget13 === 0 ? undefined : spin12(budget13 - 1);
			};
			unfold(() => spin12(64));
		}
	};
	let lastBody: FoldBlock | undefined;
	const ranked = leaves.sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0) || a.from - b.from);
	firstKernel(ranked, b => {
		if (!named.has(b)) return BREAK;
		if (kept + size(b) <= budget) {
			reveal(b.from, b.to, "n");
		}
	});
	// Buy peaks at source coordinates, before any marker can stand in for the line that earned the score.
	const peaks: SourcePeak[] = [];
	let rescuedBody = false;
	if (scores) {
		each(peakLines(content, undefined, scores, scoreOrder(scores)), line => {
			const sig = enclosingSignature(signatures, line);
			const head = sig?.from ?? line;
			const headEnd = sig?.to ?? line;
			const lo = Math.max(0, line - 1);
			const hi = Math.min(n - 1, line + 1);
			let cost = 0;
			{
				let cursor5 = head;
				const spin13 = (i: number, budget14: number): Break | undefined => {
					if (!(i <= headEnd)) return BREAK;
					if (why[i] === "f") cost++;
					if (budget14 === 0) {
						cursor5 = i + 1;
						return;
					}
					return spin13(i + 1, budget14 - 1);
				};
				unfold(() => spin13(cursor5, 64));
			}
			{
				let cursor6 = lo;
				const spin14 = (i: number, budget15: number): Break | undefined => {
					if (!(i <= hi)) return BREAK;
					if ((i < head || i > headEnd) && why[i] === "f") cost++;
					if (budget15 === 0) {
						cursor6 = i + 1;
						return;
					}
					return spin14(i + 1, budget15 - 1);
				};
				unfold(() => spin14(cursor6, 64));
			}
			if (kept + cost > budget) return;
			if (why[line] === "f") rescuedBody = true;
			if (sig) reveal(head, headEnd, "s");
			reveal(lo, hi, "c");
			if (why[line] === "c") why[line] = "a";
			peaks.push({ line, head, headEnd, score: scores[line] ?? 0 });
		});
	}
	// An interior peak asks for an excerpt; a peak on a declaration may justify opening the whole body.
	const centers = new Set(peaks.map(p => p.line));
	firstKernel(ranked, b => {
		if ((score.get(b) ?? 0) < KEEP_CUT) return BREAK;
		if (named.has(b)) return;
		let cost = 0;
		if (rescuedBody && !centers.has(b.head)) return;
		{
			let cursor7 = b.from;
			const spin15 = (i: number, budget16: number): Break | undefined => {
				if (!(i <= b.to)) return BREAK;
				if (why[i] === "f") cost++;
				if (budget16 === 0) {
					cursor7 = i + 1;
					return;
				}
				return spin15(i + 1, budget16 - 1);
			};
			unfold(() => spin15(cursor7, 64));
		}
		if (kept + cost > budget) return;
		reveal(b.from, b.to, "a");
		why.fill("a", b.from, b.to + 1);
		lastBody = b;
	});
	const best = ranked.find(b => !named.has(b));
	const hot =
		best && size(best) > budget && scores && (score.get(best) ?? 0) >= KEEP_CUT
			? hotRun(content, scores, best)
			: undefined;
	const keepHot = hot && kept + size(hot) <= budget ? hot : undefined;
	if (keepHot) {
		reveal(keepHot.from, keepHot.to, "a");
		{
			let i = keepHot.from;
			const spin16 = (budget17: number): Break | undefined => {
				if (!(i <= keepHot.to)) return BREAK;
				if (why[i] === "c") why[i] = "a";
				i++;
				return budget17 === 0 ? undefined : spin16(budget17 - 1);
			};
			unfold(() => spin16(64));
		}
	}
	const spans: LineRun[] = [];
	let hidden = 0;
	{
		let i = 0;
		const spin18 = (budget18: number): Break | undefined => {
			if (!(i < n)) return BREAK;
			if (why[i] !== "f") {
				i++;
				return budget18 === 0 ? undefined : spin18(budget18 - 1);
			}
			let j = i + 1;
			{
				const spin17 = (budget19: number): Break | undefined => {
					if (!(j < n && why[j] === "f")) return BREAK;
					j++;
					return budget19 === 0 ? undefined : spin17(budget19 - 1);
				};
				unfold(() => spin17(64));
			}
			if (j - i < 2) reveal(i, j - 1, "c");
			else {
				spans.push({ from: i, to: j - 1 });
				hidden += j - i;
			}
			i = j;

			return budget18 === 0 ? undefined : spin18(budget18 - 1);
		};
		unfold(() => spin18(64));
	}
	if (hidden < MIN_HIDDEN * n) return undefined;
	noteWhy(run, origin, why);
	if (share) {
		const values = Array.from<number>({ length: n }).fill(0);
		each(share, ([b, s]) => {
			values.fill(s, b.head, b.to + 1);
		});
		const lastPeak = peaks.findLast(p => why[p.line] === "a");
		const last = lastBody ?? keepHot ?? (lastPeak && { from: lastPeak.line, to: lastPeak.line });
		noteRank(run, origin, {
			parts: OUTLINE_PARTS,
			max: 1,
			values: [values],
			why,
			floor: KEEP_CUT,
			last: last && {
				item: last.from,
				chars: content.slice(last.from, last.to + 1).reduce((s, l) => s + l.length + 1, 0),
			},
		});
	}
	bump(run, "outlines");
	bump(run, "outlineHiddenLines", hidden);
	bump(run, "outlineKeptLines", kept);
	if (named.size) bump(run, "outlineNamed", named.size);
	const view = renderFolds(content, shown, first, spans, true);
	if (scores && view.spans) {
		const row = new Int32Array(n).fill(-1);
		view.scores = view.spans.map((s, i) => {
			if (!s || s[0] !== s[1]) return null;
			row[s[0] - first] = i;
			return scores[s[0] - first];
		});
		view.peaks = peaks.map(p => ({ line: row[p.line], head: row[p.head], headEnd: row[p.headEnd], score: p.score }));
	}
	return { view, folded: spans.map(r => [first + r.from, first + r.to]) };
}

/** Locate each previously folded part of a source window on the original input's rows, before any shaping. */
function trackWindowRecovery(run: Run, abs: string, first: number, count: number, row: number): boolean {
	const last = first + count - 1;
	const saved = run.state.folded.get(abs);
	const pending = run.folds.get(abs);
	if (!saved && !pending) return false;
	let found = false;
	each([saved, pending], spans => {
		if (!spans) return;
		each(spans, ([a, b]) => {
			const lo = Math.max(first, a);
			const hi = Math.min(last, b);
			if (lo > hi) return;
			const byPath = (run.recoveries ??= new Map());
			const range = { first: lo, last: hi, row: row + lo - first };
			const ranges = byPath.get(abs);
			if (ranges) ranges.push(range);
			else byPath.set(abs, [range]);
			found = true;
		});
	});
	if (found) bump(run, "outlineRecoveries");
	return found;
}

async function readPath(cwd: string, file: string): Promise<string> {
	const abs = path.resolve(cwd, file);
	try {
		return await fs.realpath(abs);
	} catch {
		return abs;
	}
}

/** Record recovery even when the ordinary outline step is bypassed (e.g. explicit raw or closed-range reads). */
export async function trackReadRecovery(run: Run): Promise<boolean> {
	const read = run.input.read;
	if (!read || !run.state.folded.size) return false;
	return trackWindowRecovery(run, await readPath(run.cwd, read.path), read.firstLine, read.shown.length, 0);
}

/**
 * Consume only recovered file rows that reached the agent. Called after any new folds are committed, since one
 * bash window can page back a fold made by an earlier window of the same output. With no mask, all rows were shown.
 */
export function settleFoldRecovery(run: Run, kept?: readonly boolean[]): void {
	if (!run.recoveries) return;
	each(run.recoveries, ([abs, ranges]) => {
		const folded = run.state.folded.get(abs);
		if (!folded?.length) return;
		const shown: [number, number][] = [];
		each(ranges, ({ first, last, row }) => {
			if (!kept) {
				shown.push([first, last]);
				return;
			}
			let line = first;
			{
				const spin20 = (budget20: number): Break | undefined => {
					if (!(line <= last)) return BREAK;
					if (!kept[row + line - first]) {
						line++;
						return budget20 === 0 ? undefined : spin20(budget20 - 1);
					}
					const start = line++;
					{
						const spin19 = (budget21: number): Break | undefined => {
							if (!(line <= last && kept[row + line - first])) return BREAK;
							line++;
							return budget21 === 0 ? undefined : spin19(budget21 - 1);
						};
						unfold(() => spin19(64));
					}
					shown.push([start, line - 1]);

					return budget20 === 0 ? undefined : spin20(budget20 - 1);
				};
				unfold(() => spin20(64));
			}
		});
		if (!shown.length) return;
		shown.sort((a, b) => a[0] - b[0]);
		folded.sort((a, b) => a[0] - b[0]);
		const left: [number, number][] = [];
		let i = 0;
		each(folded, ([first, last]) => {
			{
				const spin21 = (budget22: number): Break | undefined => {
					if (!(i < shown.length && shown[i][1] < first)) return BREAK;
					i++;
					return budget22 === 0 ? undefined : spin21(budget22 - 1);
				};
				unfold(() => spin21(64));
			}
			let start = first;
			{
				let cursor8 = i;
				const spin22 = (j: number, budget23: number): Break | undefined => {
					if (!(start <= last && j < shown.length && shown[j][0] <= last)) return BREAK;
					const [a, b] = shown[j];
					if (a > start) left.push([start, a - 1]);
					start = Math.max(start, b + 1);

					if (budget23 === 0) {
						cursor8 = j + 1;
						return;
					}
					return spin22(j + 1, budget23 - 1);
				};
				unfold(() => spin22(cursor8, 64));
			}
			if (start <= last) left.push([start, last]);
		});
		if (left.length) run.state.folded.set(abs, left);
		else run.state.folded.delete(abs);
	});
}

function rememberFolds(run: Run, abs: string, folded: [number, number][]): void {
	run.folds.set(abs, [...(run.folds.get(abs) ?? []), ...folded]);
}

/** Result of outlining the code windows of one output. */
export interface Outlined {
	/** The shaped view, or undefined when nothing was outlined. */
	view?: View;
	/** Some window was a read of folded code (shown whole). */
	recovery: boolean;
}

/**
 * Outline of one `read` of a source file; a read overlapping folded code is shown whole. So is a window of at most
 * `whole` characters, the size the valve leaves a source read uncut at: outlined, 49% of such reads were followed at
 * once by a read of the folded lines, against 5% of the same reads shown whole, for ~600 tokens saved per read.
 */
export async function outlineRead(run: Run, whole: number): Promise<Outlined> {
	const read = run.input.read;
	if (!read) return { recovery: false };
	const abs = run.state.folded.size ? await readPath(run.cwd, read.path) : undefined;
	if (abs && trackWindowRecovery(run, abs, read.firstLine, read.shown.length, 0)) return { recovery: true };
	if (read.shown.reduce((chars, line) => chars + line.length + 1, 0) <= whole) return { recovery: false };
	const o = await outlineWindow(run, read.lines, read.shown, read.firstLine, shifted(0));
	if (!o) return { recovery: false };
	rememberFolds(run, abs ?? (await readPath(run.cwd, read.path)), o.folded);
	return { view: o.view, recovery: false };
}

interface CodeWindow {
	abs: string;
	first: number;
	content: string[];
	shown: string[];
	/** 0-based line of the output where `first` was printed. */
	row: number;
	/** Offset of the window's first character in the output, and its length. */
	at: number;
	len: number;
}

/** Code windows of `output` printed by `command`: file-printing segments and grep/rg context runs over source files. */
async function codeWindows(command: string, output: string, cwd: string): Promise<CodeWindow[]> {
	const out: CodeWindow[] = [];
	const targets = readTargets(command).filter(t => /[*?[]/.test(t.arg) || SOURCE_PATH.test(t.arg));
	let cursor = 0;
	let row = 0;
	await eachAsync(targets, async t => {
		await eachAsync(await resolveTarget(t, cwd), async abs => {
			if (!SOURCE_PATH.test(abs)) return;
			const lines = await fileLines(abs);
			if (!lines) return;
			each(t.ranges ?? [[1, lines.length]], ([a, b]) => {
				const lo = Math.max(1, a);
				const hi = Math.min(lines.length, b);
				if (hi < lo) return;
				const content: string[] = lines.slice(lo - 1, hi);
				const shown = t.numbered ? content.map((l, i) => `${String(lo + i).padStart(6)}\t${l}`) : content;
				const block = shown.join("\n");
				// A partial-line substring isn't the file row. In particular a blank row must match a printed newline.
				let at = output.indexOf(block, cursor);
				{
					const spin23 = (budget24: number): Break | undefined => {
						if (!(at >= 0 && at < output.length)) return BREAK;
						const end = at + block.length;
						if ((!at || output[at - 1] === "\n") && (end === output.length || output[end] === "\n")) return BREAK;
						const newline = output.indexOf("\n", at);
						at = newline < 0 ? -1 : output.indexOf(block, newline + 1);

						return budget24 === 0 ? undefined : spin23(budget24 - 1);
					};
					unfold(() => spin23(64));
				}
				if (at < 0 || at >= output.length) return;
				row += countNewlines(output.slice(cursor, at));
				out.push({ abs, first: lo, content, shown, row, at, len: block.length });
				cursor = at + block.length + 1;
				row += shown.length;
			});
		});
	});
	if (/\b(grep|rg)\b[^|\n]*\s-[A-Za-z]*[ABC]\s*\d+/.test(command) || /\b(grep|rg)\b[^|\n]*--context/.test(command)) {
		const single = /\b(?:grep|rg)\b[^|;&\n]*\s([\w./-]+\.\w+)\s*(?:$|[;|&\n])/.exec(command)?.[1];
		const lines = output.split("\n");
		const starts: number[] = [];
		let offset = 0;
		each(lines, l => {
			starts.push(offset);
			offset += l.length + 1;
		});
		const parse = (l: string) =>
			/^([\w./@+-]+\.\w+)[:-](\d+)[:-](.*)$/.exec(l) ?? (single ? /^()(\d+)[:-](.*)$/.exec(l) : null);
		{
			let i = 0;
			await unfoldAsync(async () => {
				if (!(i < lines.length)) return BREAK;
				const m = parse(lines[i]);
				if (!m) {
					i++;
					return;
				}
				const file = m[1] || single || "";
				let j = i + 1;
				let next = Number(m[2]) + 1;
				{
					const spin24 = (budget25: number): Break | undefined => {
						if (!(j < lines.length)) return BREAK;
						const m2 = parse(lines[j]);
						if (!m2 || (m2[1] || single) !== file || Number(m2[2]) !== next) return BREAK;
						next++;
						j++;

						return budget25 === 0 ? undefined : spin24(budget25 - 1);
					};
					unfold(() => spin24(64));
				}
				if (SOURCE_PATH.test(file)) {
					const shown = lines.slice(i, j);
					const resolved = await resolveTarget({ arg: file, numbered: false, cds: [] }, cwd);
					out.push({
						abs: resolved[0] ?? file,
						first: Number(m[2]),
						row: i,
						content: shown.map(l => parse(l)?.[3] ?? ""),
						shown,
						at: starts[i],
						len: shown.join("\n").length,
					});
				}
				i = j;
			});
		}
	}
	return out.sort((a, b) => a.at - b.at);
}

/** Outlines every long code window a bash command printed; windows inside a span folded earlier stay whole. */
export async function outlineBash(
	run: Run,
	output: string,
): Promise<{ text?: string; peaks?: SourcePeak[]; scores?: (number | null)[]; recovery: boolean }> {
	const command = run.input.command ?? "";
	const windows = await codeWindows(command, output, run.cwd);
	let text = "";
	let pos = 0;
	let nextRow = 0;
	const peaks: SourcePeak[] = [];
	let scores: (number | null)[] | undefined;
	let outlined = false;
	let recovery = false;
	await eachAsync(windows, async w => {
		if (w.at < pos) return;
		if (trackWindowRecovery(run, w.abs, w.first, w.content.length, w.row)) {
			recovery = true;
			return;
		}
		// The output is the result's own text (outlining runs first), so a window's lines are base lines from its row.
		const origin = output === run.input.text ? shifted(w.row) : null;
		const o = await outlineWindow(run, w.content, w.shown, w.first, origin);
		if (!o) return;
		rememberFolds(run, w.abs, o.folded);
		const prefix = output.slice(pos, w.at);
		nextRow += countNewlines(prefix);
		each(o.view.peaks ?? [], p => {
			peaks.push({ line: nextRow + p.line, head: nextRow + p.head, headEnd: nextRow + p.headEnd, score: p.score });
		});
		if (w.at === 0 && o.view.scores) {
			if (w.len === output.length) scores = o.view.scores;
			else if (w.len + 1 === output.length && output.endsWith("\n")) scores = [...o.view.scores, null];
		}
		text += prefix + o.view.lines.join("\n");
		nextRow += o.view.lines.length - 1;
		pos = w.at + w.len;
		outlined = true;
	});
	if (!outlined) return { recovery };
	return { text: text + output.slice(pos), peaks: peaks.sort((a, b) => b.score - a.score), scores, recovery };
}
