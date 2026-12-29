import { expect, test } from "bun:test";
import { buildParams } from "@swcstudio/continuum-ai/providers/openai-responses";
import type { Context } from "@swcstudio/continuum-ai/types";
import { Effort } from "@swcstudio/continuum-catalog/effort";
import { getBundledModel } from "@swcstudio/continuum-catalog/models";
import { userContext } from "./helpers/uai9";

const context: Context = userContext("hello");

// GPT reasoning summaries come back sparse under `auto`; Stencil's Responses-wire models ask for `detailed`
// unless the caller names a level.
test("Stencil GPT models request detailed reasoning summaries by default", () => {
	const astra = getBundledModel<"openai-responses">("stencil", "openai/gpt-6.3-astra");

	expect(buildParams(astra, context, { reasoning: Effort.High }, undefined).params.reasoning?.summary).toBe(
		"detailed",
	);
	expect(
		buildParams(astra, context, { reasoning: Effort.High, reasoningSummary: "auto" }, undefined).params.reasoning
			?.summary,
	).toBe("auto");
});
