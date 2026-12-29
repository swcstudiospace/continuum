/**
 * Terminal look of the startup splash (`omp.setup.splash`): a twinkling
 * starfield, the Continuum mark at double size with its pulse, a drifting nebula
 * under it, and "press ⏎ to skip" on the last row. The frame fills the
 * rows the screen gives it and animates on the terminal clock.
 */
import type { UiNode } from "@oh-my-pi/pi-tui";
import { type Block, defineRolePainter, type PaintContext } from "@oh-my-pi/pi-tui/term/paint";
import type { Theme } from "@oh-my-pi/pi-tui/theme/contract";
import { truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import { MARK_WIDTH, markRows, PULSE_MS } from "../../welcome/logo";
import { formatKey, keyStyleOf } from "@oh-my-pi/pi-tui/theme/keys";
import { type Break, BREAK, unfold } from "@oh-my-pi/pi-continuum/unfold";

/** Terminal facts of the splash: the clock time the animation counts from. */
export type SplashTerm = { readonly start: number };

const STAR_GLYPHS = ["✦", "✧", "·"] as const;
/** Share of cells holding a star. */
const STAR_DENSITY = 0.022;
/** Nebula shades, faint to dense. */
const SHADES = [" ", "░", "▒", "▓", "█"] as const;

/** A stable pseudo-random value in [0, 1) for a cell and channel. */
export function cellNoise(x: number, y: number, channel: number): number {
	let h = (x * 374_761_393 + y * 668_265_263 + channel * 2_147_483_647) | 0;
	h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
	h ^= h >>> 16;
	return (h >>> 0) / 4_294_967_296;
}

/** The star at a cell at time `t` (ms), or a blank: stars twinkle on and off at their own pace. */
export function starAt(x: number, y: number, t: number, seed = 0): string {
	if (cellNoise(x, y, seed) >= STAR_DENSITY) return " ";
	const period = 900 + cellNoise(x, y, seed + 1) * 1800;
	const phase = cellNoise(x, y, seed + 2) * period;
	if ((t + phase) % period > period * 0.7) return " ";
	return STAR_GLYPHS[Math.floor(cellNoise(x, y, seed + 3) * STAR_GLYPHS.length)]!;
}

/** A row of stars, `width` cells, dimmed. */
export function starRow(theme: Theme, y: number, width: number, t: number, seed = 0): string {
	let out = "";
	{
		let cursor = 0;
		const spin = (x: number, budget: number): Break | undefined => {
			if (!(x < width)) return BREAK;
			out += starAt(x, y, t, seed);
			if (budget === 0) {
				cursor = x + 1;
				return;
			}
			return spin(x + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return theme.fg("dim", out);
}

/** `text` centered in `width` cells (cut to fit). */
export function centered(text: string, width: number): string {
	const shown = truncate(text, width);
	return `${" ".repeat(Math.max(0, Math.floor((width - visibleWidth(shown)) / 2)))}${shown}`;
}

/** Nebula density at a cell: soft drifting blobs under the mark. */
function nebula(x: number, y: number, t: number, width: number, height: number): number {
	const u = x / Math.max(1, width);
	const v = y / Math.max(1, height);
	const drift = t / 4000;
	const wave =
		Math.sin(u * 9 + drift) * Math.cos(v * 7 - drift * 0.7) +
		Math.sin((u + v) * 5 - drift * 1.3) * 0.6 +
		Math.cos(u * 3 - v * 11 + drift * 0.5) * 0.4;
	return Math.max(0, Math.min(1, (wave + 0.6) / 2.2 + (cellNoise(x, y, 7) - 0.5) * 0.12));
}

/** The splash frame at time `t` (ms since it started), `width` × `height`; `still` holds the mark at rest. */
export function splashRows(theme: Theme, width: number, height: number, t: number, still = false): string[] {
	const scale = width >= 2 * MARK_WIDTH + 2 && height >= 16 ? 2 : 1;
	const pulse = still ? undefined : { at: t / PULSE_MS, strength: 1 };
	const art = width >= MARK_WIDTH ? markRows(theme.depth, pulse, scale) : [theme.style("strong", "continuum")];
	const artWidth = width >= MARK_WIDTH ? scale * MARK_WIDTH : visibleWidth("continuum");
	const top = Math.max(0, Math.floor(height * 0.15));
	const enter = formatKey("enter", keyStyleOf(theme.symbols, process.platform));
	const hint = theme.fg("muted", enter === "" ? "to skip" : `press ${enter} to skip`);
	const rows: string[] = [];
	{
		let cursor2 = 0;
		const spin3 = (y: number, budget2: number): Break | undefined => {
			if (!(y < height)) return BREAK;
			if (y === height - 1 || (height < 3 && y === 0)) {
				rows.push(centered(hint, width));
				{
					if (budget2 === 0) {
						cursor2 = y + 1;
						return;
					}
					return spin3(y + 1, budget2 - 1);
				}
			}
			const at = y - top;
			if (at >= 0 && at < art.length) {
				const left = Math.max(0, Math.floor((width - artWidth) / 2));
				rows.push(truncate(`${" ".repeat(left)}${art[at]}`, width));
				{
					if (budget2 === 0) {
						cursor2 = y + 1;
						return;
					}
					return spin3(y + 1, budget2 - 1);
				}
			}
			if (y > top + art.length && height >= 16) {
				let shade = "";
				{
					let cursor3 = 0;
					const spin2 = (x: number, budget3: number): Break | undefined => {
						if (!(x < width)) return BREAK;
						const level = nebula(x, y, t, width, height);
						shade += level > 0.42 ? SHADES[Math.min(4, Math.floor((level - 0.42) * 9) + 1)] : starAt(x, y, t);

						if (budget3 === 0) {
							cursor3 = x + 1;
							return;
						}
						return spin2(x + 1, budget3 - 1);
					};
					unfold(() => spin2(cursor3, 64));
				}
				rows.push(theme.fg("muted", shade));
				{
					if (budget2 === 0) {
						cursor2 = y + 1;
						return;
					}
					return spin3(y + 1, budget2 - 1);
				}
			}
			rows.push(starRow(theme, y, width, t));

			if (budget2 === 0) {
				cursor2 = y + 1;
				return;
			}
			return spin3(y + 1, budget2 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}
	return rows;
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

defineRolePainter("col", "omp.setup.splash", paintSplash);
