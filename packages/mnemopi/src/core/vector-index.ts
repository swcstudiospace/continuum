import { vectorIndexTopK } from "@swcstudio/continuum-natives";
import { type Break, type Returned, BREAK, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface ExactVectorSearchHit<TId> {
	id: TId;
	score: number;
}

export interface ExactVectorIndex<TId> {
	readonly ids: readonly TId[];
	readonly matrix: Float32Array;
	readonly dimensions: number;
	readonly count: number;
}

export function searchExactVectorIndex<TId>(
	index: ExactVectorIndex<TId>,
	query: readonly number[],
	limit: number,
): ExactVectorSearchHit<TId>[] {
	const k = Math.max(0, Math.trunc(limit));
	if (k === 0 || index.count === 0 || index.dimensions === 0 || query.length === 0) return [];

	let queryNormSq = 0;
	{
		const walked = first(query, (value): Returned<ExactVectorSearchHit<TId>[]> | undefined => {
			if (!Number.isFinite(value)) return returning([]);
			queryNormSq += value * value;
		});
		if (walked) return walked.value;
	}
	if (queryNormSq <= 0) return [];
	// Native batch kernel: one N-API crossing scores every row and ranks the
	// top k with the same stable ordering as the TS sort. TS guards above
	// (finite query, positive norm, non-empty index) are preserved. Clamp k to
	// the row count before the u32 boundary: Infinity or >= 2**32 would
	// otherwise wrap (ToUint32) and return no hits.
	const topK = vectorIndexTopK(index.matrix, index.dimensions, Float64Array.from(query), Math.min(k, index.count));
	const hits: ExactVectorSearchHit<TId>[] = [];
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < topK.indices.length)) return BREAK;
			const row = topK.indices[i] ?? 0;
			hits.push({ id: index.ids[row] as TId, score: topK.scores[i] ?? 0 });

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return hits;
}
