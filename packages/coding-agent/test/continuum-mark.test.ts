import { describe, expect, it } from "bun:test";
import { createTestTerminal } from "@oh-my-pi/pi-tui/testing/terminal";
import { keyStyleOf } from "@oh-my-pi/pi-tui/theme/keys";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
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

	it("paints the resting frame under reduced motion", () => {
		const resting = card(INTRO_MS, false);
		expect(card(INTRO_MS * 0.4, false)).not.toBe(resting);
		expect(card(INTRO_MS * 0.4, true)).toBe(resting);
	});
});
