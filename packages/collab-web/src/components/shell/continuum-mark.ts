/** The Continuum lemniscate, drawn round (60, 30); geometry matches `scripts/brand/brand.ts`. */
export const MARK_PATH =
	"M60 30C72 14 81 10 91 10C103 10 112 19 112 30S103 50 91 50C81 50 72 46 60 30C48 14 39 10 29 10C17 10 8 19 8 30S17 50 29 50C39 50 48 46 60 30Z";
export const MARK_STROKE = 11;
/** Painted extent of {@link MARK_PATH} at {@link MARK_STROKE}. */
export const MARK_BOX = { x: 2.5, y: 4.5, width: 115, height: 51 } as const;
