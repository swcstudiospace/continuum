import { afterEach, expect, setSystemTime, test } from "bun:test";
import { staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import { currentTheme, setCurrentTheme } from "@swcstudio/continuum-tui/theme/runtime";
import type { ResolvedTheme } from "@swcstudio/continuum-tui/theme/theme";
import { CORPUS_NOW } from "@swcstudio/continuum-tui/testing/corpus";
import { RawSseDebugBuffer } from "../../../../src/debug/raw-sse-buffer";
import { RawSseViewer, RawSseViewerModel } from "../../../../src/ui/apps/raw-sse";
import { paintAppRows } from "../harness";

setSystemTime(new Date(CORPUS_NOW));

let originalTheme: ResolvedTheme | undefined;
afterEach(() => {
	if (originalTheme) setCurrentTheme(originalTheme);
	originalTheme = undefined;
});

test("the raw SSE footer paints ASCII keycaps", () => {
	originalTheme = currentTheme();
	const theme = loadThemeSync("dark", { symbolPreset: "ascii" });
	setCurrentTheme(theme);
	const model = new RawSseViewerModel({
		buffer: new RawSseDebugBuffer(),
		terminalRows: 12,
		copyToClipboard: () => {},
		onExit: () => {},
	});
	try {
		const rows = paintAppRows(() => RawSseViewer({ model }), staticEnvironment(theme), 120);
		expect(rows.find(row => row.includes("copy raw"))).toContain("Esc close · Ctrl+C copy raw · End follow tail");
	} finally {
		model.dispose();
	}
});
