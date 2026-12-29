import type { Database } from "bun:sqlite";
import { logger, withLoopPhase } from "@swcstudio/continuum-utils";
import { type Env, polyphonicRecallEnabled } from "../config";
import { closeQuietly, type DatabasePath, openDatabase } from "../db";
import { backfillConsolidatedFacts, ensureVeracityConsolidator } from "./beam/consolidate";
import type { BeamMemoryState, JsonValue, Metadata, RecallResult, RecallTierLabel } from "./beam/types";
import { EpisodicGraph, extractProperNouns } from "./episodic-graph";
import { currentEmbeddingModel, effectiveDenseMinCosine } from "./embeddings";
import { STOP_WORDS } from "./synonyms";
import { VeracityConsolidator } from "./veracity-consolidation";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

export type PolyphonicVoice = "hybrid" | "vector" | "graph" | "fact" | "temporal";

export interface VoiceRecallResult {
	readonly memoryId: string;
	readonly score: number;
	readonly voice: PolyphonicVoice;
	readonly metadata: Metadata;
}

export interface PolyphonicResult {
	readonly memoryId: string;
	combinedScore: number;
	readonly voiceScores: Partial<Record<PolyphonicVoice, number>>;
	readonly metadata: Metadata;
}

/** A hydrated recall row with its fused score and per-voice RRF contributions. */
export interface PolyphonicMemoryResult extends RecallResult {
	score: number;
	combined_score: number;
	voice_scores: Partial<Record<PolyphonicVoice, number>>;
	metadata: Metadata;
	tier: RecallTierLabel;
}

/** Per-call options that shape which memories the voices may surface. */
export interface PolyphonicCallOptions {
	/**
	 * Extra visibility channel, mirroring linear recall: rows are visible when they
	 * belong to the engine session, are `global`, or carry this `channel_id`.
	 */
	readonly channelId?: string | null;
	/** Anchor for the temporal voice ("recent" is measured back from this instant). */
	readonly queryTime?: string | Date | null;
	/** Keep non-memory rows (extracted facts) contributed by the `hybrid` voice. */
	readonly includeFacts?: boolean;
	/**
	 * Ranked results of the standard (linear) recall for the same query. They form
	 * the `hybrid` voice and are reused verbatim when a fused hit is one of them.
	 */
	readonly baseline?: readonly RecallResult[];
}

export interface PolyphonicRecallOptions extends PolyphonicCallOptions {
	readonly queryEmbedding?: readonly number[] | Float32Array | null;
	/**
	 * Approximate token budget for the returned rows (default 4000); rows past it are
	 * dropped even below `topK`. `Infinity` disables the budget.
	 */
	readonly contextBudget?: number;
}

interface PolyphonicEngineOptions {
	readonly dbPath?: DatabasePath;
	readonly db?: Database;
	readonly graph?: EpisodicGraph;
	readonly consolidator?: VeracityConsolidator;
	readonly sessionId?: string | null;
	readonly channelId?: string | null;
}

/** SQL visibility predicate shared by every voice and by hydration. */
interface Visibility {
	readonly clause: string;
	readonly params: readonly string[];
}

interface MemoryHydrationRow {
	readonly id: string;
	readonly content: string;
	readonly source: string | null;
	readonly timestamp: string | null;
	readonly session_id: string;
	readonly importance: number;
	readonly metadata_json: string | null;
	readonly veracity: string;
	readonly memory_type: string | null;
	readonly recall_count: number | null;
	readonly last_recalled: string | null;
	readonly valid_until: string | null;
	readonly superseded_by: string | null;
	readonly scope: string | null;
	readonly author_id: string | null;
	readonly author_type: string | null;
	readonly channel_id: string | null;
	readonly trust_tier: string | null;
	readonly created_at: string;
	readonly rowid?: number;
	readonly summary_of?: string;
	readonly tier?: number;
	readonly tier_name: "working" | "episodic";
}

interface EmbeddingRow {
	readonly memory_id: string;
	readonly embedding_json: string;
	readonly embedding_tier: "working" | "episodic";
}

interface TemporalRow {
	readonly id: string;
	readonly timestamp: string | null;
	readonly importance: number;
}

/** Reciprocal rank fusion constant: a voice's rank-`r` hit contributes `1 / (RRF_K + r)`. */
export const POLYPHONIC_RRF_K = 60;
export const POLYPHONIC_VOICES: readonly PolyphonicVoice[] = ["hybrid", "vector", "graph", "fact", "temporal"];
/** Highest possible fused score: rank 1 in every voice. */
export const POLYPHONIC_MAX_COMBINED_SCORE = POLYPHONIC_VOICES.length / (POLYPHONIC_RRF_K + 1);
const TEMPORAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const NEAR_DUPLICATE_JACCARD = 0.8;
/**
 * Graph voice bounds. Proactive linking makes banks dense (every memory sharing an
 * entity links to every other), so an unbounded walk grows with the cube of the bank.
 * The voice reports at most `MAX_DIRECT` entity matches, expands the `MAX_SEEDS`
 * strongest of them and at most `MAX_FRONTIER` nodes per later hop, reads at most
 * `MAX_EDGE_ROWS` edges per hop, and reports at most `MAX_RESULTS` memories in total.
 */
export const GRAPH_VOICE_MAX_DEPTH = 2;
export const GRAPH_VOICE_MAX_DIRECT = 32;
export const GRAPH_VOICE_MAX_SEEDS = 16;
export const GRAPH_VOICE_MAX_FRONTIER = 32;
export const GRAPH_VOICE_MAX_EDGE_ROWS = 512;
export const GRAPH_VOICE_MAX_RESULTS = 64;
const GRAPH_VOICE_MIN_EDGE_WEIGHT = 0.3;

/**
 * Polyphonic recall gate: `MNEMOPI_POLYPHONIC_RECALL` wins when set, then the
 * per-instance `configured` flag, then the process-wide default.
 */
export function polyphonicRecallIsEnabled(env: Env = process.env, configured?: boolean): boolean {
	return polyphonicRecallEnabled(env, configured);
}
function envDisabled(name: string, env: Env = process.env): boolean {
	const value = env[name];
	if (value === undefined) return false;
	return ["0", "false", "no", "off"].includes(value.trim().toLowerCase());
}

function metadataValue(value: unknown): JsonValue {
	if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
		return value;
	}
	if (Array.isArray(value)) return value.map(metadataValue);
	if (typeof value === "object") {
		const out: Record<string, JsonValue> = {};
		const record = value as Record<string, unknown>;
		each(forInKeys(record), key => {
			out[key] = metadataValue(record[key]);
		});
		return out;
	}
	return String(value);
}

function parseMetadata(raw: string | null): Metadata {
	if (raw === null || raw.length === 0) return {};
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
			return metadataValue(parsed) as Metadata;
		}
	} catch {
		// Malformed metadata must not make recall fail.
	}
	return {};
}

function normalizeVector(vector: readonly number[] | Float32Array): Float32Array | null {
	if (vector.length === 0) return null;
	let normSq = 0;
	{
		let cursor = 0;
		const spin = (i: number, budget2: number): Returned<Float32Array | null> | Break | undefined => {
			if (!(i < vector.length)) return BREAK;
			const value = vector[i];
			if (value === undefined || !Number.isFinite(value)) return returning(null);
			normSq += value * value;

			if (budget2 === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget2 - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	if (normSq === 0) return null;
	const norm = Math.sqrt(normSq);
	const out = new Float32Array(vector.length);
	{
		let i = 0;
		const spin2 = (budget3: number): Break | undefined => {
			if (!(i < vector.length)) return BREAK;
			out[i] = (vector[i] as number) / norm;
			i++;
			return budget3 === 0 ? undefined : spin2(budget3 - 1);
		};
		unfold(() => spin2(64));
	}
	return out;
}

function cosineAgainstUnit(unit: Float32Array, raw: unknown): number | null {
	if (!Array.isArray(raw) || raw.length !== unit.length) return null;
	let normSq = 0;
	let dot = 0;
	{
		let cursor2 = 0;
		const spin3 = (i: number, budget4: number): Returned<number | null> | Break | undefined => {
			if (!(i < raw.length)) return BREAK;
			const value = raw[i];
			if (typeof value !== "number" || !Number.isFinite(value)) return returning(null);
			normSq += value * value;
			const unitValue = unit[i];
			if (unitValue === undefined) return returning(null);
			dot += unitValue * value;

			if (budget4 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin3(i + 1, budget4 - 1);
		};
		{
			const walked1 = unfold(() => spin3(cursor2, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	if (normSq === 0) return null;
	return dot / Math.sqrt(normSq);
}

function queryTokens(query: string): string[] {
	const tokens: string[] = [];
	each(query.toLowerCase().matchAll(/[\p{L}\p{N}_-]+/gu), match => {
		tokens.push(match[0]);
	});
	return tokens;
}

/**
 * Subject candidates for the fact voice: every 3+ char query word plus adjacent word pairs.
 * Stopwords never anchor a subject on their own — the regex extractor stores sentence-initial
 * words like `That` as subjects, so a bare `that` in the query would pull in unrelated memories.
 */
function factSubjectCandidates(query: string): string[] {
	const tokens = queryTokens(query);
	const seen = new Set<string>();
	{
		let cursor3 = 0;
		const spin4 = (i: number, budget5: number): Break | undefined => {
			if (!(i < tokens.length)) return BREAK;
			const word = tokens[i] as string;
			const isContent = !STOP_WORDS.has(word);
			if (isContent && word.length >= 3) seen.add(word);
			const next = tokens[i + 1];
			if (next !== undefined && (isContent || !STOP_WORDS.has(next))) seen.add(`${word} ${next}`);

			if (budget5 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin4(i + 1, budget5 - 1);
		};
		unfold(() => spin4(cursor3, 64));
	}
	return [...seen];
}

function contentTokens(text: string): Set<string> {
	const out = new Set<string>();
	each(queryTokens(text), token => {
		if (token.length >= 2) out.add(token);
	});
	return out;
}

function tokenJaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
	if (left.size === 0 || right.size === 0) return 0;
	let intersection = 0;
	each(left, token => {
		if (right.has(token)) intersection++;
	});
	return intersection / (left.size + right.size - intersection);
}

/** Milliseconds for the temporal voice anchor; `null` means "now, open-ended". */
function anchorTime(queryTime: string | Date | null | undefined): number | null {
	if (queryTime === null || queryTime === undefined) return null;
	const parsed = queryTime instanceof Date ? queryTime.getTime() : Date.parse(queryTime);
	return Number.isFinite(parsed) ? parsed : null;
}

function looksTemporal(query: string): boolean {
	const lower = query.toLowerCase();
	return ["yesterday", "today", "recent", "last", "latest", "this week", "this month", "ago", "before"].some(keyword =>
		lower.includes(keyword),
	);
}

export class PolyphonicRecallEngine {
	readonly dbPath: DatabasePath;
	readonly db: Database;
	readonly ownsConnection: boolean;
	readonly graph: EpisodicGraph;
	readonly consolidator: VeracityConsolidator;
	readonly sessionId: string;
	readonly channelId: string | null;
	readonly voiceWeights: Readonly<Record<PolyphonicVoice, number>> = Object.freeze({
		hybrid: 0.35,
		vector: 0.35,
		graph: 0.25,
		fact: 0.25,
		temporal: 0.15,
	});

	constructor(options: PolyphonicEngineOptions = {}) {
		this.dbPath = options.dbPath ?? ":memory:";
		this.db = options.db ?? openDatabase(this.dbPath);
		this.ownsConnection = options.db === undefined;
		this.graph = options.graph ?? new EpisodicGraph({ db: this.db, dbPath: this.dbPath });
		this.consolidator = options.consolidator ?? new VeracityConsolidator(this.dbPath, this.db);
		this.sessionId = options.sessionId ?? "default";
		this.channelId = options.channelId ?? null;
	}

	recall(
		query: string,
		queryEmbedding: readonly number[] | Float32Array | null = null,
		topK = 10,
		contextBudget = 4000,
		options: PolyphonicCallOptions = {},
	): PolyphonicMemoryResult[] {
		const baseline = options.baseline ?? [];
		const combined = this.combineVoices(
			this.hybridVoice(baseline, options),
			this.vectorVoice(queryEmbedding, options),
			this.graphVoice(query),
			this.factVoice(query),
			this.temporalVoice(query, options),
		);
		const baselineById = new Map<string, RecallResult>();
		each(baseline, result => {
			if (!baselineById.has(result.id)) baselineById.set(result.id, result);
		});
		const reranked = this.diversityRerank(combined, topK, candidate =>
			this.#hydrate(candidate, baselineById, options),
		);
		return this.assembleContext(reranked, contextBudget);
	}

	/** The standard recall ranking for the same query, fused as one more voice. */
	hybridVoice(baseline: readonly RecallResult[], options: PolyphonicCallOptions = {}): VoiceRecallResult[] {
		if (envDisabled("MNEMOPI_VOICE_HYBRID")) return [];
		const results: VoiceRecallResult[] = [];
		const seen = new Set<string>();
		each(baseline, result => {
			if (options.includeFacts !== true && result.tier_label === "fact") return;
			if (result.id.length === 0 || seen.has(result.id)) return;
			seen.add(result.id);
			// RRF only reads ranks; a rank-derived score keeps the baseline's own order.
			results.push({
				memoryId: result.id,
				score: 1 / (results.length + 1),
				voice: "hybrid",
				metadata: { hybrid_rank: results.length + 1, hybrid_score: result.score ?? 0 },
			});
		});
		return results;
	}

	vectorVoice(
		queryEmbedding: readonly number[] | Float32Array | null,
		options: PolyphonicCallOptions = {},
	): VoiceRecallResult[] {
		if (envDisabled("MNEMOPI_VOICE_VECTOR") || queryEmbedding === null) return [];
		const queryUnit = normalizeVector(queryEmbedding);
		if (queryUnit === null) return [];
		const now = new Date().toISOString();
		const model = currentEmbeddingModel();
		const minCosine = effectiveDenseMinCosine(model);
		const working = this.#visibility("wm", options.channelId);
		const episodic = this.#visibility("em", options.channelId);
		let rows: EmbeddingRow[] = [];
		try {
			rows = this.db
				.query(`
					SELECT me.memory_id, me.embedding_json, 'working' AS embedding_tier
					FROM memory_embeddings me
					JOIN working_memory wm ON wm.id = me.memory_id
					WHERE me.model IS ?
						AND wm.superseded_by IS NULL
						AND (wm.valid_until IS NULL OR wm.valid_until > ?)
						AND ${working.clause}
					UNION ALL
					SELECT me.memory_id, me.embedding_json, 'episodic' AS embedding_tier
					FROM memory_embeddings me
					JOIN episodic_memory em ON em.id = me.memory_id
					WHERE me.model IS ?
						AND em.superseded_by IS NULL
						AND (em.valid_until IS NULL OR em.valid_until > ?)
						AND ${episodic.clause}
					LIMIT 50000
				`)
				.all(model, now, ...working.params, model, now, ...episodic.params) as EmbeddingRow[];
		} catch {
			return [];
		}

		const byId = new Map<string, VoiceRecallResult>();
		each(rows, row => {
			let parsed: unknown;
			try {
				parsed = JSON.parse(row.embedding_json) as unknown;
			} catch {
				return;
			}
			const cosine = cosineAgainstUnit(queryUnit, parsed);
			if (cosine === null || cosine < minCosine) return;
			const similarity = (cosine + 1) / 2;
			const existing = byId.get(row.memory_id);
			if (existing === undefined || similarity > existing.score) {
				byId.set(row.memory_id, {
					memoryId: row.memory_id,
					score: similarity,
					voice: "vector",
					metadata: {
						similarity,
						cosine_similarity: cosine,
						embedding_tier: row.embedding_tier,
						backend: "memory_embeddings",
					},
				});
			}
		});
		return [...byId.values()].sort((a, b) => b.score - a.score || a.memoryId.localeCompare(b.memoryId)).slice(0, 20);
	}
	/**
	 * Memories whose gist or KG facts name a query entity (seeds), plus memories reached
	 * from the strongest seeds over `ctx` edges. The walk is one multi-source BFS: each
	 * node expands at most once, every hop is one batched edge query, and seeds, frontier,
	 * edge rows and results are all capped, so dense proactively linked banks cost the
	 * same bounded work as sparse ones.
	 */
	graphVoice(query: string): VoiceRecallResult[] {
		if (envDisabled("MNEMOPI_VOICE_GRAPH")) return [];
		const seeds = new Map<string, VoiceRecallResult>();
		const addSeed = (hit: VoiceRecallResult): void => {
			const existing = seeds.get(hit.memoryId);
			if (existing === undefined || hit.score > existing.score) seeds.set(hit.memoryId, hit);
		};
		each(extractProperNouns(query), entity => {
			each(this.graph.findGistsByParticipant(entity), gist => {
				const memoryId = gist.id.startsWith("gist_") ? gist.id.slice(5) : gist.id;
				addSeed({ memoryId, score: 0.6, voice: "graph", metadata: { entity, gist: gist.text } });
			});
			each(this.graph.findFactsBySubject(entity), fact => {
				// Facts are graph nodes of their own; the memory they came from is what recall returns.
				const memoryId = fact.memoryId ?? null;
				if (memoryId === null || memoryId.length === 0) return;
				addSeed({
					memoryId,
					score: fact.confidence * 0.5,
					voice: "graph",
					metadata: { entity, fact: `${fact.subject} ${fact.predicate} ${fact.object}` },
				});
			});
		});
		// Stable sort: equal scores keep lookup order (gists newest first).
		const direct = [...seeds.values()].sort((a, b) => b.score - a.score).slice(0, GRAPH_VOICE_MAX_DIRECT);
		const results: VoiceRecallResult[] = [...direct];
		const seen = new Set(seeds.keys());
		let frontier = direct.slice(0, GRAPH_VOICE_MAX_SEEDS).map(seed => seed.memoryId);
		const seedOf = new Map(frontier.map(id => [id, id]));
		{
			let cursor4 = 1;
			const spin5 = (depth: number, budget6: number): Break | undefined => {
				if (!(depth <= GRAPH_VOICE_MAX_DEPTH && frontier.length > 0)) return BREAK;
				if (results.length >= GRAPH_VOICE_MAX_RESULTS) return BREAK;
				const expanding = new Set(frontier);
				const next: string[] = [];
				first(
					this.graph.findEdgesTouching(frontier, "ctx", GRAPH_VOICE_MIN_EDGE_WEIGHT, GRAPH_VOICE_MAX_EDGE_ROWS),
					edge => {
						const from = expanding.has(edge.source) ? edge.source : edge.target;
						const neighbor = from === edge.source ? edge.target : edge.source;
						// A `gist_<memoryId>` node only links back to its own memory, already seen.
						if (neighbor.startsWith("gist_") || seen.has(neighbor)) return;
						seen.add(neighbor);
						const seed = seedOf.get(from) ?? from;
						seedOf.set(neighbor, seed);
						if (next.length < GRAPH_VOICE_MAX_FRONTIER) next.push(neighbor);
						results.push({
							memoryId: neighbor,
							score: 0.4 / depth,
							voice: "graph",
							metadata: { seed, edge_type: edge.edgeType, depth, weight: edge.weight },
						});
						if (results.length >= GRAPH_VOICE_MAX_RESULTS) return BREAK;
					},
				);
				frontier = next;

				if (budget6 === 0) {
					cursor4 = depth + 1;
					return;
				}
				return spin5(depth + 1, budget6 - 1);
			};
			unfold(() => spin5(cursor4, 64));
		}
		return results;
	}
	factVoice(query: string): VoiceRecallResult[] {
		if (envDisabled("MNEMOPI_VOICE_FACT")) return [];
		const byId = new Map<string, VoiceRecallResult>();
		each(this.consolidator.getConsolidatedFactsBySubjects(factSubjectCandidates(query), 0.5), fact => {
			each(fact.sources, source => {
				const memoryId = source.trim();
				if (memoryId.length === 0) return;
				const existing = byId.get(memoryId);
				if (existing !== undefined && existing.score >= fact.confidence) return;
				byId.set(memoryId, {
					memoryId,
					score: fact.confidence,
					voice: "fact",
					metadata: {
						fact_id: fact.id ?? "",
						subject: fact.subject,
						predicate: fact.predicate,
						object: fact.object,
						mentions: fact.mention_count,
					},
				});
			});
		});
		return [...byId.values()].sort((a, b) => b.score - a.score || a.memoryId.localeCompare(b.memoryId));
	}
	temporalVoice(query: string, options: PolyphonicCallOptions = {}): VoiceRecallResult[] {
		if (envDisabled("MNEMOPI_VOICE_TEMPORAL") || !looksTemporal(query)) return [];
		const anchor = anchorTime(options.queryTime);
		const anchorMs = anchor ?? Date.now();
		const windowStart = new Date(anchorMs - TEMPORAL_WINDOW_MS).toISOString();
		const visibility = this.#visibility("", options.channelId);
		// An explicit anchor bounds the window on both sides; "now" leaves it open-ended.
		const upperBound = anchor === null ? "" : "AND timestamp <= ?";
		const upperParams = anchor === null ? [] : [new Date(anchor).toISOString()];
		let rows: TemporalRow[] = [];
		try {
			rows = this.db
				.query(`
					SELECT id, timestamp, importance
					FROM working_memory
					WHERE timestamp > ?
						${upperBound}
						AND superseded_by IS NULL
						AND (valid_until IS NULL OR valid_until > ?)
						AND ${visibility.clause}
					ORDER BY timestamp DESC
					LIMIT 20
				`)
				.all(windowStart, ...upperParams, new Date().toISOString(), ...visibility.params) as TemporalRow[];
		} catch {
			return [];
		}
		const results: VoiceRecallResult[] = [];
		each(rows, row => {
			if (row.timestamp === null) return;
			const then = Date.parse(row.timestamp);
			if (!Number.isFinite(then)) return;
			const ageDays = Math.max(0, (anchorMs - then) / 86_400_000);
			const temporalScore = Math.exp(-ageDays / 7) * row.importance;
			results.push({
				memoryId: row.id,
				score: temporalScore,
				voice: "temporal",
				metadata: { age_days: ageDays, importance: row.importance },
			});
		});
		return results;
	}
	/**
	 * Reciprocal rank fusion. A voice may report the same memory several times (e.g. the
	 * graph voice once per matching gist or fact); only its best rank counts, so each
	 * voice contributes at most `1 / (RRF_K + 1)` and the fused score stays bounded by
	 * {@link POLYPHONIC_MAX_COMBINED_SCORE}.
	 */
	combineVoices(...voiceResults: readonly VoiceRecallResult[][]): Map<string, PolyphonicResult> {
		const combined = new Map<string, PolyphonicResult>();
		each(voiceResults, results => {
			if (results.length === 0) return;
			const sorted = [...results].sort((a, b) => b.score - a.score || a.memoryId.localeCompare(b.memoryId));
			const ranked = new Set<string>();
			each(sorted, result => {
				if (ranked.has(result.memoryId)) return;
				ranked.add(result.memoryId);
				let existing = combined.get(result.memoryId);
				if (existing === undefined) {
					existing = { memoryId: result.memoryId, combinedScore: 0, voiceScores: {}, metadata: {} };
					combined.set(result.memoryId, existing);
				}
				const contribution = 1 / (POLYPHONIC_RRF_K + ranked.size);
				existing.voiceScores[result.voice] = contribution;
				existing.combinedScore += contribution;
				Object.assign(existing.metadata, result.metadata);
			});
		});
		return combined;
	}
	/**
	 * Walk fused candidates best-first, hydrating each and skipping rows that are not
	 * visible or whose content near-duplicates an already selected row, until `topK`
	 * rows are selected.
	 */
	diversityRerank(
		results: ReadonlyMap<string, PolyphonicResult>,
		topK: number,
		hydrate: (candidate: PolyphonicResult) => PolyphonicMemoryResult | null,
	): PolyphonicMemoryResult[] {
		const sorted = [...results.values()].sort(
			(a, b) => b.combinedScore - a.combinedScore || a.memoryId.localeCompare(b.memoryId),
		);
		const selected: PolyphonicMemoryResult[] = [];
		const selectedTokens: Set<string>[] = [];
		const limit = Math.max(0, Math.trunc(topK));
		first(sorted, candidate => {
			if (selected.length >= limit) return BREAK;
			const hydrated = hydrate(candidate);
			if (hydrated === null) return;
			const tokens = contentTokens(hydrated.content);
			if (selectedTokens.some(prior => tokenJaccard(tokens, prior) > NEAR_DUPLICATE_JACCARD)) return;
			selected.push(hydrated);
			selectedTokens.push(tokens);
		});
		return selected;
	}
	assembleContext(results: readonly PolyphonicMemoryResult[], budget: number): PolyphonicMemoryResult[] {
		const maxChars = Math.max(0, Math.trunc(budget)) * 4;
		let chars = 0;
		const selected: PolyphonicMemoryResult[] = [];
		first(results, result => {
			const size = JSON.stringify(result.metadata.polyphonic ?? {}).length + 100;
			if (chars + size > maxChars) return BREAK;
			selected.push(result);
			chars += size;
		});
		return selected;
	}
	getStats(): Record<string, JsonValue> {
		let embeddedRows = 0;
		try {
			const row = this.db.query("SELECT COUNT(*) AS count FROM memory_embeddings").get() as {
				count: number;
			};
			embeddedRows = row.count;
		} catch {
			embeddedRows = 0;
		}
		return {
			voice_weights: { ...this.voiceWeights },
			vector_stats: { embedded_rows: embeddedRows },
			graph_stats: this.graph.getStats() as unknown as Record<string, JsonValue>,
			consolidation_stats: this.consolidator.getStats() as unknown as Record<string, JsonValue>,
		};
	}
	close(): void {
		if (this.ownsConnection) closeQuietly(this.db);
	}

	/** Visibility predicate mirroring linear recall: own session, `global`, or the requested channel. */
	#visibility(alias: string, channelId: string | null | undefined): Visibility {
		const prefix = alias.length === 0 ? "" : `${alias}.`;
		if (channelId !== null && channelId !== undefined && channelId !== "") {
			return {
				clause: `(${prefix}session_id = ? OR ${prefix}scope = 'global' OR ${prefix}channel_id = ?)`,
				params: [this.sessionId, channelId],
			};
		}
		return { clause: `(${prefix}session_id = ? OR ${prefix}scope = 'global')`, params: [this.sessionId] };
	}

	#hydrate(
		candidate: PolyphonicResult,
		baselineById: ReadonlyMap<string, RecallResult>,
		options: PolyphonicCallOptions,
	): PolyphonicMemoryResult | null {
		const voiceScores = sortedVoiceScores(candidate.voiceScores);
		const baseline = baselineById.get(candidate.memoryId);
		if (baseline !== undefined) {
			const tier = baseline.tier_label ?? baseline.tier ?? "working";
			if (options.includeFacts !== true && tier === "fact") return null;
			return {
				...baseline,
				metadata: {
					...(baseline.metadata ?? parseMetadata(baseline.metadata_json ?? null)),
					polyphonic: candidate.metadata,
				},
				score: candidate.combinedScore,
				combined_score: candidate.combinedScore,
				voice_scores: voiceScores,
				tier,
				tier_label: tier,
			};
		}
		const row = this.#lookupMemory(candidate.memoryId, options.channelId);
		if (row === null) return null;
		return {
			...row,
			metadata: { ...parseMetadata(row.metadata_json), polyphonic: candidate.metadata },
			recall_count: row.recall_count ?? undefined,
			scope: row.scope ?? undefined,
			trust_tier: row.trust_tier ?? undefined,
			score: candidate.combinedScore,
			combined_score: candidate.combinedScore,
			voice_scores: voiceScores,
			tier: row.tier_name,
			tier_label: row.tier_name,
		};
	}

	#lookupMemory(memoryId: string, channelId: string | null | undefined): MemoryHydrationRow | null {
		const now = new Date().toISOString();
		const visibility = this.#visibility("", channelId);
		const working = this.db
			.query(`
				SELECT id, content, source, timestamp, session_id, importance, metadata_json, veracity,
					memory_type, recall_count, last_recalled, valid_until, superseded_by, scope,
					author_id, author_type, channel_id, trust_tier, created_at, 'working' AS tier_name
				FROM working_memory
				WHERE id = ?
					AND superseded_by IS NULL
					AND (valid_until IS NULL OR valid_until > ?)
					AND ${visibility.clause}
			`)
			.get(memoryId, now, ...visibility.params) as MemoryHydrationRow | null;
		if (working !== null) return working;
		return this.db
			.query(`
				SELECT id, content, source, timestamp, session_id, importance, metadata_json, veracity,
					memory_type, recall_count, last_recalled, valid_until, superseded_by, scope,
					author_id, author_type, channel_id, trust_tier, created_at, rowid, summary_of,
					tier, 'episodic' AS tier_name
				FROM episodic_memory
				WHERE id = ?
					AND superseded_by IS NULL
					AND (valid_until IS NULL OR valid_until > ?)
					AND ${visibility.clause}
			`)
			.get(memoryId, now, ...visibility.params) as MemoryHydrationRow | null;
	}
}

function sortedVoiceScores(scores: Partial<Record<PolyphonicVoice, number>>): Partial<Record<PolyphonicVoice, number>> {
	const out: Partial<Record<PolyphonicVoice, number>> = {};
	each(POLYPHONIC_VOICES, voice => {
		const score = scores[voice];
		if (score !== undefined && Number.isFinite(score)) out[voice] = score;
	});
	return out;
}

/** Engines whose `consolidated_facts` backfill has succeeded. */
const backfilledEngines = new WeakSet<PolyphonicRecallEngine>();

/**
 * The beam's polyphonic engine, built on first use. Building it creates the fact voice
 * tables; until it succeeds once, each call also backfills `consolidated_facts` from KG
 * facts extracted while polyphonic recall was off, so enabling the flag on an existing
 * bank starts with a fact voice and a failed backfill (e.g. a busy database) is retried.
 */
export function getPolyphonicEngine(beam: BeamMemoryState): PolyphonicRecallEngine {
	const cached = beam.caches.polyphonicEngine;
	let engine: PolyphonicRecallEngine;
	if (cached instanceof PolyphonicRecallEngine && cached.db === beam.db) {
		engine = cached;
	} else {
		engine = new PolyphonicRecallEngine({
			db: beam.db,
			dbPath: beam.dbPath,
			sessionId: beam.sessionId,
			channelId: beam.channelId,
			graph: beam.episodicGraph instanceof EpisodicGraph ? beam.episodicGraph : undefined,
			consolidator: ensureVeracityConsolidator(beam),
		});
		beam.caches.polyphonicEngine = engine;
	}
	if (!backfilledEngines.has(engine)) {
		try {
			backfillConsolidatedFacts(beam, engine.consolidator);
			backfilledEngines.add(engine);
		} catch (error) {
			// Backfill only enriches the fact voice; recall proceeds with what is consolidated.
			logger.warn("mnemopi: consolidated fact backfill failed; retrying on next polyphonic recall", {
				error: String(error),
			});
		}
	}
	return engine;
}
export function polyphonicRecall(
	beam: BeamMemoryState,
	query: string,
	topK = 10,
	options: PolyphonicRecallOptions = {},
): PolyphonicMemoryResult[] {
	// Voice fan-out, graph walk and fusion run synchronously on the caller's event loop;
	// label them so a stall is attributable.
	return withLoopPhase("mnemopi.recall", () => {
		return getPolyphonicEngine(beam).recall(
			query,
			options.queryEmbedding ?? null,
			topK,
			options.contextBudget ?? 4000,
			options,
		);
	});
}
