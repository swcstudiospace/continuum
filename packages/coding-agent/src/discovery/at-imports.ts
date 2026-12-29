/**
 * @-import expansion for context files (AGENTS.md / CLAUDE.md / …).
 *
 * Other coding agents (Claude Code, Goose, Cline, …) treat `@path/to/file`
 * references inside their markdown memory files as inline includes. continuum
 * loads the same files in their native shape, so this module performs the
 * same expansion before content lands in the system prompt.
 *
 * Semantics mirror Claude Code's documented behavior:
 * - `@` must sit at start of line or after whitespace (so `git@github.com`
 *   and `user@example.com` are not treated as imports).
 * - Relative paths resolve against the importing file's directory, not the
 *   working directory.
 * - `\ ` inside a path represents a literal space; unescaped whitespace
 *   terminates the path.
 * - `~/...` resolves to the user's home directory.
 * - Imports inside fenced code blocks (` ``` ` / `~~~`) and inline code
 *   spans (`` `…` ``) are preserved verbatim so technical examples like
 *   `npm install @types/node` survive intact.
 * - Recursive imports are followed up to {@link MAX_AT_IMPORT_DEPTH} hops;
 *   cycles are broken silently. A file that is imported more than once is
 *   expanded at every occurrence — only an import pointing back into the
 *   current import chain counts as a cycle. Output therefore grows with
 *   fan-out raised to the depth: a file that imports the next one N times
 *   per level yields up to N^{@link MAX_AT_IMPORT_DEPTH} copies of the
 *   deepest file. A shared expansion budget also caps total file reads.
 * - When the referenced file cannot be read, the original `@token` is
 *   left untouched and a debug log is emitted.
 *
 * @see https://docs.claude.com/en/docs/claude-code/memory#import-additional-files
 */
import * as os from "node:os";
import * as path from "node:path";
import { logger } from "@swcstudio/continuum-utils";
import { readFile } from "../capability/fs";
import { type Break, BREAK, each, eachAsync, unfold, unfoldAsync } from "@swcstudio/continuum-kernel/unfold";

/** Maximum number of recursive `@`-import hops. Matches Claude Code's documented cap. */
export const MAX_AT_IMPORT_DEPTH = 5;

/** Maximum number of successfully expanded imports in one top-level document. */
export const MAX_AT_IMPORT_EXPANSIONS = 256;

/**
 * Matches a candidate `@import` token: a leading boundary (start-of-string
 * or single whitespace char) and a token whose first character is path-like.
 * Backslash-space pairs remain inside the token; other whitespace ends it.
 *
 * The boundary character is captured separately so the slice arithmetic in
 * {@link expandLine} aligns with the `@` position, not the whitespace.
 */
const AT_IMPORT_REGEX = /(^|[ \t])@([./~A-Za-z0-9_-](?:\\ |[^\s])*)/g;

/**
 * Trailing characters stripped from a captured path token: sentence-ending
 * punctuation, closing brackets, quotes. A lone trailing period is treated
 * as sentence grammar (e.g. `See @AGENTS.md.`) — legitimate file extensions
 * still match because the stripped set is anchored at the very end of the
 * token, so `@AGENTS.md` keeps the `.md` (the `d` is not in the set).
 */
const TRAILING_PUNCT = /[.,;:!?)\]}"']+$/;

export interface ExpandAtImportsOptions {
	/** Maximum hop depth (default: {@link MAX_AT_IMPORT_DEPTH}). */
	maxDepth?: number;
	/** Override the home directory used to resolve `~/...` (default: `os.homedir()`). */
	home?: string;
	/** Read imported files through a caller-owned discovery cache. */
	readFile?: (filePath: string) => Promise<string | null>;
}

interface Expansion {
	maxDepth: number;
	home: string;
	readFile: (filePath: string) => Promise<string | null>;
	remaining: number;
}

/**
 * Expand `@path/to/file` references in `content` against `filePath`'s directory.
 *
 * Returns the expanded text. When no imports match, the original string is
 * returned unchanged.
 */
export async function expandAtImports(
	content: string,
	filePath: string,
	options: ExpandAtImportsOptions = {},
): Promise<string> {
	const source = path.resolve(filePath);
	const expansion: Expansion = {
		maxDepth: options.maxDepth ?? MAX_AT_IMPORT_DEPTH,
		home: options.home ?? os.homedir(),
		readFile: options.readFile ?? readFile,
		remaining: MAX_AT_IMPORT_EXPANSIONS,
	};
	return await expand(content, path.dirname(source), [source], expansion);
}

async function expand(
	content: string,
	baseDir: string,
	chain: readonly string[],
	expansion: Expansion,
): Promise<string> {
	if (chain.length - 1 >= expansion.maxDepth) return content;

	const segments = splitMarkdownSegments(content);
	const out: string[] = [];
	await eachAsync(segments, async segment => {
		if (segment.kind === "code") {
			out.push(segment.text);
			return;
		}
		out.push(await expandTextSegment(segment.text, baseDir, chain, expansion));
	});
	return out.join("");
}

async function expandTextSegment(
	text: string,
	baseDir: string,
	chain: readonly string[],
	expansion: Expansion,
): Promise<string> {
	const lines = text.split("\n");
	{
		let i = 0;
		await unfoldAsync(async () => {
			if (!(i < lines.length)) return BREAK;
			lines[i] = await expandLine(lines[i], baseDir, chain, expansion);

			i++;
		});
	}
	return lines.join("\n");
}

async function expandLine(
	line: string,
	baseDir: string,
	chain: readonly string[],
	expansion: Expansion,
): Promise<string> {
	if (!line.includes("@")) return line;

	const matches: Array<{ start: number; end: number; importPath: string }> = [];
	each(line.matchAll(AT_IMPORT_REGEX), m => {
		const matchIndex = m.index ?? 0;
		const leading = m[1];
		const rawToken = m[2];
		const atPos = matchIndex + leading.length;
		if (isInsideInlineCode(line, atPos)) return;

		const trimmedToken = rawToken.replace(TRAILING_PUNCT, "");
		if (trimmedToken.length === 0) return;

		matches.push({
			start: atPos,
			end: atPos + 1 + trimmedToken.length,
			importPath: trimmedToken.replace(/\\ /g, " "),
		});
	});

	if (matches.length === 0) return line;

	const parts: string[] = [];
	let cursor = 0;
	await eachAsync(matches, async m => {
		parts.push(line.slice(cursor, m.start));
		const expanded = await resolveAndExpand(m.importPath, baseDir, chain, expansion);
		parts.push(expanded ?? line.slice(m.start, m.end));
		cursor = m.end;
	});
	parts.push(line.slice(cursor));
	return parts.join("");
}

async function resolveAndExpand(
	importPath: string,
	baseDir: string,
	chain: readonly string[],
	expansion: Expansion,
): Promise<string | null> {
	if (expansion.remaining <= 0) {
		logger.debug("@-import: expansion budget exhausted", { remaining: expansion.remaining });
		return null;
	}
	const resolved = resolveImportPath(importPath, baseDir, expansion.home);
	// Only an ancestor in the current import chain counts as a cycle. The
	// same file imported twice from unrelated places is expanded twice.
	if (chain.includes(resolved)) {
		logger.debug("@-import: skipping cyclic include", { path: resolved });
		return null;
	}

	const content = await expansion.readFile(resolved);
	if (content === null) {
		logger.debug("@-import: file not found", { path: resolved });
		return null;
	}

	expansion.remaining--;
	return await expand(content, path.dirname(resolved), [...chain, resolved], expansion);
}

function resolveImportPath(importPath: string, baseDir: string, home: string): string {
	if (importPath === "~") return path.resolve(home);
	if (importPath.startsWith("~/")) return path.resolve(home, importPath.slice(2));
	if (path.isAbsolute(importPath)) return path.resolve(importPath);
	return path.resolve(baseDir, importPath);
}

interface MarkdownSegment {
	kind: "text" | "code";
	text: string;
}

/**
 * Split markdown into alternating text/code segments by tracking fenced
 * code blocks. Inline code spans are handled per-line by {@link isInsideInlineCode}.
 *
 * A fence is recognized as a line whose first non-whitespace run is three or
 * more backticks (or tildes). The closing fence must use the same character
 * with at least as many marks as the opener.
 */
function splitMarkdownSegments(content: string): MarkdownSegment[] {
	const segments: MarkdownSegment[] = [];
	const lines = content.split("\n");
	let buffer: string[] = [];
	let bufferKind: MarkdownSegment["kind"] = "text";
	let fenceChar = "";
	let fenceLen = 0;

	const flush = (): void => {
		if (buffer.length === 0) return;
		segments.push({ kind: bufferKind, text: buffer.join("") });
		buffer = [];
	};

	{
		let cursor2 = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const line = lines[i];
			const isLast = i === lines.length - 1;
			// Re-attach each line's trailing newline so adjacent segments
			// concatenate without losing the boundary `\n`.
			const lineText = isLast ? line : `${line}\n`;
			const fence = matchFence(line);

			if (fence && bufferKind === "text") {
				flush();
				bufferKind = "code";
				buffer.push(lineText);
				fenceChar = fence.char;
				fenceLen = fence.len;
			} else if (fence && bufferKind === "code" && fence.char === fenceChar && fence.len >= fenceLen) {
				buffer.push(lineText);
				flush();
				bufferKind = "text";
				fenceChar = "";
				fenceLen = 0;
			} else {
				buffer.push(lineText);
			}

			if (isLast) flush();

			if (budget === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor2, 64));
	}
	return segments;
}

function matchFence(line: string): { char: string; len: number } | null {
	let i = 0;
	{
		const spin2 = (budget2: number): Break | undefined => {
			if (!(i < line.length && (line[i] === " " || line[i] === "\t"))) return BREAK;
			i++;
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	const char = line[i];
	if (char !== "`" && char !== "~") return null;
	let len = 0;
	{
		const spin3 = (budget3: number): Break | undefined => {
			if (!(i + len < line.length && line[i + len] === char)) return BREAK;
			len++;
			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}
	if (len < 3) return null;
	return { char, len };
}

/**
 * Returns `true` when `position` falls inside an unclosed inline-code span on
 * this line. Implemented as a backtick-parity scan so it handles repeated
 * delimiters like `` `` literal ` backtick `` `` correctly enough for the
 * "@-imports inside `code` should not expand" case.
 */
function isInsideInlineCode(line: string, position: number): boolean {
	let inSpan = false;
	let i = 0;
	{
		const spin5 = (budget4: number): Break | undefined => {
			if (!(i < position && i < line.length)) return BREAK;
			if (line[i] === "`") {
				{
					const spin4 = (budget5: number): Break | undefined => {
						if (!(i < line.length && line[i] === "`")) return BREAK;
						i++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					};
					unfold(() => spin4(64));
				}
				inSpan = !inSpan;
			} else {
				i++;
			}

			return budget4 === 0 ? undefined : spin5(budget4 - 1);
		};
		unfold(() => spin5(64));
	}
	return inSpan;
}
