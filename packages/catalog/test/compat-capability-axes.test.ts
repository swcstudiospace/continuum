import { expect, test } from "bun:test";
import { setRuntimeProviderRule } from "@swcstudio/continuum-catalog/compat/cascade";
import { supportsOutputTokenLimit } from "@swcstudio/continuum-catalog/compat/output-limits";
import {
	assignedHandoffSession,
	canCacheMidTurnSideTurn,
	canCacheTurnEndSideTurn,
	resolveSideTurnCache,
} from "@swcstudio/continuum-catalog/compat/side-turn-cache";
import { buildModel } from "@swcstudio/continuum-catalog/build";
import { requiresNativeTools, requiresToolFreeHistoryForToolOptOut } from "@swcstudio/continuum-catalog/compat/tools";
import { fetchPiNativeModels, toPiNativeModelSpec } from "@swcstudio/continuum-catalog/discovery/pi-native";
import { getBundledModel, getBundledModels, type GeneratedProvider } from "@swcstudio/continuum-catalog/models";
import type { Model } from "@swcstudio/continuum-catalog/types";

function fixture(provider: GeneratedProvider, predicate?: (candidate: Model) => boolean): Model {
	const models = getBundledModels(provider);
	const found = predicate ? models.find(predicate) : models[0];
	if (!found) throw new Error(`missing bundled fixture for ${provider}`);
	return found;
}

test("transports that cannot encode output limits are omitted", () => {
	expect(supportsOutputTokenLimit(fixture("openai-codex", m => m.api === "openai-codex-responses"))).toBe(false);
	expect(supportsOutputTokenLimit(fixture("cursor", m => m.api === "cursor-agent"))).toBe(false);
	expect(supportsOutputTokenLimit(fixture("gitlab-duo-agent"))).toBe(false);
	// Model-level omitMaxOutputTokens still vetoes through the same helper.
	expect(supportsOutputTokenLimit(fixture("ollama-cloud"))).toBe(false);
	// Providers riding encoding-capable apis are unaffected.
	expect(supportsOutputTokenLimit(fixture("gitlab-duo", m => m.api === "anthropic-messages"))).toBe(true);
	expect(supportsOutputTokenLimit(getBundledModel("anthropic", "claude-sonnet-4-6")!)).toBe(true);
});

test("requiresNativeTools marks only cursor-agent transports", () => {
	expect(requiresNativeTools(fixture("cursor", m => m.api === "cursor-agent"))).toBe(true);
	expect(requiresNativeTools(fixture("gitlab-duo", m => m.api === "anthropic-messages"))).toBe(false);
});

test("requiresToolFreeHistoryForToolOptOut marks only bedrock-converse-stream", () => {
	expect(requiresToolFreeHistoryForToolOptOut(fixture("amazon-bedrock", m => m.reasoning))).toBe(true);
	expect(requiresToolFreeHistoryForToolOptOut(getBundledModel("anthropic", "claude-sonnet-4-6")!)).toBe(false);
});

test("a pi-native roster carries the gateway's side-turn, handoff, and output-cap policy to a client without the rules", async () => {
	const provider = "gateway-only-provider";
	const served: Model = {
		...getBundledModel("anthropic", "claude-sonnet-4-6")!,
		provider,
		omitMaxOutputTokens: true,
	};
	expect(toPiNativeModelSpec(served).sideTurnCache).toBeUndefined();
	let wire: string;
	try {
		setRuntimeProviderRule(provider, { "side-turn-cache": "never", "handoff-session": "live" });
		wire = JSON.stringify({ models: [toPiNativeModelSpec(served)] });
	} finally {
		setRuntimeProviderRule(provider, undefined);
	}

	const rows = await fetchPiNativeModels({
		providerId: provider,
		baseUrl: "http://gateway.test",
		fetch: async () => new Response(wire),
	});
	const model = buildModel(rows![0]!);
	expect(resolveSideTurnCache(model)).toBe("never");
	expect(assignedHandoffSession(model)).toBe("live");
	expect(supportsOutputTokenLimit(model)).toBe(false);
});

test("side-turn-cache defaults to always, marks antigravity-acp as turn-end, and allows runtime provider overrides", () => {
	const claude = getBundledModel("anthropic", "claude-sonnet-4-6")!;
	expect(resolveSideTurnCache(claude)).toBe("always");
	expect(canCacheMidTurnSideTurn(claude)).toBe(true);
	expect(canCacheTurnEndSideTurn(claude)).toBe(true);

	const agy = fixture("antigravity-cli", m => m.api === "antigravity-acp");
	expect(resolveSideTurnCache(agy)).toBe("turn-end");
	expect(canCacheMidTurnSideTurn(agy)).toBe(false);
	expect(canCacheTurnEndSideTurn(agy)).toBe(true);

	const customAcp: Model = { ...agy, provider: "custom-acp-ext", api: "custom-acp-ext" as Model["api"] };
	try {
		setRuntimeProviderRule("custom-acp-ext", { "side-turn-cache": "never" });
		expect(resolveSideTurnCache(customAcp)).toBe("never");
		expect(canCacheMidTurnSideTurn(customAcp)).toBe(false);
		expect(canCacheTurnEndSideTurn(customAcp)).toBe(false);

		// A runtime provider rule also outranks the bundled `on-api "antigravity-acp"` rule.
		setRuntimeProviderRule("antigravity-cli", { "side-turn-cache": "never" });
		expect(resolveSideTurnCache(agy)).toBe("never");
	} finally {
		setRuntimeProviderRule("custom-acp-ext", undefined);
		setRuntimeProviderRule("antigravity-cli", undefined);
	}
	expect(resolveSideTurnCache(agy)).toBe("turn-end");
});
