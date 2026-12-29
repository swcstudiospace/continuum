/**
 * The escape sequences the frame writer emits, and row normalization.
 *
 * Rows reach the screen width-fitted (never wider than the screen, so with
 * autowrap off nothing wraps or scrolls by accident) and closed (SGR reset,
 * open OSC 8 hyperlink closed), so every row can be rewritten on its own.
 */
import { forEachEscape } from "../../text/ansi";
import { textSizedRows } from "../../text/osc";
import { replaceTabs, truncate, visibleWidth } from "../../text/width";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export const CSI = "\x1b[";
/** Begin / end synchronized update (DEC 2026). */
export const SYNC_BEGIN = "\x1b[?2026h";
export const SYNC_END = "\x1b[?2026l";
export const AUTOWRAP_OFF = "\x1b[?7l";
export const AUTOWRAP_ON = "\x1b[?7h";
export const CURSOR_SHOW = "\x1b[?25h";
export const CURSOR_HIDE = "\x1b[?25l";
export const ALT_ENTER = "\x1b[?1049h";
export const ALT_LEAVE = "\x1b[?1049l";
/** Erase from the cursor to the end of the line. */
export const ERASE_LINE_RIGHT = "\x1b[K";
/** Erase from the start of the line through the cursor. */
export const ERASE_LINE_LEFT = "\x1b[1K";
/** Erase the whole line. */
export const ERASE_LINE = "\x1b[2K";
/** Erase from the cursor to the end of the screen. */
export const ERASE_DOWN = "\x1b[J";
/** Home, clear the screen, then clear scrollback (ED2 first: preserved-clear terminals push the screen into scrollback). */
export const CLEAR_ALL = "\x1b[H\x1b[2J\x1b[3J";
export const SGR_RESET = "\x1b[0m";
const HYPERLINK_CLOSE = "\x1b]8;;\x1b\\";

export const up = (n: number): string => (n > 0 ? `${CSI}${n === 1 ? "" : n}A` : "");
export const down = (n: number): string => (n > 0 ? `${CSI}${n === 1 ? "" : n}B` : "");
export const right = (n: number): string => (n > 0 ? `${CSI}${n === 1 ? "" : n}C` : "");
/** Cursor to 0-based column `col` of the current row. */
export const column = (col: number): string => `${CSI}${col + 1}G`;
/** Cursor to 0-based (`row`, `col`). */
export const position = (row: number, col: number): string => `${CSI}${row + 1};${col + 1}H`;
/** Delete `n` lines at the cursor row (rows below move up, blanks enter at the bottom). */
export const deleteLines = (n: number): string => (n > 0 ? `${CSI}${n === 1 ? "" : n}M` : "");
/** Insert `n` blank lines at the cursor row (rows below move down, the bottom ones fall off). */
export const insertLines = (n: number): string => (n > 0 ? `${CSI}${n === 1 ? "" : n}L` : "");
/** Set DECSTBM scroll margins (0-based inclusive `top` and `bottom` rows). */
export const scrollRegion = (top: number, bottom: number): string => `${CSI}${top + 1};${bottom + 1}r`;
/** Reset DECSTBM scroll margins to the full screen (DECSTBM also homes the cursor). */
export const SCROLL_REGION_RESET = "\x1b[r";
/**
 * Closes whatever a write cut short left open (a string sequence, a synchronized update, SGR
 * attributes, a hyperlink, scroll margins) without moving the cursor: the margin reset sits inside
 * DECSC/DECRC because inline teardown moves relative to where the cursor is.
 */
export const STREAM_RESET = `\x1b\\${SYNC_END}${SGR_RESET}${HYPERLINK_CLOSE}\x1b7${SCROLL_REGION_RESET}\x1b8`;

/** Sequences that draw graphics or sized text: rows carrying them are rewritten in place, never shifted. */
const GRAPHICS = /\x1b_G|\x1bP|\x1b\]1337;|\x1b\]66;/;

/** Whether `row` carries an image placement, SIXEL/iTerm2 data or OSC 66 sized text. */
export function hasGraphics(row: string): boolean {
	return row.includes("\x1b") && GRAPHICS.test(row);
}

const LINE_BREAKS = /[\r\n]/g;
export interface NormalizedRow {
	readonly text: string;
	readonly width: number;
	readonly graphics: boolean;
	readonly osc66: boolean;
}

/**
 * `row` as the writer puts it on screen: tabs expanded, line breaks dropped,
 * cut to `width` cells, styles and hyperlinks closed at its end, plus cached metadata.
 */
export function normalizeRowMeta(row: string, width: number): NormalizedRow {
	let text = replaceTabs(row);
	if (text.includes("\n") || text.includes("\r")) text = text.replace(LINE_BREAKS, "");
	let rowWidth = visibleWidth(text);
	if (rowWidth > width) {
		text = truncate(text, width, "");
		rowWidth = visibleWidth(text);
	}
	if (text.includes("\x1b")) {
		if (text.includes("\x1b[") && !text.endsWith(SGR_RESET)) text += SGR_RESET;
		if (text.lastIndexOf("\x1b]8;") > text.lastIndexOf(HYPERLINK_CLOSE)) text += HYPERLINK_CLOSE;
	}
	const osc66 = text.includes("\x1b]66;");
	const graphics = osc66 || hasGraphics(text);
	return { text, width: rowWidth, graphics, osc66 };
}

/**
 * `row` as the writer puts it on screen: tabs expanded, line breaks dropped,
 * cut to `width` cells, styles and hyperlinks closed at its end.
 */
export function normalizeRow(row: string, width: number): string {
	return normalizeRowMeta(row, width).text;
}

/** Parse decimal integer in `text[start..end)`; returns 0 for an empty slice. */
function parseSgrInt(text: string, start: number, end: number): number {
	let value = 0;
	{
		let cursor = start;
		const spin = (i: number, budget: number): Returned<number> | Break | undefined => {
			if (!(i < end)) return BREAK;
			const cu = text.charCodeAt(i);
			if (cu < 0x30 || cu > 0x39) return returning(-1);
			value = value * 10 + (cu - 0x30);

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return value;
}

/** Whether spaces at `row[end..]` would visibly paint (background, underline, inverse, strike, overline, or hyperlink). */
function trailingSpacesVisible(row: string, end: number): boolean {
	let inLink = false;
	// Bitmask: 0=bg, 1=underline, 2=inverse, 3=strike, 4=overline
	let spaceMask = 0;
	forEachEscape(row, (at, length) => {
		const seqEnd = at + length;
		if (seqEnd > end) return;
		const kind = row.charCodeAt(at + 1);
		// OSC 8 hyperlink: \x1b]8;params;URI(BEL|ST)
		if (kind === 0x5d && row.charCodeAt(at + 2) === 0x38 && row.charCodeAt(at + 3) === 0x3b) {
			const semi2 = row.indexOf(";", at + 4);
			if (semi2 !== -1 && semi2 < seqEnd) {
				const termLen = row.charCodeAt(seqEnd - 1) === 0x07 ? 1 : 2;
				const uriEnd = seqEnd - termLen;
				inLink = uriEnd > semi2 + 1;
			}
			return;
		}
		// CSI SGR: \x1b[...m
		if (kind !== 0x5b || row.charCodeAt(seqEnd - 1) !== 0x6d) return;
		const bodyStart = at + 2;
		const bodyEnd = seqEnd - 1;
		if (bodyStart === bodyEnd) {
			spaceMask = 0;
			return;
		}
		const first = row.charCodeAt(bodyStart);
		if (first >= 0x3c && first <= 0x3f) return;

		let skip = 0;
		let expectMode = false;
		let pos = bodyStart;
		{
			const spin5 = (budget2: number): Break | undefined => {
				if (!(pos <= bodyEnd)) return BREAK;
				{
					let semi = bodyEnd;
					{
						let cursor2 = pos;
						const spin2 = (i: number, budget3: number): Break | undefined => {
							if (!(i < bodyEnd)) return BREAK;
							if (row.charCodeAt(i) === 0x3b) {
								semi = i;
								return BREAK;
							}

							if (budget3 === 0) {
								cursor2 = i + 1;
								return;
							}
							return spin2(i + 1, budget3 - 1);
						};
						unfold(() => spin2(cursor2, 64));
					}

					let colon = -1;
					{
						let cursor3 = pos;
						const spin3 = (i: number, budget4: number): Break | undefined => {
							if (!(i < semi)) return BREAK;
							if (row.charCodeAt(i) === 0x3a) {
								colon = i;
								return BREAK;
							}

							if (budget4 === 0) {
								cursor3 = i + 1;
								return;
							}
							return spin3(i + 1, budget4 - 1);
						};
						unfold(() => spin3(cursor3, 64));
					}
					const headEnd = colon === -1 ? semi : colon;
					const code = parseSgrInt(row, pos, headEnd);
					pos = semi + 1;
					if (code < 0) return budget2 === 0 ? undefined : spin5(budget2 - 1);

					if (expectMode) {
						expectMode = false;
						if (colon === -1) {
							if (code === 5) skip = 1;
							else if (code === 2) skip = 3;
							return budget2 === 0 ? undefined : spin5(budget2 - 1);
						}
					}
					if (skip > 0) {
						skip--;
						return budget2 === 0 ? undefined : spin5(budget2 - 1);
					}

					if (colon !== -1) {
						if (code === 48) {
							spaceMask |= 1;
						} else if (code === 4) {
							let subEnd = semi;
							{
								let cursor4 = colon + 1;
								const spin4 = (i: number, budget5: number): Break | undefined => {
									if (!(i < semi)) return BREAK;
									if (row.charCodeAt(i) === 0x3a) {
										subEnd = i;
										return BREAK;
									}

									if (budget5 === 0) {
										cursor4 = i + 1;
										return;
									}
									return spin4(i + 1, budget5 - 1);
								};
								unfold(() => spin4(cursor4, 64));
							}
							const sub = parseSgrInt(row, colon + 1, subEnd);
							if (sub === 0) spaceMask &= ~2;
							else spaceMask |= 2;
						}
						return budget2 === 0 ? undefined : spin5(budget2 - 1);
					}

					if (code === 0) {
						spaceMask = 0;
					} else if (code === 38 || code === 58) {
						expectMode = true;
					} else if (code === 48) {
						spaceMask |= 1;
						expectMode = true;
					} else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
						spaceMask |= 1;
					} else if (code === 49) {
						spaceMask &= ~1;
					} else if (code === 4 || code === 21) {
						spaceMask |= 2;
					} else if (code === 24) {
						spaceMask &= ~2;
					} else if (code === 7) {
						spaceMask |= 4;
					} else if (code === 27) {
						spaceMask &= ~4;
					} else if (code === 9) {
						spaceMask |= 8;
					} else if (code === 29) {
						spaceMask &= ~8;
					} else if (code === 53) {
						spaceMask |= 16;
					} else if (code === 55) {
						spaceMask &= ~16;
					}
				}
				return budget2 === 0 ? undefined : spin5(budget2 - 1);
			};
			unfold(() => spin5(64));
		}
	});
	return inLink || spaceMask !== 0;
}

/**
 * Bytes that draw normalized `row` from column 0 of the cursor row and
 * erase what an older, wider row left after it. A row filling the width
 * needs no erase (with autowrap off the cursor rests on the last cell,
 * which an erase would clear). A graphics row is erased before it is drawn:
 * its image covers cells past the cursor (an anchored image ends with the
 * cursor restored to the start of its last row), and an erase after it
 * would clear them.
 */
export function drawRow(row: string, width: number, covered = 0, knownWidth?: number): string {
	// Under a scaled glyph a whitespace-only row (a container's indent) is a spacer: drawing spaces would erase it.
	if (row === "" || (covered > 0 && Bun.stripANSI(row).trim() === "")) {
		// A multicell (OSC 66) glyph from a row above spans these cells: erasing any of them erases the glyph.
		if (covered >= width) return "\r";
		if (covered > 0) return `\r${SGR_RESET}${right(covered)}${ERASE_LINE_RIGHT}`;
		return `\r${ERASE_LINE}`;
	}
	if (hasGraphics(row)) return `\r${ERASE_LINE}${row}`;
	if (covered === 0) {
		if (!row.includes("\x1b")) {
			let trimEnd = row.length;
			{
				const spin6 = (budget6: number): Break | undefined => {
					if (!(trimEnd > 0 && row.charCodeAt(trimEnd - 1) === 0x20)) return BREAK;
					trimEnd--;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				};
				unfold(() => spin6(64));
			}
			if (trimEnd === 0) return `\r${ERASE_LINE}`;
			if (trimEnd < row.length) return `\r${row.slice(0, trimEnd)}${ERASE_LINE_RIGHT}`;
			return (knownWidth ?? visibleWidth(row)) >= width ? `\r${row}` : `\r${row}${ERASE_LINE_RIGHT}`;
		}
		const suffix = row.endsWith(SGR_RESET) ? SGR_RESET : "";
		const bodyEnd = row.length - suffix.length;
		let trimEnd = bodyEnd;
		{
			const spin7 = (budget7: number): Break | undefined => {
				if (!(trimEnd > 0 && row.charCodeAt(trimEnd - 1) === 0x20)) return BREAK;
				trimEnd--;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			};
			unfold(() => spin7(64));
		}
		if (trimEnd < bodyEnd && !trailingSpacesVisible(row, trimEnd)) {
			if (trimEnd === 0) return `\r${ERASE_LINE}`;
			return `\r${row.slice(0, trimEnd)}${suffix}${ERASE_LINE_RIGHT}`;
		}
	}
	return (knownWidth ?? visibleWidth(row)) >= width ? `\r${row}` : `\r${row}${ERASE_LINE_RIGHT}`;
}

/**
 * Cells of row `k` of `rows` covered by an OSC 66 scaled span on a row above
 * (the covering row's width), 0 when none reaches it.
 */
export function coveredCells(rows: readonly string[], k: number): number {
	return coverFrom(rows, k, k - 1);
}

/** {@link coveredCells} looking at row `j` and the few above it that a scaled glyph can reach down from. */
function coverFrom(rows: readonly string[], k: number, j: number): number {
	if (j < 0 || k - j >= 8) return 0;
	const row = rows[j]!;
	if (!row.includes("\x1b]66;") || textSizedRows(row) <= k - j) return coverFrom(rows, k, j - 1);
	// Up to the end of the last scaled span: trailing padding after it covers nothing.
	const start = row.lastIndexOf("\x1b]66;");
	const st = row.indexOf("\x1b\\", start);
	const bel = row.indexOf("\x07", start);
	const end = st < 0 ? (bel < 0 ? row.length : bel + 1) : bel >= 0 && bel < st ? bel + 1 : st + 2;
	return visibleWidth(row.slice(0, end));
}

/** Screen rows `row` takes once a terminal rewraps it at `columns`. */
export function reflowHeight(row: string, columns: number): number {
	const width = visibleWidth(Bun.stripANSI(row).trimEnd());
	return Math.max(1, Math.ceil(width / Math.max(1, columns)));
}
