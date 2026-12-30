/** `continuum.interface` stands its own input box and bar in for the defaults, never over a choice. */
import { expect, it } from "bun:test";
import { Settings } from "../../src/config/settings";
import { composerShapeFor, statusLinePresetFor } from "../../src/continuum/appearance";
import { sessionPhaseLook } from "../../src/continuum/phase-look";

it("keeps the usual look while the interface is off", () => {
	const settings = Settings.isolated({ "continuum.interface": false });
	expect(composerShapeFor(settings)).toBe("band");
	expect(statusLinePresetFor(settings)).toBe("default");
});

it("draws Continuum's look by default and while the interface is on", () => {
	const defaults = Settings.isolated({});
	expect(composerShapeFor(defaults)).toBe("continuum");
	expect(statusLinePresetFor(defaults)).toBe("continuum");
	const explicit = Settings.isolated({ "continuum.interface": true });
	expect(composerShapeFor(explicit)).toBe("continuum");
	expect(statusLinePresetFor(explicit)).toBe("continuum");
});

it("leaves a shape or preset the user set, even one equal to the default", () => {
	const settings = Settings.isolated({
		"continuum.interface": true,
		"composer.shape": "band",
		"statusLine.preset": "minimal",
	});
	expect(composerShapeFor(settings)).toBe("band");
	expect(statusLinePresetFor(settings)).toBe("minimal");
});

it("words a session's phase, counting when more than one call is in it", () => {
	expect(sessionPhaseLook({ phase: undefined, count: 0 }).text).toBe("ready");
	expect(sessionPhaseLook({ phase: "active", count: 1 }).text).toBe("active");
	expect(sessionPhaseLook({ phase: "gated", count: 2 }).text).toBe("2 gated");
});
