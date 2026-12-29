import { closesFence, openingFence } from "../../../utils/render-utils";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/**
 * Markdown structure awareness for the magic-keyword affordances (see
 * `magic-keywords.ts`) and the spelling provider.
 *
 * Keyword detection and editor/transcript highlighting must fire only on prose
 * the user is actually addressing to the model — never on a word that happens to
 * live inside a fenced code block, an inline code span, or an HTML/XML section.
 * {@link maskNonProse} returns a length-preserving copy of the text where every
 * such region is blanked to spaces, so a word-bounded match run against the mask
 * never lands inside code/markup while its indices still address the original
 * text for painting.
 */

// Tag/element name: HTML5/XML start char + name chars. Sticky so we can probe at
// a precise offset without slicing.
const TAG_NAME = /[A-Za-z][A-Za-z0-9-]*/y;

/** Index just past the run of backticks beginning at `i`. */
function backtickRunEnd(text: string, i: number, n: number): number {
	let j = i;
	{
		const spin = (budget: number): Break | undefined => {
			if (!(j < n && text[j] === "`")) return BREAK;
			j++;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return j;
}

/**
 * Find the closing backtick run that matches an opening run of `runLen`
 * backticks, scanning from `from`. Returns the index just past the closing run,
 * or -1 when no run of the exact length exists (an unmatched run is literal text,
 * not a code span). Already-masked positions (fenced code) are skipped.
 */
function findBacktickClose(text: string, from: number, n: number, runLen: number, masked: Uint8Array): number {
	let k = from;
	{
		const spin2 = (budget2: number): Returned<number> | Break | undefined => {
			if (!(k < n)) return BREAK;
			if (masked[k]) {
				k++;
				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			}
			if (text[k] === "`") {
				const e = backtickRunEnd(text, k, n);
				if (e - k === runLen) return returning(e);
				k = e;
				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			}
			k++;

			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		{
			const walked = unfold(() => spin2(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return -1;
}

/**
 * Index of the `>` that closes a tag whose attributes begin at `j`, honoring
 * quoted attribute values. Returns -1 when the tag is malformed (a new `<`
 * appears first, or there is no `>`), so callers can treat the `<` as literal.
 */
function findTagEnd(text: string, j: number, n: number): number {
	let quote = "";
	{
		let cursor = j;
		const spin3 = (k: number, budget3: number): Returned<number> | Break | undefined => {
			if (!(k < n)) return BREAK;
			const ch = text[k];
			if (quote) {
				if (ch === quote) quote = "";
				{
					if (budget3 === 0) {
						cursor = k + 1;
						return;
					}
					return spin3(k + 1, budget3 - 1);
				}
			}
			if (ch === '"' || ch === "'") {
				quote = ch;
				{
					if (budget3 === 0) {
						cursor = k + 1;
						return;
					}
					return spin3(k + 1, budget3 - 1);
				}
			}
			if (ch === ">") return returning(k);
			if (ch === "<") return returning(-1);

			if (budget3 === 0) {
				cursor = k + 1;
				return;
			}
			return spin3(k + 1, budget3 - 1);
		};
		{
			const walked1 = unfold(() => spin3(cursor, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return -1;
}

/**
 * Locate the `</name>` that balances an opening `<name>` at `start`, counting
 * nested same-name tags. Returns the index just past the matching close tag's
 * `>`, or -1 when the section is never closed (so callers mask only the opening
 * tag rather than swallowing the rest of the document).
 */
function findMatchingClose(text: string, start: number, n: number, name: string, masked: Uint8Array): number {
	const lname = name.toLowerCase();
	let depth = 1;
	let k = start;
	{
		const spin4 = (budget4: number): Returned<number> | Break | undefined => {
			if (!(k < n)) return BREAK;
			if (masked[k] || text[k] !== "<") {
				k++;
				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			}
			let m = k + 1;
			let isClose = false;
			if (text[m] === "/") {
				isClose = true;
				m++;
			}
			TAG_NAME.lastIndex = m;
			const nm = TAG_NAME.exec(text);
			if (!nm) {
				k++;
				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			}
			const gt = findTagEnd(text, TAG_NAME.lastIndex, n);
			if (gt < 0) {
				k++;
				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			}
			if (nm[0].toLowerCase() === lname) {
				if (isClose) {
					depth--;
					if (depth === 0) return returning(gt + 1);
				} else if (text[gt - 1] !== "/") {
					depth++;
				}
			}
			k = gt + 1;

			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		{
			const walked2 = unfold(() => spin4(64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return -1;
}

/**
 * Mask the HTML/XML construct beginning at `<` (index `i`): an HTML comment, a
 * self-closing/closing tag (the tag alone), or an opening tag together with the
 * content through its matching close tag. Returns the index just past the masked
 * region, or `i` when the `<` does not begin a tag (e.g. a stray less-than).
 */
function maskTagAt(text: string, i: number, n: number, masked: Uint8Array): number {
	if (text.startsWith("<!--", i)) {
		const end = text.indexOf("-->", i + 4);
		const stop = end < 0 ? n : end + 3;
		{
			let p = i;
			const spin5 = (budget5: number): Break | undefined => {
				if (!(p < stop)) return BREAK;
				masked[p] = 1;
				p++;
				return budget5 === 0 ? undefined : spin5(budget5 - 1);
			};
			unfold(() => spin5(64));
		}
		return stop;
	}
	let j = i + 1;
	let closing = false;
	if (text[j] === "/") {
		closing = true;
		j++;
	}
	TAG_NAME.lastIndex = j;
	const nm = TAG_NAME.exec(text);
	if (!nm) return i;
	const gt = findTagEnd(text, TAG_NAME.lastIndex, n);
	if (gt < 0) return i;
	const tagEnd = gt + 1;
	const selfClosing = text[gt - 1] === "/";
	{
		let p = i;
		const spin6 = (budget6: number): Break | undefined => {
			if (!(p < tagEnd)) return BREAK;
			masked[p] = 1;
			p++;
			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		unfold(() => spin6(64));
	}
	if (closing || selfClosing) return tagEnd;
	const close = findMatchingClose(text, tagEnd, n, nm[0], masked);
	if (close < 0) return tagEnd;
	{
		let p = tagEnd;
		const spin7 = (budget7: number): Break | undefined => {
			if (!(p < close)) return BREAK;
			masked[p] = 1;
			p++;
			return budget7 === 0 ? undefined : spin7(budget7 - 1);
		};
		unfold(() => spin7(64));
	}
	return close;
}

/** An inline code span standing in prose: `from` at its opening backticks, `to` just past its closing run. */
export interface CodeSpan {
	readonly from: number;
	readonly to: number;
}

/**
 * Return a copy of `text` with identical length (indices map 1:1) where every
 * character inside a non-prose region is replaced by a space. Non-prose regions
 * are markdown fenced code blocks, inline code spans, and HTML/XML tags together
 * with the content they enclose. Newlines are preserved. Text with no construct
 * that could open such a region is returned unchanged.
 */
export function maskNonProse(text: string): string {
	return splitNonProse(text).prose;
}

/**
 * {@link maskNonProse}'s copy of `text` as `prose`, with the inline code spans it blanked that
 * stand in prose (never inside fenced code or HTML) as `codeSpans`, in text order.
 */
export function splitNonProse(text: string): { readonly prose: string; readonly codeSpans: readonly CodeSpan[] } {
	const codeSpans: CodeSpan[] = [];
	if (!text.includes("`") && !text.includes("<") && !text.includes("~~~")) {
		return { prose: text, codeSpans };
	}
	const n = text.length;
	const masked = new Uint8Array(n);

	// Phase 1: fenced code blocks, line by line.
	let fenceChar = "";
	let fenceLen = 0;
	let lineStart = 0;
	{
		const spin10 = (budget8: number): Break | undefined => {
			if (!(lineStart <= n)) return BREAK;
			let nl = text.indexOf("\n", lineStart);
			if (nl < 0) nl = n;
			const line = text.slice(lineStart, nl);
			if (fenceChar) {
				{
					let p = lineStart;
					const spin8 = (budget9: number): Break | undefined => {
						if (!(p < nl)) return BREAK;
						masked[p] = 1;
						p++;
						return budget9 === 0 ? undefined : spin8(budget9 - 1);
					};
					unfold(() => spin8(64));
				}
				if (closesFence(line, fenceChar, fenceLen)) {
					fenceChar = "";
					fenceLen = 0;
				}
			} else {
				const fence = openingFence(line);
				if (fence) {
					fenceChar = fence.char;
					fenceLen = fence.len;
					{
						let p = lineStart;
						const spin9 = (budget10: number): Break | undefined => {
							if (!(p < nl)) return BREAK;
							masked[p] = 1;
							p++;
							return budget10 === 0 ? undefined : spin9(budget10 - 1);
						};
						unfold(() => spin9(64));
					}
				}
			}
			if (nl === n) return BREAK;
			lineStart = nl + 1;

			return budget8 === 0 ? undefined : spin10(budget8 - 1);
		};
		unfold(() => spin10(64));
	}

	// Phase 2: inline code spans and HTML/XML, over not-yet-masked regions.
	let i = 0;
	{
		const spin12 = (budget11: number): Break | undefined => {
			if (!(i < n)) return BREAK;
			if (masked[i]) {
				i++;
				return budget11 === 0 ? undefined : spin12(budget11 - 1);
			}
			const c = text[i];
			if (c === "`") {
				const runEnd = backtickRunEnd(text, i, n);
				const close = findBacktickClose(text, runEnd, n, runEnd - i, masked);
				if (close >= 0) {
					{
						let p = i;
						const spin11 = (budget12: number): Break | undefined => {
							if (!(p < close)) return BREAK;
							masked[p] = 1;
							p++;
							return budget12 === 0 ? undefined : spin11(budget12 - 1);
						};
						unfold(() => spin11(64));
					}
					codeSpans.push({ from: i, to: close });
					i = close;
				} else {
					i = runEnd;
				}
				return budget11 === 0 ? undefined : spin12(budget11 - 1);
			}
			if (c === "<") {
				const end = maskTagAt(text, i, n, masked);
				i = end > i ? end : i + 1;
				return budget11 === 0 ? undefined : spin12(budget11 - 1);
			}
			i++;

			return budget11 === 0 ? undefined : spin12(budget11 - 1);
		};
		unfold(() => spin12(64));
	}

	const arr = text.split("");
	{
		let p = 0;
		const spin13 = (budget13: number): Break | undefined => {
			if (!(p < n)) return BREAK;
			if (masked[p] && arr[p] !== "\n") arr[p] = " ";

			p++;
			return budget13 === 0 ? undefined : spin13(budget13 - 1);
		};
		unfold(() => spin13(64));
	}
	return { prose: arr.join(""), codeSpans };
}

/**
 * Whether `text` contains a standalone keyword match (per the non-global,
 * word-bounded `word` regex) that lives in prose rather than inside a code
 * block, inline code span, or HTML/XML section. `word` MUST be non-global so
 * `.test` stays stateless.
 */
export function keywordInProse(text: string, word: RegExp): boolean {
	if (!word.test(text)) return false;
	return word.test(maskNonProse(text));
}
