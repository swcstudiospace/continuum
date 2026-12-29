import { afterEach, expect, it, vi } from "bun:test";
import { parseArgs } from "@swcstudio/continuum-coding-agent/cli/args";
import { Settings } from "@swcstudio/continuum-coding-agent/config/settings";
import { clearContinuumExtensionCliRoots } from "@swcstudio/continuum-coding-agent/discovery/continuum-extension-roots";
import { runRootCommand } from "@swcstudio/continuum-coding-agent/main";
import { AuthStorage } from "@swcstudio/continuum-coding-agent/session/auth-storage";
import { TempDir } from "@swcstudio/continuum-utils";

// `runRootCommand` registers the CLI's extension roots (`--no-extensions` → explicit-only) process-wide.
afterEach(() => {
	clearContinuumExtensionCliRoots();
});

it("rejects bare --resume with --no-session before opening the picker (#12008)", async () => {
	using dir = TempDir.createSync("continuum-no-session-resume-");
	const sessionDir = dir.path();
	const header = { type: "session", id: "existing-session", cwd: sessionDir, timestamp: new Date().toISOString() };
	await Bun.write(dir.join("existing.jsonl"), `${JSON.stringify(header)}\n`);
	const auth = await AuthStorage.create(dir.join("auth.db"));
	const args = [
		"--no-session",
		"--resume",
		"--print",
		"--no-extensions",
		"--no-skills",
		"--no-rules",
		"--no-tools",
		"--no-lsp",
		"--session-dir",
		sessionDir,
	];
	const exit = new Error("process terminated");
	const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
		throw exit;
	});
	vi.spyOn(process.stdout, "write").mockReturnValue(true);
	const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
	const selectSession = vi.fn(async () => null);
	try {
		await expect(
			runRootCommand(parseArgs(args), args, {
				discoverAuthStorage: async () => auth,
				settings: Settings.isolated({ "marketplace.autoUpdate": "off" }),
				selectSession,
			}),
		).rejects.toBe(exit);
		expect(selectSession).not.toHaveBeenCalled();
		expect(exitSpy).toHaveBeenCalledTimes(1);
		expect(exitSpy).toHaveBeenCalledWith(1);
		expect(stderr.mock.calls.map(([chunk]) => String(chunk)).join("")).toContain(
			"--resume requires session persistence",
		);
	} finally {
		vi.restoreAllMocks();
		auth.close();
	}
}, 15_000);
