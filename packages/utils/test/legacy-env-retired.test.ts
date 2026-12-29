import { describe, expect, it } from "bun:test";
import { adoptLegacyEnv } from "../src/legacy-env";

/**
 * `OMP_WORKTREE_DIR` was retired with the worktree commands (owner ruling
 * 2026-12-29, Wave 2 command rewiring): the legacy spelling must not silently
 * re-register `CONTINUUM_WORKTREE_DIR` through the legacy-env adoption.
 */
describe("retired legacy env names", () => {
	it("OMP_WORKTREE_DIR no longer fills CONTINUUM_WORKTREE_DIR", () => {
		const env: Record<string, string | undefined> = { OMP_WORKTREE_DIR: "/tmp/wt-legacy" };
		expect(adoptLegacyEnv(env)).not.toContain("CONTINUUM_WORKTREE_DIR");
		expect(env.CONTINUUM_WORKTREE_DIR).toBeUndefined();
	});

	it("other legacy names are still adopted", () => {
		const env: Record<string, string | undefined> = { OMP_SOME_SETTING: "1" };
		expect(adoptLegacyEnv(env)).toContain("CONTINUUM_SOME_SETTING");
		expect(env.CONTINUUM_SOME_SETTING).toBe("1");
	});
});
