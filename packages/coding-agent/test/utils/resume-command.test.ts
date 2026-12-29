import { afterEach, describe, expect, it } from "bun:test";
import { resumeCommand } from "@swcstudio/continuum-coding-agent/utils/resume-command";
import { CLI_NAME, getActiveProfile, setProfile } from "@swcstudio/continuum-utils/dirs";

describe("resumeCommand", () => {
	const originalProfile = getActiveProfile();
	afterEach(() => setProfile(originalProfile));

	// Profile sessions live under the profile's agent dir, so the hint must carry --profile (#9018).
	it.each([
		[undefined, `${CLI_NAME} --resume abc123`],
		["personal", `${CLI_NAME} --profile personal --resume abc123`],
	])("emits a runnable hint in profile %p", (profile, command) => {
		setProfile(profile);
		expect(resumeCommand("abc123")).toBe(command);
	});
});
