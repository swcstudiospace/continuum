/** Cumulative row positions for the app-owned fullscreen transcript (separators belong to the block below). */
import type { UiNode } from "../node";
import { type Accessor, computed, createRoot, onCleanup, signal, untrack } from "../reactive";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface TranscriptEntry {
	readonly node: UiNode;
	readonly top: number;
	readonly lead: number;
	readonly index: number;
	readonly size: number;
}

/** One immutable layout of the transcript; {@link transcriptIndex} builds them incrementally. */
export class TranscriptDocument {
	readonly #entries: readonly TranscriptEntry[];
	#byNode: Map<UiNode, TranscriptEntry> | undefined;

	/** `entries` in transcript order (ascending `top`) spanning `rows` rows; `lines` paints a node's rows. */
	constructor(
		readonly lines: (node: UiNode) => readonly string[],
		entries: readonly TranscriptEntry[],
		readonly rows: number,
	) {
		this.#entries = entries;
	}

	entry(node: UiNode): TranscriptEntry | undefined {
		if (!this.#byNode) {
			this.#byNode = new Map();
			each(this.#entries, entry => {
				this.#byNode!.set(entry.node, entry);
			});
		}
		return this.#byNode.get(node);
	}

	at(row: number): TranscriptEntry | undefined {
		const entries = this.#entries;
		if (row < 0 || row >= this.rows) return undefined;
		let lo = 0;
		let hi = entries.length;
		{
			const spin = (budget: number): Break | undefined => {
				if (!(lo + 1 < hi)) return BREAK;
				const mid = (lo + hi) >>> 1;
				if (entries[mid]!.top <= row) lo = mid;
				else hi = mid;

				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		return entries[lo];
	}

	line(row: number): string {
		const entry = this.at(row);
		return entry ? (this.lines(entry.node)[row - entry.top - entry.lead] ?? "") : "";
	}
}

export interface TranscriptIndex {
	readonly width: number;
	read(): TranscriptDocument;
	dispose(): void;
}

const CHUNK_SIZE = 64;

interface NodeSlot {
	readonly node: UiNode;
	index: number;
	lastHeight: number;
	lastAbove: UiNode | undefined;
	lastLead: number;
	readonly height: Accessor<number>;
	lead: Accessor<number>;
	resetLead(above: UiNode | undefined): void;
	dispose(): void;
}

interface ChunkNode {
	readonly check: Accessor<number>;
	readonly bump: () => void;
	readonly dispose: () => void;
	dirtyAt: number;
	rev: number;
}

/** Scrolling reads the same cached index. Content/style-only updates do not invalidate the height prefix. */
export function transcriptIndex(
	width: number,
	main: Accessor<readonly UiNode[]>,
	lines: (node: UiNode) => readonly string[],
	separator: (above: UiNode, below: UiNode) => number,
): TranscriptIndex {
	return createRoot(dispose => {
		// The live layout; every `read` that changed it hands out a copy, so a painted snapshot never moves.
		const entries: TranscriptEntry[] = [];
		let rows = 0;

		const slots = new Map<UiNode, NodeSlot>();
		const chunks: ChunkNode[] = [];
		onCleanup(() => {
			each(chunks, chunk => {
				chunk.dispose();
			});
			chunks.length = 0;
			each(slots.values(), slot => {
				slot.dispose();
			});
			slots.clear();
		});

		let prevNodes: readonly UiNode[] = [];
		let dirtyFrom = 0;

		const createSlot = (node: UiNode, index: number): NodeSlot =>
			createRoot(disposeSlot => {
				const height = computed(() => lines(node).length);
				const nonEmpty = computed(() => height() > 0);
				let leadDispose: (() => void) | undefined;
				const buildLead = (above: UiNode | undefined): Accessor<number> => {
					leadDispose?.();
					if (above === undefined) {
						leadDispose = undefined;
						return () => 0;
					}
					return createRoot(disposeLead => {
						leadDispose = disposeLead;
						return computed(() => (nonEmpty() ? separator(above, node) : 0));
					});
				};
				const slot: NodeSlot = {
					node,
					index,
					lastHeight: -1,
					lastAbove: undefined,
					lastLead: 0,
					height,
					lead: () => 0,
					resetLead(above) {
						slot.lastAbove = above;
						slot.lead = buildLead(above);
					},
					dispose() {
						leadDispose?.();
						leadDispose = undefined;
						disposeSlot();
					},
				};
				return slot;
			});

		const createChunk = (chunkIdx: number): ChunkNode =>
			createRoot(disposeChunk => {
				const resubSig = signal(0);
				const chunk: ChunkNode = {
					dirtyAt: Number.POSITIVE_INFINITY,
					rev: 0,
					bump: () => resubSig.set(resubSig.peek() + 1),
					dispose: disposeChunk,
					check: computed(() => {
						resubSig();
						const nodes = prevNodes;
						const start = chunkIdx * CHUNK_SIZE;
						const end = Math.min(nodes.length, start + CHUNK_SIZE);
						let changed = false;
						{
							let cursor = start;
							const spin2 = (i: number, budget2: number): Break | undefined => {
								if (!(i < end)) return BREAK;
								const slot = slots.get(nodes[i]!)!;
								const h = slot.height();
								const l = slot.lead();
								if (h !== slot.lastHeight || l !== slot.lastLead) {
									if (i < chunk.dirtyAt) chunk.dirtyAt = i;
									changed = true;
								}

								if (budget2 === 0) {
									cursor = i + 1;
									return;
								}
								return spin2(i + 1, budget2 - 1);
							};
							unfold(() => spin2(cursor, 64));
						}
						if (changed) chunk.rev++;
						return chunk.rev;
					}),
				};
				return chunk;
			});

		const syncMain = computed(
			() => {
				const next = main();
				const len = Math.min(prevNodes.length, next.length);
				let diffAt = 0;
				{
					const spin3 = (budget3: number): Break | undefined => {
						if (!(diffAt < len && prevNodes[diffAt] === next[diffAt])) return BREAK;
						diffAt++;
						return budget3 === 0 ? undefined : spin3(budget3 - 1);
					};
					unfold(() => spin3(64));
				}

				if (diffAt < prevNodes.length || diffAt < next.length) {
					if (diffAt < prevNodes.length) {
						const keptTail = new Set<UiNode>();
						{
							let cursor2 = diffAt;
							const spin4 = (i: number, budget4: number): Break | undefined => {
								if (!(i < next.length)) return BREAK;
								keptTail.add(next[i]!);
								if (budget4 === 0) {
									cursor2 = i + 1;
									return;
								}
								return spin4(i + 1, budget4 - 1);
							};
							unfold(() => spin4(cursor2, 64));
						}
						{
							let cursor3 = diffAt;
							const spin5 = (i: number, budget5: number): Break | undefined => {
								if (!(i < prevNodes.length)) return BREAK;
								const old = prevNodes[i]!;
								if (!keptTail.has(old)) {
									const oldSlot = slots.get(old);
									if (oldSlot) {
										oldSlot.dispose();
										slots.delete(old);
									}
								}

								if (budget5 === 0) {
									cursor3 = i + 1;
									return;
								}
								return spin5(i + 1, budget5 - 1);
							};
							unfold(() => spin5(cursor3, 64));
						}
					}
					{
						let cursor4 = diffAt;
						const spin6 = (i: number, budget6: number): Break | undefined => {
							if (!(i < next.length)) return BREAK;
							const node = next[i]!;
							let slot = slots.get(node);
							if (!slot) {
								slot = createSlot(node, i);
								slots.set(node, slot);
							} else {
								slot.index = i;
							}

							if (budget6 === 0) {
								cursor4 = i + 1;
								return;
							}
							return spin6(i + 1, budget6 - 1);
						};
						unfold(() => spin6(cursor4, 64));
					}
					prevNodes = next;
					const neededChunks = Math.ceil(next.length / CHUNK_SIZE);
					{
						const spin7 = (budget7: number): Break | undefined => {
							if (!(chunks.length > neededChunks)) return BREAK;
							chunks.pop()!.dispose();
							return budget7 === 0 ? undefined : spin7(budget7 - 1);
						};
						unfold(() => spin7(64));
					}
					{
						const spin8 = (budget8: number): Break | undefined => {
							if (!(chunks.length < neededChunks)) return BREAK;
							chunks.push(createChunk(chunks.length));
							return budget8 === 0 ? undefined : spin8(budget8 - 1);
						};
						unfold(() => spin8(64));
					}
					const firstAffectedChunk = Math.floor(diffAt / CHUNK_SIZE);
					{
						let cursor5 = firstAffectedChunk;
						const spin9 = (c: number, budget9: number): Break | undefined => {
							if (!(c < chunks.length)) return BREAK;
							chunks[c]!.bump();
							if (budget9 === 0) {
								cursor5 = c + 1;
								return;
							}
							return spin9(c + 1, budget9 - 1);
						};
						unfold(() => spin9(cursor5, 64));
					}
					if (diffAt < dirtyFrom) dirtyFrom = diffAt;
				}
				return next;
			},
			{ equals: false },
		);

		const read = computed(
			() => {
				const nodes = syncMain();
				{
					let cursor6 = 0;
					const spin10 = (c: number, budget10: number): Break | undefined => {
						if (!(c < chunks.length)) return BREAK;
						const chunk = chunks[c]!;
						chunk.check();
						if (chunk.dirtyAt < dirtyFrom) dirtyFrom = chunk.dirtyAt;

						if (budget10 === 0) {
							cursor6 = c + 1;
							return;
						}
						return spin10(c + 1, budget10 - 1);
					};
					unfold(() => spin10(cursor6, 64));
				}
				if (dirtyFrom < Number.POSITIVE_INFINITY) {
					const from = dirtyFrom;
					dirtyFrom = Number.POSITIVE_INFINITY;
					const firstAffectedChunk = Math.floor(from / CHUNK_SIZE);
					{
						let c = firstAffectedChunk;
						const spin11 = (budget11: number): Break | undefined => {
							if (!(c < chunks.length)) return BREAK;
							chunks[c]!.dirtyAt = Number.POSITIVE_INFINITY;

							c++;
							return budget11 === 0 ? undefined : spin11(budget11 - 1);
						};
						unfold(() => spin11(64));
					}
					{
						const spin12 = (budget12: number): Break | undefined => {
							if (!(entries.length > 0 && entries[entries.length - 1]!.index >= from)) return BREAK;
							entries.pop();
							return budget12 === 0 ? undefined : spin12(budget12 - 1);
						};
						unfold(() => spin12(64));
					}
					const lastEntry = entries.length > 0 ? entries[entries.length - 1] : undefined;
					let top = lastEntry ? lastEntry.top + lastEntry.size : 0;
					let above = lastEntry?.node;
					let leadResetFrom = Number.POSITIVE_INFINITY;
					{
						let cursor7 = from;
						const spin13 = (i: number, budget13: number): Break | undefined => {
							if (!(i < nodes.length)) return BREAK;
							const node = nodes[i]!;
							const slot = slots.get(node)!;
							const count = untrack(slot.height);
							slot.lastHeight = count;
							if (count === 0) {
								if (slot.lastAbove !== undefined) {
									slot.resetLead(undefined);
									if (i < leadResetFrom) leadResetFrom = i;
								}
								slot.lastLead = 0;
								{
									if (budget13 === 0) {
										cursor7 = i + 1;
										return;
									}
									return spin13(i + 1, budget13 - 1);
								}
							}
							if (slot.lastAbove !== above) {
								slot.resetLead(above);
								if (i < leadResetFrom) leadResetFrom = i;
							}
							const lead = untrack(slot.lead);
							slot.lastLead = lead;
							entries.push({ node, top, lead, index: i, size: count + lead });
							top += lead + count;
							above = node;

							if (budget13 === 0) {
								cursor7 = i + 1;
								return;
							}
							return spin13(i + 1, budget13 - 1);
						};
						unfold(() => spin13(cursor7, 64));
					}
					rows = top;
					if (leadResetFrom < Number.POSITIVE_INFINITY) {
						const firstResetChunk = Math.floor(leadResetFrom / CHUNK_SIZE);
						{
							let c = firstResetChunk;
							const spin14 = (budget14: number): Break | undefined => {
								if (!(c < chunks.length)) return BREAK;
								chunks[c]!.dispose();
								const rebuilt = createChunk(c);
								chunks[c] = rebuilt;
								rebuilt.check();

								c++;
								return budget14 === 0 ? undefined : spin14(budget14 - 1);
							};
							unfold(() => spin14(64));
						}
					}
				}
				return new TranscriptDocument(lines, entries.slice(), rows);
			},
			{ equals: false },
		);

		return { width, read, dispose };
	});
}
