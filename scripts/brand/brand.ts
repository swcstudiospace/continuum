/**
 * The Continuum identity: palette and geometry. `generate.ts` draws every asset from these,
 * so a colour or a curve changes here and nowhere else.
 */

export const PALETTE = {
	/** Gradient start (top-left). */
	ember: "#FFA53D",
	/** Gradient middle. */
	pulse: "#FF5C7A",
	/** Gradient end (bottom-right). */
	iris: "#7A5CFF",
	/** Dark background. */
	ink: "#0E0B16",
	/** Raised dark surface. */
	panel: "#17131F",
	/** Light background and primary text on dark. */
	paper: "#FBF8F4",
	/** Muted text. */
	mist: "#9A93A8",
} as const;

export const TAGLINE = "Every step a recorded transition.";
export const ONE_LINER = "A terminal coding agent whose work advances by recorded transitions instead of loops.";

/** The lemniscate, drawn round its centre (60, 30); the same path as the terminal splash. */
export const MARK_PATH =
	"M60 30C72 14 81 10 91 10C103 10 112 19 112 30S103 50 91 50C81 50 72 46 60 30C48 14 39 10 29 10C17 10 8 19 8 30S17 50 29 50C39 50 48 46 60 30Z";
export const MARK_STROKE = 11;
/** Arc length of {@link MARK_PATH}; dash patterns are measured along it (renderers disagree on `pathLength`). */
export const MARK_LENGTH = 282.85;
/** Painted extent of {@link MARK_PATH} at {@link MARK_STROKE}. */
export const MARK_BOX = { x: 2.5, y: 4.5, width: 115, height: 51 } as const;

interface Glyph {
	/**
	 * Stroke centrelines with the left edge at `x`, baseline at y = 0 and x-height at y = -40. Baked into the
	 * coordinates rather than a transform, so one gradient can span the whole word.
	 */
	readonly d: (x: number) => string;
	readonly width: number;
	/** Side bearings: straight sides need more air than round or open ones. */
	readonly left: number;
	readonly right: number;
}

const GLYPHS: Readonly<Record<"c" | "o" | "n" | "t" | "i" | "u" | "m", Glyph>> = {
	c: { d: x => `M${x + 34.14} -34.14A20 20 0 1 0 ${x + 34.14} -5.86`, width: 34.14, left: 8, right: 5 },
	o: { d: x => `M${x} -20a20 20 0 1 0 40 0a20 20 0 1 0 -40 0Z`, width: 40, left: 8, right: 8 },
	n: { d: x => `M${x} 0V-40M${x} -24A16 16 0 0 1 ${x + 32} -24V0`, width: 32, left: 11, right: 11 },
	t: { d: x => `M${x + 7} -52V-12A12 12 0 0 0 ${x + 19} 0h2M${x} -40h21`, width: 21, left: 6, right: 6 },
	i: { d: x => `M${x} 0V-40M${x} -55h0.01`, width: 0, left: 11, right: 11 },
	u: { d: x => `M${x} -40V-16A16 16 0 0 0 ${x + 32} -16M${x + 32} -40V0`, width: 32, left: 11, right: 11 },
	m: {
		d: x => `M${x} 0V-40M${x} -27A13 13 0 0 1 ${x + 26} -27V0M${x + 26} -27A13 13 0 0 1 ${x + 52} -27V0`,
		width: 52,
		left: 11,
		right: 11,
	},
};

export const WORDMARK_STROKE = 9;

const LETTERS = (["c", "o", "n", "t", "i", "n", "u", "u", "m"] as const).map(letter => GLYPHS[letter]);

/** Each letter of `continuum` with the x of its left edge. */
const PLACED = LETTERS.reduce<{ glyph: Glyph; x: number }[]>((placed, glyph) => {
	const prev = placed.at(-1);
	const x = prev ? prev.x + prev.glyph.width + prev.glyph.right + glyph.left : 0;
	placed.push({ glyph, x });
	return placed;
}, []);

/** Centreline width of the wordmark; strokes overhang it by half of {@link WORDMARK_STROKE}. */
export const WORDMARK_WIDTH = PLACED.reduce((width, { glyph, x }) => Math.max(width, x + glyph.width), 0);
/** Painted extent above the baseline (the `t` ascender and `i` dot) and below it. */
export const WORDMARK_ASCENT = 55 + WORDMARK_STROKE / 2;
export const WORDMARK_DESCENT = WORDMARK_STROKE / 2;

/** The wordmark with its first centreline at (x, baseline). */
export function wordmark(x: number, baseline: number, scale: number, paint: string): string {
	const letters = PLACED.map(p => `<path d="${p.glyph.d(Number(p.x.toFixed(2)))}"/>`).join("");
	return `<g transform="translate(${x.toFixed(2)} ${baseline.toFixed(2)}) scale(${scale})" fill="none" stroke="${paint}" stroke-width="${WORDMARK_STROKE}" stroke-linecap="round" stroke-linejoin="round">${letters}</g>`;
}
