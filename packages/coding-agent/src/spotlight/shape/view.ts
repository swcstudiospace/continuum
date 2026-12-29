import { indentOfFirst } from "./lines";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** File lines [first, last] (1-based, inclusive) a shown line stands for; null for a line of no file. */
export type Span = [number, number] | null;

/** A source-ranked center and the inclusive rows of its enclosing signature, in the current view. */
export interface SourcePeak {
	line: number;
	head: number;
	headEnd: number;
	score: number;
}

/** A closed, zero-based interval of rows in a source or rendered view. */
export interface LineRun {
	from: number;
	to: number;
}

/** Rebase source evidence after an ordered set of folds replaces each interval by one marker. */
export function rebasePeaks(peaks: SourcePeak[], folds: readonly LineRun[], offset = 0): void {
	if (!peaks.length || !folds.length) return;
	let removed = 0;
	const cuts = folds.map(fold => {
		removed += fold.to - fold.from;
		return { from: offset + fold.from, to: offset + fold.to, removed };
	});
	const row = (i: number) => {
		let lo = 0,
			hi = cuts.length;
		{
			const spin = (budget: number): Break | undefined => {
				if (!(lo < hi)) return BREAK;
				const mid = (lo + hi) >>> 1;
				if (cuts[mid].to < i) lo = mid + 1;
				else hi = mid;

				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		return lo < cuts.length && i >= cuts[lo].from ? -1 : i - (lo ? cuts[lo - 1].removed : 0);
	};
	let kept = 0;
	each(peaks, peak => {
		const line = row(peak.line),
			head = row(peak.head),
			headEnd = row(peak.headEnd);
		if (line < 0 || head < 0 || headEnd - head !== peak.headEnd - peak.head) return;
		peaks[kept++] = { line, head, headEnd, score: peak.score };
	});
	peaks.length = kept;
}

/** Text being shaped, as lines, with the file lines each stands for when the text is a file's (read results). */
export interface View {
	lines: string[];
	/** Per line, its file span; null when the text is command output (hidden runs then point at a saved copy). */
	spans: Span[] | null;
	/** Source peaks that survived folding, not percentiles recomputed over the smaller outline. */
	peaks?: SourcePeak[];
	/** Per-view scores when the full view was ranked as source. Synthetic fold markers have no score. */
	scores?: (number | null)[];
}

/** The pi call that prints lines `from`–`to` of `target` (a path or `local://N.log`). */
export function readCall(target: string, from: number, to: number): string {
	return `read ${target}:${from}-${to}`;
}

/** The file lines a run of shown lines [i, j) stands for, or null when none of them is a file line. */
export function runSpan(spans: readonly Span[], i: number, j: number): [number, number] | null {
	let from = 0;
	let to = 0;
	{
		let cursor = i;
		const spin2 = (k: number, budget2: number): Break | undefined => {
			if (!(k < j)) return BREAK;
			const s = spans[k];
			if (!s) {
				if (budget2 === 0) {
					cursor = k + 1;
					return;
				}
				return spin2(k + 1, budget2 - 1);
			}
			if (!from) from = s[0];
			to = s[1];

			if (budget2 === 0) {
				cursor = k + 1;
				return;
			}
			return spin2(k + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor, 64));
	}
	return from ? [from, to] : null;
}

/** Lines `first`… of a file as a view: line i stands for file line `first + i`. */
export function fileSpans(count: number, first: number): Span[] {
	return Array.from({ length: count }, (_, i): Span => [first + i, first + i]);
}

/**
 * `shown` (a file's lines from file line `first`, as printed) with each fold [from, to] (0-based indexes) replaced
 * by one `… [lines A-B]` marker, indented like the first non-blank line it replaces when `indent` is set.
 */
export function renderFolds(
	content: readonly string[],
	shown: readonly string[],
	first: number,
	folds: readonly LineRun[],
	indent: boolean,
): View {
	const lines: string[] = [];
	const spans: Span[] = [];
	let i = 0;
	each(folds, f => {
		{
			const spin3 = (budget3: number): Break | undefined => {
				if (!(i < f.from)) return BREAK;
				lines.push(shown[i]);
				spans.push([first + i, first + i]);
				i++;

				return budget3 === 0 ? undefined : spin3(budget3 - 1);
			};
			unfold(() => spin3(64));
		}
		const pad = indent ? indentOfFirst(content, f.from, f.to + 1) : "";
		lines.push(`${pad}… [lines ${first + f.from}-${first + f.to}]`);
		spans.push([first + f.from, first + f.to]);
		i = f.to + 1;
	});
	{
		const spin4 = (budget4: number): Break | undefined => {
			if (!(i < shown.length)) return BREAK;
			lines.push(shown[i]);
			spans.push([first + i, first + i]);
			i++;

			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		unfold(() => spin4(64));
	}
	return { lines, spans };
}
