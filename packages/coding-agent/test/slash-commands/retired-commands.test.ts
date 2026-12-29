import { describe, expect, it } from "bun:test";
import { commands } from "@swcstudio/continuum-coding-agent/cli-commands";
import {
	BUILTIN_SLASH_COMMAND_DEFS,
	BUILTIN_SLASH_COMMAND_RESERVED_NAMES,
	lookupBuiltinSlashCommand,
} from "@swcstudio/continuum-coding-agent/slash-commands/builtin-registry";

/**
 * Registration retirements (Wave 2 command rewiring, owner ruling 2026-12-29):
 * `/omfg` (G-S2) and the worktree family (G-C1/G-S3) are switched off at the
 * registry; the worktree implementation has since been removed. These tests pin
 * that the names are absent from the live command surface. `/loop` (G-S1) was NOT
 * retired: its registration is the only entry point of the shipped RPC loop
 * feature (RpcLoopController), so it stays until that surface is rewired.
 */
describe("retired command registrations", () => {
	it.each(["omfg", "wt", "worktree"])("slash command /%s is not registered", name => {
		expect(lookupBuiltinSlashCommand(name)).toBeUndefined();
		expect(BUILTIN_SLASH_COMMAND_RESERVED_NAMES.has(name)).toBe(false);
		expect(BUILTIN_SLASH_COMMAND_DEFS.some(def => def.name === name)).toBe(false);
	});

	it("CLI subcommand `worktree` (alias `wt`) is not registered", () => {
		const names = commands.flatMap(command => [command.name, ...(command.aliases ?? [])]);
		expect(names).not.toContain("worktree");
		expect(names).not.toContain("wt");
	});
});
