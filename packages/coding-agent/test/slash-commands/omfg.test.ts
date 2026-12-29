import { describe, expect, it, vi } from "bun:test";
import { tuiSlash } from "../helpers/codingagen-29";

describe("/omfg slash command (retired, owner ruling 2026-12-29)", () => {
	it("is no longer registered: /omfg does not route to the omfg handler", async () => {
		const h = tuiSlash({ handleOmfgCommand: vi.fn(async () => {}) });
		expect(await h.run("/omfg stop making unchecked casts in generated TypeScript")).toBe(false);
		expect(h.handleOmfgCommand).not.toHaveBeenCalled();
	});
});
