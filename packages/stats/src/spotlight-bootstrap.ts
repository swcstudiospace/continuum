/**
 * Seeded session-clustered bootstrap for the Spotlight dashboard's estimates: 1000 resamples (seeded per key, so
 * every request returns the same interval), 5th and 95th percentiles, no interval under 3 sessions.
 */

import { seededRandom } from "@swcstudio/continuum-utils/seeded-random";
import type { SpotlightEstimate } from "./shared-types";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const BOOTSTRAP_RESAMPLES = 1000;
/** Fewest sessions an interval is drawn from. */
export const BOOTSTRAP_MIN_SESSIONS = 3;

/** Linear-interpolated quantile `p` of ascending `sorted` (non-empty). */
export function quantile(sorted: ArrayLike<number>, p: number): number {
	const at = (sorted.length - 1) * p;
	const lo = Math.floor(at);
	const hi = Math.ceil(at);
	return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/**
 * The 90% interval of a statistic over seeded resamples: `resample` draws its own resample of the sessions with
 * `random` (uniform in [0, 1)) and returns the statistic, or null when the resample cannot define it.
 */
export function bootstrapInterval(
	key: string,
	resample: (random: () => number) => number | null,
): Pick<SpotlightEstimate, "lo" | "hi"> {
	const random = seededRandom(Bun.hash.crc32(key));
	const samples: number[] = [];
	{
		let cursor = 0;
		const spin = (r: number, budget: number): Break | undefined => {
			if (!(r < BOOTSTRAP_RESAMPLES)) return BREAK;
			const sample = resample(random);
			if (sample !== null && Number.isFinite(sample)) samples.push(sample);

			if (budget === 0) {
				cursor = r + 1;
				return;
			}
			return spin(r + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return percentileInterval(samples);
}

/** 5th and 95th percentiles of bootstrap samples (sorted in place); null without any. */
export function percentileInterval(samples: number[] | Float64Array): Pick<SpotlightEstimate, "lo" | "hi"> {
	if (samples.length === 0) return { lo: null, hi: null };
	samples.sort((a, b) => a - b);
	return { lo: quantile(samples, 0.05), hi: quantile(samples, 0.95) };
}

/**
 * A joint bootstrap: one array of {@link BOOTSTRAP_RESAMPLES} seeded resample rounds that several statistics share.
 * `round` draws one resample with `random` and stores each statistic of it at index `r` of that statistic's array
 * (made by {@link jointSamples}); {@link percentileInterval} then turns every array into its interval. One pass
 * replaces a {@link bootstrapInterval} per statistic.
 */
export function bootstrapRounds(key: string, round: (random: () => number, r: number) => void): void {
	const random = seededRandom(Bun.hash.crc32(key));
	{
		let cursor2 = 0;
		const spin2 = (r: number, budget2: number): Break | undefined => {
			if (!(r < BOOTSTRAP_RESAMPLES)) return BREAK;
			round(random, r);
			if (budget2 === 0) {
				cursor2 = r + 1;
				return;
			}
			return spin2(r + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
}

/** One statistic's samples for {@link bootstrapRounds}. */
export function jointSamples(): Float64Array {
	return new Float64Array(BOOTSTRAP_RESAMPLES);
}

/** Ratio of sums over sessions (`[numerator, denominator]` per session) with its bootstrap interval. */
export function bootstrapRatio(pairs: readonly (readonly [number, number])[], key: string): SpotlightEstimate {
	let num = 0;
	let den = 0;
	each(pairs, ([a, b]) => {
		num += a;
		den += b;
	});
	const value = pairs.length > 0 && den > 0 ? num / den : null;
	if (value === null || pairs.length < BOOTSTRAP_MIN_SESSIONS) return { value, lo: null, hi: null };
	return {
		value,
		...bootstrapInterval(key, random => {
			let sampleNum = 0;
			let sampleDen = 0;
			{
				let cursor3 = 0;
				const spin3 = (i: number, budget3: number): Break | undefined => {
					if (!(i < pairs.length)) return BREAK;
					const [a, b] = pairs[Math.floor(random() * pairs.length)];
					sampleNum += a;
					sampleDen += b;

					if (budget3 === 0) {
						cursor3 = i + 1;
						return;
					}
					return spin3(i + 1, budget3 - 1);
				};
				unfold(() => spin3(cursor3, 64));
			}
			return sampleDen > 0 ? sampleNum / sampleDen : null;
		}),
	};
}
