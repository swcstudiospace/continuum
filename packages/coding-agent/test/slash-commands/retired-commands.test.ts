import { describe, expect, it, vi } from "bun:test";
import { commands } from "@swcstudio/continuum-coding-agent/cli-commands";
import {
	BUILTIN_SLASH_COMMAND_DEFS,
	BUILTIN_SLASH_COMMAND_RESERVED_NAMES,
	lookupBuiltinSlashCommand,
} from "@swcstudio/continuum-coding-agent/slash-commands/builtin-registry";
import { tuiSlash } from "../helpers/codingagen-29";

/**
 * Registration retirements (Wave 2 command rewiring, owner ruling 2026-12-29):
 * `/omfg` (G-S2) and the worktree family (G-C1/G-S3) are switched off at the
 * registry; the worktree implementation has since been removed. These tests pin
 * that the names are absent from the live command surface. `/loop` (G-S1) joined
 * them in Wave 3, once the RPC loop feature was rewired onto the `loop`
 * subcommand of `/continuum` (G-S4). Phase 15 W4 then removed loop mode
 * itself (the continuum engine replaced it), retiring that subcommand too.
 */
describe("retired command registrations", () => {
	it.each(["omfg", "wt", "worktree", "loop"])("slash command /%s is not registered", name => {
		expect(lookupBuiltinSlashCommand(name)).toBeUndefined();
		expect(BUILTIN_SLASH_COMMAND_RESERVED_NAMES.has(name)).toBe(false);
		expect(BUILTIN_SLASH_COMMAND_DEFS.some(def => def.name === name)).toBe(false);
	});

	it("/omfg does not route to a handler through the TUI slash surface", async () => {
		const h = tuiSlash({ handleOmfgCommand: vi.fn(async () => {}) });
		expect(await h.run("/omfg stop making unchecked casts in generated TypeScript")).toBe(false);
		expect(h.handleOmfgCommand).not.toHaveBeenCalled();
	});

	it("CLI subcommand `worktree` (alias `wt`) is not registered", () => {
		const names = commands.flatMap(command => [command.name, ...(command.aliases ?? [])]);
		expect(names).not.toContain("worktree");
		expect(names).not.toContain("wt");
	});

	it("`/continuum` has no `loop` subcommand (loop mode removed, phase 15 W4)", () => {
		const continuum = BUILTIN_SLASH_COMMAND_DEFS.find(def => def.name === "continuum");
		expect(continuum).toBeDefined();
		expect(continuum?.subcommands?.map(sub => sub.name) ?? []).not.toContain("loop");
		expect(lookupBuiltinSlashCommand("continuum")?.handle).toBeDefined();
	});
});
