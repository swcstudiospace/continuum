/**
 * The Spotlight dashboard's round-2 measures over the analyzed sessions of `spotlight-aggregator.ts`: the
 * holdout-adjusted net, ranking quality against the lines the agent needed later, step × size economics, time cost
 * and tool-output coverage. Metric definitions live on the types in `shared-types.ts`.
 */

import type { Database } from "bun:sqlite";
import type {
	SpotlightAdjusted,
	SpotlightAdjustedTool,
	SpotlightCompounding,
	SpotlightCoverageRow,
	SpotlightEstimate,
	SpotlightHeatPosition,
	SpotlightRanking,
	SpotlightRankingCell,
	SpotlightSizeBin,
	SpotlightStepCell,
	SpotlightTimeCost,
	SpotlightTool,
} from "./shared-types";
import type { Call, Evaluated, Result, SessionAnalysis } from "./spotlight-aggregator";
import {
	BOOTSTRAP_MIN_SESSIONS,
	bootstrapRatio,
	bootstrapRounds,
	jointSamples,
	percentileInterval,
} from "./spotlight-bootstrap";
import { mergeRanges, windowRanges } from "./spotlight-ingest";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const CHARS_PER_TOKEN = 4;
/** Holdouts per tool below which its baseline is too thin to trust. */
const MIN_HOLDOUTS = 30;
/** Step combinations with fewer cuts in the range fold into `other`. */
const MIN_STEP_CUTS = 10;
/** Original lines a trace's heat covers at most (pi's `SPOTLIGHT_VIEW_LINES`); later scores are not recorded. */
const HEAT_LINES = 5_000;
/** The hottest share of a result's lines the top lift compares. */
const TOP_SHARE = 0.1;
/** Shortest shaped result the position profile reads. */
const POSITION_MIN_LINES = 40;
const SIZE_BINS: readonly { bin: SpotlightSizeBin; below: number }[] = [
	{ bin: "<250", below: 250 },
	{ bin: "250–1k", below: 1000 },
	{ bin: "1k–4k", below: 4000 },
	{ bin: "≥4k", below: Number.POSITIVE_INFINITY },
];

const NO_ESTIMATE: SpotlightEstimate = { value: null, lo: null, hi: null };

/** Recovered tokens of a cut: every recovery attributed to it. */
function recoveredTokens(call: Call): number {
	let tokens = 0;
	each(call.recoveredBy, recovered => {
		tokens += recovered.tokens;
	});
	return tokens;
}

// ---------------------------------------------------------------------------
// Holdout-adjusted net
// ---------------------------------------------------------------------------

/** One experiment session's share of the range's savings and costs, for the adjusted net's joint bootstrap. */
export interface SessionMoney {
	sessionFile: string;
	savedTokens: number;
	savedUsd: number;
	/**
	 * Recovery tokens carried and priced plus extra-turn cost, of this session's cuts only: fetch-backs of results
	 * shaping left whole (a native truncation's artifact) are in compounding.recoveryUsd but are not the cuts' to pay.
	 */
	recoveryUsd: number;
	spotlightUsd: number;
}

/**
 * One tool's cuts and holdouts, with the share of each whose `plain` capped (showed less than the whole output). A
 * capped result's cut hides lines beyond plain's page too, which the agent would fetch under plain as well, so its
 * baseline is measured apart once enough holdouts back every capped side with cuts (see {@link cutRate}).
 */
interface ToolCell {
	cuts: number;
	recovered: number;
	holdouts: number;
	/** Would-be recovered tokens of the held-out results. */
	baseline: number;
	cappedCuts: number;
	cappedHoldouts: number;
	cappedBaseline: number;
}

/** Cells by tool. */
type ToolCells = Map<SpotlightTool, ToolCell>;

interface AdjustedSession {
	money: SessionMoney;
	tools: ToolCells;
}

/** Intervals of the adjusted net's statistics; `excess` by tool, in the order the tools were given. */
interface AdjustedIntervals {
	total: Pick<SpotlightEstimate, "lo" | "hi">;
	net: Pick<SpotlightEstimate, "lo" | "hi">;
	netUsd: Pick<SpotlightEstimate, "lo" | "hi">;
	excess: Pick<SpotlightEstimate, "lo" | "hi">[];
}

function emptyToolCell(): ToolCell {
	return { cuts: 0, recovered: 0, holdouts: 0, baseline: 0, cappedCuts: 0, cappedHoldouts: 0, cappedBaseline: 0 };
}

/**
 * Tokens a cut of a tool gets fetched back anyway, by whether `plain` capped it: the capped or the uncapped side's own
 * holdouts' per-cut rate when every side with cuts has {@link MIN_HOLDOUTS} of them, else the tool's pooled rate. The
 * pooled rate weighs the sides by the holdouts' capped share, which the holdout coin makes the cuts' share in
 * expectation, so it is unbiased only applied to all of the tool's cuts, never to one thin side beside the other's own
 * rate. Only asked for a side with cuts, which has its holdouts once the sides are apart.
 */
function cutRate(
	cuts: number,
	holdouts: number,
	baseline: number,
	cappedCuts: number,
	cappedHoldouts: number,
	cappedBaseline: number,
	capped: boolean,
): number {
	const uncappedHoldouts = holdouts - cappedHoldouts;
	const apart =
		(cuts === cappedCuts || uncappedHoldouts >= MIN_HOLDOUTS) && (cappedCuts === 0 || cappedHoldouts >= MIN_HOLDOUTS);
	if (!apart) return holdouts > 0 ? baseline / holdouts : 0;
	return capped ? cappedBaseline / cappedHoldouts : (baseline - cappedBaseline) / uncappedHoldouts;
}

/** Tokens a tool's cuts get fetched back anyway: each cut at its side's {@link cutRate}. */
function expectedRecovered(
	cuts: number,
	holdouts: number,
	baseline: number,
	cappedCuts: number,
	cappedHoldouts: number,
	cappedBaseline: number,
): number {
	const uncappedCuts = cuts - cappedCuts;
	const uncapped =
		uncappedCuts > 0
			? uncappedCuts * cutRate(cuts, holdouts, baseline, cappedCuts, cappedHoldouts, cappedBaseline, false)
			: 0;
	const capped =
		cappedCuts > 0
			? cappedCuts * cutRate(cuts, holdouts, baseline, cappedCuts, cappedHoldouts, cappedBaseline, true)
			: 0;
	return uncapped + capped;
}

/** The cell of `tool` in `cells`, created empty when missing. */
function toolCell(cells: ToolCells, tool: SpotlightTool): ToolCell {
	let cell = cells.get(tool);
	if (!cell) {
		cell = emptyToolCell();
		cells.set(tool, cell);
	}
	return cell;
}

/** Counts a cut or a holdout into its tool's cell in `cells`; other results are skipped. */
function addResult(cells: ToolCells, { call, result, tool }: Evaluated): void {
	if (!result.shortened && !result.holdout) return;
	const cell = toolCell(cells, tool);
	const capped = result.plainTokens < result.inTokens;
	if (result.shortened) {
		cell.cuts++;
		cell.recovered += recoveredTokens(call);
		if (capped) cell.cappedCuts++;
	} else {
		cell.holdouts++;
		cell.baseline += call.baselineTokens;
		if (capped) {
			cell.cappedHoldouts++;
			cell.cappedBaseline += call.baselineTokens;
		}
	}
}

/**
 * Per-cut holdout baselines of the range's evaluated results: what a cut of `tool` gets fetched back anyway, by
 * whether `plain` capped it ({@link cutRate}), the rate the adjusted net charges the cut.
 */
export function holdoutBaselines(evaluated: readonly Evaluated[]): (tool: SpotlightTool, capped: boolean) => number {
	const cells: ToolCells = new Map();
	each(evaluated, item => {
		addResult(cells, item);
	});
	return (tool, capped) => {
		const c = cells.get(tool);
		return c ? cutRate(c.cuts, c.holdouts, c.baseline, c.cappedCuts, c.cappedHoldouts, c.cappedBaseline, capped) : 0;
	};
}

export function emptyAdjusted(): SpotlightAdjusted {
	return {
		byTool: [],
		excessTokens: NO_ESTIMATE,
		netTokens: NO_ESTIMATE,
		netUsd: NO_ESTIMATE,
		minHoldouts: MIN_HOLDOUTS,
	};
}

/** Excess per tool of summed cells: max(0, recovered − what its cuts get fetched back anyway, by capped side). */
function excessOf(cells: ToolCells): Map<SpotlightTool, number> {
	const excess = new Map<SpotlightTool, number>();
	each(cells, ([tool, c]) => {
		const expected = expectedRecovered(
			c.cuts,
			c.holdouts,
			c.baseline,
			c.cappedCuts,
			c.cappedHoldouts,
			c.cappedBaseline,
		);
		excess.set(tool, Math.max(0, c.recovered - expected));
	});
	return excess;
}

/** Add `cells` into `into`, tool by tool. */
function addCells(into: ToolCells, cells: ToolCells): void {
	each(cells, ([tool, cell]) => {
		const sum = toolCell(into, tool);
		sum.cuts += cell.cuts;
		sum.recovered += cell.recovered;
		sum.holdouts += cell.holdouts;
		sum.baseline += cell.baseline;
		sum.cappedCuts += cell.cappedCuts;
		sum.cappedHoldouts += cell.cappedHoldouts;
		sum.cappedBaseline += cell.cappedBaseline;
	});
}

function sumOf(values: Iterable<number>): number {
	let sum = 0;
	each(values, value => {
		sum += value;
	});
	return sum;
}

function recoveredOf(cells: ToolCells): number {
	let recovered = 0;
	each(cells.values(), cell => {
		recovered += cell.recovered;
	});
	return recovered;
}

/**
 * Holdout-adjusted net savings: each tool's applied cuts (scored and score-free) recover tokens; held-out would-be
 * cuts of the same tool and capped side (plain-capped or not; the tool's pooled holdouts while a side with cuts has
 * under {@link MIN_HOLDOUTS}) show how many the agent fetches back anyway. Intervals resample experiment sessions
 * jointly. `byTool` lists `tools` in their order.
 */
export function computeAdjusted(
	evaluated: readonly Evaluated[],
	money: readonly SessionMoney[],
	grossSavedTokens: number,
	compounding: SpotlightCompounding,
	tools: readonly SpotlightTool[],
): SpotlightAdjusted {
	const sessions = new Map<string, AdjustedSession>();
	each(money, entry => {
		sessions.set(entry.sessionFile, { money: entry, tools: new Map() });
	});
	each(evaluated, item => {
		const session = sessions.get(item.analysis.session.session_file);
		if (session) addResult(session.tools, item);
	});
	const list = [...sessions.values()];
	const totals: ToolCells = new Map();
	each(list, session => {
		addCells(totals, session.tools);
	});
	const excess = excessOf(totals);
	const excessTotal = sumOf(excess.values());
	const recoveredTotal = recoveredOf(totals);
	const intervals = list.length >= BOOTSTRAP_MIN_SESSIONS ? adjustedIntervals(list, tools) : null;
	const estimate = (value: number, interval: Pick<SpotlightEstimate, "lo" | "hi"> | undefined): SpotlightEstimate =>
		interval ? { value, ...interval } : { value, lo: null, hi: null };

	const byTool: SpotlightAdjustedTool[] = tools.map((tool, k) => {
		const cell = totals.get(tool) ?? emptyToolCell();
		const pairs: [number, number][] = [];
		each(list, session => {
			const own = session.tools.get(tool);
			if (own && own.holdouts > 0) pairs.push([own.baseline, own.holdouts]);
		});
		return {
			tool,
			cuts: cell.cuts,
			recoveredTokens: cell.recovered,
			holdouts: cell.holdouts,
			baselinePerCut: bootstrapRatio(pairs, `adjusted:baseline:${tool}`),
			excessTokens: estimate(excess.get(tool) ?? 0, intervals?.excess[k]),
		};
	});
	const ratio = recoveredTotal > 0 ? excessTotal / recoveredTotal : 0;
	const cutRecoveryUsd = sumOf(money.map(entry => entry.recoveryUsd));
	return {
		byTool,
		excessTokens: estimate(excessTotal, intervals?.total),
		netTokens: estimate(grossSavedTokens - excessTotal, intervals?.net),
		netUsd: estimate(compounding.savedUsd - cutRecoveryUsd * ratio - compounding.spotlightUsd, intervals?.netUsd),
		minHoldouts: MIN_HOLDOUTS,
	};
}

/**
 * Numbers per cell in {@link adjustedIntervals}' flat cell runs: tool index, cuts, recovered, holdouts, baseline, and
 * the plain-capped cuts, holdouts and baseline.
 */
const RUN_FIELDS = 8;
/** Summed numbers per tool in a bootstrap round: a run's fields after the tool index. */
const CELL_FIELDS = RUN_FIELDS - 1;

/**
 * Intervals of the adjusted net's statistics from one joint bootstrap over the sessions: each round resamples them
 * and applies {@link excessOf}'s rule to the summed cells. Tools are indices and each session's cells one flat run,
 * so a round adds numbers instead of merging maps.
 */
function adjustedIntervals(list: readonly AdjustedSession[], tools: readonly SpotlightTool[]): AdjustedIntervals {
	const toolIndex = new Map<SpotlightTool, number>();
	const runs: number[] = [];
	const starts = new Uint32Array(list.length + 1);
	list.forEach((session, i) => {
		starts[i] = runs.length;
		each(session.tools, ([tool, cell]) => {
			let index = toolIndex.get(tool);
			if (index === undefined) {
				index = toolIndex.size;
				toolIndex.set(tool, index);
			}
			runs.push(
				index,
				cell.cuts,
				cell.recovered,
				cell.holdouts,
				cell.baseline,
				cell.cappedCuts,
				cell.cappedHoldouts,
				cell.cappedBaseline,
			);
		});
	});
	starts[list.length] = runs.length;
	const toolSlot = tools.map(tool => toolIndex.get(tool) ?? -1);

	// cuts, recovered, holdouts, baseline, cappedCuts, cappedHoldouts, cappedBaseline per tool.
	const cells = new Float64Array(toolIndex.size * CELL_FIELDS);
	const toolExcess = new Float64Array(toolIndex.size);
	const total = jointSamples();
	const net = jointSamples();
	const netUsd = jointSamples();
	const excess = tools.map(() => jointSamples());
	bootstrapRounds("adjusted", (random, r) => {
		cells.fill(0);
		let saved = 0;
		let savedUsd = 0;
		let recoveryUsd = 0;
		let spotlightUsd = 0;
		{
			let cursor = 0;
			const spin3 = (i: number, budget: number): Break | undefined => {
				if (!(i < list.length)) return BREAK;
				const pick = Math.floor(random() * list.length);
				const money = list[pick].money;
				saved += money.savedTokens;
				savedUsd += money.savedUsd;
				recoveryUsd += money.recoveryUsd;
				spotlightUsd += money.spotlightUsd;
				{
					let at = starts[pick];
					const spin2 = (budget2: number): Break | undefined => {
						if (!(at < starts[pick + 1])) return BREAK;
						const cell = runs[at] * CELL_FIELDS;
						{
							let f = 0;
							const spin = (budget3: number): Break | undefined => {
								if (!(f < CELL_FIELDS)) return BREAK;
								cells[cell + f] += runs[at + 1 + f];
								f++;
								return budget3 === 0 ? undefined : spin(budget3 - 1);
							};
							unfold(() => spin(64));
						}

						at += RUN_FIELDS;
						return budget2 === 0 ? undefined : spin2(budget2 - 1);
					};
					unfold(() => spin2(64));
				}

				if (budget === 0) {
					cursor = i + 1;
					return;
				}
				return spin3(i + 1, budget - 1);
			};
			unfold(() => spin3(cursor, 64));
		}
		let sum = 0;
		let recovered = 0;
		{
			let t = 0;
			const spin4 = (budget4: number): Break | undefined => {
				if (!(t < toolIndex.size)) return BREAK;
				const c = t * CELL_FIELDS;
				const expected = expectedRecovered(
					cells[c],
					cells[c + 2],
					cells[c + 3],
					cells[c + 4],
					cells[c + 5],
					cells[c + 6],
				);
				const toolSum = Math.max(0, cells[c + 1] - expected);
				toolExcess[t] = toolSum;
				sum += toolSum;
				recovered += cells[c + 1];

				t++;
				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			};
			unfold(() => spin4(64));
		}
		total[r] = sum;
		net[r] = saved - sum;
		netUsd[r] = savedUsd - recoveryUsd * (recovered > 0 ? sum / recovered : 0) - spotlightUsd;
		{
			let k = 0;
			const spin5 = (budget5: number): Break | undefined => {
				if (!(k < toolSlot.length)) return BREAK;
				excess[k][r] = toolSlot[k] < 0 ? 0 : toolExcess[toolSlot[k]];
				k++;
				return budget5 === 0 ? undefined : spin5(budget5 - 1);
			};
			unfold(() => spin5(64));
		}
	});
	return {
		total: percentileInterval(total),
		net: percentileInterval(net),
		netUsd: percentileInterval(netUsd),
		excess: excess.map(samples => percentileInterval(samples)),
	};
}

// ---------------------------------------------------------------------------
// Ranking quality
// ---------------------------------------------------------------------------

type RankingGroup = SpotlightRankingCell["group"];
const RANKING_GROUPS: readonly RankingGroup[] = ["applied", "holdout", "scoreFree"];

/** A shaped read's ranking group; null for a cut the no-score fallback made because Spotlight's calls failed. */
function rankingGroup(result: Result): RankingGroup | null {
	if (result.holdout) return "holdout";
	if (!result.shortened) return null;
	if (result.scoreFree) return "scoreFree";
	return result.failed ? null : "applied";
}

/** A line's heat digit (0–9); 0 for a line Spotlight never scored. */
function heatDigit(heat: string, i: number): number {
	const c = heat.charCodeAt(i);
	return c >= 48 && c <= 57 ? c - 48 : 0;
}

/** Per-session sums of one ranking cell (ratios of sums bootstrap over sessions). */
interface RankingSums {
	results: number;
	neededLines: number;
	aucSum: number;
	aucCount: number;
	topObserved: number;
	topExpected: number;
	keptObserved: number;
	keptExpected: number;
}

/** A mask over positions 1..n of the given 1-based ranges (index = position). */
function lineMask(n: number, ranges: readonly [number, number][]): Uint8Array {
	const mask = new Uint8Array(n + 1);
	each(ranges, ([a, b]) => {
		mask.fill(1, Math.max(1, a), Math.min(n, b) + 1);
	});
	return mask;
}

export function emptyRanking(): SpotlightRanking {
	return { cells: [], position: [], sources: { reread: 0, edit: 0 } };
}

const POSITION_LABELS: readonly string[] = [
	"line 1",
	"lines 2–3",
	...Array.from({ length: 10 }, (_, d) => `${d * 10}–${(d + 1) * 10}%`),
];

/** One ranked span of a result: its lines, heat, kept runs and needs, positions 1-based within it. */
interface RankingUnit {
	lines: number;
	heat: string;
	kept: [number, number][];
	needs: Result["needs"];
}

/**
 * The spans a result's ranking is judged over: the whole result, or of a `;`/`,` list read each window shaping cut
 * (heat digits rank within their own window, and a window shown unchanged was never ranked).
 */
function rankingUnits(result: Result): RankingUnit[] {
	if (result.windows.length <= 1) {
		return [{ lines: result.lines, heat: result.heat, kept: result.kept, needs: result.needs }];
	}
	const { needs } = result;
	return result.windows
		.filter(window => window.hidden.length > 0)
		.map(({ at, lines }) => ({
			lines,
			heat: result.heat.slice(at, at + lines),
			kept: windowRanges(result.kept, at, lines),
			needs: needs && {
				reread: windowRanges(needs.reread, at, lines),
				edit: windowRanges(needs.edit, at, lines),
			},
		}));
}

/**
 * Ranking quality per group over shaped reads with needed lines (see {@link SpotlightRankingCell}), mean heat by
 * line position over every scored cut or would-be cut, and how the needs were observed.
 */
export function computeRanking(evaluated: readonly Evaluated[]): SpotlightRanking {
	const cells = new Map<RankingGroup, Map<string, RankingSums>>();
	const sources = { reread: 0, edit: 0 };
	const positionSum = new Float64Array(POSITION_LABELS.length);
	const positionLines = new Float64Array(POSITION_LABELS.length);
	each(evaluated, ({ result, analysis }) => {
		const group = rankingGroup(result);
		each(rankingUnits(result), unit => {
			const n = unit.lines;
			if ((result.shortened || result.holdout) && !result.scoreFree && n >= POSITION_MIN_LINES) {
				const m = Math.min(n, HEAT_LINES);
				{
					let cursor2 = 0;
					const spin6 = (i: number, budget6: number): Break | undefined => {
						if (!(i < Math.min(m, unit.heat.length))) return BREAK;
						const c = unit.heat.charCodeAt(i);
						if (c < 48 || c > 57) {
							if (budget6 === 0) {
								cursor2 = i + 1;
								return;
							}
							return spin6(i + 1, budget6 - 1);
						}
						const slot = i === 0 ? 0 : i <= 2 ? 1 : 2 + Math.min(9, Math.floor((10 * i) / m));
						positionSum[slot] += c - 48;
						positionLines[slot]++;

						if (budget6 === 0) {
							cursor2 = i + 1;
							return;
						}
						return spin6(i + 1, budget6 - 1);
					};
					unfold(() => spin6(cursor2, 64));
				}
			}
			if (result.tool !== "read" || n <= 0 || !unit.needs || !group) return;
			const needed = lineMask(n, mergeRanges([...unit.needs.reread, ...unit.needs.edit]));
			let neededCount = 0;
			{
				let cursor3 = 1;
				const spin7 = (p: number, budget7: number): Break | undefined => {
					if (!(p <= n)) return BREAK;
					neededCount += needed[p];
					if (budget7 === 0) {
						cursor3 = p + 1;
						return;
					}
					return spin7(p + 1, budget7 - 1);
				};
				unfold(() => spin7(cursor3, 64));
			}
			if (neededCount === 0) return;
			if (unit.needs.reread.some(([a, b]) => a <= n && b >= 1)) sources.reread++;
			if (unit.needs.edit.some(([a, b]) => a <= n && b >= 1)) sources.edit++;

			let bySession = cells.get(group);
			if (!bySession) {
				bySession = new Map();
				cells.set(group, bySession);
			}
			const file = analysis.session.session_file;
			let sums = bySession.get(file);
			if (!sums) {
				sums = {
					results: 0,
					neededLines: 0,
					aucSum: 0,
					aucCount: 0,
					topObserved: 0,
					topExpected: 0,
					keptObserved: 0,
					keptExpected: 0,
				};
				bySession.set(file, sums);
			}
			sums.results++;
			sums.neededLines += neededCount;

			const kept = lineMask(n, unit.kept);
			let keptCount = 0;
			let neededKept = 0;
			{
				let cursor4 = 1;
				const spin8 = (p: number, budget8: number): Break | undefined => {
					if (!(p <= n)) return BREAK;
					keptCount += kept[p];
					neededKept += kept[p] & needed[p];

					if (budget8 === 0) {
						cursor4 = p + 1;
						return;
					}
					return spin8(p + 1, budget8 - 1);
				};
				unfold(() => spin8(cursor4, 64));
			}
			sums.keptObserved += neededKept;
			sums.keptExpected += (neededCount * keptCount) / n;

			if (group === "scoreFree") return;
			const m = Math.min(n, HEAT_LINES);
			const all = new Float64Array(10);
			const need = new Float64Array(10);
			{
				let cursor5 = 0;
				const spin9 = (i: number, budget9: number): Break | undefined => {
					if (!(i < m)) return BREAK;
					const d = heatDigit(unit.heat, i);
					all[d]++;
					need[d] += needed[i + 1];

					if (budget9 === 0) {
						cursor5 = i + 1;
						return;
					}
					return spin9(i + 1, budget9 - 1);
				};
				unfold(() => spin9(cursor5, 64));
			}
			let neededIn = 0;
			each(need, count => {
				neededIn += count;
			});
			const unneededIn = m - neededIn;
			if (neededIn > 0 && unneededIn > 0) {
				let below = 0;
				let concordant = 0;
				{
					let cursor6 = 0;
					const spin10 = (d: number, budget10: number): Break | undefined => {
						if (!(d < 10)) return BREAK;
						const unneeded = all[d] - need[d];
						concordant += need[d] * below + 0.5 * need[d] * unneeded;
						below += unneeded;

						if (budget10 === 0) {
							cursor6 = d + 1;
							return;
						}
						return spin10(d + 1, budget10 - 1);
					};
					unfold(() => spin10(cursor6, 64));
				}
				sums.aucSum += concordant / (neededIn * unneededIn);
				sums.aucCount++;
			}
			if (neededIn > 0) {
				// The hottest k lines; ties at the boundary digit share the remaining places evenly.
				const k = Math.ceil(TOP_SHARE * m);
				let remaining = k;
				let observed = 0;
				{
					let cursor7 = 9;
					const spin11 = (d: number, budget11: number): Break | undefined => {
						if (!(d >= 0 && remaining > 0)) return BREAK;
						const take = Math.min(remaining, all[d]);
						if (take > 0) observed += (take * need[d]) / all[d];
						remaining -= take;

						if (budget11 === 0) {
							cursor7 = d - 1;
							return;
						}
						return spin11(d - 1, budget11 - 1);
					};
					unfold(() => spin11(cursor7, 64));
				}
				sums.topObserved += observed;
				sums.topExpected += (k * neededIn) / m;
			}
		});
	});

	const out: SpotlightRankingCell[] = RANKING_GROUPS.map(group => {
		const sessions = [...(cells.get(group)?.values() ?? [])];
		const scored = group !== "scoreFree";
		return {
			group,
			results: sessions.reduce((sum, s) => sum + s.results, 0),
			neededLines: sessions.reduce((sum, s) => sum + s.neededLines, 0),
			auc: scored
				? bootstrapRatio(
						sessions.map(s => [s.aucSum, s.aucCount]),
						`ranking:${group}:auc`,
					)
				: NO_ESTIMATE,
			topLift: scored
				? bootstrapRatio(
						sessions.map(s => [s.topObserved, s.topExpected]),
						`ranking:${group}:top`,
					)
				: NO_ESTIMATE,
			keptLift: bootstrapRatio(
				sessions.map(s => [s.keptObserved, s.keptExpected]),
				`ranking:${group}:kept`,
			),
		};
	});
	const position: SpotlightHeatPosition[] = POSITION_LABELS.map((label, slot) => ({
		label,
		meanHeat: positionLines[slot] > 0 ? positionSum[slot] / positionLines[slot] : 0,
		lines: positionLines[slot],
	}));
	return { cells: out, position, sources };
}

// ---------------------------------------------------------------------------
// Step economics
// ---------------------------------------------------------------------------

function sizeBin(savedTokens: number): SpotlightSizeBin {
	return (SIZE_BINS.find(({ below }) => savedTokens < below) ?? SIZE_BINS[SIZE_BINS.length - 1]).bin;
}

interface StepSums {
	tool: SpotlightTool;
	steps: string;
	size: SpotlightSizeBin;
	cuts: number;
	savedTokens: number;
	recoveredTokens: number;
	/** Σ each cut's holdout baseline: what its cuts get fetched back anyway. */
	anyway: number;
	/** Per session: [fetched, measured] (cuts with a recorded call). */
	fetchBacks: Map<string, [number, number]>;
}

/**
 * What each step combination earns per tool and saved-token bin over the range's cuts; combinations with
 * under {@link MIN_STEP_CUTS} cuts of a tool fold into `other`. The excess subtracts each cut's holdout baseline by
 * whether `plain` capped it ({@link holdoutBaselines}), as the adjusted net does. Cells follow `tools`' order, then the
 * most common combination first.
 */
export function computeSteps(
	evaluated: readonly Evaluated[],
	baselineOf: (tool: SpotlightTool, capped: boolean) => number,
	tools: readonly SpotlightTool[],
): SpotlightStepCell[] {
	const cuts = evaluated.filter(item => item.result.shortened);
	const combos = new Map<string, number>();
	const comboOf = (item: Evaluated) => `${item.tool}\0${item.result.steps.join("+") || "none"}`;
	each(cuts, item => {
		combos.set(comboOf(item), (combos.get(comboOf(item)) ?? 0) + 1);
	});
	const cells = new Map<string, StepSums>();
	each(cuts, item => {
		const combo = comboOf(item);
		const steps = (combos.get(combo) ?? 0) >= MIN_STEP_CUTS ? combo.slice(item.tool.length + 1) : "other";
		const size = sizeBin(item.result.savedTokens);
		const key = `${item.tool}\0${steps}\0${size}`;
		let cell = cells.get(key);
		if (!cell) {
			cell = {
				tool: item.tool,
				steps,
				size,
				cuts: 0,
				savedTokens: 0,
				recoveredTokens: 0,
				anyway: 0,
				fetchBacks: new Map(),
			};
			cells.set(key, cell);
		}
		cell.cuts++;
		cell.savedTokens += item.result.savedTokens;
		cell.recoveredTokens += recoveredTokens(item.call);
		cell.anyway += baselineOf(item.tool, item.result.plainTokens < item.result.inTokens);
		if (Number.isFinite(item.call.seq)) {
			const file = item.analysis.session.session_file;
			const pair = cell.fetchBacks.get(file) ?? [0, 0];
			if (item.call.fetchBackGap !== null) pair[0]++;
			pair[1]++;
			cell.fetchBacks.set(file, pair);
		}
	});
	const toolIndex = new Map(tools.map((tool, index) => [tool, index]));
	const toolOrder = (tool: SpotlightTool) => toolIndex.get(tool) ?? tools.length;
	const comboCuts = (cell: StepSums) =>
		cell.steps === "other" ? -1 : (combos.get(`${cell.tool}\0${cell.steps}`) ?? 0);
	const sizeOrder = (size: SpotlightSizeBin) => SIZE_BINS.findIndex(entry => entry.bin === size);
	return [...cells.values()]
		.sort(
			(a, b) =>
				toolOrder(a.tool) - toolOrder(b.tool) ||
				comboCuts(b) - comboCuts(a) ||
				a.steps.localeCompare(b.steps) ||
				sizeOrder(a.size) - sizeOrder(b.size),
		)
		.map(cell => {
			const excess = Math.max(0, cell.recoveredTokens - cell.anyway);
			return {
				tool: cell.tool,
				steps: cell.steps,
				size: cell.size,
				cuts: cell.cuts,
				fetchBackRate: bootstrapRatio(
					[...cell.fetchBacks.values()],
					`steps:${cell.tool}:${cell.steps}:${cell.size}`,
				),
				savedTokens: cell.savedTokens,
				recoveredTokens: cell.recoveredTokens,
				excessTokens: excess,
				keptShare: cell.savedTokens > 0 ? (cell.savedTokens - excess) / cell.savedTokens : null,
			};
		});
}

// ---------------------------------------------------------------------------
// Time cost and coverage
// ---------------------------------------------------------------------------

/**
 * The requests that did nothing but recover output applied cuts hid (every call they made recovered one), each with
 * those calls. The headline net, the economics table and the time cost all charge the cuts exactly these turns.
 */
export function cutRecoveryTurns(analysis: SessionAnalysis): Map<string, Call[]> {
	const byEntry = new Map<string, Call[]>();
	each(analysis.calls, call => {
		if (!call.entryId || !call.recovery?.source.result?.shortened) return;
		const calls = byEntry.get(call.entryId);
		if (calls) calls.push(call);
		else byEntry.set(call.entryId, [call]);
	});
	each(byEntry, ([entryId, calls]) => {
		if (calls.length !== calls[0].callsInTurn) byEntry.delete(entryId);
	});
	return byEntry;
}

/**
 * Agent time of the experiment sessions in the range: the model time of their requests, of the requests that did
 * nothing but fetch back cut output, and the time tool calls spent shaping.
 */
export function computeTimeCost(active: readonly SessionAnalysis[], cutoff: number): SpotlightTimeCost {
	const cell: SpotlightTimeCost = { agentMs: 0, fetchBackTurns: 0, fetchBackMs: 0, shapeMs: 0, share: null };
	each(active, analysis => {
		const requests = new Map(analysis.requests.map(request => [request.entryId, request]));
		each(analysis.requests, request => {
			if (request.timestamp >= cutoff) cell.agentMs += request.durationMs;
		});
		each(analysis.calls, call => {
			const result = call.result;
			if (result && result.timestamp >= cutoff) cell.shapeMs += result.shapeMs ?? 0;
		});
		each(cutRecoveryTurns(analysis).keys(), entryId => {
			const request = requests.get(entryId);
			if (!request || request.timestamp < cutoff) return;
			cell.fetchBackTurns++;
			cell.fetchBackMs += request.durationMs;
		});
	});
	cell.share = cell.agentMs > 0 ? (cell.fetchBackMs + cell.shapeMs) / cell.agentMs : null;
	return cell;
}

/**
 * Each tool's share of the tool output experiment sessions' models saw from their marker (and the range) on;
 * `shaped` marks the tools with evaluated results in the range.
 */
export function computeCoverage(
	database: Database,
	active: readonly SessionAnalysis[],
	cutoff: number,
	shaped: ReadonlySet<SpotlightTool>,
): SpotlightCoverageRow[] {
	const query = database.query<{ tool_name: string; calls: number; chars: number }, [string, number]>(
		`SELECT tool_name, COUNT(*) AS calls, TOTAL(result_chars) AS chars
		 FROM tool_calls WHERE session_file = ? AND timestamp >= ? GROUP BY tool_name`,
	);
	const byTool = new Map<string, { calls: number; chars: number }>();
	each(active, analysis => {
		each(query.all(analysis.session.session_file, Math.max(cutoff, analysis.session.marked_at)), row => {
			const entry = byTool.get(row.tool_name) ?? { calls: 0, chars: 0 };
			entry.calls += row.calls;
			entry.chars += row.chars;
			byTool.set(row.tool_name, entry);
		});
	});
	let total = 0;
	each(byTool.values(), entry => {
		total += entry.chars;
	});
	return [...byTool]
		.map(([tool, entry]) => ({
			tool,
			shaped: shaped.has(tool),
			calls: entry.calls,
			tokens: Math.round(entry.chars / CHARS_PER_TOKEN),
			share: total > 0 ? entry.chars / total : 0,
		}))
		.sort((a, b) => b.tokens - a.tokens || a.tool.localeCompare(b.tool));
}
