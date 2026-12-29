import { describe, expect, it, vi } from "bun:test";
import { Settings } from "@swcstudio/continuum-coding-agent/config/settings";
import { executeAcpBuiltinSlashCommand as run } from "@swcstudio/continuum-coding-agent/slash-commands/acp-builtins";
import type {
	LoopCommandResult,
	SlashCommandRuntime,
} from "@swcstudio/continuum-coding-agent/slash-commands/types";

/**
 * Wave 3 rewire (G-S1/G-S4): loop mode's text-mode entry is the `loop`
 * subcommand of `/continuum`. These tests pin the dispatch contract RPC mode
 * relies on — the raw remainder after `loop` reaches `runLoopCommand`
 * unchanged, its message is reported, its prompt is handed back, and a
 * refusal or a host without a loop controller fails the command instead of
 * falling through to the model. The end-to-end behaviour through a real RPC
 * child is covered by `test/rpc-loop.test.ts`.
 */
function createRuntime(runLoopCommand?: (args: string) => LoopCommandResult) {
	const output: string[] = [];
	const runtime = {
		sessionManager: { getBranch: () => [] },
		settings: Settings.isolated(),
		output: (text: string) => void output.push(text),
		refreshCommands: () => {},
		reloadPlugins: () => {},
		...(runLoopCommand ? { runLoopCommand } : {}),
	} as unknown as SlashCommandRuntime;
	return { output, runtime };
}

describe("/continuum loop (text-mode entry)", () => {
	it("forwards the raw loop arguments and hands back the first prompt", async () => {
		const runLoopCommand = vi.fn((_args: string): LoopCommandResult => ({
			message: "Loop mode enabled.",
			prompt: "say hi",
		}));
		const { output, runtime } = createRuntime(runLoopCommand);
		expect(await run("/continuum loop 2 say hi", runtime)).toEqual({ prompt: "say hi" });
		expect(runLoopCommand).toHaveBeenCalledWith("2 say hi");
		expect(output).toEqual(["Loop mode enabled."]);
	});

	it("a bare `loop` and `loop off` reach the controller with their exact arguments", async () => {
		const runLoopCommand = vi.fn((_args: string): LoopCommandResult => ({ message: "Loop mode disabled." }));
		const { output, runtime } = createRuntime(runLoopCommand);
		expect(await run("/continuum loop", runtime)).toEqual({ consumed: true });
		expect(await run("/continuum loop off", runtime)).toEqual({ consumed: true });
		expect(runLoopCommand.mock.calls.map(call => call[0])).toEqual(["", "off"]);
		expect(output).toEqual(["Loop mode disabled.", "Loop mode disabled."]);
	});

	it("a controller refusal fails the command with the refusal as output", async () => {
		const { output, runtime } = createRuntime(() => ({ error: "Loop count must be a positive integer." }));
		expect(await run("/continuum loop 0", runtime)).toEqual({ consumed: true, failed: true });
		expect(output).toEqual(["Loop count must be a positive integer."]);
	});

	it("a host without a loop controller fails the command, never falls through", async () => {
		const { output, runtime } = createRuntime();
		expect(await run("/continuum loop 3 x", runtime)).toEqual({ consumed: true, failed: true });
		expect(output).toEqual(["Loop mode is not available in this mode."]);
	});

	it("an unknown subcommand fails instead of showing the graph", async () => {
		const { output, runtime } = createRuntime(() => ({ message: "unused" }));
		expect(await run("/continuum lop 3 x", runtime)).toEqual({ consumed: true, failed: true });
		expect(output[0]).toContain('Unknown /continuum subcommand "lop"');
	});

	it("the bare command still shows the session graph", async () => {
		const { output, runtime } = createRuntime();
		expect(await run("/continuum", runtime)).toEqual({ consumed: true });
		expect(output).toEqual(["No transitions recorded. Enable the `continuum.record` setting."]);
	});
});
