import { describe, expect, it } from "bun:test";
import { createTestTerminal } from "@swcstudio/continuum-tui/testing/terminal";
import { keyStyleOf } from "@swcstudio/continuum-tui/theme/keys";
import { visibleWidth } from "@swcstudio/continuum-tui/text/width";
import { currentTheme } from "@swcstudio/continuum-tui/theme/runtime";
import { splashRows } from "../src/ui/styles/setup/splash";
import { INTRO_MS, introMark, markRows } from "../src/ui/welcome/logo";
import { Welcome } from "../src/ui/welcome/welcome";

const NOW = 10_000;

/** The welcome card's painted rows `elapsed` ms into an intro. */
function card(elapsed: number, reduceMotion: boolean): string {
	const term = createTestTerminal(
		() => ({
			layer: Welcome({
				version: () => "1.0.0",
				update: () => null,
				tip: () => undefined,
				keys: () => keyStyleOf(currentTheme().symbols, "linux"),
				introStart: () => NOW - elapsed,
			}),
		}),
		{ theme: currentTheme(), now: NOW, reduceMotion: () => reduceMotion },
	);
	try {
		term.render();
		return term.rows().join("\n");
	} finally {
		term.dispose();
	}
}

describe("continuum mark", () => {
	it("lights the lemniscate mid-intro and settles on the resting frame", () => {
		for (const depth of ["truecolor", "256"] as const) {
			const resting = markRows(depth);
			expect(introMark(0.4, depth)).not.toEqual(resting);
			expect(introMark(0.4, depth)).not.toEqual(introMark(0.5, depth));
			expect(introMark(1, depth)).toEqual(resting);
		}
	});

	it("renders no version on the welcome card (version is logs-only)", () => {
		const rows = card(INTRO_MS, true);
		expect(rows).not.toContain("1.0.0");
		expect(rows).not.toContain("v1.0");
	});

	it("paints the resting frame under reduced motion", () => {
		const resting = card(INTRO_MS, false);
		expect(card(INTRO_MS * 0.4, false)).not.toBe(resting);
		expect(card(INTRO_MS * 0.4, true)).toBe(resting);
	});

	it("fits the splash into a tiny terminal and holds it still under reduced motion", () => {
		const theme = currentTheme();
		const rows = splashRows(theme, 10, 3, 0, true);
		expect(rows).toHaveLength(3);
		expect(Math.max(...rows.map(row => visibleWidth(row)))).toBeLessThanOrEqual(10);
		expect(splashRows(theme, 10, 3, 5_000, true)).toEqual(rows);
		expect(splashRows(theme, 80, 24, 5_000, true)).toEqual(splashRows(theme, 80, 24, 0, true));
		expect(splashRows(theme, 80, 24, 5_000)).not.toEqual(splashRows(theme, 80, 24, 0));
	});
});
