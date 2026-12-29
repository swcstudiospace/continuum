import { afterAll, expect, it } from "bun:test";
import { plainRows } from "@swcstudio/continuum-tui/testing/cells";
import { renderMarkdown } from "@swcstudio/continuum-tui/text/markdown/index";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import { currentTheme, setCurrentTheme } from "@swcstudio/continuum-tui/theme/runtime";

const restoreTheme = currentTheme();
afterAll(() => setCurrentTheme(restoreTheme));

it("renders a streaming lua fence without aborting", () => {
	const rows = renderMarkdown("```lua\nlocal x = 1\nmore", 80, { theme: loadThemeSync("dark"), stream: true });
	expect(plainRows(rows).join("\n")).toContain("local x = 1");
});
