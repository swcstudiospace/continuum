/**
 * Byte-bounded source passages. A file is cut into contiguous whole-line
 * windows tagged with their original line numbers; the lexically strongest
 * windows are selected, sketched for routing, and finally judged verbatim.
 * Every reported range maps back to real line coordinates.
 */
import type { FindRange } from "../details/find";
import { clipBytes, countOccurrences, lines } from "./text";
import { type Break, BREAK, each, first, unfold } from "@swcstudio/continuum-kernel/unfold";

/** A contiguous run of tagged source lines (`L<n>| text`), 1-based inclusive. */
export interface Passage {
	start: number;
	end: number;
	text: string;
	/** Lexical score used for window selection and tie-breaking. */
	score: number;
	/** A line exceeded the window budget and was clipped, so the passage is incomplete. */
	truncated?: boolean;
}

/** A judged line range with its yes-probability and a one-line preview; the shape the renderer consumes. */
export type HeatRange = FindRange;

/**
 * Contiguous whole-line windows bounded by bytes, including the final line. A
 * single oversized line is clipped at a code-point boundary and keeps its real
 * line id; that passage reports {@link Passage.truncated} so a whole-file
 * search can refuse to judge it instead of reporting a partial answer.
 */
export function windows(
	text: string,
	bytes: number,
	keywords: readonly string[],
	weights: readonly number[],
): Passage[] {
	const source = lines(text);
	const passages: Passage[] = [];
	let start = 0;
	{
		const spin3 = (budget2: number): Break | undefined => {
			if (!(start < source.length)) return BREAK;
			{
				let end = start;
				let content = "";
				let used = 0;
				let truncated = false;
				{
					const spin = (budget3: number): Break | undefined => {
						if (!(end < source.length)) return BREAK;
						const line = source[end]!;
						const prefix = `L${end + 1}| `;
						const overhead = prefix.length + 1;
						if (end > start && used + Buffer.byteLength(line) + overhead > bytes) return BREAK;
						const lineBytes = Buffer.byteLength(line);
						const available = Math.max(0, bytes - (used + overhead));
						const clipped = lineBytes <= available ? line : clipBytes(line, available);
						if (clipped.length !== line.length) truncated = true;
						const piece = `${prefix}${clipped}\n`;
						content += piece;
						used += Buffer.byteLength(piece);
						end++;
						if (used >= bytes) return BREAK;

						return budget3 === 0 ? undefined : spin(budget3 - 1);
					};
					unfold(() => spin(64));
				}
				const lower = content.toLowerCase();
				let score = 0;
				{
					let cursor = 0;
					const spin2 = (k: number, budget4: number): Break | undefined => {
						if (!(k < keywords.length)) return BREAK;
						score += weights[k]! * Math.log1p(countOccurrences(lower, keywords[k]!));

						if (budget4 === 0) {
							cursor = k + 1;
							return;
						}
						return spin2(k + 1, budget4 - 1);
					};
					unfold(() => spin2(cursor, 64));
				}
				passages.push({ start: start + 1, end, text: content, score, truncated });
				start = end;
			}
			return budget2 === 0 ? undefined : spin3(budget2 - 1);
		};
		unfold(() => spin3(64));
	}
	return passages;
}

/**
 * Keep the best lexical windows and, when no words match, distribute the
 * budget evenly through the file instead of always falling back to its
 * opening bytes. Returned in file order.
 */
export function selectWindows(passages: Passage[], limit: number): Passage[] {
	let selected = passages;
	if (selected.length > limit) {
		if (selected.every(passage => passage.score === 0)) {
			const len = selected.length;
			const step = Math.max(limit - 1, 1);
			const keep = new Set<number>();
			{
				let cursor2 = 0;
				const spin4 = (k: number, budget5: number): Break | undefined => {
					if (!(k < limit)) return BREAK;
					keep.add(Math.floor((k * (len - 1)) / step));
					if (budget5 === 0) {
						cursor2 = k + 1;
						return;
					}
					return spin4(k + 1, budget5 - 1);
				};
				unfold(() => spin4(cursor2, 64));
			}
			selected = selected.filter((_, index) => keep.has(index));
		} else {
			selected = [...selected].sort((a, b) => b.score - a.score || a.start - b.start).slice(0, limit);
		}
	}
	return [...selected].sort((a, b) => a.start - b.start);
}

/** Passage text with the generated `L<n>| ` tags stripped; the caller owns the line coordinates. */
export function plainContent(passage: Passage): string {
	let out = "";
	const tagged = lines(passage.text);
	{
		let cursor3 = 0;
		const spin5 = (i: number, budget6: number): Break | undefined => {
			if (!(i < tagged.length)) return BREAK;
			const line = tagged[i]!;
			const prefix = `L${passage.start + i}| `;
			out += `${line.startsWith(prefix) ? line.slice(prefix.length) : line}\n`;

			if (budget6 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin5(i + 1, budget6 - 1);
		};
		unfold(() => spin5(cursor3, 64));
	}
	return out;
}

/** Bytes reserved per selected sketch line for its `<line>: ` tag and separator. */
const SKETCH_LINE_OVERHEAD = 12;
/** Minimum bytes worth spending on one more sketch line. */
const SKETCH_MIN_LINE = 24;
/** Longest single sketch line. */
const SKETCH_MAX_LINE = 180;

/**
 * A budgeted map of verbatim source lines, not an invented summary. Lines are
 * ranked by keyword weight (plus a nudge for call-like lines) so deep
 * implementation text can outrank headers, then emitted in file order.
 */
export function sketch(
	passage: Passage,
	keywords: readonly string[],
	weights: readonly number[],
	budget: number,
): string {
	const plain = lines(plainContent(passage));
	const ranked: { index: number; score: number }[] = [];
	{
		let cursor4 = 0;
		const spin7 = (index: number, budget7: number): Break | undefined => {
			if (!(index < plain.length)) return BREAK;
			const line = plain[index]!;
			if (line.trim().length === 0) {
				if (budget7 === 0) {
					cursor4 = index + 1;
					return;
				}
				return spin7(index + 1, budget7 - 1);
			}
			const lower = line.toLowerCase();
			let score = line.includes("(") ? 0.1 : 0;
			{
				let cursor5 = 0;
				const spin6 = (k: number, budget8: number): Break | undefined => {
					if (!(k < keywords.length)) return BREAK;
					if (lower.includes(keywords[k]!)) score += weights[k]!;

					if (budget8 === 0) {
						cursor5 = k + 1;
						return;
					}
					return spin6(k + 1, budget8 - 1);
				};
				unfold(() => spin6(cursor5, 64));
			}
			ranked.push({ index, score });

			if (budget7 === 0) {
				cursor4 = index + 1;
				return;
			}
			return spin7(index + 1, budget7 - 1);
		};
		unfold(() => spin7(cursor4, 64));
	}
	ranked.sort((a, b) => b.score - a.score || a.index - b.index);
	const selected: { index: number; text: string }[] = [];
	let used = 0;
	first(ranked, ({ index }) => {
		const available = Math.max(0, budget - (used + SKETCH_LINE_OVERHEAD));
		if (available < SKETCH_MIN_LINE) return BREAK;
		const line = plain[index]!.trim();
		const text = `${passage.start + index}: ${clipBytes(line, Math.min(available, SKETCH_MAX_LINE))}`;
		used += Buffer.byteLength(text) + 1;
		selected.push({ index, text });
	});
	selected.sort((a, b) => a.index - b.index);
	return selected.map(entry => entry.text).join("\n");
}

/**
 * Union the judged-positive spans; never bridge an unjudged gap. A merged span
 * keeps the max probability so repeated or overlapping asks are not rewarded.
 * Strongest first, then earliest.
 */
export function mergeHeat(heat: readonly HeatRange[], threshold: number): HeatRange[] {
	const kept = heat
		.filter(range => range.p >= threshold && range.p > 0 && range.start <= range.end)
		.sort((a, b) => a.start - b.start || a.end - b.end);
	const merged: HeatRange[] = [];
	each(kept, range => {
		const last = merged[merged.length - 1];
		if (last && range.start <= last.end + 1) {
			last.end = Math.max(last.end, range.end);
			if (range.p > last.p) last.p = range.p;
			return;
		}
		merged.push({ ...range });
	});
	return merged.sort((a, b) => b.p - a.p || a.start - b.start);
}

/** The most relevant ranges, strongest first, then earliest. */
export function rankedHeat(heat: readonly HeatRange[], limit: number): HeatRange[] {
	return heat
		.filter(range => range.p > 0)
		.sort((a, b) => b.p - a.p || a.start - b.start)
		.slice(0, limit);
}
