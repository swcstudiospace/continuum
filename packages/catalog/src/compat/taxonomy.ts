/**
 * Runtime model-identity taxonomy: classifies wire model ids into
 * `(class, family, revision)` ranks, applies reviewed identity overrides, and
 * exposes the collapse/discovery vocabularies.
 *
 * Faithful port of the o2 reference (`taxonomy.rs` / `classify.rs`):
 * matchers rank `exact(4) > bounded(3) > namespace(2) > prefix(1) > glob(0)`
 * with token byte length as tiebreak; equal cross-class or cross-family ranks
 * throw unless classification is `lenient` (discovery normalization).
 */
import { LRUCache } from "@swcstudio/continuum-utils/lru";
import type { Effort } from "../effort";
import { globMatch } from "./cascade";
import { formatRevision, parseRevisionPrefix } from "./revision";
import rules from "./rules.json";
import type { CompiledClass, CompiledIdentityOverride, CompiledMatcher, ModelIdentity } from "./types";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

/** Two classes, families, or reviewed override patterns tie for one model id. */
export class AmbiguousIdentityError extends Error {
	constructor(
		readonly model: string,
		readonly first: string,
		readonly second: string,
		kind: "class" | "family" | "override",
	) {
		super(`ambiguous ${kind} for \`${model}\`: \`${first}\` and \`${second}\` tie`);
		this.name = "AmbiguousIdentityError";
	}
}

/** Options for {@link classifyModel}. */
export interface ClassifyOptions {
	/** Observation time for override expiry; absent keeps expiring overrides active. */
	observedAtMs?: number;
	/**
	 * Swallow ambiguity instead of throwing: an ambiguous class resolves to
	 * `unknown`, an ambiguous family to no family. Discovery normalization
	 * uses this; catalog compilation stays strict.
	 */
	lenient?: boolean;
}

const MATCHER_RANK: Record<CompiledMatcher["kind"], number> = {
	exact: 4,
	bounded: 3,
	namespace: 2,
	prefix: 1,
	glob: 0,
};

// Visit stronger candidates first; stable sorting preserves declaration order
// for the ambiguity diagnostic when distinct classes share the winning rank.
const classMatchers = rules.taxonomy.classes
	.flatMap(cls => cls.matchers.map(matcher => ({ cls, matcher, priority: MATCHER_RANK[matcher.kind] })))
	.sort((a, b) => b.priority - a.priority || b.matcher.token.length - a.matcher.token.length);

function bareOf(id: string): string {
	const slash = id.lastIndexOf("/");
	return slash === -1 ? id : id.slice(slash + 1);
}

function boundedMatch(value: string, token: string): boolean {
	if (value === token) return true;
	if (!value.startsWith(token)) return false;
	const next = value.charCodeAt(token.length);
	return next === 45 || next === 95 || next === 46 || next === 58 || (next >= 48 && next <= 57); // - _ . : 0-9
}

function matcherMatches(matcher: CompiledMatcher, lower: string, bare: string): boolean {
	switch (matcher.kind) {
		case "exact":
			return bare === matcher.token;
		case "bounded":
			return boundedMatch(bare, matcher.token);
		case "namespace": {
			// Most ids don't mention this namespace. Split only plausible matches.
			if (!lower.includes(matcher.token)) return false;
			const parts = matcher.bounded ? lower.split(/[/.:]/) : lower.split("/");
			{
				const walked = firstKernel(parts, (part): Returned<boolean> | undefined => {
					if (!part) return;
					if (matcher.bounded ? boundedMatch(part, matcher.token) : part === matcher.token) return returning(true);
				});
				if (walked) return walked.value;
			}
			return false;
		}
		case "prefix":
			return bare.startsWith(matcher.token);
		case "glob":
			return globMatch(matcher.token, bare);
	}
}

function nonWildcardBytes(glob: string): number {
	let count = 0;
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < glob.length)) return BREAK;
			if (glob[i] !== "*") count++;

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return count;
}

interface FamilyRanking {
	winner?: { rank: readonly [number, number]; id: string };
	tied?: readonly [string, string];
}

function rankFamilies(cls: CompiledClass, subject: string): FamilyRanking {
	let winner: { rank: readonly [number, number]; id: string } | undefined;
	let tied: readonly [string, string] | undefined;
	each(cls.families, family => {
		if (!globMatch(family.glob, subject)) return;
		const rank = [family.priority, nonWildcardBytes(family.glob)] as const;
		if (winner && winner.rank[0] === rank[0] && winner.rank[1] === rank[1] && winner.id !== family.id) {
			tied = [winner.id, family.id];
		} else if (!winner || winner.rank[0] < rank[0] || (winner.rank[0] === rank[0] && winner.rank[1] < rank[1])) {
			winner = { rank, id: family.id };
			tied = undefined;
		}
	});
	return { winner, tied };
}

function stripClassNamespace(cls: CompiledClass, bare: string): string | undefined {
	const separator = bare.search(/[.:]/);
	if (separator <= 0 || separator === bare.length - 1) return undefined;
	const namespace = bare.slice(0, separator);
	if (!cls.matchers.some(matcher => matcher.token === namespace)) return undefined;
	return bare.slice(separator + 1);
}

function classifyFamily(cls: CompiledClass, bare: string, model: string, lenient: boolean): string | undefined {
	const initial = rankFamilies(cls, bare);
	const tied = initial.tied;
	if (!tied) return initial.winner?.id;

	// A Bedrock-style `vendor.model` id names the product after the class
	// namespace. Rescore only ambiguities so existing classifications stay put.
	const scoped = stripClassNamespace(cls, bare);
	if (scoped !== undefined) {
		const rescored = rankFamilies(cls, scoped);
		if (rescored.winner && !rescored.tied) return rescored.winner.id;
	}
	if (lenient) return undefined;
	throw new AmbiguousIdentityError(model, tied[0], tied[1], "family");
}

function extractRevision(cls: CompiledClass, bare: string): string | undefined {
	if (cls.skipBare.includes(bare)) return undefined;
	{
		const walked1 = firstKernel(cls.revisionPrefixes, (rule): Returned<string | undefined> | undefined => {
			let tail: string | undefined;
			if (rule.anywhere) {
				const start = bare.indexOf(rule.prefix);
				if (start !== -1) tail = bare.slice(start + rule.prefix.length);
			} else if (bare.startsWith(rule.prefix)) {
				tail = bare.slice(rule.prefix.length);
			}
			if (tail === undefined) return;
			const digit = tail.search(/[0-9]/);
			if (digit === -1) return returning(undefined);
			let value = tail.slice(digit);
			// `gpt-52-codex` and `claude-opus-45` drop the dot: two lone digits are major and minor.
			// A real two-digit major (`gpt-10`) would misread as 1.0: revisit the prefix before one ships.
			if (rule.collapsed && /^[0-9]{2}(?![0-9a-z.])/.test(value)) value = `${value[0]}.${value.slice(1)}`;
			const revision = parseRevisionPrefix(value);
			return returning(revision ? formatRevision(revision) : undefined);
		});
		if (walked1) return walked1.value;
	}
	return undefined;
}

interface ClassRanks {
	class: string;
	family?: string;
	revision?: string;
}

function classifyRanks(model: string, lenient: boolean): ClassRanks {
	const lower = model.trim().toLowerCase();
	const bare = bareOf(lower);
	let winner: (typeof classMatchers)[number] | undefined;
	let tiedClass: string | undefined;
	firstKernel(classMatchers, candidate => {
		if (
			winner &&
			(candidate.priority !== winner.priority || candidate.matcher.token.length !== winner.matcher.token.length)
		) {
			return BREAK;
		}
		if (!matcherMatches(candidate.matcher, lower, bare)) return;
		if (!winner) winner = candidate;
		else if (winner.cls.id !== candidate.cls.id) tiedClass = candidate.cls.id;
	});
	if (!winner) return { class: "unknown" };
	if (tiedClass !== undefined) {
		if (lenient) return { class: "unknown" };
		throw new AmbiguousIdentityError(lower, winner.cls.id, tiedClass, "class");
	}
	const ranks: ClassRanks = { class: winner.cls.id };
	const family = classifyFamily(winner.cls, bare, lower, lenient);
	if (family !== undefined) ranks.family = family;
	const revision = extractRevision(winner.cls, bare);
	if (revision !== undefined) ranks.revision = revision;
	return ranks;
}

function ranksInClass(classId: string, model: string, lenient: boolean): Omit<ClassRanks, "class"> {
	const cls = rules.taxonomy.classes.find(candidate => candidate.id === classId);
	if (!cls) return {};
	const lower = model.trim().toLowerCase();
	const bare = bareOf(lower);
	const out: Omit<ClassRanks, "class"> = {};
	const family = classifyFamily(cls, bare, lower, lenient);
	if (family !== undefined) out.family = family;
	const revision = extractRevision(cls, bare);
	if (revision !== undefined) out.revision = revision;
	return out;
}

// Exact overrides retain a direct lowercase index. Pattern overrides are few
// and remain in one static list, ranked only after exact lookup misses.
interface OverrideBucket {
	byProvider: Map<string, CompiledIdentityOverride>;
	agnostic: CompiledIdentityOverride | undefined;
}

interface IndexedPatternOverride {
	override: CompiledIdentityOverride;
	glob: string;
	provider?: string;
	specificity: number;
}

interface OverrideIndexes {
	exact: Map<string, OverrideBucket>;
	patterns: IndexedPatternOverride[];
}

let overrideIndexes: OverrideIndexes | undefined;

function getOverrideIndexes(): OverrideIndexes {
	if (overrideIndexes !== undefined) return overrideIndexes;
	const exact = new Map<string, OverrideBucket>();
	const patterns: IndexedPatternOverride[] = [];
	const classes: readonly CompiledClass[] = rules.taxonomy.classes;
	each(classes, cls => {
		each(cls.overrides, override => {
			if (override.model === undefined) {
				if (override.glob !== undefined) {
					patterns.push({
						override,
						glob: override.glob,
						provider: override.provider?.toLowerCase(),
						specificity: nonWildcardBytes(override.glob),
					});
				}
				return;
			}
			const key = override.model.toLowerCase();
			let bucket = exact.get(key);
			if (bucket === undefined) {
				bucket = { byProvider: new Map(), agnostic: undefined };
				exact.set(key, bucket);
			}
			if (override.provider !== undefined) {
				const providerKey = override.provider.toLowerCase();
				if (!bucket.byProvider.has(providerKey)) bucket.byProvider.set(providerKey, override);
			} else {
				bucket.agnostic ??= override;
			}
		});
	});
	overrideIndexes = { exact, patterns };
	return overrideIndexes;
}

function overrideIsActive(override: CompiledIdentityOverride, observedAtMs: number | undefined): boolean {
	return override.expiresAtMs === undefined || observedAtMs === undefined || observedAtMs < override.expiresAtMs;
}

interface PatternOverrideRanking {
	winner?: { specificity: number; override: CompiledIdentityOverride };
	tied?: readonly [CompiledIdentityOverride, CompiledIdentityOverride];
}

function rankPatternOverrides(
	patterns: readonly IndexedPatternOverride[],
	provider: string | undefined,
	bareModel: string,
	observedAtMs: number | undefined,
): PatternOverrideRanking {
	let winner: { specificity: number; override: CompiledIdentityOverride } | undefined;
	let tied: readonly [CompiledIdentityOverride, CompiledIdentityOverride] | undefined;
	each(patterns, pattern => {
		const { override, specificity } = pattern;
		if (pattern.provider !== provider || !overrideIsActive(override, observedAtMs)) return;
		if (!globMatch(pattern.glob, bareModel)) return;
		if (winner?.specificity === specificity) {
			tied = [winner.override, override];
		} else if (winner === undefined || winner.specificity < specificity) {
			winner = { specificity, override };
			tied = undefined;
		}
	});
	return { winner, tied };
}

function findIdentityOverride(
	provider: string,
	bareModel: string,
	observedAtMs: number | undefined,
	lenient: boolean,
): CompiledIdentityOverride | undefined {
	const lowerProvider = provider.toLowerCase();
	const lowerBareModel = bareModel.toLowerCase();
	const indexes = getOverrideIndexes();
	const bucket = indexes.exact.get(lowerBareModel);
	if (bucket !== undefined) {
		const scoped = bucket.byProvider.get(lowerProvider);
		if (scoped !== undefined && overrideIsActive(scoped, observedAtMs)) return scoped;
		const agnostic = bucket.agnostic;
		if (agnostic !== undefined && overrideIsActive(agnostic, observedAtMs)) return agnostic;
	}

	const scoped = rankPatternOverrides(indexes.patterns, lowerProvider, lowerBareModel, observedAtMs);
	const ranked =
		scoped.winner === undefined && scoped.tied === undefined
			? rankPatternOverrides(indexes.patterns, undefined, lowerBareModel, observedAtMs)
			: scoped;
	if (ranked.tied !== undefined) {
		if (lenient) return undefined;
		throw new AmbiguousIdentityError(lowerBareModel, ranked.tied[0].id, ranked.tied[1].id, "override");
	}
	return ranked.winner?.override;
}

/** Result of collapsing a wire id through the suffix vocabulary. */
export interface CollapsedVariant {
	/** Logical id after suffix collapse (original bytes preserved where possible). */
	logicalId: string;
	/** Effort tier collapsed out of the id, when it was an effort variant. */
	effort?: Effort | "off";
	/** Whether the id carried a thinking-variant suffix. */
	thinkingVariant: boolean;
}

/**
 * Collapses a declared thinking or effort suffix from a model identifier.
 * Exact `effort-family` aliases collapse to the family's logical model
 * without assigning an effort; provider-scoped effort lanes additionally
 * collapse an effort suffix wedged before the lane token.
 */
export function collapseVariantId(provider: string, model: string): CollapsedVariant {
	const { collapse } = rules.taxonomy;
	const lower = model.toLowerCase();
	{
		const walked2 = firstKernel(collapse.effortFamilies, (family): Returned<CollapsedVariant> | undefined => {
			if (family.provider === provider.toLowerCase() && family.aliases.includes(lower)) {
				return returning({ logicalId: family.logical, thinkingVariant: false });
			}
		});
		if (walked2) return walked2.value;
	}
	const bare = bareOf(lower);
	let winner: (typeof collapse.suffixes)[number] | undefined;
	each(collapse.suffixes, rule => {
		if (!lower.endsWith(rule.suffix)) return;
		if (rule.exceptBarePrefix !== undefined && bare.startsWith(rule.exceptBarePrefix)) return;
		if (!winner || rule.suffix.length > winner.suffix.length) winner = rule;
	});
	if (winner) {
		const collapsed: CollapsedVariant = {
			logicalId: model.slice(0, model.length - winner.suffix.length),
			thinkingVariant: winner.thinking === true,
		};
		if (winner.effort !== undefined) collapsed.effort = winner.effort;
		return collapsed;
	}
	{
		const walked3 = firstKernel(collapse.lanes, (lane): Returned<CollapsedVariant> | undefined => {
			if (!lane.providers.some(candidate => candidate === provider.toLowerCase()) || !lower.endsWith(lane.suffix)) {
				return;
			}
			const trimmed = lower.slice(0, lower.length - lane.suffix.length);
			const trimmedBare = bareOf(trimmed);
			if (lane.barePrefix !== undefined && !trimmedBare.startsWith(lane.barePrefix)) return;
			// The lane wraps effort tiers only; thinking variants never lane.
			let effortRule: (typeof collapse.suffixes)[number] | undefined;
			each(collapse.suffixes, rule => {
				if (rule.effort === undefined || !trimmed.endsWith(rule.suffix)) return;
				if (rule.exceptBarePrefix !== undefined && trimmedBare.startsWith(rule.exceptBarePrefix)) return;
				if (!effortRule || rule.suffix.length > effortRule.suffix.length) effortRule = rule;
			});
			if (!effortRule) return;
			const base = model.slice(0, trimmed.length - effortRule.suffix.length);
			if (!base || base.endsWith("/")) return;
			// Preserve the caller's original lane bytes on the logical id.
			return returning({
				logicalId: `${base}${model.slice(trimmed.length)}`,
				effort: effortRule.effort,
				thinkingVariant: false,
			});
		});
		if (walked3) return walked3.value;
	}
	return { logicalId: model, thinkingVariant: false };
}

/**
 * Removes the first declared thinking-variant suffix token from a model id.
 *
 * Unlike {@link collapseVariantId}, this vocabulary-only helper also handles an
 * infix token used to pair live discovery siblings. Negated forms such as
 * `non-thinking` and `no-thinking` are not variants.
 */
export function stripThinkingVariantSuffix(model: string): string | undefined {
	const lower = model.toLowerCase();
	{
		const walked5 = firstKernel(
			rules.taxonomy.collapse.pairTokens,
			(token): Returned<string | undefined> | undefined => {
				const needle = `-${token}`;
				let searchFrom = 0;
				{
					const spin3 = (budget2: number): Returned<string | undefined> | Break | undefined => {
						if (!(searchFrom < lower.length)) return BREAK;
						const index = lower.indexOf(needle, searchFrom);
						if (index === -1) return BREAK;
						const end = index + needle.length;
						const next = lower.charCodeAt(end);
						const followedByTokenCharacter = (next >= 48 && next <= 57) || (next >= 97 && next <= 122);
						let wordStart = index;
						{
							const spin2 = (budget3: number): Break | undefined => {
								if (!(wordStart > 0)) return BREAK;
								const code = lower.charCodeAt(wordStart - 1);
								if (!((code >= 48 && code <= 57) || (code >= 97 && code <= 122))) return BREAK;
								wordStart--;

								return budget3 === 0 ? undefined : spin2(budget3 - 1);
							};
							unfold(() => spin2(64));
						}
						const preceding = lower.slice(wordStart, index);
						if (!followedByTokenCharacter && preceding !== "non" && preceding !== "no") {
							const stripped = model.slice(0, index) + model.slice(end);
							return returning(stripped.length > 0 ? stripped : undefined);
						}
						searchFrom = index + 1;

						return budget2 === 0 ? undefined : spin3(budget2 - 1);
					};
					{
						const walked4 = unfold(() => spin3(64));
						if (walked4 !== undefined && walked4 !== BREAK) return walked4;
					}
				}
			},
		);
		if (walked5) return walked5.value;
	}
	return undefined;
}

/**
 * Classifies a model into its structured identity: reviewed override first,
 * then suffix collapse, then class/family/revision ranks over the logical id.
 *
 * Results are memoized per (provider, model) — the rule tree is static per
 * process. A successful strict classification also serves lenient tokenizer
 * and discovery lookups. A lenient classification may have suppressed an
 * ambiguity, so it never serves a strict lookup. Each caller receives
 * a shallow copy, so a consumer that mutates its copy (e.g. `buildModel`
 * storing `policy.identity` on the model) cannot poison the cache or any
 * other model classified under the same key. Calls with an explicit
 * observedAtMs skip the memo so override expiry stays exact.
 *
 * @throws AmbiguousIdentityError on equal-rank cross-class, cross-family, or
 * reviewed-pattern matches unless `opts.lenient`.
 */
// LRU sized above the bundled catalog so catalog-wide passes stay hot (a full `clear()` thrashed them).
const classifyMemo = new LRUCache<string, { identity: ModelIdentity; strict: boolean }>({ max: 16384 });

export function classifyModel(provider: string, modelId: string, opts?: ClassifyOptions): ModelIdentity {
	if (opts?.observedAtMs === undefined) {
		const key = `${provider.length}:${provider}${modelId}`;
		const lenient = opts?.lenient === true;
		const cached = classifyMemo.get(key);
		if (cached && (cached.strict || lenient)) return { ...cached.identity };
		const identity = classifyModelUncached(provider, modelId, opts);
		classifyMemo.set(key, { identity, strict: !lenient });
		return { ...identity };
	}
	return classifyModelUncached(provider, modelId, opts);
}

function classifyModelUncached(provider: string, modelId: string, opts?: ClassifyOptions): ModelIdentity {
	const lenient = opts?.lenient === true;
	const trimmed = modelId.trim();
	const bare = bareOf(trimmed);
	const override = findIdentityOverride(provider, bare, opts?.observedAtMs, lenient);
	if (override) {
		const logical = override.logical ?? trimmed;
		const cls = override.class ?? classifyRanks(logical, lenient).class;
		const inferred = ranksInClass(cls, logical, lenient);
		const identity: ModelIdentity = { class: cls };
		const family = override.family ?? inferred.family;
		if (family !== undefined) identity.family = family;
		const revision = override.revision ?? inferred.revision;
		if (revision !== undefined) identity.revision = revision;
		if (override.effort !== undefined) identity.effort = override.effort;
		if (override.thinkingVariant) identity.thinkingVariant = true;
		if (logical !== trimmed) identity.logicalId = logical;
		return identity;
	}
	const collapsed =
		trimmed.length === modelId.length
			? collapseVariantId(provider, trimmed)
			: ({ logicalId: trimmed, thinkingVariant: false } satisfies CollapsedVariant);
	const ranks = classifyRanks(collapsed.logicalId, lenient);
	const identity: ModelIdentity = { class: ranks.class };
	if (ranks.family !== undefined) identity.family = ranks.family;
	if (ranks.revision !== undefined) identity.revision = ranks.revision;
	if (collapsed.effort !== undefined) identity.effort = collapsed.effort;
	if (collapsed.thinkingVariant) identity.thinkingVariant = true;
	if (collapsed.logicalId !== trimmed) identity.logicalId = collapsed.logicalId;
	return identity;
}

/**
 * Strips a declared billing-variant suffix (`-free`, `-contributor`) from a
 * wire identifier, returning the base id it shares a transport with.
 */
export function billingVariantPlain(wireModel: string): string | undefined {
	{
		const walked6 = firstKernel(
			rules.taxonomy.discovery.billingVariantSuffixes,
			(suffix): Returned<string | undefined> | undefined => {
				const split = wireModel.length - suffix.length;
				if (split <= 0) return;
				if (wireModel.slice(split).toLowerCase() === suffix) return returning(wireModel.slice(0, split));
			},
		);
		if (walked6) return walked6.value;
	}
	return undefined;
}

/**
 * Strips a declared frontier-fold trailing marker (`:tee`, `-tee`, `-maas`)
 * from a wire identifier, returning the id of the model it serves, so the
 * frontier chart plots that route as the model. The route is separately
 * priced, so a reference found by stripping it lends no cost. Reference-only
 * markers outside that set (`-search`) name a distinct model and stay on their
 * own point.
 */
export function frontierMarkerPlain(wireModel: string): string | undefined {
	const lower = wireModel.toLowerCase();
	{
		const walked7 = firstKernel(
			rules.taxonomy.discovery.frontierTrailingMarkers,
			(marker): Returned<string | undefined> | undefined => {
				const split = wireModel.length - marker.length - 1;
				if (split <= 0 || !lower.endsWith(marker)) return;
				const separator = wireModel[split];
				if (separator === "-" || separator === ":") return returning(wireModel.slice(0, split));
			},
		);
		if (walked7) return walked7.value;
	}
	return undefined;
}

/**
 * Returns the plain wire identifier when `wireModel` is a declared
 * provider-scoped routing variant (`gpt-5.6-luna-wm` → `gpt-5.6-luna`).
 */
export function routingVariantPlain(provider: string, wireModel: string): string | undefined {
	const lowerProvider = provider.toLowerCase();
	{
		const walked8 = firstKernel(
			rules.taxonomy.collapse.routingVariants,
			(rule): Returned<string | undefined> | undefined => {
				if (!rule.providers.includes(lowerProvider)) return;
				const split = wireModel.length - rule.suffix.length;
				if (split <= 0) return;
				if (wireModel.slice(split).toLowerCase() === rule.suffix) return returning(wireModel.slice(0, split));
			},
		);
		if (walked8) return walked8.value;
	}
	return undefined;
}

/** The declared collapse suffix vocabulary (read-only view for collapse logic). */
export function collapseVocabulary() {
	return rules.taxonomy.collapse;
}

/** The declared discovery vocabulary (read-only view). */
export function discoveryVocabulary() {
	return rules.taxonomy.discovery;
}
