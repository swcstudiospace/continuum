import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import { BREAK, first } from "@swcstudio/continuum-kernel/unfold";

/** Colors that tell ctrl+p segments apart, most preferred first. */
const SEGMENT_COLORS = [
	"accent",
	"success",
	"warning",
	"error",
	"mdCode",
	"mdLink",
	"syntaxString",
	"syntaxKeyword",
	"syntaxFunction",
	"syntaxNumber",
	"syntaxOperator",
	"syntaxVariable",
];

/** Distinct rendered colors, including the terminal default for picker tabs but not dock chips. */
export function segmentPalette(theme: Theme, count: number, terminalDefault: "include" | "skip" = "include"): string[] {
	const palette: string[] = [];
	const seen = new Set<string>();
	first(SEGMENT_COLORS, color => {
		if (terminalDefault === "skip" && !theme.has(color)) return;
		const sgr = theme.fgSgr(color);
		if (seen.has(sgr)) return;
		seen.add(sgr);
		palette.push(color);
		if (palette.length >= count) return BREAK;
	});
	return palette.length > 0 ? palette : ["accent"];
}
