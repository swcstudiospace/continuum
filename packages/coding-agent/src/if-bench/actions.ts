/**
 * The character-array machine `continuum if-bench` drives.
 *
 * Every action is generated from its absolute index, so a run is fully
 * reproducible: turn N of a run with array length L always issues the same
 * tokens, and the expected result is computed locally by {@link applyActions}
 * rather than trusted from the model. Actions are encoded as single glyphs
 * ({@link encodeAction}) whose meaning lives only in the system prompt,
 * so the model cannot lean on natural-language paraphrase.
 */

import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Inclusive array-length bounds: `weave` needs an even split, `blocks` needs room for size 7. */
export const MIN_ARRAY_LENGTH = 8;
export const MAX_ARRAY_LENGTH = ALPHABET.length;

/** One machine instruction; positions are 1-based and inclusive. */
export type Action =
	| { kind: "swap"; first: number; second: number }
	| { kind: "rotate-left"; amount: number }
	| { kind: "rotate-right"; amount: number }
	| { kind: "reverse"; first: number; last: number }
	| { kind: "move"; from: number; to: number }
	| { kind: "swap-pairs" }
	| { kind: "odd-even" }
	| { kind: "reverse-blocks"; size: number }
	| { kind: "rotate-span"; first: number; last: number; amount: number }
	| { kind: "weave" };

/**
 * Opening state: `A..Z` truncated to `length` and shuffled by a fixed LCG.
 *
 * Scrambled on purpose — an alphabetical start lets a model reconstruct state
 * from memory instead of reading its own previous answer.
 *
 * @throws when `length` is odd or outside [{@link MIN_ARRAY_LENGTH}, {@link MAX_ARRAY_LENGTH}].
 */
export function initialArray(length: number): string {
	if (!Number.isInteger(length) || length < MIN_ARRAY_LENGTH || length > MAX_ARRAY_LENGTH) {
		throw new Error(`Array length must be an integer in [${MIN_ARRAY_LENGTH}, ${MAX_ARRAY_LENGTH}], got ${length}`);
	}
	if (length % 2 !== 0)
		throw new Error(`Array length must be even (the weave action splits it in half), got ${length}`);
	const chars = ALPHABET.slice(0, length).split("");
	let seed = 0x9e3779b9;
	{
		let i = chars.length - 1;
		const spin = (budget: number): Break | undefined => {
			if (!(i > 0)) return BREAK;
			seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
			const j = seed % (i + 1);
			[chars[i], chars[j]] = [chars[j]!, chars[i]!];

			i -= 1;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return chars.join("");
}

/**
 * The `count` actions starting at absolute index `start`.
 *
 * The kind cycles every 10 indices so each turn mixes local edits (swap, move)
 * with whole-array permutations (weave, odd-even) that invalidate every
 * remembered position.
 */
export function makeActions(length: number, start: number, count: number): Action[] {
	return Array.from({ length: count }, (_, offset) => action(length, start + offset));
}

function action(length: number, index: number): Action {
	const step = index + 1;
	switch (index % 10) {
		case 0: {
			const first = ((step * 5) % length) + 1;
			let second = ((step * 11 + 7) % length) + 1;
			if (first === second) second = (second % length) + 1;
			return { kind: "swap", first, second };
		}
		case 1:
			return { kind: "rotate-left", amount: ((step * 7) % (length - 1)) + 1 };
		case 2: {
			const first = ((step * 5) % (length - 1)) + 1;
			return { kind: "reverse", first, last: first + ((step * 3) % (length - first)) + 1 };
		}
		case 3: {
			const from = ((step * 11) % length) + 1;
			let to = ((step * 13 + 3) % length) + 1;
			if (from === to) to = (to % length) + 1;
			return { kind: "move", from, to };
		}
		case 4:
			return { kind: "rotate-right", amount: ((step * 9) % (length - 1)) + 1 };
		case 5:
			return { kind: "swap-pairs" };
		case 6:
			return { kind: "odd-even" };
		case 7:
			return { kind: "reverse-blocks", size: (step % 5) + 3 };
		case 8: {
			const first = ((step * 7) % (length - 1)) + 1;
			const last = first + ((step * 5) % (length - first)) + 1;
			return { kind: "rotate-span", first, last, amount: ((step * 3) % (last - first)) + 1 };
		}
		default:
			return { kind: "weave" };
	}
}

/** Run `actions` over `input` in order and return the resulting string. */
export function applyActions(input: string, actions: readonly Action[]): string {
	const chars = input.split("");
	each(actions, action => {
		switch (action.kind) {
			case "swap":
				[chars[action.first - 1], chars[action.second - 1]] = [chars[action.second - 1]!, chars[action.first - 1]!];
				break;
			case "rotate-left":
				chars.push(...chars.splice(0, action.amount));
				break;
			case "rotate-right":
				chars.unshift(...chars.splice(chars.length - action.amount, action.amount));
				break;
			case "reverse":
				chars.splice(
					action.first - 1,
					action.last - action.first + 1,
					...chars.slice(action.first - 1, action.last).reverse(),
				);
				break;
			case "move":
				chars.splice(action.to - 1, 0, chars.splice(action.from - 1, 1)[0]!);
				break;
			case "swap-pairs":
				{
					let index = 0;
					const spin2 = (budget2: number): Break | undefined => {
						if (!(index + 1 < chars.length)) return BREAK;
						[chars[index], chars[index + 1]] = [chars[index + 1]!, chars[index]!];

						index += 2;
						return budget2 === 0 ? undefined : spin2(budget2 - 1);
					};
					unfold(() => spin2(64));
				}
				break;
			case "odd-even": {
				const reordered: string[] = [];
				{
					let cursor = 0;
					const spin4 = (parity: number, budget3: number): Break | undefined => {
						if (!(parity < 2)) return BREAK;
						{
							let cursor2 = parity;
							const spin3 = (index: number, budget4: number): Break | undefined => {
								if (!(index < chars.length)) return BREAK;
								reordered.push(chars[index]!);
								if (budget4 === 0) {
									cursor2 = index + 2;
									return;
								}
								return spin3(index + 2, budget4 - 1);
							};
							unfold(() => spin3(cursor2, 64));
						}

						if (budget3 === 0) {
							cursor = parity + 1;
							return;
						}
						return spin4(parity + 1, budget3 - 1);
					};
					unfold(() => spin4(cursor, 64));
				}
				chars.splice(0, chars.length, ...reordered);
				break;
			}
			case "reverse-blocks":
				{
					let cursor3 = 0;
					const spin6 = (start: number, budget5: number): Break | undefined => {
						if (!(start < chars.length)) return BREAK;
						{
							let left = start;
							let right = Math.min(start + action.size, chars.length) - 1;
							{
								const spin5 = (budget6: number): Break | undefined => {
									if (!(left < right)) return BREAK;
									[chars[left], chars[right]] = [chars[right]!, chars[left]!];
									left += 1;
									right -= 1;

									return budget6 === 0 ? undefined : spin5(budget6 - 1);
								};
								unfold(() => spin5(64));
							}
						}
						if (budget5 === 0) {
							cursor3 = start + action.size;
							return;
						}
						return spin6(start + action.size, budget5 - 1);
					};
					unfold(() => spin6(cursor3, 64));
				}
				break;
			case "rotate-span":
				chars.splice(action.first - 1, 0, ...chars.splice(action.last - action.amount, action.amount));
				break;
			case "weave": {
				const half = chars.length / 2;
				const woven: string[] = [];
				{
					let cursor4 = 0;
					const spin7 = (index: number, budget7: number): Break | undefined => {
						if (!(index < half)) return BREAK;
						woven.push(chars[half + index]!, chars[index]!);
						if (budget7 === 0) {
							cursor4 = index + 1;
							return;
						}
						return spin7(index + 1, budget7 - 1);
					};
					unfold(() => spin7(cursor4, 64));
				}
				chars.splice(0, chars.length, ...woven);
				break;
			}
		}
	});
	return chars.join("");
}

/** Wire form of one action; the system prompt is the only place its glyph is defined. */
export function encodeAction(action: Action): string {
	switch (action.kind) {
		case "swap":
			return `⇄${action.first},${action.second}`;
		case "rotate-left":
			return `↶${action.amount}`;
		case "rotate-right":
			return `↷${action.amount}`;
		case "reverse":
			return `⌁${action.first},${action.last}`;
		case "move":
			return `↦${action.from},${action.to}`;
		case "swap-pairs":
			return "⨯";
		case "odd-even":
			return "≺";
		case "reverse-blocks":
			return `▥${action.size}`;
		case "rotate-span":
			return `⤵${action.first},${action.last},${action.amount}`;
		case "weave":
			return "⋈";
	}
}
