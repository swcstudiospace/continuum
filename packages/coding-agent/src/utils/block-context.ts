import { enclosingBlockBoundaries, warmBlockParse } from "@swcstudio/continuum-natives";
import { logger } from "@swcstudio/continuum-utils";
import { ensureGrammar } from "./grammars";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const OPEN_TO_CLOSE: Record<string, string> = {
	"(": ")",
	"[": "]",
	"{": "}",
};

const CLOSE_TO_OPEN: Record<string, string> = {
	")": "(",
	"]": "[",
	"}": "{",
};

/**
 * Lines containing any of these characters need char-by-char scanning when
 * the scanner is in code mode: brackets, string quotes, or comment markers.
 * Anything else can neither add boundaries nor change scanner state.
 */
const LINE_SCAN_PATTERN = /[()[\]{}'"`/#]/;

export interface LineSpan {
	startLine: number;
	endLine: number;
}

/** Where the source came from, so tree-sitter can pick a grammar. */
export interface BlockContextSource {
	path?: string;
	lang?: string;
	/**
	 * The whole source `fullLines` was split from, when the caller still holds it.
	 * Supplying it skips re-joining every line into a fresh whole-file string on
	 * the way to the parser. It MUST be the same content as `fullLines`; a
	 * differing trailing newline is the only tolerated variation, since it moves
	 * no node's line number.
	 *
	 * Every current supplier derives both from one buffer in the same breath, so
	 * the two cannot drift. Do NOT set it on a source object that is reused
	 * across two different line arrays — a before/after diff pair, say — because
	 * the boundary lines tree-sitter reports would then be indexed into the wrong
	 * array and surface off-by-N context rows.
	 */
	text?: string;
}

/**
 * Parse `source.text` into the native tree cache off the JS thread. The
 * block-context lookup is synchronous and, for a window that hides part of
 * the source, would otherwise run a cold whole-file parse on the event loop;
 * awaiting this first makes it a cache hit. A failure only means the lookup
 * parses on demand.
 */
export async function warmBlockContext(source: BlockContextSource & { text: string }): Promise<void> {
	if (!source.path && !source.lang) return;
	try {
		await ensureGrammar({ path: source.path, lang: source.lang });
		await warmBlockParse({ code: source.text, path: source.path, lang: source.lang });
	} catch (error) {
		logger.debug("warmBlockParse failed; block context parses on demand", { error });
	}
}

export type LineEntry = { kind: "line"; lineNumber: number; text: string; context: boolean } | { kind: "ellipsis" };

interface StackEntry {
	opener: string;
	lineNumber: number;
	text: string;
	visible: boolean;
}

type ScannerMode = "code" | "single" | "double" | "template" | "blockComment";

function normalizeLineSpans(spans: readonly LineSpan[], totalLines: number): LineSpan[] {
	if (totalLines <= 0) return [];
	const normalized: LineSpan[] = [];
	each(spans, span => {
		const startLine = Math.max(1, Math.trunc(span.startLine));
		const endLine = Math.min(totalLines, Math.trunc(span.endLine));
		if (endLine < startLine) return;
		normalized.push({ startLine, endLine });
	});
	if (normalized.length <= 1) return normalized;
	normalized.sort((left, right) => left.startLine - right.startLine || left.endLine - right.endLine);
	const merged: LineSpan[] = [];
	each(normalized, span => {
		const previous = merged[merged.length - 1];
		if (previous && span.startLine <= previous.endLine + 1) {
			previous.endLine = Math.max(previous.endLine, span.endLine);
			return;
		}
		merged.push({ ...span });
	});
	return merged;
}

function visibleLineNumbers(spans: readonly LineSpan[]): Set<number> {
	const visible = new Set<number>();
	each(spans, span => {
		{
			let cursor = span.startLine;
			const spin = (line: number, budget: number): Break | undefined => {
				if (!(line <= span.endLine)) return BREAK;
				visible.add(line);

				if (budget === 0) {
					cursor = line + 1;
					return;
				}
				return spin(line + 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
	});
	return visible;
}

function hasEveryLineVisible(visible: ReadonlySet<number>, totalLines: number): boolean {
	return totalLines > 0 && visible.size >= totalLines;
}

/** Whether `spans` show all of a `totalLines`-line source, so block context has nothing to add. */
export function spansCoverEveryLine(spans: readonly LineSpan[], totalLines: number): boolean {
	return hasEveryLineVisible(visibleLineNumbers(normalizeLineSpans(spans, totalLines)), totalLines);
}

/** Collapse a set of visible line numbers into sorted, merged inclusive spans. */
function visibleSetToSpans(visible: ReadonlySet<number>): LineSpan[] {
	const sorted = [...visible].sort((left, right) => left - right);
	const spans: LineSpan[] = [];
	each(sorted, line => {
		const previous = spans[spans.length - 1];
		if (previous && line <= previous.endLine + 1) {
			previous.endLine = line;
			return;
		}
		spans.push({ startLine: line, endLine: line });
	});
	return spans;
}

/**
 * Tree-sitter-backed block boundaries. For each multi-line named node whose
 * span crosses the visible window, the native side returns the boundary line
 * outside that window (closer when the opener is shown, opener when the closer
 * is shown). Returns `null` when the language is unrecognized or the source has
 * a syntax error so the caller can fall back to a lexical bracket scan.
 */
function nativeBlockContext(
	fullLines: readonly string[],
	visible: ReadonlySet<number>,
	source: BlockContextSource,
): Map<number, string> | null {
	if (!source.path && !source.lang) return null;
	const ranges = visibleSetToSpans(visible);
	if (ranges.length === 0) return new Map();
	let boundaries: number[] | null;
	try {
		boundaries = enclosingBlockBoundaries({
			code: source.text ?? fullLines.join("\n"),
			path: source.path,
			lang: source.lang,
			ranges,
		});
	} catch (error) {
		logger.debug("enclosingBlockBoundaries failed; using lexical bracket fallback", { error });
		return null;
	}
	if (boundaries === null) return null;
	const context = new Map<number, string>();
	each(boundaries, lineNumber => {
		if (visible.has(lineNumber)) return;
		context.set(lineNumber, fullLines[lineNumber - 1] ?? "");
	});
	return context;
}

function findMatchingStackIndex(stack: readonly StackEntry[], opener: string): number {
	{
		let cursor2 = stack.length - 1;
		const spin2 = (index: number, budget2: number): Returned<number> | Break | undefined => {
			if (!(index >= 0)) return BREAK;
			if (stack[index].opener === opener) return returning(index);

			if (budget2 === 0) {
				cursor2 = index - 1;
				return;
			}
			return spin2(index - 1, budget2 - 1);
		};
		{
			const walked = unfold(() => spin2(cursor2, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return -1;
}

function isHashCommentStart(line: string, index: number): boolean {
	if (line[index] !== "#") return false;
	{
		let cursor3 = 0;
		const spin3 = (i: number, budget3: number): Returned<boolean> | Break | undefined => {
			if (!(i < index)) return BREAK;
			const ch = line[i];
			if (ch !== " " && ch !== "\t") return returning(false);

			if (budget3 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin3(i + 1, budget3 - 1);
		};
		{
			const walked1 = unfold(() => spin3(cursor3, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return true;
}

/**
 * Lexical bracket-matching fallback for sources tree-sitter can't parse
 * (unknown extensions, syntax errors). Pairs `()[]{}` while skipping strings
 * and line/block comments, and reports the matching line when one endpoint is
 * visible and the other is not.
 */
function lexicalBracketContext(fullLines: readonly string[], visible: ReadonlySet<number>): Map<number, string> {
	const context = new Map<number, string>();
	const stack: StackEntry[] = [];
	let mode: ScannerMode = "code";
	let escaped = false;
	// Set when the single pass below sees a bracket opener outside strings
	// and comments. Without one, no boundary lines can exist and the trailing
	// visible-line sweep is skipped.
	let sawBracket = false;
	{
		let cursor4 = 0;
		const spin5 = (lineIndex: number, budget4: number): Break | undefined => {
			if (!(lineIndex < fullLines.length)) return BREAK;
			const line = fullLines[lineIndex] ?? "";
			// In code mode a line without brackets, quotes, or comment markers can
			// neither add boundaries nor change scanner state: skip it char-by-char
			// cost without a separate pre-scan pass. Other modes still scan every
			// line so multi-line strings and block comments track their end.
			if (mode === "code" && !LINE_SCAN_PATTERN.test(line)) {
				if (budget4 === 0) {
					cursor4 = lineIndex + 1;
					return;
				}
				return spin5(lineIndex + 1, budget4 - 1);
			}
			const lineNumber = lineIndex + 1;
			const lineVisible = visible.has(lineNumber);
			let index = 0;
			{
				const spin4 = (budget5: number): Break | undefined => {
					if (!(index < line.length)) return BREAK;
					const ch = line[index];
					const next = index + 1 < line.length ? line[index + 1] : "";

					if (mode === "blockComment") {
						if (ch === "*" && next === "/") {
							mode = "code";
							index += 2;
							return budget5 === 0 ? undefined : spin4(budget5 - 1);
						}
						index++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					}

					if (mode === "single" || mode === "double" || mode === "template") {
						if (escaped) {
							escaped = false;
							index++;
							return budget5 === 0 ? undefined : spin4(budget5 - 1);
						}
						if (ch === "\\") {
							escaped = true;
							index++;
							return budget5 === 0 ? undefined : spin4(budget5 - 1);
						}
						if (
							(mode === "single" && ch === "'") ||
							(mode === "double" && ch === '"') ||
							(mode === "template" && ch === "`")
						) {
							mode = "code";
						}
						index++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					}

					if (ch === "/" && next === "/") return BREAK;
					if (ch === "/" && next === "*") {
						mode = "blockComment";
						index += 2;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					}
					if (isHashCommentStart(line, index)) return BREAK;
					if (ch === "'") {
						mode = "single";
						escaped = false;
						index++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					}
					if (ch === '"') {
						mode = "double";
						escaped = false;
						index++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					}
					if (ch === "`") {
						mode = "template";
						escaped = false;
						index++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					}

					if (OPEN_TO_CLOSE[ch]) {
						sawBracket = true;
						stack.push({ opener: ch, lineNumber, text: line, visible: lineVisible });
						index++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					}

					const opener = CLOSE_TO_OPEN[ch];
					if (opener) {
						const matchIndex = findMatchingStackIndex(stack, opener);
						if (matchIndex !== -1) {
							const [matched] = stack.splice(matchIndex);
							if (matched) {
								if (lineVisible && !matched.visible) context.set(matched.lineNumber, matched.text);
								if (matched.visible && !lineVisible) context.set(lineNumber, line);
							}
						}
					}

					index++;

					return budget5 === 0 ? undefined : spin4(budget5 - 1);
				};
				unfold(() => spin4(64));
			}

			if (mode === "single" || mode === "double") {
				mode = "code";
				escaped = false;
			}

			if (budget4 === 0) {
				cursor4 = lineIndex + 1;
				return;
			}
			return spin5(lineIndex + 1, budget4 - 1);
		};
		unfold(() => spin5(cursor4, 64));
	}
	// No openers outside strings/comments means no boundary lines exist;
	// skip the visible-line sweep entirely.
	if (sawBracket)
		each(visible, lineNumber => {
			context.delete(lineNumber);
		});
	return context;
}

/**
 * Resolve the off-window boundary lines for a visible window: tree-sitter
 * syntactic spans first (covers brace and indentation languages), falling back
 * to a lexical bracket scan when the grammar is unavailable. Returns a map of
 * `lineNumber → source text` for the lines to surface, never including a line
 * already visible.
 */
export function findBlockContextLines(
	fullLines: readonly string[],
	visibleInput: ReadonlySet<number> | readonly number[],
	source: BlockContextSource = {},
): Map<number, string> {
	const visible = visibleInput instanceof Set ? visibleInput : new Set(visibleInput);
	if (visible.size === 0 || hasEveryLineVisible(visible, fullLines.length)) return new Map();
	return nativeBlockContext(fullLines, visible, source) ?? lexicalBracketContext(fullLines, visible);
}

/**
 * Build display entries for `visibleSpans` plus any off-window block-boundary
 * lines, in source order, with `{ kind: "ellipsis" }` markers inserted across
 * non-contiguous gaps. `options.lineText` lets callers substitute display text
 * (e.g. column-truncated lines) for a given line number; `options.blockContext:
 * false` leaves the boundary lines out, for rows without line numbers that could
 * not tell them from the selection.
 */
export function buildLineEntriesWithBlockContext(
	fullLines: readonly string[],
	visibleSpans: readonly LineSpan[],
	source: BlockContextSource = {},
	options: {
		lineText?: (lineNumber: number, sourceText: string, context: boolean) => string;
		blockContext?: boolean;
	} = {},
): LineEntry[] {
	const spans = normalizeLineSpans(visibleSpans, fullLines.length);
	const visible = visibleLineNumbers(spans);
	const context =
		options.blockContext === false ? new Map<number, string>() : findBlockContextLines(fullLines, visible, source);
	const allLines = new Set<number>(visible);
	each(context.keys(), lineNumber => {
		allLines.add(lineNumber);
	});

	const sorted = [...allLines].sort((left, right) => left - right);
	const entries: LineEntry[] = [];
	let previousLine: number | undefined;
	each(sorted, lineNumber => {
		if (previousLine !== undefined && lineNumber > previousLine + 1) {
			entries.push({ kind: "ellipsis" });
		}
		const sourceText = fullLines[lineNumber - 1] ?? "";
		const isContext = context.has(lineNumber);
		entries.push({
			kind: "line",
			lineNumber,
			text: options.lineText?.(lineNumber, sourceText, isContext) ?? sourceText,
			context: isContext,
		});
		previousLine = lineNumber;
	});

	return entries;
}

export function lineEntriesToPlainText(entries: readonly LineEntry[], ellipsis = "…"): string {
	return entries.map(entry => (entry.kind === "ellipsis" ? ellipsis : entry.text)).join("\n");
}
