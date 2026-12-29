/**
 * Typed accessors over the compiled runtime-behavior vocabulary
 * (`rules/runtime/behavior.kdl`): provider/model heuristics that run before
 * or outside exact bundled-model lookup — responses routing, API routing,
 * quota tiers, plan requirements, model limits, roster and discovery-mode
 * exclusions, hosted defaults, pricing peers, and per-role default models.
 */
import { globMatch } from "./cascade";
import rules from "./rules.json";
import type { CompiledMatchList } from "./types";
import { type Returned, each, first, returning } from "@swcstudio/continuum-kernel/unfold";

const behavior = rules.behavior;

function matchesList(match: CompiledMatchList, model: string, modelLower: string): boolean {
	if (match.exact?.some(candidate => candidate === model)) return true;
	if (match.prefix?.some(prefix => model.startsWith(prefix))) return true;
	if (match.substring?.some(sub => model.includes(sub))) return true;
	if (match.token !== undefined) {
		const parts = modelLower.split(/[^a-z0-9]+/);
		if (match.token.some(token => parts.includes(token))) return true;
	}
	if (match.glob?.some(pattern => globMatch(pattern, modelLower))) return true;
	return false;
}

/**
 * Conservative heuristic for a normalized, lowercase discovered model id with
 * no exact bundled record: whether it likely rides the OpenAI Responses API.
 */
export function isLikelyOpenAIResponsesId(model: string): boolean {
	const rule = behavior.openaiResponsesHeuristic;
	if (!rule) return false;
	if (rule.excludePrefixes.some(prefix => model.startsWith(prefix))) return false;
	if (rule.excludeSubstrings.some(sub => model.includes(sub))) return false;
	return rule.includePrefixes.some(prefix => model.startsWith(prefix));
}

/** Fixed Cursor `requestedModel` parameters declared for an exact wire model. */
export function cursorModelParameters(model: string): readonly { id: string; value: string }[] {
	return behavior.cursorParameters.filter(parameter => parameter.model === model);
}

/**
 * The catalog-declared quota scope or display tier for a provider model id.
 * Exact authored memberships win; provider-authored substring fallbacks
 * preserve quota semantics for newly discovered ids.
 */
export function quotaTierFor(provider: string, model: string): string | undefined {
	const rule = behavior.quotaTiers.find(candidate => candidate.provider === provider);
	if (!rule) return undefined;
	{
		const walked = first(rule.tiers, (tier): Returned<string | undefined> | undefined => {
			if (tier.models.includes(model)) return returning(tier.label);
		});
		if (walked) return walked.value;
	}
	{
		const walked1 = first(rule.fallbacks, (fallback): Returned<string | undefined> | undefined => {
			if (model.includes(fallback.substring)) return returning(fallback.label);
		});
		if (walked1) return walked1.value;
	}
	return rule.defaultTier;
}

/** Every quota scope a provider's `quota-tiers` rule declares (tiers, fallbacks, default), in authored order. */
export function quotaTierLabels(provider: string): readonly string[] {
	const rule = behavior.quotaTiers.find(candidate => candidate.provider === provider);
	if (!rule) return [];
	const labels = new Set<string>();
	each(rule.tiers, tier => {
		labels.add(tier.label);
	});
	each(rule.fallbacks, fallback => {
		labels.add(fallback.label);
	});
	if (rule.defaultTier !== undefined) labels.add(rule.defaultTier);
	return [...labels];
}

/** UTC offset for a provider's timezone-naive reset stamps, including its declared upstream endpoint. */
export function retryResetTimezoneOffsetFor(provider: string, baseUrl?: string): string | undefined {
	const direct = behavior.retryResetTimezones.find(rule => rule.provider === provider);
	if (direct) return direct.offset;
	if (baseUrl === undefined) return undefined;
	// Custom providers keep the configured spelling; the completions transport
	// strips trailing slashes before issuing the request, so match the same way.
	const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");
	return behavior.retryResetTimezones.find(
		rule => rule.baseUrl !== undefined && rule.baseUrl.replace(/\/+$/, "") === normalizedBaseUrl,
	)?.offset;
}

/** One resolved API route for a provider model id. */
export interface ApiRouteMatch {
	/** Transport API the id rides. */
	api: string;
	/** Wire id after prefix stripping, when the route declares `strip-prefix`. */
	requestModelId?: string;
	/** True when no explicit `route` matched and the table's `default` API was returned. */
	isDefault?: true;
}

/**
 * Resolves the declared API route for a provider model id. Routes match in
 * declaration order; a `strip-prefix` route with a prefix matcher strips the
 * matched prefix off the wire id. Falls back to the node's `default` API.
 */
export function apiRouteFor(provider: string, model: string): ApiRouteMatch | undefined {
	const table = behavior.apiRoutes.find(candidate => candidate.provider === provider);
	if (!table) return undefined;
	const lower = model.toLowerCase();
	{
		const walked2 = first(table.routes, (route): Returned<ApiRouteMatch | undefined> | undefined => {
			if (!matchesList(route.match, model, lower)) return;
			const out: ApiRouteMatch = { api: route.api };
			if (route.stripPrefix) {
				const prefix = route.match.prefix?.find(candidate => model.startsWith(candidate));
				if (prefix) out.requestModelId = model.slice(prefix.length);
			}
			return returning(out);
		});
		if (walked2) return walked2.value;
	}
	return table.default !== undefined ? { api: table.default, isDefault: true } : undefined;
}

/** Exact model ids named by a provider's api-routes rules (cache-migration drop lists). */
export function apiRouteExactModelIds(provider: string): string[] {
	const table = behavior.apiRoutes.find(candidate => candidate.provider === provider);
	if (!table) return [];
	const ids: string[] = [];
	each(table.routes, route => {
		each(route.match.exact ?? [], id => {
			if (!ids.includes(id)) ids.push(id);
		});
	});
	return ids;
}

/** Declared context-window / max-token pins for a provider model id. */
export function modelLimitsFor(provider: string, model: string): { context?: number; maxTokens?: number } | undefined {
	{
		const walked3 = first(
			behavior.modelLimits,
			(table): Returned<{ context?: number; maxTokens?: number } | undefined> | undefined => {
				if (table.provider !== provider) return;
				const limit = table.limits.find(entry => entry.model === model);
				if (limit) {
					const out: { context?: number; maxTokens?: number } = {};
					if (limit.context !== undefined) out.context = limit.context;
					if (limit.maxTokens !== undefined) out.maxTokens = limit.maxTokens;
					return returning(out);
				}
			},
		);
		if (walked3) return walked3.value;
	}
	return undefined;
}

/** Whether a provider roster entry is a declared non-chat/unsupported SKU. */
export function isExcludedModel(provider: string, model: string): boolean {
	const lower = model.toLowerCase();
	return behavior.excludeModels.some(rule => rule.provider === provider && matchesList(rule.match, lower, lower));
}

/** Whether an exact upstream discovery mode is excluded from a provider's coding-model roster. */
export function isExcludedDiscoveryMode(provider: string, mode: string): boolean {
	return behavior.excludeDiscoveryModes.some(rule => rule.provider === provider && rule.modes.includes(mode));
}

/**
 * Whether a provider is retired: its entire roster is excluded from the
 * generated bundle and must never be resurrected from the previous snapshot.
 */
export function isRetiredProvider(provider: string): boolean {
	return behavior.retiredProviders.includes(provider);
}

/**
 * Whether a provider's bundled rows may seed cross-provider bare-id enrichment
 * references. Gateway-namespaced providers (ClinePass) are isolated so their
 * limits, pricing, and reasoning controls never contaminate an unrelated proxy
 * model that happens to advertise the same bare id.
 */
export function isBareIdReferenceProvider(provider: string): boolean {
	return !behavior.referenceIsolatedProviders.includes(provider);
}

/** The declared subscription tier required to use a provider model id, if any. */
export function planRequirementFor(provider: string, model: string): string | undefined {
	const rule = behavior.planRequirements.find(candidate => candidate.provider === provider);
	if (!rule) return undefined;
	const lower = model.toLowerCase();
	{
		const walked4 = first(rule.tiers, (tier): Returned<string | undefined> | undefined => {
			if (matchesList(tier.match, model, lower)) return returning(tier.tier);
		});
		if (walked4) return walked4.value;
	}
	return undefined;
}

/** Cross-provider pricing-peer resolution for one provider model id. */
export function pricingPeerFor(
	provider: string,
	model: string,
): { peers: readonly string[]; peerId: string } | undefined {
	const rule = behavior.pricingPeers.find(candidate => candidate.provider === provider);
	if (!rule) return undefined;
	const alias = rule.aliases.find(candidate => candidate.model === model);
	return { peers: rule.peers, peerId: alias?.peerId ?? model };
}

/**
 * Built-in default model selector chains per agent role (`smol`, `slow`,
 * `image`, …), most preferred first, in declaration order.
 */
export function roleDefaultModels(): Readonly<Record<string, readonly string[]>> {
	return behavior.roleDefaults;
}
