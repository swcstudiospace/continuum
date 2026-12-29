/**
 * SVG figures: drawable prefixes of streaming sources, theme tokens, and
 * rasters for terminals.
 *
 * A figure is drawn in CSS px where a terminal row is {@link PX_PER_ROW} px
 * (`font-size="14"` text lands near the terminal's own glyphs), at the
 * terminal's device pixels per px, and padded with transparency to whole
 * cells so a terminal places it 1:1.
 */
import { rasterizeSvg } from "@swcstudio/continuum-natives";
import { registerBlob } from "@swcstudio/continuum-tui/native/blobs";
import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import { oklabDistance, relativeLuminance } from "@swcstudio/continuum-utils";
import { accentAtHue } from "../../theme/accent-hue";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first,
	returning,
	unfold,
	unfoldAsync,
} from "@swcstudio/continuum-kernel/unfold";

/** CSS px per terminal row. */
export const PX_PER_ROW = 16;
/** Longest raster edge in device pixels (the rasterizer's surface cap). */
const MAX_EDGE_PX = 4096;
/** Share of the transcript's rows one figure may fill, so it and the line after it fit on screen whole. */
const FIGURE_VIEWPORT_SHARE = 0.8;

/** Rows one figure may take in a transcript viewport `viewportRows` rows tall (the terminal less its dock). */
export function figureMaxRows(viewportRows: number): number {
	return Math.max(1, Math.floor(viewportRows * FIGURE_VIEWPORT_SHARE));
}

/** A terminal cell in device pixels (the image layout cell; its width may be fractional). */
export interface FigureCell {
	readonly w: number;
	readonly h: number;
}

/** The cell the figure captures and most terminals use. */
export const DEFAULT_FIGURE_CELL: FigureCell = { w: 8, h: 16 };

/** A raster registered as a blob. */
export interface FigureRaster {
	readonly blob: string;
	readonly w: number;
	readonly h: number;
}

/**
 * Where the markup construct opening at `lt` ends (just past its `>`), or -1
 * while it is incomplete. Quoted attribute values and a doctype's internal
 * subset may hold `>`.
 */
function constructEnd(source: string, lt: number): number {
	{
		const walked = first(
			[
				["<!--", "-->"],
				["<![CDATA[", "]]>"],
				["<?", "?>"],
			] as const,
			([open, close]): Returned<number> | undefined => {
				if (!source.startsWith(open, lt)) return;
				const at = source.indexOf(close, lt + open.length);
				return returning(at < 0 ? -1 : at + close.length);
			},
		);
		if (walked) return walked.value;
	}
	let quote: string | undefined;
	let subset = false;
	{
		let cursor = lt + 1;
		const spin = (at: number, budget: number): Returned<number> | Break | undefined => {
			if (!(at < source.length)) return BREAK;
			const char = source[at]!;
			if (quote !== undefined) {
				if (char === quote) quote = undefined;
			} else if (char === '"' || char === "'") quote = char;
			else if (char === "[" && source[lt + 1] === "!") subset = true;
			else if (char === "]") subset = false;
			else if (char === ">" && !subset) return returning(at + 1);

			if (budget === 0) {
				cursor = at + 1;
				return;
			}
			return spin(at + 1, budget - 1);
		};
		{
			const walked1 = unfold(() => spin(cursor, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return -1;
}

/**
 * The drawable part of a (possibly partial) SVG source: everything through
 * its last complete markup construct, with the elements still open closed in
 * order. Null until the root `<svg …>` tag is complete.
 */
export function closePartialSvg(source: string): string | null {
	const start = source.search(/<svg[\s>/]/i);
	if (start < 0) return null;
	const open: string[] = [];
	let rooted = false;
	let end = start;
	{
		const spin2 = (budget2: number): Break | undefined => {
			if (!(end < source.length)) return BREAK;
			const lt = source.indexOf("<", end);
			if (lt < 0) {
				end = source.length;
				return BREAK;
			}
			const close = constructEnd(source, lt);
			if (close < 0) {
				end = lt;
				return BREAK;
			}
			const markup = source.slice(lt, close);
			const tag = /^<(\/)?([A-Za-z][\w:.-]*)/.exec(markup);
			if (tag) {
				if (tag[1]) {
					const index = open.lastIndexOf(tag[2]!);
					if (index >= 0) open.length = index;
				} else if (!/\/\s*>$/.test(markup)) open.push(tag[2]!);
				rooted = true;
			}
			end = close;
			// Whatever follows the closed root is not part of the drawing.
			if (rooted && open.length === 0) return BREAK;

			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	if (!rooted) return null;
	let out = source.slice(start, end);
	{
		let cursor2 = open.length - 1;
		const spin3 = (i: number, budget3: number): Break | undefined => {
			if (!(i >= 0)) return BREAK;
			out += `</${open[i]}>`;
			if (budget3 === 0) {
				cursor2 = i - 1;
				return;
			}
			return spin3(i - 1, budget3 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}
	return out;
}

const VAR_REFERENCE = /var\(\s*--([\w-]+)\s*(?:,\s*([^)]*))?\)/g;
const ROOT_TAG = /<svg\b[^>]*>/i;

/** Series colors (`c1`…`c6`) a figure may use. */
const SERIES_COUNT = 6;
/**
 * Theme keys series colors come from, in slot order. Themes often share one
 * value between several of these (`borderAccent` = `accent`), so a key whose
 * color repeats an earlier pick is skipped and later keys fill the slot.
 */
const SERIES_KEYS = [
	"accent",
	"borderAccent",
	"success",
	"warning",
	"error",
	"mdLink",
	"mdHeading",
	"mdCode",
	"mdListBullet",
	"syntaxKeyword",
	"syntaxFunction",
	"syntaxString",
	"syntaxNumber",
	"syntaxType",
	"customMessageLabel",
] as const;
/** OKLab distance under which two series colors read as one. */
const SERIES_MIN_DISTANCE = 0.1;
/** Hues, evenly spaced, that derived series colors are tried at when the theme's own colors run out. */
const DERIVED_HUES = 24;

const kPalette = Symbol("continuum.figure-palette");

/** The theme colors figure tokens (`var(--name)`) stand for, resolved once per theme. */
export function figurePalette(theme: Theme): Readonly<Record<string, string>> {
	const tagged = theme as Theme & { [kPalette]?: Readonly<Record<string, string>> };
	tagged[kPalette] ??= resolvePalette(theme);
	return tagged[kPalette];
}

function resolvePalette(theme: Theme): Record<string, string> {
	const hex = (key: string): string | undefined => {
		try {
			return theme.has(key) ? theme.hex(key) : undefined;
		} catch {
			return undefined;
		}
	};
	const fg = hex("text") ?? (theme.dark ? "#e5e5e7" : "#1a1a1a");
	const accent = hex("accent") ?? fg;
	const surface = hex("selectedBg") ?? (theme.dark ? "#2a2a2e" : "#ececec");
	const palette: Record<string, string> = {
		fg,
		muted: hex("muted") ?? fg,
		border: hex("borderMuted") ?? fg,
		accent,
		success: hex("success") ?? fg,
		warning: hex("warning") ?? fg,
		error: hex("error") ?? fg,
		surface,
	};
	const surfaceLuminance = theme.dark ? undefined : (relativeLuminance(surface) ?? 1);
	seriesColors(SERIES_KEYS.map(hex), accent, surfaceLuminance).forEach((color, i) => {
		palette[`c${i + 1}`] = color;
	});
	return palette;
}

/**
 * {@link SERIES_COUNT} series colors that read apart: the theme's `declared`
 * colors in order, each kept only when clear of every color kept before it;
 * slots left over take the accent re-applied at other hues
 * ({@link accentAtHue}; `surfaceLuminance` set on light themes), farthest
 * from every pick first.
 */
function seriesColors(
	declared: readonly (string | undefined)[],
	accent: string,
	surfaceLuminance: number | undefined,
): string[] {
	const picked: string[] = [];
	const nearest = (color: string): number => Math.min(...picked.map(taken => oklabDistance(color, taken)));
	{
		const walked2 = first(declared, (color): Returned<string[]> | undefined => {
			if (color && nearest(color) >= SERIES_MIN_DISTANCE) picked.push(color);
			if (picked.length === SERIES_COUNT) return returning(picked);
		});
		if (walked2) return walked2.value;
	}
	const derived = Array.from({ length: DERIVED_HUES }, (_, i) =>
		accentAtHue((i * 360) / DERIVED_HUES, accent, surfaceLuminance),
	);
	{
		const spin4 = (budget4: number): Break | undefined => {
			if (!(picked.length < SERIES_COUNT)) return BREAK;
			let best = derived[0]!;
			let bestDistance = -1;
			each(derived, color => {
				const distance = nearest(color);
				if (distance > bestDistance) {
					best = color;
					bestDistance = distance;
				}
			});
			picked.push(best);

			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		unfold(() => spin4(64));
	}
	return picked;
}

/**
 * An SVG ready to draw in a theme: `var(--token)` colors resolved from the
 * palette, and the root given the text color (`currentColor`), a sans-serif
 * default font and the namespaces it needs.
 */
export function prepareSvg(svg: string, palette: Readonly<Record<string, string>>): string {
	const fg = palette.fg ?? "currentColor";
	const resolved = svg.replace(VAR_REFERENCE, (_match, name: string, fallback: string | undefined) => {
		return palette[name] ?? (fallback?.trim() || fg);
	});
	const xlink = resolved.includes("xlink:");
	return resolved.replace(ROOT_TAG, tag => {
		let added = "";
		if (!/\scolor\s*=/.test(tag)) added += ` color="${fg}"`;
		if (!/\sfont-family\s*=/.test(tag)) added += ` font-family="sans-serif"`;
		if (!/\sxmlns\s*=/.test(tag)) added += ` xmlns="http://www.w3.org/2000/svg"`;
		if (xlink && !/\sxmlns:xlink\s*=/.test(tag)) added += ` xmlns:xlink="http://www.w3.org/1999/xlink"`;
		return added ? tag.replace(/^<svg/i, `<svg${added}`) : tag;
	});
}

/** The pixel size a PNG's header states. */
function pngSize(png: Uint8Array): { w: number; h: number } {
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	return { w: view.getUint32(16), h: view.getUint32(20) };
}

/**
 * Rasterize `svg` (prepared) at its natural size for `cell`, at most
 * `maxRows` rows tall, padded to whole cells; registered as a blob.
 * Rejects when the SVG does not draw.
 */
export async function rasterizeFigure(svg: string, cell: FigureCell, maxRows?: number): Promise<FigureRaster> {
	const maxHeight = maxRows === undefined ? MAX_EDGE_PX : Math.min(MAX_EDGE_PX, maxRows * cell.h);
	const png = await rasterizeSvg(new TextEncoder().encode(svg), MAX_EDGE_PX, maxHeight, cell.h / PX_PER_ROW, {
		widthPx: Math.max(1, Math.round(cell.w)),
		heightPx: Math.max(1, Math.round(cell.h)),
	});
	const size = pngSize(png);
	return { blob: registerBlob(png, "image/png"), ...size };
}

const pending = new Set<Promise<unknown>>();

/** Count `work` (a raster, a load) as figure work in flight until it settles. */
export function trackFigureWork<T>(work: Promise<T>): Promise<T> {
	pending.add(work);
	const done = (): void => {
		pending.delete(work);
	};
	work.then(done, done);
	return work;
}

/** Resolves once no figure work is in flight (work started meanwhile included). */
export async function figureWorkSettled(): Promise<void> {
	await unfoldAsync(async () => {
		if (!(pending.size > 0)) return BREAK;
		await Promise.allSettled(pending);
	});
}

/** The fallback label of a figure raster (what a terminal without images shows). */
export function rasterLabel(name: string, raster: FigureRaster): string {
	return `[Image: ${name} [image/png] ${raster.w}x${raster.h}]`;
}
