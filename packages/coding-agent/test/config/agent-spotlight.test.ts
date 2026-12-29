import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Settings } from "@swcstudio/continuum-coding-agent/config/settings";
import { spotlightAllowed } from "@swcstudio/continuum-coding-agent/spotlight/access";
import { agentSpotlightSettings, createSubagentSettings } from "@swcstudio/continuum-coding-agent/task/executor";
import { TempDir } from "@swcstudio/continuum-utils";
import { restoreEnvValue } from "../helpers/settings-test-state";

describe("task.agentSpotlightOverrides", () => {
	let tempDir: TempDir;
	beforeEach(() => {
		tempDir = TempDir.createSync("@pi-agent-spotlight-");
	});
	afterEach(() => tempDir.removeSync());

	/** Settings loaded from a config.yml holding `agentSpotlightOverrides`, under `overrides`. */
	async function load(agentSpotlightOverrides: unknown, overrides: Record<string, unknown> = {}): Promise<Settings> {
		const agentDir = tempDir.path();
		await Bun.write(tempDir.join("config.yml"), JSON.stringify({ task: { agentSpotlightOverrides } }));
		return Settings.loadReadOnly({ agentDir, cwd: agentDir, overrides });
	}

	/** Whether agent `name`, spawned under `parent`, may call Spotlight. */
	const allowed = (parent: Settings, name: string) =>
		spotlightAllowed(createSubagentSettings(parent, agentSpotlightSettings(parent, name)));

	it.each([
		["a list of names", ["reviewer"], "Invalid task.agentSpotlightOverrides: expected a map"],
		["a non-boolean entry", { reviewer: "off" }, "task.agentSpotlightOverrides.reviewer: off"],
	])("fails settings load on %s instead of ignoring the opt-out", async (_name, value, message) => {
		await expect(load(value)).rejects.toThrow(message);
	});

	it("lets a higher layer clear one entry with null and keeps the others", async () => {
		const settings = await load(
			{ reviewer: false, scout: false },
			{ "spotlight.experiment.enabled": true, "task.agentSpotlightOverrides": { reviewer: null } },
		);
		expect(allowed(settings, "reviewer")).toBe(true);
		expect(allowed(settings, "scout")).toBe(false);
	});

	it("outranks CONTINUUM_SPOTLIGHT_EXPERIMENT for the agent it names", async () => {
		const settings = await load({ reviewer: false });
		const previous = Bun.env.CONTINUUM_SPOTLIGHT_EXPERIMENT;
		restoreEnvValue("CONTINUUM_SPOTLIGHT_EXPERIMENT", "1");
		try {
			expect(allowed(settings, "reviewer")).toBe(false);
			expect(allowed(settings, "worker")).toBe(true);
		} finally {
			restoreEnvValue("CONTINUUM_SPOTLIGHT_EXPERIMENT", previous);
		}
	});
});
