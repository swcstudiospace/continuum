import type { BacktrackMatch } from "./backtrack";
import { MAX_NODES } from "./nfa";
import type { ParsedPattern, RegexNode } from "./parse";
import type { RegexStream } from "./stream";
import {
	type Break,
	type Returned,
	BREAK,
	first as firstKernel,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

const NO_CAPTURES = new Int32Array(2).fill(-1);
const UNIT_COUNT = 0x10000;
const COMPLETE = -1;

type Anchor = "absolute" | "line";

function isLine(unit: number): boolean {
	return unit === 10 || unit === 13 || unit === 0x2028 || unit === 0x2029;
}

/** One exact literal, or a trie where every accepting path has the same width. */
class Block {
	constructor(
		readonly width: number,
		readonly first: string | undefined,
		private readonly matcher: string | ReadonlyMap<number, number>,
	) {}

	step(state: number, unit: number): number {
		const { matcher } = this;
		if (typeof matcher !== "string") return matcher.get(state * UNIT_COUNT + unit) ?? 0;
		if (matcher.charCodeAt(state) !== unit) return 0;
		return state + 1 === this.width ? COMPLETE : state + 1;
	}

	matchesAt(text: string, at: number): boolean {
		const { matcher } = this;
		if (typeof matcher === "string") return text.startsWith(matcher, at);
		let state = 0;
		{
			const end = at + this.width;
			const spin = (budget: number): Returned<boolean> | Break | undefined => {
				if (!(at < end)) return BREAK;
				state = matcher.get(state * UNIT_COUNT + text.charCodeAt(at)) ?? 0;
				if (state === 0) return returning(false);

				at++;
				return budget === 0 ? undefined : spin(budget - 1);
			};
			{
				const walked = unfold(() => spin(64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		return true;
	}
}

interface BlockPlan {
	block: Block;
	min: number;
	max: number;
	greedy: boolean;
	start: Anchor | undefined;
	end: Anchor | undefined;
	fixed: boolean;
}

export type { WideBlock };

/** Exact matching of a counted block, with no expansion proportional to either bound. */
class WideBlock {
	constructor(
		private readonly plan: BlockPlan,
		private readonly outerCaptures: number,
		private readonly groupCount: number,
	) {}

	test(text: string, from: number): boolean {
		return this.#search(text, from, false);
	}

	match(text: string, from: number): BacktrackMatch | undefined {
		return this.#search(text, from, true);
	}

	stream(): RegexStream {
		return new WideBlockStream(this.plan);
	}

	#search(text: string, from: number, capture: true): BacktrackMatch | undefined;
	#search(text: string, from: number, capture: false): boolean;
	#search(text: string, from: number, capture: boolean): BacktrackMatch | boolean | undefined {
		const { block, min, max, greedy, start, end, fixed } = this.plan;
		const miss = capture ? undefined : false;
		if (start === "absolute" && from !== 0) return miss;
		const { width } = block;
		const remaining = text.length - from;
		const available = Math.floor(remaining / width);
		if (available < min) return miss;
		if (end === "absolute") {
			// EOF fixes the alignment. A failed tail block rules out the entire
			// earlier run, regardless of where an unanchored match could start.
			if (fixed && (remaining % width !== 0 || available > max)) return miss;
			const limit = fixed ? available : Math.min(available, capture || start ? max : min);
			let count = 0;
			let at = text.length;
			{
				const spin2 = (budget2: number): Break | undefined => {
					if (!(count < limit && block.matchesAt(text, at - width))) return BREAK;
					count++;
					at -= width;

					return budget2 === 0 ? undefined : spin2(budget2 - 1);
				};
				unfold(() => spin2(64));
			}
			if (
				count < min ||
				(fixed && at !== from) ||
				(start === "line" && at !== 0 && !isLine(text.charCodeAt(at - 1)))
			) {
				return miss;
			}
			return capture ? this.#result(at, text.length) : true;
		}
		const lastStart = text.length - min * width;
		const wanted = end ? (fixed ? max + 1 : Infinity) : capture && greedy ? max : min;
		const needle = !fixed && min > 0 ? block.first : undefined;
		{
			let at = from;
			const spin4 = (budget3: number): Returned<BacktrackMatch | boolean | undefined> | Break | undefined => {
				if (!(at <= lastStart)) return BREAK;
				{
					if (needle !== undefined && at < lastStart) {
						at = text.indexOf(needle, at);
						if (at < 0 || at > lastStart) return returning(miss);
					}
					if (start === "line" && at !== 0 && !isLine(text.charCodeAt(at - 1))) {
						if (fixed) return returning(miss);
						at++;
						return budget3 === 0 ? undefined : spin4(budget3 - 1);
					}
					const limit = Math.min(wanted, Math.floor((text.length - at) / width));
					let count = 0;
					let edge = at;
					{
						const spin3 = (budget4: number): Break | undefined => {
							if (!(count < limit && block.matchesAt(text, edge))) return BREAK;
							count++;
							edge += width;

							return budget4 === 0 ? undefined : spin3(budget4 - 1);
						};
						unfold(() => spin3(64));
					}
					if (
						count >= min &&
						(!end || edge === text.length || (end === "line" && isLine(text.charCodeAt(edge))))
					) {
						if (count <= max) return returning(capture ? this.#result(at, edge) : true);
						// An unanchored start can slide to the earliest block boundary within max of the end.
						if (!fixed && !start) return returning(capture ? this.#result(edge - max * width, edge) : true);
					}
					if (fixed) return returning(miss);
					// The first code cannot occur inside any block. No skipped start can
					// outlast the run, and a line anchor cannot succeed inside it either.
					at = edge + 1;
				}
				return budget3 === 0 ? undefined : spin4(budget3 - 1);
			};
			{
				const walked1 = unfold(() => spin4(64));
				if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
			}
		}
		return miss;
	}

	#result(start: number, end: number): BacktrackMatch {
		if (this.groupCount === 0) return { start, end, registers: NO_CAPTURES };
		const registers = new Int32Array(2 * (this.groupCount + 1));
		registers[0] = registers[1] = -1;
		{
			let group = 1;
			const spin5 = (budget5: number): Break | undefined => {
				if (!(group <= this.outerCaptures)) return BREAK;
				registers[2 * group] = start;
				registers[2 * group + 1] = end;

				group++;
				return budget5 === 0 ? undefined : spin5(budget5 - 1);
			};
			unfold(() => spin5(64));
		}
		{
			let group = this.outerCaptures + 1;
			const spin6 = (budget6: number): Break | undefined => {
				if (!(group <= this.groupCount)) return BREAK;
				registers[2 * group] = start === end ? -1 : end - this.plan.block.width;
				registers[2 * group + 1] = start === end ? -1 : end;

				group++;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			};
			unfold(() => spin6(64));
		}
		return { start, end, registers };
	}
}

/** Keeps only the partial block, its saturated run count, and the preceding boundary. */
class WideBlockStream implements RegexStream {
	readonly #cap: number;
	#state = 0;
	#count = 0;
	#startsHere = true;
	#found: boolean;
	#dead = false;

	constructor(private readonly plan: BlockPlan) {
		const { fixed, start, end, min, max } = plan;
		// Only a constrained start needs to distinguish a run longer than max.
		this.#cap = end && (fixed || start) && max !== Infinity ? max + 1 : Math.max(1, min);
		this.#found = !end && min === 0;
	}

	get matched(): boolean {
		return this.#found || (!this.#dead && this.#acceptsBoundary());
	}

	push(chunk: string): void {
		if (this.#found || this.#dead) return;
		const { block, min, max, start, end, fixed } = this.plan;
		const trackLines = start === "line" || end === "line";
		{
			let index = 0;
			{
				const walked2 = unfold(() => {
					if (!(index < chunk.length)) return BREAK;
					const unit = chunk.charCodeAt(index);
					const line = trackLines && isLine(unit);
					if (end === "line" && line && this.#acceptsBoundary()) {
						this.#found = true;
						return returning(undefined);
					}
					const state = this.#state;
					let next = state || this.#count || this.#startsHere ? block.step(state, unit) : 0;
					if (next === 0) {
						if (fixed) {
							this.#dead = true;
							return returning(undefined);
						}
						// A failed partial block has no interior starts before this unit.
						if (state !== 0 && this.#startsHere) next = block.step(0, unit);
						this.#count = 0;
					}
					this.#startsHere = !fixed && (start !== "line" || line);
					if (next === COMPLETE) {
						this.#state = 0;
						if (this.#count < this.#cap) this.#count++;
						if (fixed && this.#count > max) {
							this.#dead = true;
							return returning(undefined);
						}
						if (!end && this.#count >= min) {
							this.#found = true;
							return returning(undefined);
						}
					} else {
						this.#state = next;
					}

					index++;
				});
				if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
			}
		}
	}

	#acceptsBoundary(): boolean {
		const { min, max } = this.plan;
		return (
			(min === 0 && this.#startsHere) ||
			(this.#state === 0 && this.#count !== 0 && this.#count >= min && this.#count <= max)
		);
	}
}

function walkLiteral(node: RegexNode, ignoreCase: boolean, unit: (code: number) => boolean): boolean {
	switch (node.type) {
		case "unit":
			return (
				node.code !== undefined && node.set === undefined && !(node.ignoreCase ?? ignoreCase) && unit(node.code)
			);
		case "seq":
			{
				const walked3 = firstKernel(node.items, (item): Returned<boolean> | undefined => {
					if (!walkLiteral(item, ignoreCase, unit)) return returning(false);
				});
				if (walked3) return walked3.value;
			}
			return true;
		case "group":
			return node.capture === undefined && walkLiteral(node.body, ignoreCase, unit);
		default:
			return false;
	}
}

/**
 * Equal-width branches give the same subsequent boundary and captures.
 * Searching starts must synchronize: a branch's first unit cannot occur
 * inside any branch. Line-free bodies likewise keep `m` anchors at run edges.
 */
export function compileWideBlock(
	pattern: ParsedPattern,
	flags: { sticky: boolean; multiline: boolean; ignoreCase: boolean },
): WideBlock | undefined {
	let node = pattern.root;
	let outerCaptures = 0;
	let start: Anchor | undefined;
	let end: Anchor | undefined;
	const repeat = unfold((): Returned<undefined> | Extract<RegexNode, { type: "repeat" }> | undefined => {
		if (node.type === "repeat") return node;
		if (node.type === "group") {
			if (node.capture !== undefined) outerCaptures++;
			node = node.body;
			return;
		}
		if (node.type !== "seq" || node.items.length < 2 || node.items.length > 3) return returning(undefined);
		let left = 0;
		let right = node.items.length - 1;
		const first = node.items[left]!;
		const last = node.items[right]!;
		if (!start && first.type === "assert" && first.kind === "start") {
			start = (first.multiline ?? flags.multiline) ? "line" : "absolute";
			left++;
		}
		if (!end && last.type === "assert" && last.kind === "end") {
			end = (last.multiline ?? flags.multiline) ? "line" : "absolute";
			right--;
		}
		if (left !== right) return returning(undefined);
		node = node.items[left]!;
	});
	if ("value" in repeat) return repeat.value;
	const { min, max, greedy } = repeat;
	if (
		!Number.isInteger(min) ||
		min > 0x7fffffff ||
		(max !== Infinity && (!Number.isInteger(max) || max > 0x7fffffff))
	) {
		return undefined;
	}
	let wrapped = repeat.body;
	const body = unfold(() => {
		if (wrapped.type !== "group") return wrapped;
		wrapped = wrapped.body;
	});
	if (body.type !== "seq" && body.type !== "alt") return undefined;
	const first = body.type === "alt" ? body.options[0]! : body;
	const lines = start === "line" || end === "line";
	const fixed = flags.sticky || start === "absolute";
	// Unicode lone surrogates carry boundary assertions, so they are not exact literals here.
	let width = 0;
	if (
		!walkLiteral(first, flags.ignoreCase, code => {
			width++;
			return !(lines && isLine(code));
		}) ||
		width === 0
	) {
		return undefined;
	}
	const branches = body.type === "alt" ? body.options.length : 1;
	const available = MAX_NODES - 1 - Number(!!start) - Number(!!end) - (max === Infinity ? 1 : max - min);
	const copies = max === Infinity ? min + 1 : max;
	if (copies <= Math.floor(available / (width * branches + branches - 1))) return undefined;

	let block: Block;
	if (body.type === "seq") {
		let literal = "";
		walkLiteral(body, flags.ignoreCase, code => {
			literal += String.fromCharCode(code);
			return true;
		});
		const lead = literal[0]!;
		if (!fixed && literal.includes(lead, 1)) return undefined;
		block = new Block(width, lead, literal);
	} else {
		const edges = new Map<number, number>();
		let states = 0;
		let lead: number | undefined;
		{
			let cursor = 0;
			const spin9 = (index: number, budget9: number): Returned<WideBlock | undefined> | Break | undefined => {
				if (!(index < body.options.length)) return BREAK;
				let state = 0;
				let offset = 0;
				if (
					!walkLiteral(body.options[index]!, flags.ignoreCase, code => {
						if (offset === width || (lines && isLine(code))) return false;
						if (offset++ === 0) {
							if (index === 0) lead = code;
							else if (code !== lead) lead = undefined;
						}
						const key = state * UNIT_COUNT + code;
						const next = edges.get(key);
						if (next !== undefined) state = next;
						else edges.set(key, (state = offset === width ? COMPLETE : ++states));
						return true;
					}) ||
					offset !== width
				) {
					return returning(undefined);
				}

				if (budget9 === 0) {
					cursor = index + 1;
					return;
				}
				return spin9(index + 1, budget9 - 1);
			};
			{
				const walked5 = unfold(() => spin9(cursor, 64));
				if (walked5 !== undefined && walked5 !== BREAK) return walked5.value;
			}
		}
		if (!fixed) {
			{
				const walked6 = firstKernel(edges.keys(), (key): Returned<WideBlock | undefined> | undefined => {
					if (key >= UNIT_COUNT && edges.has(key % UNIT_COUNT)) return returning(undefined);
				});
				if (walked6) return walked6.value;
			}
		}
		block = new Block(width, lead === undefined ? undefined : String.fromCharCode(lead), edges);
	}
	return new WideBlock(
		{ block, min, max, greedy, start, end, fixed },
		outerCaptures,
		Math.max(0, pattern.groups.length - 1),
	);
}
