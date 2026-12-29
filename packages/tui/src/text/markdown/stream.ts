/**
 * Source transforms for Markdown that is still arriving: what a renderer
 * should draw for a prefix of a document so later text only adds to it.
 */
import { mathCloserEnd, mathSpanAt } from "@swcstudio/continuum-utils/math-delimiters";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const FENCE_LINE = /^((?:[ \t]*>)*)([ \t]*)(`{3,}|~{3,})(.*)$/;
const LIST_ITEM = /^(?:[ \t]*>)*([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)\S/;

function columns(whitespace: string): number {
	// Spaces are one cell each; only a tab needs walking.
	if (!whitespace.includes("\t")) return whitespace.length;
	return Array.from(whitespace).reduce((cells, char) => cells + (char === "\t" ? 4 - (cells % 4) : 1), 0);
}

/**
 * Whether the end of `text` lies inside an open code fence. Fences may sit up
 * to three columns past the content column of the list item they are in;
 * anywhere else four columns in is indented code, not a fence.
 */
export function endsInsideOpenFence(text: string): boolean {
	// A streaming answer is scanned every frame as it grows: resume from its last complete line.
	let state: FenceState = { open: undefined, listColumn: 0 };
	let from = 0;
	each(fenceMemos, memo => {
		if (memo.prefix.length > from && text.length >= memo.prefix.length && text.startsWith(memo.prefix)) {
			state = memo.state;
			from = memo.prefix.length;
		}
	});
	const lastBreak = text.lastIndexOf("\n");
	if (lastBreak >= from) {
		state = scanFenceLines(text.slice(from, lastBreak), state);
		from = lastBreak + 1;
		fenceMemos.unshift({ prefix: text.slice(0, from), state });
		if (fenceMemos.length > FENCE_MEMOS) fenceMemos.pop();
	}
	return scanFenceLines(text.slice(from), state).open !== undefined;
}

/** Fence scanning state after some lines: the open fence, and the content column of the list item they are in. */
interface FenceState {
	readonly open: { readonly char: string; readonly length: number } | undefined;
	readonly listColumn: number;
}

/** The states of the last texts {@link endsInsideOpenFence} scanned, at their last line break. */
const fenceMemos: { readonly prefix: string; readonly state: FenceState }[] = [];
/** Texts remembered at once (an answer and its thinking stream side by side). */
const FENCE_MEMOS = 4;

/** `state` advanced over the lines of `chunk` (split on `\n`; a chunk without one is one line). */
function scanFenceLines(chunk: string, state: FenceState): FenceState {
	let { open, listColumn } = state;
	each(chunk.split("\n"), line => {
		if (open) {
			const match = FENCE_LINE.exec(line);
			if (
				match &&
				match[3]![0] === open.char &&
				match[3]!.length >= open.length &&
				match[4]!.trim() === "" &&
				columns(match[2]!) - listColumn <= 3
			)
				open = undefined;
			return;
		}
		if (line.trim() === "") return;
		const item = LIST_ITEM.exec(line);
		if (item) {
			listColumn = columns(item[1]!) + item[2]!.length + columns(item[3]!);
		} else {
			const indent = columns(/^[ \t]*/.exec(line)![0]);
			if (indent < listColumn) listColumn = 0;
		}
		const match = FENCE_LINE.exec(line);
		if (!match) return;
		const indent = columns(match[2]!);
		if (indent - listColumn > 3 || indent < 0) return;
		if (match[3]![0] === "`" && match[4]!.includes("`")) return;
		open = { char: match[3]![0]!, length: match[3]!.length };
	});
	return { open, listColumn };
}

/** Whether `line` holds an unescaped `|` (a table line needs no outer pipes). */
function hasPipe(line: string): boolean {
	return /(?:^|[^\\])\|/.test(line);
}

const DELIMITER_ROW =
	/^[ \t>]*(?:\|[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?|[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?)[ \t]*$/;

/**
 * `text` without the table row still being written at its end: a native
 * terminal lays out every row it gets, so a row is held back until its line
 * ends. Pipe lines that are no table yet (no delimiter row) or sit inside an
 * open fence are kept.
 */
export function holdPartialTableRow(text: string): string {
	const lineStart = text.lastIndexOf("\n") + 1;
	if (lineStart === 0) return text;
	const tail = text.slice(lineStart);
	// A line holding only indentation or quote markers so far may still become the next row.
	if (tail === "" || (!hasPipe(tail) && !/^[ \t>]+$/.test(tail))) return text;
	// Walk the complete lines above the partial one from the end: a table needs a
	// delimiter row with a pipe line directly above it, and every line between must be
	// pipe lines. Finding the line starts by hand keeps a streaming source from being
	// split (and copied) whole on every frame.
	let delimiter = false;
	let lineEnd = lineStart - 1;
	let above = "";
	{
		const spin = (budget: number): Break | undefined => {
			if (!(lineEnd > 0)) return BREAK;
			const start = text.lastIndexOf("\n", lineEnd - 1) + 1;
			const line = text.slice(start, lineEnd);
			if (line.replace(/^[ \t>]*/, "") === "" || !hasPipe(line)) return BREAK;
			if (DELIMITER_ROW.test(line) && hasPipe(above)) {
				delimiter = true;
				return BREAK;
			}
			above = line;
			lineEnd = start - 1;

			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	if (!delimiter || endsInsideOpenFence(text.slice(0, lineStart))) return text;
	return text.slice(0, lineStart);
}

/** Where the last block starts: after the last blank line. */
function lastBlockStart(text: string): number {
	let end = text.lastIndexOf("\n");
	const found = unfold<number>(() => {
		if (end <= 0) return 0;
		const prev = text.lastIndexOf("\n", end - 1);
		if (prev < 0) return 0;
		// A sticky test stops at the first other character and allocates nothing.
		BLANK_LINE.lastIndex = prev + 1;
		if (BLANK_LINE.test(text)) return end + 1;
		end = prev;
		return undefined;
	});
	return found;
}

/** A line of spaces, tabs and quote markers only. */
const BLANK_LINE = /[ \t>]*(?=\n)/y;

/** One past the matching `]` of the `[` at `open`, or -1. */
function labelEnd(text: string, open: number): number {
	let depth = 0;
	{
		let i = open;
		const spin4 = (budget4: number): Returned<number> | Break | undefined => {
			if (!(i < text.length)) return BREAK;
			const char = text[i];
			if (char === "\\") {
				i++;
				{
					i++;
					return budget4 === 0 ? undefined : spin4(budget4 - 1);
				}
			}
			if (char === "[") depth++;
			else if (char === "]" && --depth === 0) return returning(i + 1);

			i++;
			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		{
			const walked1 = unfold(() => spin4(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return -1;
}

interface OpenLink {
	readonly kind: "link";
	/** Unclosed `(` inside the destination plus the destination's own. */
	readonly depth: number;
}

interface OpenMath {
	readonly kind: "math";
	readonly opener: "$" | "$$" | "\\(";
	/** Offset of the body. */
	readonly body: number;
}

/** A link destination starting at `start` (after `(`): its end, or how many parens are open at the end of text. */
function destination(text: string, start: number): { end: number } | { open: number } | undefined {
	let depth = 1;
	{
		let i = start;
		const spin5 = (budget5: number): Returned<{ end: number } | { open: number } | undefined> | Break | undefined => {
			if (!(i < text.length)) return BREAK;
			const char = text[i]!;
			if (/\s/.test(char) && i === start) return returning(undefined);
			if (char === "\\") {
				i++;
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}
			if (char === "(") depth++;
			else if (char === ")" && --depth === 0) return returning({ end: i + 1 });
			else if (/\s/.test(char)) {
				// A title may follow; whatever it is, the destination is written.
				const close = text.indexOf(")", i);
				return returning(close === -1 ? undefined : { end: close + 1 });
			}

			i++;
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		{
			const walked2 = unfold(() => spin5(64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return { open: depth };
}

const SPAN_OPENER = /[\\`$[]/g;

/** The span left open at the end of `block`, or undefined (also for open code spans and images). */
function openSpan(block: string): OpenLink | OpenMath | undefined {
	{
		let i = 0;
		const spin6 = (budget6: number): Returned<OpenLink | OpenMath | undefined> | Break | undefined => {
			// Jump over prose: only these characters open anything.
			SPAN_OPENER.lastIndex = i;
			if (!SPAN_OPENER.test(block)) return BREAK;
			i = SPAN_OPENER.lastIndex - 1;
			const char = block[i]!;
			if (char === "\\") {
				if (block[i + 1] === "(") {
					const end = mathCloserEnd(block, i);
					if (end !== undefined) {
						i = end;
						return budget6 === 0 ? undefined : spin6(budget6 - 1);
					}
					return returning({ kind: "math", opener: "\\(", body: i + 2 });
				}
				i += 2;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			}
			if (char === "`") {
				const run = /^`+/.exec(block.slice(i))![0];
				const close = block.indexOf(run, i + run.length);
				if (close === -1) return returning(undefined);
				i = close + run.length;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			}
			if (char === "$") {
				// A closed pair is settled, math or not: `$$ so on $$` is words, not an opener waiting.
				const end = mathCloserEnd(block, i);
				if (end !== undefined) {
					i = end;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
				if (block[i + 1] === "$") return returning({ kind: "math", opener: "$$", body: i + 2 });
				const next = block[i + 1];
				if (next !== undefined && !/[\s\d$]/.test(next))
					return returning({ kind: "math", opener: "$", body: i + 1 });
				i++;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			}
			if (char === "[") {
				const image = block[i - 1] === "!";
				const end = labelEnd(block, i);
				if (end === -1) {
					i++;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
				if (block[end] !== "(") {
					i = end;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
				const dest = destination(block, end + 1);
				if (dest === undefined) {
					i = end;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
				if ("end" in dest) {
					i = dest.end;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
				return returning(image ? undefined : { kind: "link", depth: dest.open });
			}
			i++;

			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		{
			const walked3 = unfold(() => spin6(64));
			if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
		}
	}
	return undefined;
}

/**
 * `text` with an open link or math span in its last block closed the way it
 * is heading: a link destination gets its `)`, math loses a dangling partial
 * command or `^`/`_`, gets its braces balanced and its closer. Currency,
 * escapes, images, code spans and anything inside an open fence stay literal.
 */
export function speculativeStreamingSource(text: string): string {
	if (endsInsideOpenFence(text)) return text;
	const start = lastBlockStart(text);
	const block = text.slice(start);
	const open = openSpan(block);
	if (!open) return text;
	if (open.kind === "link") return text + ")".repeat(open.depth);
	let body = block.slice(open.body);
	let closed: string;
	if (open.opener === "$$" && body.endsWith("$")) closed = `${text}$`;
	else {
		body = body.replace(/\\[A-Za-z]*$/, "").replace(/[\^_]+$/, "");
		if (body.trim() === "") return text;
		let braces = 0;
		{
			let i = 0;
			const spin7 = (budget7: number): Break | undefined => {
				if (!(i < body.length)) return BREAK;
				if (body[i] === "\\") i++;
				else if (body[i] === "{") braces++;
				else if (body[i] === "}") braces = Math.max(0, braces - 1);

				i++;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			};
			unfold(() => spin7(64));
		}
		const closer = open.opener === "\\(" ? "\\)" : open.opener;
		closed = text.slice(0, start + open.body) + body + "}".repeat(braces) + closer;
	}
	// A closer the grammar would not pair as math (`$$ so on`) would only show as a stray `$$`.
	return mathSpanAt(closed, start + open.body - open.opener.length) ? closed : text;
}

/**
 * The open cell of a streaming table's last row: its index while the row's
 * line is unterminated and not closed by a `|`, else -1.
 */
export function growingTableCell(raw: string): number {
	const lineStart = raw.lastIndexOf("\n") + 1;
	const line = raw.slice(lineStart);
	if (lineStart === 0 || line.trim() === "" || /(?:^|[^\\])\|[ \t]*$/.test(line)) return -1;
	const body = line.replace(/^[ \t>]*\|?/, "");
	let cells = 1;
	{
		let i = 0;
		const spin8 = (budget8: number): Break | undefined => {
			if (!(i < body.length)) return BREAK;
			if (body[i] === "\\") i++;
			else if (body[i] === "|") cells++;

			i++;
			return budget8 === 0 ? undefined : spin8(budget8 - 1);
		};
		unfold(() => spin8(64));
	}
	return cells - 1;
}

const ORPHAN_FENCE_LINE = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/;
const HEADING_LINE = /^ {0,3}#{1,6}[ \t]+\S/;
const FENCED_SOURCE_INTRO = /\b(?:code|example|markdown|output|snippet|source)\s*:?\s*$/i;

/** Whether `line` is a GFM table delimiter row under `headerLine` (same cell count, `---` cells). */
function isTableDelimiter(line: string, headerLine: string | undefined): boolean {
	if (!headerLine) return false;
	const delimiterCells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
	const headerCells = headerLine.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
	return (
		delimiterCells.length >= 2 &&
		headerCells.length === delimiterCells.length &&
		delimiterCells.every(cell => /^:?-{3,}:?$/.test(cell.trim())) &&
		headerCells.every(cell => cell.trim().length > 0)
	);
}

/**
 * A finished document without the bare closing fence some models (Gemini) emit
 * with no opener before going on with headings and tables: CommonMark reads
 * that lone fence as an opener and turns the rest of the report into one raw
 * code block. Only the unambiguous rich-document shape is repaired — one
 * unmatched bare fence after prose (not after an intro like `Example:`),
 * followed by both an ATX heading and a GFM table delimiter; incomplete code
 * blocks, fenced Markdown examples and matched fences stay untouched.
 */
export function repairOrphanClosingFence(text: string): string {
	const lines = text.split("\n");
	let open: { index: number; marker: string; info: string } | undefined;
	{
		let cursor2 = 0;
		const spin9 = (index: number, budget9: number): Break | undefined => {
			if (!(index < lines.length)) return BREAK;
			const match = ORPHAN_FENCE_LINE.exec(lines[index]!);
			if (!match) {
				if (budget9 === 0) {
					cursor2 = index + 1;
					return;
				}
				return spin9(index + 1, budget9 - 1);
			}
			const marker = match[1]!;
			const info = match[2]!.trim();
			if (!open) {
				open = { index, marker, info };
				{
					if (budget9 === 0) {
						cursor2 = index + 1;
						return;
					}
					return spin9(index + 1, budget9 - 1);
				}
			}
			if (marker[0] === open.marker[0] && marker.length >= open.marker.length && info === "") open = undefined;

			if (budget9 === 0) {
				cursor2 = index + 1;
				return;
			}
			return spin9(index + 1, budget9 - 1);
		};
		unfold(() => spin9(cursor2, 64));
	}
	if (open?.info !== "") return text;

	let previous = "";
	{
		let cursor3 = open.index - 1;
		const spin10 = (index: number, budget10: number): Break | undefined => {
			if (!(index >= 0)) return BREAK;
			previous = lines[index]!.trim();
			if (previous) return BREAK;

			if (budget10 === 0) {
				cursor3 = index - 1;
				return;
			}
			return spin10(index - 1, budget10 - 1);
		};
		unfold(() => spin10(cursor3, 64));
	}
	if (!previous || previous.endsWith(":") || FENCED_SOURCE_INTRO.test(previous)) return text;

	let hasHeading = false;
	let hasTableDelimiter = false;
	{
		let cursor4 = open.index + 1;
		const spin11 = (index: number, budget11: number): Returned<string> | Break | undefined => {
			if (!(index < lines.length)) return BREAK;
			hasHeading ||= HEADING_LINE.test(lines[index]!);
			hasTableDelimiter ||= isTableDelimiter(lines[index]!, lines[index - 1]);
			if (hasHeading && hasTableDelimiter) {
				lines.splice(open!.index, 1);
				return returning(lines.join("\n"));
			}

			if (budget11 === 0) {
				cursor4 = index + 1;
				return;
			}
			return spin11(index + 1, budget11 - 1);
		};
		{
			const walked4 = unfold(() => spin11(cursor4, 64));
			if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
		}
	}
	return text;
}
