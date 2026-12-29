/**
 * Diffs as styled terminal rows.
 *
 * continuum's compact diff text numbers every line: `+12|added`, `-12|removed`,
 * ` 12|context` (legacy `+12 added` too), with blank or `…` rows between
 * regions and any other row (a `@@` header) drawn as a dim note. Rows get a
 * `-12│` gutter (a number repeated from the row above is blanked), removed
 * rows the removed color, added rows the added color, context the muted diff
 * color with syntax highlighting when the file's language is known. A single
 * removed line replaced by a single added line marks the changed words in
 * inverse. Indentation of changed rows shows as dim `·` (spaces) and `→`
 * (tabs); tabs elsewhere expand to spaces.
 *
 * The TSP `diff` kind carries hunks instead: `parseCompactDiff` and
 * `parseUnifiedDiff` produce them and `renderDiffHunks` draws them.
 */
import { diffWords } from "@swcstudio/continuum-natives";
import { sanitizeText } from "@swcstudio/continuum-utils";
import { LRUCache } from "@swcstudio/continuum-utils/lru";
import type { TspDiffHunk } from "@swcstudio/continuum-wire";
import { type Theme, themeCacheId } from "../theme/contract";
import { highlightCode } from "./highlight";
import { languageFromPath } from "./lang";
import { replaceTabs, spaces, TAB_WIDTH, visibleWidth, widthEpoch, wrap } from "./width";
import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

type Marker = "+" | "-" | " ";

interface DiffRow {
	readonly marker: Marker;
	/** The line number as written (trimmed); "" when the row has none. */
	readonly number: string;
	readonly content: string;
}

const CANONICAL = /^([+\- ])(\s*\d+)\|(.*)$/s;
const LEGACY = /^([+\- ])(?:(\s*\d+)\s)?(.*)$/s;

function parseRow(line: string): DiffRow | undefined {
	const match = CANONICAL.exec(line) ?? LEGACY.exec(line);
	if (match === null) return undefined;
	return { marker: match[1] as Marker, number: (match[2] ?? "").trim(), content: match[3] ?? "" };
}

function isGap(line: string): boolean {
	const trimmed = line.trim();
	return trimmed === "" || trimmed === "..." || trimmed === "…";
}

function isCollapseMarker(row: DiffRow): boolean {
	return row.marker === " " && (row.content === "..." || row.content === "…");
}

const DIM = "\x1b[2m";
const DIM_OFF = "\x1b[22m";
const LEADING_INDENT = /^[ \t]+/;
const TAB_MARKER = `${DIM}${spaces(Math.floor(TAB_WIDTH / 2))}→${spaces(Math.max(0, TAB_WIDTH - Math.floor(TAB_WIDTH / 2) - 1))}${DIM_OFF}`;

/** Leading indentation drawn as dim `·` / `→`; tabs after it expand to spaces. */
function showIndent(text: string): string {
	const indent = LEADING_INDENT.exec(text)?.[0];
	if (indent === undefined) return replaceTabs(text);
	let shown = "";
	each(indent, char => {
		shown += char === "\t" ? TAB_MARKER : `${DIM}·${DIM_OFF}`;
	});
	return `${shown}${replaceTabs(text.slice(indent.length))}`;
}

/** A run of one side of a one-for-one replacement; `changed` runs hold the words that differ. */
export interface WordRun {
	readonly text: string;
	readonly changed: boolean;
}

const WORD_EDIT_BUDGET = 128;

/** Estimate the changed token count, ignoring identical ends. ASCII word runs are
 * single native tokens; count other non-space code points separately so scripts
 * tokenized character by character (e.g. CJK) cannot bypass the budget. */
function withinWordBudget(a: string, b: string): boolean {
	if (a.length + b.length <= WORD_EDIT_BUDGET) return true;
	const end = Math.min(a.length, b.length);
	let start = 0;
	{
		const spin = (budget: number): Break | undefined => {
			if (!(start < end && a.charCodeAt(start) === b.charCodeAt(start))) return BREAK;
			start++;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	let suffix = 0;
	{
		const spin2 = (budget2: number): Break | undefined => {
			if (!(suffix < end - start && a.charCodeAt(a.length - 1 - suffix) === b.charCodeAt(b.length - 1 - suffix)))
				return BREAK;
			suffix++;

			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	if (a.length + b.length - 2 * (start + suffix) <= WORD_EDIT_BUDGET) return true;
	let left = WORD_EDIT_BUDGET;
	{
		const walked1 = first([a, b], (text): Returned<boolean> | undefined => {
			const tokens = /\w+|\S/gu;
			const middle = text.slice(start, text.length - suffix);
			{
				const spin3 = (budget3: number): Returned<boolean> | Break | undefined => {
					if (!tokens.test(middle)) return BREAK;
					if (--left < 0) return returning(false);

					return budget3 === 0 ? undefined : spin3(budget3 - 1);
				};
				{
					const walked = unfold(() => spin3(64));
					if (walked !== undefined && walked !== BREAK) return walked;
				}
			}
		});
		if (walked1) return walked1.value;
	}
	return true;
}

function plainRun(text: string): WordRun[] {
	return [{ text, changed: false }];
}

/** Recover changed ranges in the original line when diffWords normalized the spacing between tokens. */
function projectWordRuns(text: string, runs: readonly WordRun[]): WordRun[] {
	const projected: WordRun[] = [];
	let offset = 0;
	let plainStart = 0;
	{
		const walked3 = first(runs, (run): Returned<WordRun[]> | undefined => {
			const value = run.text.trim();
			if (!value) return;
			{
				const spin4 = (budget4: number): Break | undefined => {
					if (!/\s/.test(text.charAt(offset))) return BREAK;
					offset++;
					return budget4 === 0 ? undefined : spin4(budget4 - 1);
				};
				unfold(() => spin4(64));
			}
			const start = offset;
			if (text.startsWith(value, offset)) {
				offset += value.length;
			} else {
				{
					let cursor = 0;
					const spin6 = (i: number, budget5: number): Returned<WordRun[]> | Break | undefined => {
						if (!(i < value.length)) return BREAK;
						if (/\s/.test(value[i]!)) {
							if (budget5 === 0) {
								cursor = i + 1;
								return;
							}
							return spin6(i + 1, budget5 - 1);
						}
						{
							const spin5 = (budget6: number): Break | undefined => {
								if (!/\s/.test(text.charAt(offset))) return BREAK;
								offset++;
								return budget6 === 0 ? undefined : spin5(budget6 - 1);
							};
							unfold(() => spin5(64));
						}
						if (text[offset++] !== value[i]) return returning(plainRun(text));

						if (budget5 === 0) {
							cursor = i + 1;
							return;
						}
						return spin6(i + 1, budget5 - 1);
					};
					{
						const walked2 = unfold(() => spin6(cursor, 64));
						if (walked2 !== undefined && walked2 !== BREAK) return walked2;
					}
				}
			}
			if (run.changed) {
				if (plainStart < start) projected.push({ text: text.slice(plainStart, start), changed: false });
				projected.push({ text: text.slice(start, offset), changed: true });
				plainStart = offset;
			}
		});
		if (walked3) return walked3.value;
	}
	if (/\S/.test(text.slice(offset))) return plainRun(text);
	if (plainStart < text.length) projected.push({ text: text.slice(plainStart), changed: false });
	return projected;
}

function exactRuns(text: string, runs: WordRun[]): WordRun[] {
	let offset = 0;
	{
		const walked4 = first(runs, (run): Returned<WordRun[]> | undefined => {
			if (!text.startsWith(run.text, offset)) return returning(projectWordRuns(text, runs));
			offset += run.text.length;
		});
		if (walked4) return walked4.value;
	}
	return offset === text.length ? runs : projectWordRuns(text, runs);
}

const wordRunCache = new LRUCache<string, { readonly removed: readonly WordRun[]; readonly added: readonly WordRun[] }>(
	{
		max: 512,
	},
);

/** Both sides of a one-for-one replacement as runs. Each side's first change leaves its leading whitespace unchanged. */
export function changedWordRuns(
	removed: string,
	added: string,
): { readonly removed: readonly WordRun[]; readonly added: readonly WordRun[] } {
	if (removed === added || !withinWordBudget(removed, added)) {
		return { removed: plainRun(removed), added: plainRun(added) };
	}
	const cacheable = removed.length + added.length <= 4096;
	const cacheKey = cacheable ? `${removed.length}|${removed}\0${added}` : undefined;
	if (cacheKey !== undefined) {
		const cached = wordRunCache.get(cacheKey);
		if (cached) return cached;
	}
	const before: WordRun[] = [];
	const after: WordRun[] = [];
	let firstRemoved = true;
	let firstAdded = true;
	each(diffWords(removed, added), part => {
		if (!part.added && !part.removed) {
			const keep = { text: part.value, changed: false };
			before.push(keep);
			after.push(keep);
			return;
		}
		const side = part.removed ? before : after;
		let value = part.value;
		if (part.removed ? firstRemoved : firstAdded) {
			const lead = /^\s*/.exec(value)![0];
			if (lead) side.push({ text: lead, changed: false });
			value = value.slice(lead.length);
		}
		if (value) side.push({ text: value, changed: true });
		if (part.removed) firstRemoved = false;
		else firstAdded = false;
	});
	const result = { removed: exactRuns(removed, before), added: exactRuns(added, after) };
	if (cacheKey !== undefined) wordRunCache.set(cacheKey, result);
	return result;
}

function renderWordRuns(runs: readonly WordRun[], theme: Theme): string {
	let text = "";
	each(runs, run => {
		text += run.changed ? theme.style("inverse", run.text) : run.text;
	});
	return showIndent(text);
}

/** Options for drawing a diff. */
export interface DiffRenderOptions {
	readonly theme: Theme;
	/** The changed file: its language highlights context rows. */
	readonly path?: string;
	/** A language overriding the one `path` gives. */
	readonly lang?: string;
}

/** Context rows highlighted run by run (a run never spans a gap or a collapse marker). */
function highlightContext(
	rows: readonly (DiffRow | undefined)[],
	lang: string | undefined,
	theme: Theme,
): Map<number, string> {
	const out = new Map<number, string>();
	if (lang === undefined) return out;
	let run: number[] = [];
	const flush = (): void => {
		if (run.length === 0) return;
		const lines = highlightCode(run.map(index => rows[index]!.content).join("\n"), lang, theme);
		run.forEach((index, i) => out.set(index, lines[i] ?? rows[index]!.content));
		run = [];
	};
	rows.forEach((row, index) => {
		if (row !== undefined && row.marker === " " && !isCollapseMarker(row)) run.push(index);
		else flush();
	});
	flush();
	return out;
}

function renderParsedRows(
	rows: readonly (DiffRow | undefined)[],
	rawLines: readonly string[],
	numberWidth: number,
	lang: string | undefined,
	theme: Theme,
): string[] {
	const highlighted = highlightContext(rows, lang, theme);

	let previous = "";
	const gutter = (marker: Marker, number: string, content: string): string => {
		if (number === "") {
			previous = "";
			return `${marker}${content}`;
		}
		const shown = number === previous ? "" : number;
		previous = number;
		const label = marker.trim() !== "" && shown !== "" ? `${marker}${shown}` : shown || marker.trim();
		return `${label.padStart(numberWidth + 1)}│${content}`;
	};

	const out: string[] = [];
	{
		let i = 0;
		const spin9 = (budget7: number): Break | undefined => {
			if (!(i < rows.length)) return BREAK;
			const row = rows[i];
			if (row === undefined) {
				previous = "";
				const raw = rawLines[i]!;
				out.push(theme.fg("toolDiffContext", isGap(raw) ? "…" : replaceTabs(raw)));
				i++;
				return budget7 === 0 ? undefined : spin9(budget7 - 1);
			}
			if (row.marker === " ") {
				const content = highlighted.get(i);
				out.push(
					theme.fg(
						"toolDiffContext",
						gutter(" ", row.number, content === undefined ? showIndent(row.content) : replaceTabs(content)),
					),
				);
				i++;
				return budget7 === 0 ? undefined : spin9(budget7 - 1);
			}
			const removed: DiffRow[] = [];
			{
				const spin7 = (budget8: number): Break | undefined => {
					if (!(i < rows.length && rows[i]?.marker === "-")) return BREAK;
					removed.push(rows[i++]!);
					return budget8 === 0 ? undefined : spin7(budget8 - 1);
				};
				unfold(() => spin7(64));
			}
			const added: DiffRow[] = [];
			{
				const spin8 = (budget9: number): Break | undefined => {
					if (!(i < rows.length && rows[i]?.marker === "+")) return BREAK;
					added.push(rows[i++]!);
					return budget9 === 0 ? undefined : spin8(budget9 - 1);
				};
				unfold(() => spin8(64));
			}
			if (removed.length === 1 && added.length === 1) {
				const runs = changedWordRuns(removed[0]!.content, added[0]!.content);
				out.push(theme.fg("toolDiffRemoved", gutter("-", removed[0]!.number, renderWordRuns(runs.removed, theme))));
				out.push(theme.fg("toolDiffAdded", gutter("+", added[0]!.number, renderWordRuns(runs.added, theme))));
				return budget7 === 0 ? undefined : spin9(budget7 - 1);
			}
			each(removed, line => {
				out.push(theme.fg("toolDiffRemoved", gutter("-", line.number, showIndent(line.content))));
			});
			each(added, line => {
				out.push(theme.fg("toolDiffAdded", gutter("+", line.number, showIndent(line.content))));
			});

			return budget7 === 0 ? undefined : spin9(budget7 - 1);
		};
		unfold(() => spin9(64));
	}
	return out;
}

/** continuum compact diff text as styled rows, one per diff line (unwrapped; see `wrapDiffRow`). */
export function renderDiff(text: string, options: DiffRenderOptions): string[] {
	const { theme } = options;
	const lines = sanitizeText(text).split("\n");
	const rows = lines.map(parseRow);
	// At least 3 digits, so a streaming diff keeps its gutter as it passes line 100.
	let numberWidth = 3;
	each(rows, row => {
		if (row !== undefined) numberWidth = Math.max(numberWidth, row.number.length);
	});
	const lang = options.lang ?? (options.path === undefined ? undefined : languageFromPath(options.path));
	return renderParsedRows(rows, lines, numberWidth, lang, theme);
}

const LEADING_SGR = /^(?:\x1b\[[0-9;:]*m)*/;
const DIFF_GUTTER = /^(\s*[+-]?\s*\d*)([|│])(.*)$/s;
const wrappedDiffRowCache = new LRUCache<string, readonly string[]>({ max: 1024 });

/**
 * One rendered diff row wrapped to `width`: content wraps beside the gutter,
 * continuation rows show a blank gutter with its rule, every row re-opens the
 * row's color and closes it at its end (`wrap` closes inverse at each break).
 * Rows without a gutter wrap plainly.
 */
export function wrapDiffRow(row: string, width: number): readonly string[] {
	if (width <= 0) return [row];
	if (row === "") return [""];
	const cacheKey = row.length <= 4096 ? `${width}|${widthEpoch()}\0${row}` : undefined;
	if (cacheKey !== undefined) {
		const cached = wrappedDiffRowCache.get(cacheKey);
		if (cached) return cached;
	}
	const open = LEADING_SGR.exec(row)![0];
	const rest = row.slice(open.length);
	const body = rest.endsWith("\x1b[39m") ? rest.slice(0, -5) : rest;
	const match = DIFF_GUTTER.exec(body);
	let wrapped: string[];
	if (match === null || match[1] === "" || (match[2] === "|" && !/^[+\-\s]\s*\d+$/.test(match[1]!))) {
		wrapped = wrap(row, width);
	} else {
		const prefix = `${match[1]}${match[2]}`;
		const prefixWidth = visibleWidth(prefix);
		const continuation = `${spaces(prefixWidth - 1)}${match[2]}`;
		wrapped = wrap(match[3]!, Math.max(1, width - prefixWidth)).map(
			(segment, index) => `${open}${index === 0 ? prefix : continuation}${segment}\x1b[39m`,
		);
	}
	if (cacheKey !== undefined) wrappedDiffRowCache.set(cacheKey, wrapped);
	return wrapped;
}

// ─── Hunks ──────────────────────────────────────────────────────────────────

/**
 * Hunks of continuum compact diff text. A blank or `…` row, or a jump in line
 * numbers, starts a new hunk. Removed rows carry old numbers, added rows new
 * ones, context rows old ones; the other side follows from the running
 * offset. Runs without a change (far anchor lines) are dropped.
 */
export function parseCompactDiff(text: string): TspDiffHunk[] {
	const hunks: TspDiffHunk[] = [];
	let lines: string[] = [];
	let changed = false;
	let oldStart = 1;
	let newStart = 1;
	let nextOld = 1;
	let nextNew = 1;
	const close = (): void => {
		if (changed) hunks.push({ oldStart, newStart, lines });
		lines = [];
		changed = false;
	};
	each(sanitizeText(text).split("\n"), line => {
		const row = parseRow(line);
		if (row === undefined || isCollapseMarker(row)) {
			if (isGap(line)) close();
			return;
		}
		const number = Number.parseInt(row.number, 10);
		const expected = row.marker === "+" ? nextNew : nextOld;
		if (Number.isFinite(number) && number !== expected) {
			close();
			nextOld += number - expected;
			nextNew += number - expected;
		}
		if (lines.length === 0) {
			oldStart = nextOld;
			newStart = nextNew;
		}
		if (row.marker !== "+") nextOld++;
		if (row.marker !== "-") nextNew++;
		changed ||= row.marker !== " ";
		lines.push(`${row.marker}${row.content}`);
	});
	close();
	return hunks;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Hunks of a standard unified diff (file headers and `\ No newline` notes are skipped). */
export function parseUnifiedDiff(text: string): TspDiffHunk[] {
	const hunks: TspDiffHunk[] = [];
	let current: { oldStart: number; newStart: number; lines: string[] } | undefined;
	each(text.split("\n"), line => {
		const header = HUNK_HEADER.exec(line);
		if (header !== null) {
			current = { oldStart: Number(header[1]), newStart: Number(header[2]), lines: [] };
			hunks.push(current);
			return;
		}
		if (current === undefined || line.startsWith("\\")) return;
		const marker = line[0];
		if (marker === "+" || marker === "-" || marker === " ") current.lines.push(line);
		else if (line === "") current.lines.push(" ");
		else current = undefined;
	});
	return hunks;
}

/** Hunks as continuum compact diff text (removed rows numbered old, added and context rows by their side), `…` between hunks. */
export function compactDiffText(hunks: readonly TspDiffHunk[]): string {
	const out: string[] = [];
	each(hunks, hunk => {
		if (out.length > 0) out.push("…");
		let oldLine = hunk.oldStart;
		let newLine = hunk.newStart;
		each(hunk.lines, line => {
			const marker = line[0] === "+" || line[0] === "-" ? line[0] : " ";
			const content = line.slice(1);
			if (marker === "+") out.push(`+${newLine++}|${content}`);
			else if (marker === "-") out.push(`-${oldLine++}|${content}`);
			else {
				out.push(` ${oldLine++}|${content}`);
				newLine++;
			}
		});
	});
	return out.join("\n");
}

const hunkRowCache = new LRUCache<string, readonly string[]>({
	max: 1024,
	maxSize: 4 * 1024 * 1024,
	sizeCalculation: (rows, key) => {
		let size = key.length;
		each(rows, row => {
			size += row.length;
		});
		return Math.max(1, size);
	},
});

function hunkNumberWidth(hunks: readonly TspDiffHunk[]): number {
	let maxNum = 999;
	each(hunks, hunk => {
		if (Math.max(hunk.oldStart, hunk.newStart) + hunk.lines.length <= maxNum) return;
		let oldLine = hunk.oldStart;
		let newLine = hunk.newStart;
		each(hunk.lines, line => {
			const marker = line[0] === "+" || line[0] === "-" ? line[0] : " ";
			if (marker === "+") {
				if (newLine > maxNum) maxNum = newLine;
				newLine++;
			} else if (marker === "-") {
				if (oldLine > maxNum) maxNum = oldLine;
				oldLine++;
			} else {
				if (oldLine > maxNum) maxNum = oldLine;
				oldLine++;
				newLine++;
			}
		});
	});
	return maxNum <= 999 ? 3 : String(maxNum).length;
}

function renderSingleHunk(hunk: TspDiffHunk, numberWidth: number, lang: string | undefined, theme: Theme): string[] {
	let oldLine = hunk.oldStart;
	let newLine = hunk.newStart;
	const rows: DiffRow[] = [];
	const rawLines: string[] = [];
	each(hunk.lines, line => {
		const marker: Marker = line[0] === "+" || line[0] === "-" ? line[0] : " ";
		const content = sanitizeText(line.slice(1));
		const number =
			marker === "+" ? String(newLine++) : marker === "-" ? String(oldLine++) : (newLine++, String(oldLine++));
		rows.push({ marker, number, content });
		rawLines.push(content);
	});
	return renderParsedRows(rows, rawLines, numberWidth, lang, theme);
}

/** Hunks (the TSP `diff` kind) as styled rows wrapped to `width`, a dim `…` row between hunks. */
export function renderDiffHunks(hunks: readonly TspDiffHunk[], width: number, options: DiffRenderOptions): string[] {
	if (hunks.length === 0) return [];
	const { theme } = options;
	const themeId = themeCacheId(theme);
	const lang = options.lang ?? (options.path === undefined ? undefined : languageFromPath(options.path));
	const numberWidth = hunkNumberWidth(hunks);
	const epoch = widthEpoch();
	const out: string[] = [];
	let gapRows: readonly string[] | undefined;
	each(hunks, hunk => {
		if (out.length > 0) {
			gapRows ??= wrapDiffRow(theme.fg("toolDiffContext", "…"), width);
			each(gapRows, row => {
				out.push(row);
			});
		}
		if (hunk.lines.length === 0) return;
		const cacheKey = `${themeId}|${lang ?? ""}|${width}|${numberWidth}|${epoch}|${hunk.oldStart}|${hunk.newStart}\0${JSON.stringify(hunk.lines)}`;
		let wrapped = hunkRowCache.get(cacheKey);
		if (!wrapped) {
			const rendered = renderSingleHunk(hunk, numberWidth, lang, theme);
			const lines: string[] = [];
			each(rendered, row => {
				each(wrapDiffRow(row, width), w => {
					lines.push(w);
				});
			});
			wrapped = lines;
			hunkRowCache.set(cacheKey, wrapped);
		}
		each(wrapped, row => {
			out.push(row);
		});
	});
	return out;
}
