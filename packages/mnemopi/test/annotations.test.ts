import { expect, it } from "bun:test";
import { filterCleanMentions } from "@swcstudio/continuum-mnemopi/core/annotations";

it("filters noisy mentions and short facts", () => {
	expect(filterCleanMentions([{ value: "Alice" }, { value: "assistant" }, { value: "Project Alice" }])).toEqual([
		{ value: "Alice" },
	]);
});
