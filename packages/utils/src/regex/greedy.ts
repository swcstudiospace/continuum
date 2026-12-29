import type { CharClasses } from "./nfa";
import type { RegexNode } from "./parse";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Bound speculative work before handing a candidate back to the memoized VM. */
const MAX_UNITS = 128;
const MAX_RETRIES = 8;
const MAX_STEPS = 64;
const START_WINDOW = 64;
const DONE = -1;
const UNSUPPORTED = -2;

/** Replay did not resolve a match within its speculative budget. */
export const REPLAY_LIMIT = -2;

interface Run {
	type: "run";
	members: Uint8Array;
	min: number;
	max: number;
	next: number;
	retry: boolean;
	/** First unit of an overlapping literal suffix, or -1 without one. */
	retryUnit: number;
}

type Step =
	| Run
	| { type: "literal"; text: string; next: number }
	| { type: "save"; register: number; next: number }
	| { type: "choice"; next: number; other: number };

interface Needle {
	text: string;
	/** Single run before a required delimiter; absent for a literal prefix. */
	leading?: Run;
	/** Replay can skip the known prefix when it contains no capture writes. */
	resume: number | undefined;
}

/**
 * Resolves short matches made of character runs and ordered alternatives.
 * One choice point can represent every shorter length of a greedy run. Choice
 * points restore captures before retrying; a budget exit defers to the full VM.
 */
export class GreedyRuns {
	readonly #classes: CharClasses;
	readonly #steps: readonly Step[];
	readonly #entry: number;
	readonly #needle: Needle | undefined;
	readonly #starts: Uint8Array | undefined;
	/** Continuation, position, minimum position, and undo length. */
	readonly #choices: Int32Array;
	/** Saved register and its old value. */
	readonly #undo: Int32Array | undefined;
	/** Where {@link #step} left a replay longer than one budget. */
	readonly #paused = { pc: 0, at: 0, depth: 0, saved: 0, retries: 0 };

	private constructor(
		classes: CharClasses,
		steps: Step[],
		entry: number,
		{ branched, captures }: { branched: boolean; captures: boolean },
	) {
		this.#classes = classes;
		this.#steps = steps;
		this.#entry = entry;
		this.#needle = startNeedle(steps, entry, classes);
		this.#starts = branched && !this.#needle ? startClasses(steps, entry, classes) : undefined;
		this.#choices = new Int32Array(steps.length * 4);
		this.#undo = branched && captures ? new Int32Array(steps.length * 2) : undefined;
	}

	/** Builds bounded replay for greedy unit repetitions and non-repeated groups. */
	static compile(root: RegexNode, classes: CharClasses): GreedyRuns | undefined {
		const steps: Step[] = [];
		let branched = false;
		let captures = false;
		const add = (step: Step): number => (steps.length < MAX_STEPS ? steps.push(step) - 1 : UNSUPPORTED);
		const run = (node: RegexNode, min: number, max: number, next: number): number => {
			if (min > MAX_UNITS) return UNSUPPORTED;
			const members = classes.sets[classes.setOf(node)]!;
			const alphabet = classes.alphabet;
			if (min === 1 && max === 1) {
				const unit = alphabet.singleUnit(members);
				if (unit !== undefined) {
					const tail = steps[next];
					const char = String.fromCharCode(unit);
					return tail?.type === "literal"
						? add({ type: "literal", text: char + tail.text, next: tail.next })
						: add({ type: "literal", text: char, next });
				}
			}
			const suffix = steps[afterSaves(steps, next)];
			// Giving back a unit cannot help if the next required step rejects it.
			const unit = suffix?.type === "literal" ? suffix.text.charCodeAt(0) : -1;
			const retry =
				min !== max &&
				suffix !== undefined &&
				(unit >= 0
					? members[alphabet.classOf(unit)] !== 0
					: suffix.type !== "run" ||
						suffix.min === 0 ||
						members.some((member, id) => member !== 0 && suffix.members[id] !== 0));
			return add({ type: "run", members, min, max, next, retry, retryUnit: retry ? unit : -1 });
		};
		const visit = (node: RegexNode, next: number): number => {
			if (next === UNSUPPORTED) return UNSUPPORTED;
			switch (node.type) {
				case "unit":
					return run(node, 1, 1, next);
				case "repeat":
					return node.greedy && node.body.type === "unit" ? run(node.body, node.min, node.max, next) : UNSUPPORTED;
				case "seq": {
					let at = next;
					{
						let cursor = node.items.length - 1;
						const spin = (i: number, budget: number): Break | undefined => {
							if (!(i >= 0 && at !== UNSUPPORTED)) return BREAK;
							at = visit(node.items[i]!, at);
							if (budget === 0) {
								cursor = i - 1;
								return;
							}
							return spin(i - 1, budget - 1);
						};
						unfold(() => spin(cursor, 64));
					}
					return at;
				}
				case "alt": {
					branched = true;
					let other = visit(node.options[node.options.length - 1]!, next);
					{
						let cursor2 = node.options.length - 2;
						const spin2 = (i: number, budget2: number): Break | undefined => {
							if (!(i >= 0 && other !== UNSUPPORTED)) return BREAK;
							const preferred = visit(node.options[i]!, next);
							other = preferred === UNSUPPORTED ? UNSUPPORTED : add({ type: "choice", next: preferred, other });

							if (budget2 === 0) {
								cursor2 = i - 1;
								return;
							}
							return spin2(i - 1, budget2 - 1);
						};
						unfold(() => spin2(cursor2, 64));
					}
					return other;
				}
				case "group": {
					if (node.capture === undefined) return visit(node.body, next);
					captures = true;
					const register = 2 * node.capture;
					const body = visit(node.body, add({ type: "save", register: register + 1, next }));
					return body === UNSUPPORTED ? UNSUPPORTED : add({ type: "save", register, next: body });
				}
				default:
					return UNSUPPORTED;
			}
		};
		const entry = visit(root, DONE);
		return entry >= 0 ? new GreedyRuns(classes, steps, entry, { branched, captures }) : undefined;
	}

	/** Returns the replay end, -1 for no match, or REPLAY_LIMIT. On a match or limit, writes the start. */
	probe(text: string, from: number, registers: Int32Array, startOut: Int32Array): number {
		return this.#attempt(text, from, registers, startOut, 0);
	}

	/** {@link probe} from the `attempts`th false lead on. */
	#attempt(text: string, from: number, registers: Int32Array, startOut: Int32Array, attempts: number): number {
		// Try a few false leads before handing the rest of the search to the VM.
		if (attempts < 3) {
			const needle = this.#needle;
			let start: number | undefined;
			let at = 0;
			let pc = this.#entry;
			if (needle) {
				const found = text.indexOf(needle.text, from);
				if (found < 0) return -1;
				const lead = needle.leading ? this.#leadingStart(text, from, found, needle.leading) : found;
				if (lead >= 0) {
					start = at = lead;
					if (needle.resume !== undefined) {
						// The prefix matched and any leading run cannot cross the
						// delimiter. Neither has choices for replay to retry.
						at = found + needle.text.length;
						pc = needle.resume;
					}
				}
			} else if (this.#starts) {
				const limit = Math.min(text.length, from + START_WINDOW);
				const { blockIndex, blocks } = this.#classes.alphabet;
				const found = spanEnd(text, from, limit, this.#starts, blocks, blockIndex, false);
				if (found < limit) start = at = found;
				else if (limit === text.length) return -1;
			}
			if (start !== undefined) {
				const end = this.#replay(text, start, registers, at, pc);
				if (end !== -1) {
					startOut[0] = start;
					return end;
				}
				return this.#attempt(text, start + 1, registers, startOut, attempts + 1);
			}
		}
		startOut[0] = from;
		return REPLAY_LIMIT;
	}

	#leadingStart(text: string, from: number, found: number, { min, max, members }: Run): number {
		const { blockIndex, blocks } = this.#classes.alphabet;
		const earliest = Math.max(from, found - max);
		const stop = Math.max(earliest, found - MAX_UNITS);
		const start = spanStart(text, found, stop, members, blocks, blockIndex);
		return (start === stop && stop > earliest) || found - start < min ? -1 : start;
	}

	/** Fills captures on success; -1 means no match, {@link REPLAY_LIMIT} means undecided. */
	match(text: string, start: number, registers: Int32Array): number {
		return this.#replay(text, start, registers, start, this.#entry);
	}

	#replay(text: string, start: number, registers: Int32Array, at: number, pc: number): number {
		const stop = Math.min(text.length, start + MAX_UNITS);
		if (at > stop && stop < text.length) return REPLAY_LIMIT;
		if (this.#undo) registers.fill(-1);
		const result = this.#step(text, stop, registers, pc, at, 0, 0, MAX_RETRIES, STEP_BUDGET);
		if (result !== PAUSED) return result;
		return unfold(() => {
			const { pc, at, depth, saved, retries } = this.#paused;
			const next = this.#step(text, stop, registers, pc, at, depth, saved, retries, STEP_BUDGET);
			return next === PAUSED ? undefined : next;
		});
	}

	/**
	 * Runs replay steps, passing the state along so a replay allocates nothing. After `budget` steps
	 * the state is left in `#paused` and {@link PAUSED} is returned.
	 */
	#step(
		text: string,
		stop: number,
		registers: Int32Array,
		pc: number,
		at: number,
		depth: number,
		saved: number,
		retries: number,
		budget: number,
	): number {
		if (pc === DONE) return at;
		if (budget === 0) {
			const paused = this.#paused;
			paused.pc = pc;
			paused.at = at;
			paused.depth = depth;
			paused.saved = saved;
			paused.retries = retries;
			return PAUSED;
		}
		const step = this.#steps[pc]!;
		const choices = this.#choices;
		const undo = this.#undo;
		if (step.type === "save") {
			if (undo && depth !== 0) {
				undo[saved++] = step.register;
				undo[saved++] = registers[step.register]!;
			}
			registers[step.register] = at;
			return this.#step(text, stop, registers, step.next, at, depth, saved, retries, budget - 1);
		}
		if (step.type === "choice") {
			choices[depth++] = step.other;
			choices[depth++] = at;
			choices[depth++] = at;
			choices[depth++] = saved;
			return this.#step(text, stop, registers, step.next, at, depth, saved, retries, budget - 1);
		}
		if (step.type === "literal") {
			const end = at + step.text.length;
			if (end > stop && stop < text.length) return REPLAY_LIMIT;
			if (text.startsWith(step.text, at)) {
				return this.#step(text, stop, registers, step.next, end, depth, saved, retries, budget - 1);
			}
		} else {
			const { members, min, max, next, retry, retryUnit } = step;
			const { blockIndex, blocks } = this.#classes.alphabet;
			const limit = Math.min(stop, at + max);
			let end = spanEnd(text, at, limit, members, blocks, blockIndex, true);
			if (end === stop && stop < text.length && end - at < max) return REPLAY_LIMIT;
			const minimum = at + min;
			// Shorter lengths that cannot enter the suffix are not real choices.
			if (retryUnit >= 0 && end >= minimum) end = lastUnit(text, retryUnit, end, minimum);
			if (end >= minimum) {
				if (retry && end > minimum) {
					choices[depth++] = next;
					choices[depth++] = end - 1;
					choices[depth++] = minimum;
					choices[depth++] = saved;
				}
				return this.#step(text, stop, registers, next, end, depth, saved, retries, budget - 1);
			}
		}
		if (depth === 0) return -1;
		if (retries === 0) return REPLAY_LIMIT;
		const mark = choices[depth - 1]!;
		if (saved > mark) {
			unfold(() => {
				const old = undo![--saved]!;
				registers[undo![--saved]!] = old;
				return saved > mark ? undefined : true;
			});
		}
		const minimum = choices[depth - 2]!;
		const resume = choices[depth - 3]!;
		const target = choices[depth - 4]!;
		if (resume > minimum) choices[depth - 3] = resume - 1;
		else depth -= 4;
		return this.#step(text, stop, registers, target, resume, depth, saved, retries - 1, budget - 1);
	}
}

/** Replay steps one recursion covers. */
const STEP_BUDGET = 64;
/** {@link GreedyRuns} replay result: out of budget, not a text position. */
const PAUSED = -3;

/** Characters one recursive scan covers: the stack stays shallow and only longer spans allocate a walk. */
const SCAN_CHUNK = 256;

/** {@link spanEnd} within one chunk, four units a frame: most spans end in the first. */
function spanChunk(
	text: string,
	at: number,
	limit: number,
	members: ArrayLike<number>,
	blocks: ArrayLike<number>,
	blockIndex: ArrayLike<number>,
	inside: boolean,
): number {
	if (at >= limit) return at;
	let unit = text.charCodeAt(at);
	if (!members[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!] === inside) return at;
	if (at + 1 >= limit) return at + 1;
	unit = text.charCodeAt(at + 1);
	if (!members[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!] === inside) return at + 1;
	if (at + 2 >= limit) return at + 2;
	unit = text.charCodeAt(at + 2);
	if (!members[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!] === inside) return at + 2;
	if (at + 3 >= limit) return at + 3;
	unit = text.charCodeAt(at + 3);
	if (!members[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!] === inside) return at + 3;
	return spanChunk(text, at + 4, limit, members, blocks, blockIndex, inside);
}

/** The first offset from `at` whose unit is not a member (`inside`) or is one (`!inside`), else `limit`. */
function spanEnd(
	text: string,
	at: number,
	limit: number,
	members: ArrayLike<number>,
	blocks: ArrayLike<number>,
	blockIndex: ArrayLike<number>,
	inside: boolean,
): number {
	const stop = Math.min(limit, at + SCAN_CHUNK);
	let end = spanChunk(text, at, stop, members, blocks, blockIndex, inside);
	if (end < stop || end >= limit) return end;
	return unfold(() => {
		const next = Math.min(limit, end + SCAN_CHUNK);
		end = spanChunk(text, end, next, members, blocks, blockIndex, inside);
		return end < next || end >= limit ? end : undefined;
	});
}

/** {@link spanStart} within one chunk. */
function spanStartChunk(
	text: string,
	at: number,
	stop: number,
	members: ArrayLike<number>,
	blocks: ArrayLike<number>,
	blockIndex: ArrayLike<number>,
): number {
	if (at <= stop) return at;
	const unit = text.charCodeAt(at - 1);
	if (!members[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!]) return at;
	return spanStartChunk(text, at - 1, stop, members, blocks, blockIndex);
}

/** The lowest offset, not below `stop`, from which every unit before `at` is a member. */
function spanStart(
	text: string,
	at: number,
	stop: number,
	members: ArrayLike<number>,
	blocks: ArrayLike<number>,
	blockIndex: ArrayLike<number>,
): number {
	const floor = Math.max(stop, at - SCAN_CHUNK);
	let start = spanStartChunk(text, at, floor, members, blocks, blockIndex);
	if (start > floor || start <= stop) return start;
	return unfold(() => {
		const next = Math.max(stop, start - SCAN_CHUNK);
		start = spanStartChunk(text, start, next, members, blocks, blockIndex);
		return start > next || start <= stop ? start : undefined;
	});
}

/** The last offset from `at` down to `minimum` that holds `unit`, else `minimum - 1`. */
function lastUnit(text: string, unit: number, at: number, minimum: number): number {
	let found = at;
	if (text.charCodeAt(found) === unit) return found;
	return unfold(() => {
		found--;
		return found < minimum || text.charCodeAt(found) === unit ? found : undefined;
	});
}

function afterSaves(steps: readonly Step[], pc: number): number {
	let step = steps[pc];
	{
		const spin10 = (budget10: number): Break | undefined => {
			if (!(step?.type === "save")) return BREAK;
			pc = step.next;
			step = steps[pc];

			return budget10 === 0 ? undefined : spin10(budget10 - 1);
		};
		unfold(() => spin10(64));
	}
	return pc;
}

/** Proves a leading singleton sequence, or a required delimiter one run cannot cross. */
function startNeedle(steps: readonly Step[], entry: number, classes: CharClasses): Needle | undefined {
	const alphabet = classes.alphabet;
	let text = "";
	let pc = afterSaves(steps, entry);
	{
		let step = steps[pc];
		const spin11 = (budget11: number): Break | undefined => {
			if (!(step?.type === "literal")) return BREAK;
			text += step.text;
			pc = afterSaves(steps, step.next);

			step = steps[pc];
			return budget11 === 0 ? undefined : spin11(budget11 - 1);
		};
		unfold(() => spin11(64));
	}
	if (text !== "") {
		const first = steps[entry];
		return { text, resume: first?.type === "literal" && first.text === text ? first.next : undefined };
	}
	const leading = steps[pc];
	if (leading?.type !== "run") return undefined;
	const delimiterPc = afterSaves(steps, leading.next);
	const delimiter = steps[delimiterPc];
	if (delimiter?.type !== "literal" || leading.members[alphabet.classOf(delimiter.text.charCodeAt(0))])
		return undefined;
	const resume = pc === entry && delimiterPc === leading.next ? delimiter.next : undefined;
	return { text: delimiter.text, leading, resume };
}

/** Union of eligible first classes. Nullable programs cannot skip any start. */
function startClasses(steps: readonly Step[], entry: number, { alphabet }: CharClasses): Uint8Array | undefined {
	const width = alphabet.size;
	const starts = new Uint8Array(width);
	const stack = [entry];
	const seen = new Uint8Array(steps.length);
	{
		const spin13 = (budget12: number): Returned<Uint8Array | undefined> | Break | undefined => {
			if (!stack.length) return BREAK;
			const pc = stack.pop()!;
			if (pc === DONE) return returning(undefined);
			if (seen[pc]) return budget12 === 0 ? undefined : spin13(budget12 - 1);
			seen[pc] = 1;
			const step = steps[pc]!;
			if (step.type === "run") {
				if (step.max > 0) {
					let id = 0;
					const spin12 = (budget13: number): Break | undefined => {
						if (!(id < width)) return BREAK;
						starts[id]! |= step.members[id]!;
						id++;
						return budget13 === 0 ? undefined : spin12(budget13 - 1);
					};
					unfold(() => spin12(64));
				}
				if (step.min === 0) stack.push(step.next);
			} else if (step.type === "literal") {
				starts[alphabet.classOf(step.text.charCodeAt(0))] = 1;
			} else {
				stack.push(step.next);
				if (step.type === "choice") stack.push(step.other);
			}

			return budget12 === 0 ? undefined : spin13(budget12 - 1);
		};
		{
			const walked2 = unfold(() => spin13(64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return starts;
}
