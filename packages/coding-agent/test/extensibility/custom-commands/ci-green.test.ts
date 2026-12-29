import { afterEach, describe, expect, it, vi } from "bun:test";
import { GreenCommand } from "@swcstudio/continuum-coding-agent/extensibility/custom-commands/bundled/ci-green";
import type { CustomCommandAPI } from "@swcstudio/continuum-coding-agent/extensibility/custom-commands/types";
import type { HookCommandContext } from "@swcstudio/continuum-coding-agent/extensibility/hooks/types";
import type { VcsGitRepo } from "@swcstudio/continuum-natives";
import * as vcs from "@swcstudio/continuum-natives/vcs";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("GreenCommand", () => {
	it("includes tag instructions when HEAD has a tag", async () => {
		vi.spyOn(vcs, "requireGit").mockReturnValue({ tagsAt: async () => ["v0.1.0-alpha2"] } as unknown as VcsGitRepo);
		const command = new GreenCommand({ cwd: "/tmp/test" } as unknown as CustomCommandAPI);
		expect(await command.execute([], {} as HookCommandContext)).toContain("v0.1.0-alpha2");
	});
});
