import { expect, it } from "bun:test";
import { substitutePluginRoot } from "@swcstudio/continuum-coding-agent/discovery/substitute-plugin-root";

// Concatenation avoids the noTemplateCurlyInString lint rule on the literal placeholders.
const CLAUDE_VAR = "$" + "{CLAUDE_PLUGIN_ROOT}";
const CONTINUUM_VAR = "$" + "{CONTINUUM_PLUGIN_ROOT}";

it("substitutePluginRoot replaces both variables recursively through strings, arrays and objects", () => {
	const input = {
		command: `${CLAUDE_VAR}:${CONTINUUM_VAR}`,
		args: ["--config", `${CLAUDE_VAR}/config.json`],
		env: { HOME: CONTINUUM_VAR },
	};
	expect(substitutePluginRoot(input, "/p")).toEqual({
		command: "/p:/p",
		args: ["--config", "/p/config.json"],
		env: { HOME: "/p" },
	});
});
