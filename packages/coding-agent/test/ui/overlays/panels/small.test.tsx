/** @jsxImportSource @swcstudio/continuum-tui */
import { expect, test } from "bun:test";
import { resolveChildren } from "@swcstudio/continuum-tui";
import { paintNode, staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { stripEscapes } from "@swcstudio/continuum-tui/text/ansi";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import { ErrorBanner } from "../../../../src/ui/overlays/panels/error-banner";

test("the pinned error headline uses the ASCII status mark", () => {
	const theme = loadThemeSync("dark", { symbolPreset: "ascii" });
	const [banner] = resolveChildren(<ErrorBanner message="Request timed out" />)();
	expect(paintNode(staticEnvironment(theme), banner!, 48).rows.map(stripEscapes)).toContain(" [-] Request timed out");
});
