import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { Settings } from "@swcstudio/continuum-coding-agent/config/settings";
import { clearContinuumExtensionCliRoots } from "@swcstudio/continuum-coding-agent/discovery/continuum-extension-roots";
import { runRootCommand } from "@swcstudio/continuum-coding-agent/main";
import type { CreateAgentSessionResult } from "@swcstudio/continuum-coding-agent/sdk";
import type { AgentSession } from "@swcstudio/continuum-coding-agent/session/agent-session";
import { AuthStorage } from "@swcstudio/continuum-coding-agent/session/auth-storage";
import { SessionManager } from "@swcstudio/continuum-coding-agent/session/session-manager";
import { logger, postmortem, TempDir } from "@swcstudio/continuum-utils";

import { createSessionDefaults } from "./helpers/session-defaults";
import { restoreEnvValue } from "./helpers/settings-test-state";
import { headlessArgs } from "./helpers/Ucodingagen29";

const originalNoPty = Bun.env.CONTINUUM_NO_PTY;

afterEach(() => {
	// ACP startup sets it process-wide, which would skip PTY tests in later files.
	restoreEnvValue("CONTINUUM_NO_PTY", originalNoPty);
	clearContinuumExtensionCliRoots();
	logger.endTiming();
});

/** Whether a span opened now would be recorded into the startup timing tree. */
function spanRecorded(): boolean {
	return logger.time("post-startup-work", () => logger.openSpanPath().includes("post-startup-work"));
}

describe("startup timing after a headless runner starts", () => {
	it("stops recording before print mode runs the prompt", async () => {
		await using dir = await TempDir.create("pi-headless-timing-");
		const authStorage = await AuthStorage.create(":memory:");
		const manager = SessionManager.create(dir.path(), `${dir.path()}/sessions`);
		let recordedDuringPrompt: boolean | undefined;
		const session = {
			...createSessionDefaults(),
			extensionRunner: undefined,
			model: { provider: "anthropic", id: "test-model" },
			settings: Settings.isolated(),
			sessionManager: manager,
			subscribe: () => {},
			setScopedModelsRefresher: () => {},
			getAllToolNames: () => [],
			validateRetryFallbackChains: () => {},
			disableStopTimeTodoReminders: () => {},
			setTextOutput: () => {},
			prompt: async () => {
				recordedDuringPrompt = spanRecorded();
			},
			dispose: () => manager.close(),
		} as unknown as AgentSession;
		const quitSpy = spyOn(postmortem, "quit").mockImplementation(async () => {});
		// Print mode intentionally keeps recording under CONTINUUM_TIMING; this case covers the default.
		const savedTiming = process.env.CONTINUUM_TIMING;
		delete process.env.CONTINUUM_TIMING;
		try {
			await runRootCommand(headlessArgs(["--print", "hello"], dir.path()), ["--print", "hello"], {
				discoverAuthStorage: async () => authStorage,
				settings: Settings.isolated({ "marketplace.autoUpdate": "off" }),
				createAgentSession: async () => ({ session }) as unknown as CreateAgentSessionResult,
			});
		} finally {
			if (savedTiming !== undefined) process.env.CONTINUUM_TIMING = savedTiming;
			quitSpy.mockRestore();
			authStorage.close();
			await manager.close().catch(() => undefined);
		}
		expect(recordedDuringPrompt).toBe(false);
	}, 15_000);

	it("stops recording before the ACP server runs", async () => {
		await using dir = await TempDir.create("pi-headless-timing-");
		const authStorage = await AuthStorage.create(":memory:");
		let recordedWhileServing: boolean | undefined;
		// The ACP server never returns; the stub stops it with a sentinel once it has observed.
		const stopServing = new Error("stop ACP server");
		try {
			await runRootCommand(headlessArgs(["--mode", "acp"], dir.path()), ["--mode", "acp"], {
				discoverAuthStorage: async () => authStorage,
				settings: Settings.isolated({ "marketplace.autoUpdate": "off" }),
				runAcpMode: async () => {
					recordedWhileServing = spanRecorded();
					throw stopServing;
				},
			});
		} catch (error) {
			if (error !== stopServing) throw error;
		} finally {
			authStorage.close();
		}
		expect(recordedWhileServing).toBe(false);
	}, 15_000);
});
