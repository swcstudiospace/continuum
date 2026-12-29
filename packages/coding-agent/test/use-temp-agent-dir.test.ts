/**
 * Each `useTempAgentDir` gives each test a fresh agent dir, then gives the tests after it the profile and dirs state it
 * found. `setAgentDir` drops the active profile and `CONTINUUM_PROFILE`/`CONTINUUM_PROFILE` and replaces the pre-profile agent dir.
 * A teardown that put back only `CONTINUUM_CODING_AGENT_DIR` left the later tests of a run under a named profile on the
 * default profile's dirs; one that rebuilt the state from the env activated an `CONTINUUM_PROFILE` that was only written to
 * the env, and lost the agent dir `setProfile(undefined)` returns to.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
	__resetDirsFromEnvForTests,
	__saveDirsForTests,
	getActiveProfile,
	getAgentDir,
	setAgentDir,
	setProfile,
	TempDir,
} from "@swcstudio/continuum-utils";
import { useTempAgentDir as useSessionTempAgentDir } from "./helpers/session-dirs-3";
import { restoreEnvValue } from "./helpers/settings-test-state";
import { useTempAgentDir as useConfigTempAgentDir } from "./helpers/ucodingagen22";

const PROFILE = "temp-agent-dir-test";

/** A `useTempAgentDir` under test. */
interface TempAgentDirHelper {
	name: string;
	/** Registers the helper's hooks in the current block; returns the getter of its temp agent dir. */
	use(): () => string;
}

const HELPERS: TempAgentDirHelper[] = [
	{
		name: "helpers/session-dirs-3",
		use() {
			const dirs = useSessionTempAgentDir("continuum-temp-agent-dir-");
			return () => dirs.dir;
		},
	},
	{ name: "helpers/ucodingagen22", use: () => useConfigTempAgentDir("continuum-temp-agent-dir-") },
];

/** What a test observes of the dirs state: the active profile, the agent dir and the env a child process inherits. */
interface DirsState {
	profile: string | undefined;
	agentDir: string;
	env: Record<"CONTINUUM_CODING_AGENT_DIR" | "CONTINUUM_PROFILE" | "CONTINUUM_PROFILE", string | undefined>;
}

function dirsState(): DirsState {
	return {
		profile: getActiveProfile(),
		agentDir: getAgentDir(),
		env: {
			CONTINUUM_CODING_AGENT_DIR: process.env.CONTINUUM_CODING_AGENT_DIR,
			CONTINUUM_PROFILE: process.env.CONTINUUM_PROFILE,
		},
	};
}

/** Runs `arrange` before the block's tests, and puts back the dirs state it found after them. */
function arrangeDirs(arrange: () => void): void {
	let restoreDirs: (() => void) | undefined;
	beforeAll(() => {
		restoreDirs = __saveDirsForTests();
		arrange();
	});
	afterAll(() => restoreDirs?.());
}

/** One test inside the helper's `useTempAgentDir`. */
function testInTempAgentDir(helper: TempAgentDirHelper): void {
	describe(`a test in the temp agent dir of ${helper.name}`, () => {
		const agentDir = helper.use();

		it("runs with the temp dir as its agent dir and no profile", () => {
			expect(dirsState()).toEqual({
				profile: undefined,
				agentDir: agentDir(),
				env: { CONTINUUM_CODING_AGENT_DIR: agentDir(), CONTINUUM_PROFILE: undefined },
			});
		});
	});
}

for (const helper of HELPERS) {
	describe(`${helper.name}, under the named profile a run started with`, () => {
		let found: DirsState | undefined;
		arrangeDirs(() => {
			restoreEnvValue("CONTINUUM_CODING_AGENT_DIR", undefined);
			restoreEnvValue("CONTINUUM_PROFILE", undefined);
			restoreEnvValue("CONTINUUM_PROFILE", PROFILE);
			__resetDirsFromEnvForTests();
			found = dirsState();
		});

		testInTempAgentDir(helper);

		it("leaves the profile and agent dir it found to the test after it", () => {
			expect(found).toMatchObject({ profile: PROFILE, env: { CONTINUUM_PROFILE: PROFILE } });
			expect<DirsState | undefined>(dirsState()).toEqual(found);
		});
	});

	describe(`${helper.name}, with an CONTINUUM_PROFILE only written to the env`, () => {
		let defaultAgentDir = "";
		let found: DirsState | undefined;
		arrangeDirs(() => {
			setProfile(undefined);
			defaultAgentDir = getAgentDir();
			restoreEnvValue("CONTINUUM_PROFILE", PROFILE);
			found = dirsState();
		});

		testInTempAgentDir(helper);

		it("leaves that profile inactive and the agent dir unchanged", () => {
			expect(found).toMatchObject({
				profile: undefined,
				agentDir: defaultAgentDir,
				env: { CONTINUUM_PROFILE: PROFILE },
			});
			expect<DirsState | undefined>(dirsState()).toEqual(found);
		});
	});

	describe(`${helper.name}, under a named profile set over an explicit agent dir`, () => {
		let explicitDir: TempDir | undefined;
		let found: DirsState | undefined;
		arrangeDirs(() => {
			explicitDir = TempDir.createSync("continuum-explicit-agent-dir-");
			setAgentDir(explicitDir.path());
			setProfile(PROFILE);
			found = dirsState();
		});
		afterAll(() => explicitDir?.removeSync());

		testInTempAgentDir(helper);

		it("leaves the profile, and the explicit agent dir that leaving the profile returns to", () => {
			if (!explicitDir) throw new Error("the explicit agent dir was not created");
			expect(found).toMatchObject({ profile: PROFILE });
			expect<DirsState | undefined>(dirsState()).toEqual(found);

			setProfile(undefined);
			expect(dirsState()).toEqual({
				profile: undefined,
				agentDir: explicitDir.path(),
				env: { CONTINUUM_CODING_AGENT_DIR: explicitDir.path(), CONTINUUM_PROFILE: undefined },
			});
		});
	});
}
