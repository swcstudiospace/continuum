import { expect, test } from "bun:test";
import { staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import "../../../src/ui/styles/tools/yield";
import { yieldPresenter } from "../../../src/ui/tools/yield";
import { ToolCall } from "../../../src/ui/transcript/tool-block";
import { plainToolRows } from "./screens";

test("JSON tool arguments use the preset's hooks and bullets with aligned root entries", () => {
	const env = staticEnvironment(loadThemeSync("dark", { symbolPreset: "ascii" }));
	const call = new ToolCall({
		id: "yield-1",
		name: "yield",
		presenter: yieldPresenter,
		args: { data: { value: 42, ready: true } },
	});
	const rows = plainToolRows(call, env);
	expect(rows).toContain(" `- * value: 42");
	expect(rows).toContain("    * ready: true");
});
