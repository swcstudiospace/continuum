/**
 * ANSI escape-sequence length scanning for terminal control sequences.
 *
 * Every complete escape sequence is one zero-width span: CSI, OSC (BEL or ST
 * terminated), APC/SOS/PM strings, DCS strings (including tmux passthrough,
 * whose payload doubles every ESC) and two/three-byte escapes. Incomplete
 * sequences return 0.
 */

import { unfold } from "@swcstudio/continuum-kernel/unfold";

const ESC = 0x1b;
const BEL = 0x07;
const BACKSLASH = 0x5c;

/** Length of the complete escape sequence starting at `at`, or 0 when there is none. */
export function escapeLength(text: string, at: number): number {
	if (text.charCodeAt(at) !== ESC) return 0;
	const kind = text.charCodeAt(at + 1);
	switch (kind) {
		case 0x5b: // CSI
			return stickyLength(CSI_TAIL, text, at, at + 2);
		case 0x5d: // OSC
		case 0x5f: // APC
		case 0x58: // SOS
		case 0x5e: // PM
			return stringLength(text, at);
		case 0x50: // DCS (tmux passthrough doubles embedded ESCs)
			return dcsLength(text, at);
		default:
			return Number.isNaN(kind) ? 0 : stickyLength(ESCAPE_TAIL, text, at, at + 1);
	}
}

// Sticky and global patterns, run with `test`: the scan is native and allocates nothing.
/** Intermediate bytes, then the final byte of a two/three-byte escape. */
const ESCAPE_TAIL = /[\x20-\x2f]*[\x30-\x7e]/y;
/** Parameter bytes, intermediate bytes, then the final byte of a CSI sequence. */
const CSI_TAIL = /[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]/y;
/** What can end a BEL- or ST-terminated string, or break it off. */
const STRING_END = /[\x07\x1b]/g;

/** Length from `at` through the match of sticky `pattern` at `from`, or 0 without one. */
function stickyLength(pattern: RegExp, text: string, at: number, from: number): number {
	pattern.lastIndex = from;
	return pattern.test(text) ? pattern.lastIndex - at : 0;
}

/** Length of an OSC/APC/SOS/PM string: BEL or ST terminated, any other ESC breaks it off. */
function stringLength(text: string, at: number): number {
	STRING_END.lastIndex = at + 2;
	if (!STRING_END.test(text)) return 0;
	const end = STRING_END.lastIndex - 1;
	if (text.charCodeAt(end) === BEL) return end + 1 - at;
	return text.charCodeAt(end + 1) === BACKSLASH ? end + 2 - at : 0;
}

/** Length of a DCS string: ST terminated, with doubled ESCs inside (tmux passthrough). */
function dcsLength(text: string, at: number): number {
	let esc = text.indexOf("\x1b", at + 2);
	return unfold(() => {
		if (esc < 0) return 0;
		const next = text.charCodeAt(esc + 1);
		if (next === BACKSLASH) return esc + 2 - at;
		if (next !== ESC) return 0;
		esc = text.indexOf("\x1b", esc + 2);
		return undefined;
	});
}
