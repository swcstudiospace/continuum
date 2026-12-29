/**
 * Terminal look of the startup splash (`continuum.setup.splash`): three braille
 * currents flowing round and under the Continuum mark, drawn at double size
 * with its pulse, and "press ⏎ to skip" on the last row. The frame fills the
 * rows the screen gives it and animates on the terminal clock.
 */
import type { UiNode } from "@swcstudio/continuum-tui";
import { type Block, defineRolePainter, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import type { ColorDepth } from "@swcstudio/continuum-tui/theme/color";
import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import { truncate, visibleWidth } from "@swcstudio/continuum-tui/text/width";
import { MARK_WIDTH, markRows, PULSE_MS, stopSgr } from "../../welcome/logo";
import { formatKey, keyStyleOf } from "@swcstudio/continuum-tui/theme/keys";
import { BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Terminal facts of the splash: the clock time the animation counts from. */
export type SplashTerm = { readonly start: number };

/** Braille dot bits by sub-row (0–3): the left column, then the right. */
const DOTS = [0x01, 0x02, 0x04, 0x40, 0x08, 0x10, 0x20, 0x80] as const;

/** Each current's wave: radians per dot column, radians per second (its sign is the flow's direction) and phase. */
const WAVES = [
	{ k: 0.075, speed: 2.1, phase: 0 },
	{ k: 0.055, speed: -1.5, phase: 2.2 },
	{ k: 0.042, speed: 1.1, phase: 4.1 },
] as const;

/** Cells `from`…`to` of backdrop row `y`, exactly `to - from` wide. */
export type Backdrop = (y: number, from?: number, to?: number) => string;

/**
 * The currents at time `t` (ms) behind a subject `rows` high at row `top`:
 * Ember weaves round the subject, Pulse and Iris run under it.
 */
export function currents(
	depth: ColorDepth,
	width: number,
	height: number,
	t: number,
	top: number,
	rows: number,
): Backdrop {
	const under = top + rows;
	const room = Math.max(0, height - 1 - under);
	const lanes = [
		{ center: top + rows / 2, swing: rows / 2 + 0.5 },
		{ center: under + room * 0.35, swing: Math.min(2.5, room * 0.2) },
		{ center: under + room * 0.65, swing: Math.min(3, room * 0.25) },
	];
	const bits = new Uint8Array(width * height);
	/** 1 + the index of the current that last drew in a cell. */
	const owner = new Uint8Array(width * height);
	WAVES.forEach(({ k, speed, phase }, index) => {
		const { center, swing } = lanes[index]!;
		const shift = phase - (speed * t) / 1000;
		let column = 0;
		unfold(() => {
			if (column >= width * 2) return BREAK;
			const wave = Math.sin(column * k + shift) * 0.75 + Math.sin(column * k * 2.3 + shift * 1.6) * 0.25;
			const dot = Math.round((center + wave * swing) * 4);
			if (dot >= 0 && dot < height * 4) {
				const cell = (dot >> 2) * width + (column >> 1);
				bits[cell]! |= DOTS[(column & 1) * 4 + (dot & 3)]!;
				owner[cell] = index + 1;
			}
			column++;
			return undefined;
		});
	});
	const colors = [stopSgr(0, depth), stopSgr(1, depth), stopSgr(2, depth)];
	return (y, from = 0, to = width) => {
		let out = "";
		let color = 0;
		let x = from;
		unfold(() => {
			if (x >= to) return BREAK;
			const cell = y * width + x++;
			const dots = bits[cell]!;
			if (dots === 0) {
				out += " ";
				return undefined;
			}
			if (owner[cell] !== color) {
				color = owner[cell]!;
				out += colors[color - 1];
			}
			out += String.fromCharCode(0x2800 + dots);
			return undefined;
		});
		return color === 0 ? out : `${out}\x1b[0m`;
	};
}

/** `text` centered in `width` cells (cut to fit). */
export function centered(text: string, width: number): string {
	const shown = truncate(text, width);
	return `${" ".repeat(Math.max(0, Math.floor((width - visibleWidth(shown)) / 2)))}${shown}`;
}

/** The splash frame at time `t` (ms since it started), `width` × `height`; `still` holds the resting frame. */
export function splashRows(theme: Theme, width: number, height: number, t: number, still = false): string[] {
	const scale = width >= 2 * MARK_WIDTH + 2 && height >= 16 ? 2 : 1;
	const pulse = still ? undefined : { at: t / PULSE_MS, strength: 1 };
	const art =
		width >= MARK_WIDTH ? markRows(theme.depth, pulse, scale) : [truncate(theme.style("strong", "continuum"), width)];
	const artWidth = width >= MARK_WIDTH ? scale * MARK_WIDTH : visibleWidth(art[0]!);
	const left = Math.max(0, Math.floor((width - artWidth) / 2));
	const right = left + artWidth;
	const top = Math.max(0, Math.floor(height * 0.15));
	const backdrop = currents(theme.depth, width, height, still ? 0 : t, top, art.length);
	const enter = formatKey("enter", keyStyleOf(theme.symbols, process.platform));
	const hint = theme.fg("muted", enter === "" ? "to skip" : `press ${enter} to skip`);
	return Array.from({ length: height }, (_, y) => {
		if (y === height - 1 || (height < 3 && y === 0)) return centered(hint, width);
		const at = y - top;
		if (at < 0 || at >= art.length) return backdrop(y);
		// A clear column each side keeps the currents off the mark.
		const before = left > 0 ? `${backdrop(y, 0, left - 1)} ` : "";
		const after = right < width ? ` ${backdrop(y, right + 1, width)}` : "";
		return `${before}${art[at]}${after}`;
	});
}

function paintSplash(node: UiNode, cx: PaintContext): Block {
	const term = (node.props() as { term?: SplashTerm }).term;
	const height = cx.height ?? 24;
	const t = cx.reduceMotion ? 0 : cx.now() - (term?.start ?? 0);
	return {
		rows: splashRows(cx.theme, cx.width, height, t, cx.reduceMotion),
		hits: [{ row: 0, col: 0, width: cx.width, height, node, act: "skip" }],
	};
}

defineRolePainter("col", "continuum.setup.splash", paintSplash);
