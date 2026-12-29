/**
 * The Continuum brand mark for terminals: a half-block lemniscate painted with a
 * diagonal Ember → Pulse → Iris gradient, the half-block `continuum` wordmark,
 * and the pulse that travels round the lemniscate during the intro.
 */
import { registerBlob } from "@swcstudio/continuum-tui/native/blobs";
import type { ColorDepth } from "@swcstudio/continuum-tui/theme/color";

/** The lemniscate. */
export const MARK: readonly string[] = [" ▄▀▀▀▄   ▄▀▀▀▄ ", "█     ▀▄▀     █", "█     ▄▀▄     █", " ▀▄▄▄▀   ▀▄▄▄▀ "];

/** Columns of {@link MARK}. */
export const MARK_WIDTH = 15;

/** The `continuum` wordmark in half-blocks, set beside the mark from its second row. */
export const WORDMARK: readonly string[] = [
	"█▀▀ █▀█ █▄ █ ▀█▀ █ █▄ █ █ █ █ █ █▀▄▀█",
	"█▄▄ █▄█ █ ▀█  █  █ █ ▀█ █▄█ █▄█ █ ▀ █",
];

/** Columns of {@link WORDMARK}. */
export const WORDMARK_WIDTH = 37;

/** The `[x, y]` cells of {@link MARK} in drawing order: the closed path the pulse travels. */
const PATH: readonly (readonly [number, number])[] = [
	// Down through the crossing and round the right loop.
	[5, 0],
	[6, 1],
	[7, 1],
	[8, 2],
	[9, 3],
	[10, 3],
	[11, 3],
	[12, 3],
	[13, 3],
	[14, 2],
	[14, 1],
	[13, 0],
	[12, 0],
	[11, 0],
	[10, 0],
	[9, 0],
	// Down through the crossing and round the left loop.
	[8, 1],
	[7, 2],
	[6, 2],
	[5, 3],
	[4, 3],
	[3, 3],
	[2, 3],
	[1, 3],
	[0, 2],
	[0, 1],
	[1, 0],
	[2, 0],
	[3, 0],
	[4, 0],
];

/** Each cell's position on {@link PATH}; -1 for a blank. */
const PATH_INDEX: readonly (readonly number[])[] = MARK.map((row, y) =>
	Array.from(row, (_, x) => PATH.findIndex(([px, py]) => px === x && py === y)),
);

/** Cells the pulse's tail fades over. */
const TAIL = 10;

/** Gradient stops along the diagonal (truecolor): Ember, Pulse, Iris. */
const STOPS: readonly (readonly [number, number, number])[] = [
	[255, 165, 61],
	[255, 92, 122],
	[122, 92, 255],
];

/** The gradient on the 256-color palette. */
const RAMP_256 = [215, 209, 204, 168, 134, 99];

/** The pulse: `at` counts laps of the path (its fraction is the head's place), `strength` in [0, 1]. */
export interface Pulse {
	readonly at: number;
	readonly strength: number;
}

/** Foreground SGR of the gradient at diagonal position `t` in [0, 1], whitened by `glow` in [0, 1]. */
function cellSgr(t: number, depth: ColorDepth, glow: number): string {
	if (depth === "truecolor") {
		const at = t * (STOPS.length - 1);
		const i = Math.min(STOPS.length - 2, Math.floor(at));
		const f = at - i;
		const from = STOPS[i]!;
		const to = STOPS[i + 1]!;
		const channel = (c: number) => {
			const value = from[c]! + (to[c]! - from[c]!) * f;
			return Math.round(value + (255 - value) * glow);
		};
		return `\x1b[38;2;${channel(0)};${channel(1)};${channel(2)}m`;
	}
	const index = glow > 0.66 ? 231 : glow > 0.33 ? 223 : RAMP_256[Math.round(t * (RAMP_256.length - 1))];
	return `\x1b[38;5;${index}m`;
}

/** Foreground SGR of one gradient stop: 0 Ember, 1 Pulse, 2 Iris. */
export function stopSgr(stop: 0 | 1 | 2, depth: ColorDepth): string {
	// 0.4 lands on the ramp's Pulse entry; the truecolor stop sits halfway.
	return cellSgr(stop === 1 && depth !== "truecolor" ? 0.4 : stop / 2, depth, 0);
}

/** The half-block `ch` at twice its size: its top and bottom rows. */
function doubled(ch: string): readonly [string, string] {
	return [ch === "▄" ? "  " : "██", ch === "▀" ? "  " : "██"];
}

/**
 * The painted mark: at rest without a `pulse`, else lit from the pulse's head
 * back along its tail. `scale` 2 draws it twice as wide and tall.
 */
export function markRows(depth: ColorDepth, pulse?: Pulse, scale: 1 | 2 = 1): string[] {
	const head = pulse ? (pulse.at % 1) * PATH.length : 0;
	const paint = (ch: string, x: number, y: number, text: string): string => {
		if (ch === " ") return text;
		let glow = 0;
		if (pulse) {
			const behind = (head - PATH_INDEX[y]![x]! + PATH.length) % PATH.length;
			glow = Math.max(0, 1 - behind / TAIL) * pulse.strength;
		}
		const t = (x / (MARK_WIDTH - 1) + y / (MARK.length - 1)) / 2;
		return `${cellSgr(t, depth, glow)}${text}\x1b[0m`;
	};
	if (scale === 1) return MARK.map((row, y) => Array.from(row, (ch, x) => paint(ch, x, y, ch)).join(""));
	return MARK.flatMap((row, y) =>
		([0, 1] as const).map(half =>
			Array.from(row, (ch, x) => paint(ch, x, y, ch === " " ? "  " : doubled(ch)[half])).join(""),
		),
	);
}

/** Length of the intro animation. */
export const INTRO_MS = 3000;
/** Time the pulse takes round the lemniscate. */
export const PULSE_MS = 1000;

/** The mark at intro progress `progress` in [0, 1): the pulse lapping, fading out at the end; at 1, resting. */
export function introMark(progress: number, depth: ColorDepth): string[] {
	if (progress >= 1) return markRows(depth);
	return markRows(depth, { at: (progress * INTRO_MS) / PULSE_MS, strength: Math.min(1, (1 - progress) * 4) });
}

/** The mark as a picture, for terminals that draw their own images (the same drawing as `assets/icon.svg`). */
const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60" width="120" height="60">
  <defs>
    <linearGradient id="c" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFA53D"/>
      <stop offset="0.5" stop-color="#FF5C7A"/>
      <stop offset="1" stop-color="#7A5CFF"/>
    </linearGradient>
  </defs>
  <path d="M60 30C72 14 81 10 91 10C103 10 112 19 112 30S103 50 91 50C81 50 72 46 60 30C48 14 39 10 29 10C17 10 8 19 8 30S17 50 29 50C39 50 48 46 60 30Z" fill="none" stroke="url(#c)" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/** Blob id of the picture, for a native `image` node. */
export const MARK_BLOB = registerBlob(Buffer.from(MARK_SVG), "image/svg+xml");
