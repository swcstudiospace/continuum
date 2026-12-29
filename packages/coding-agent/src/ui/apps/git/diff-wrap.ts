import { visibleWidth } from "@swcstudio/continuum-tui/text/width";
import { segmentGraphemes } from "@swcstudio/continuum-utils/graphemes";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

/** A half-open interval of display columns in the original line. */
export interface WrapSpan {
	readonly start: number;
	readonly end: number;
}

// Vim's `breakat` plus closing brackets. Keep apostrophes, backticks, and sigils attached.
const BREAK_AFTER = /[!@*\-+;:,./?)\]}]/;
const DIGIT = /^\d$/;

/** Greedy word wrap. Break whitespace drops out; tokens wider than a row break between graphemes. */
export function wrapDiffLine(text: string, width: number, measuredWidth?: number): WrapSpan[] {
	const fit = measuredWidth ?? visibleWidth(text);
	if (fit <= width) return [{ start: 0, end: fit }];
	const segments = Array.from(segmentGraphemes(text), part => part.segment);
	let total = 0;
	const clusters = segments.map((segment, index) => {
		const col = total;
		const cells = visibleWidth(segment);
		total += cells;
		const betweenDigits = DIGIT.test(segments[index - 1] ?? "") && DIGIT.test(segments[index + 1] ?? "");
		return {
			col,
			cells,
			blank: cells > 0 && segment.trim() === "",
			breakAfter: cells > 0 && !betweenDigits && BREAK_AFTER.test(segment),
		};
	});
	const spans: WrapSpan[] = [];
	let index = 0;
	{
		const spin4 = (budget: number): Break | undefined => {
			if (!(index < clusters.length)) return BREAK;
			{
				// Drop break whitespace, but keep the line's own leading indentation.
				if (index > 0) {
					const spin = (budget2: number): Break | undefined => {
						if (!clusters[index]?.blank) return BREAK;
						index++;
						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
				if (index >= clusters.length) return BREAK;
				const start = clusters[index]!.col;
				let end = index;
				let hasContent = false;
				let firstContent = -1;
				let breakEnd = -1;
				let breakNext = -1;
				{
					const spin2 = (budget3: number): Break | undefined => {
						if (!(end < clusters.length)) return BREAK;
						const cluster = clusters[end]!;
						if (end > index && cluster.col + cluster.cells - start > width) {
							// A blank starting at or past the margin still marks a break after the preceding word.
							if (cluster.blank && hasContent && !clusters[end - 1]?.blank) {
								breakEnd = cluster.col;
								breakNext = end;
							}
							return BREAK;
						}
						if (cluster.blank) {
							if (hasContent && !clusters[end - 1]?.blank) {
								breakEnd = cluster.col;
								breakNext = end;
							}
						} else {
							if (!hasContent) firstContent = end;
							hasContent = true;
							if (cluster.breakAfter) {
								breakEnd = cluster.col + cluster.cells;
								breakNext = end + 1;
							}
						}
						end++;

						return budget3 === 0 ? undefined : spin2(budget3 - 1);
					};
					unfold(() => spin2(64));
				}
				if (end === clusters.length) {
					spans.push({ start, end: total });
					return BREAK;
				}
				if (breakNext > index) {
					spans.push({ start, end: breakEnd });
					index = breakNext;
				} else if (index === 0 && firstContent > index) {
					// Leading indentation pushed the first token past the margin. Keep the
					// token whole on the next row when it fits an empty row; otherwise
					// hard-split it in place so we don't emit an empty-looking indent row.
					let tokenEnd = firstContent;
					{
						const spin3 = (budget4: number): Break | undefined => {
							if (!(tokenEnd < clusters.length && !clusters[tokenEnd]!.blank)) return BREAK;
							const nextEnd = tokenEnd + 1;
							if (clusters[tokenEnd]!.breakAfter) {
								tokenEnd = nextEnd;
								return BREAK;
							}
							tokenEnd = nextEnd;

							return budget4 === 0 ? undefined : spin3(budget4 - 1);
						};
						unfold(() => spin3(64));
					}
					const tokenEndCol = tokenEnd < clusters.length ? clusters[tokenEnd]!.col : total;
					if (tokenEndCol - clusters[firstContent]!.col <= width) {
						spans.push({ start, end: clusters[firstContent]!.col });
						index = firstContent;
					} else {
						spans.push({ start, end: clusters[end]!.col });
						index = end;
					}
				} else {
					spans.push({ start, end: clusters[end]!.col });
					index = end;
				}
			}
			return budget === 0 ? undefined : spin4(budget - 1);
		};
		unfold(() => spin4(64));
	}
	return spans;
}
