import { expect, it } from "bun:test";
import {
	CONFIG_DIR_NAME,
	createReadToolDefinition,
	parseArgs,
} from "@swcstudio/continuum-coding-agent/extensibility/legacy-pi-coding-agent-shim";
import { toolReadsSkillUris } from "@swcstudio/continuum-coding-agent/system-prompt";

it("re-exports parseArgs and CONFIG_DIR_NAME from the legacy package root", () => {
	expect(CONFIG_DIR_NAME).toBe(".continuum");
	expect(parseArgs(["hello"]).messages).toEqual(["hello"]);
});

it("leaves the sessionless legacy reader unmarked so skill reads use the process-global snapshot", () => {
	expect(toolReadsSkillUris(createReadToolDefinition(process.cwd()))).toBe(false);
});
