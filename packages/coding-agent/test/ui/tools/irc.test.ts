import { afterEach, expect, test } from "bun:test";
import { createRoot, isUiNode } from "@swcstudio/continuum-tui";
import { describeTree } from "@swcstudio/continuum-tui/testing/corpus";
import { paintNode, staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import { currentTheme, setCurrentTheme } from "@swcstudio/continuum-tui/theme/runtime";
import "../../../src/ui/styles/tools/irc";
import { IrcMessageCard } from "../../../src/ui/tools/irc";

const originalTheme = currentTheme();
afterEach(() => setCurrentTheme(originalTheme));

test("IRC message cards use the active preset's directional glyphs in native and terminal headings", () => {
	const theme = loadThemeSync("dark", { symbolPreset: "nerd" });
	setCurrentTheme(theme);
	const env = staticEnvironment(theme);
	createRoot(dispose => {
		try {
			const node = IrcMessageCard({ message: { kind: "relay", from: "Anna", to: "Ben" } });
			if (!isUiNode(node)) throw new Error("Expected an IRC message card");
			expect(describeTree(node, env)).toMatchObject({
				k: "card",
				p: { role: "continuum.irc.relay", head: [{ s: "toolTitle strong", t: "IRC Anna  Ben" }] },
			});
			const ascii = staticEnvironment(loadThemeSync("dark", { symbolPreset: "ascii" }));
			expect(paintNode(ascii, node, 100).rows.map(row => Bun.stripANSI(row))).toEqual(["# IRC Anna -> Ben"]);
		} finally {
			dispose();
		}
	});
});
