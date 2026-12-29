/**
 * Memoized backtracking matcher with JavaScript's semantics, for {@link LinearRegExp}.
 *
 * It finds what an automaton cannot: capture groups, backreferences and
 * lookarounds, exactly as the ECMAScript matcher does — alternatives and
 * quantifiers in priority order, captures cleared at every iteration, an
 * optional iteration that consumes nothing fails, lookarounds are atomic, and
 * lookbehinds match right to left.
 *
 * The search is depth-first and stops at its first success, so a configuration
 * whose whole subtree was explored has failed for good. Such configurations are
 * recorded at join instructions (in-degree ≥ 2) and never explored again, which
 * bounds a search by instructions × positions when no backreference reads a
 * capture (Davis et al., "Using Selective Memoization to Defeat Regular
 * Expression Denial of Service"). A configuration is the instruction, the
 * position, which optional iterations have consumed nothing yet, and the
 * captures a backreference reachable from it can read. Configurations that
 * depend on captures are only tracked once an attempt has visited many of
 * them: a well-behaved backreference pattern pays nothing, a blow-up is cut short.
 */
import { caseFoldEquals, insideSurrogatePair, unicodeCaseFoldEquals } from "./alphabet";
import { GreedyRuns, REPLAY_LIMIT } from "./greedy";
import { assertionOf, type CharClasses, holds, MAX_NODES } from "./nfa";
import { capturesWithin, nullable, type ParsedPattern, type RegexNode } from "./parse";
import { BAIL, compileScanner, NONE, type Scanner } from "./scanner";
import { compileLiteralProbe, type RequiredProbe } from "./scanner-prefix";
import { stepCodePoint, type StringAtom } from "./string-atom";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

const CHAR = 0;
const SPLIT = 1;
const OPEN = 2;
const CLOSE = 3;
const CLEAR = 4;
const MARK = 5;
const CHECK = 6;
const ASSERT = 7;
const BACKREF = 8;
const LOOK = 9;
const SUCCEED = 10;
/** A greedy repetition of one character set, taken in one scan. */
const RUN = 11;
/** Resumes the {@link RUN} at the next instruction with a shorter length; reached only from a choice point. */
const RETRY = 12;
const STRING = 13;
/** Resumes the next {@link STRING} with a shorter bound; reached only from a choice point. */
const STRING_RETRY = 14;

/** Nesting limit for nullable loops: one mask bit per level. */
const MAX_NULLABLE_DEPTH = 30;
/** Positions per memo page, one bit each. */
const PAGE_SHIFT = 12;
const PAGE_MASK = (1 << PAGE_SHIFT) - 1;
const PAGE_BYTES = 1 << (PAGE_SHIFT - 3);
/** Released memo pages kept for reuse, so one-shot searches on fresh strings allocate nothing. */
const PAGE_POOL = 64;
/**
 * A memo is kept for the next search only when it records at least one failure
 * per this many code units of text. Keeping it means comparing the next text
 * with this one, which reads up to the whole text; a smaller memo is cheaper to
 * rebuild than that.
 */
const KEEP_MEMO_RATIO = 512;
/** Starts one search offers the scanner after it ran out of steps, before going to the interpreter alone. */
const SCAN_BAILS = 4;
/** Group zero is stored as the match's start and end, never in the register file. */
const NO_CAPTURES = new Int32Array(2).fill(-1);
/** Bounds on the failure memo of a {@link Backtracker}. */
export interface MemoLimits {
	/** Capture-dependent configurations an attempt may visit before they are memoized. */
	memoAfter: number;
	/** Memo pages (512 bytes each) kept per text; past it the memo starts over. */
	memoPages: number;
	/** Capture and iteration contexts kept per text; past it the memo starts over. */
	memoContexts: number;
	/** Steps a compiled {@link Scanner} starts with before it leaves a start to the memoized search. */
	scanSteps: number;
}

/**
 * Compiled program. Instruction `pc` is `op[pc]` with fields:
 * - `CHAR`: `x` set index, `y` 1 when matching backwards;
 * - `SPLIT`: `next` preferred, `x` the alternative;
 * - `OPEN`/`CLOSE`: `x` group (`CLOSE.y` 1 backwards); `CLEAR`: groups `x`..`y`;
 * - `MARK`/`CHECK`: `x` mask bit; `ASSERT`: `x` assertion;
 * - `BACKREF`: `x` index into `refs`, `y` 1 backwards; `LOOK`: `x` body entry, `y` 1 when negative;
 * - `RUN`: `x` set index, `y` least and `z` most repetitions (-1 unbounded); its `RETRY` is the instruction before it.
 * - `STRING`: `x` index into `strings`, `y` 1 backwards; its `STRING_RETRY` is the instruction before it.
 */
interface Program {
	op: Uint8Array;
	next: Int32Array;
	x: Int32Array;
	y: Int32Array;
	z: Int32Array;
	/**
	 * Per `RUN`/`RETRY`: the set the code unit after the run must be in for what
	 * follows to match, when that is a plain character; lengths failing it are skipped.
	 */
	follow: (Uint8Array | undefined)[];
	entry: number;
	groupCount: number;
	/** Candidate groups per backreference; duplicate group names give several. */
	refs: number[][];
	strings: StringAtom[];
	/** 1 at join instructions, where configurations are memoized. */
	memo: Uint8Array;
	/** Index into `readGroups` per instruction; 0 when no reachable backreference reads a capture. */
	reads: Int32Array;
	/** Distinct sets of groups whose captures a reachable backreference can read; entry 0 is empty. */
	readGroups: number[][];
}

/** A match with its capture registers: group `g` spans `[registers[2g], registers[2g + 1])`, -1 when unset. */
export interface BacktrackMatch {
	start: number;
	end: number;
	registers: Int32Array;
}

class ProgramBuilder {
	readonly op: number[] = [];
	readonly next: number[] = [];
	readonly x: number[] = [];
	readonly y: number[] = [];
	readonly z: number[] = [];
	readonly refs: number[][] = [];
	readonly strings: StringAtom[] = [];
	readonly #pattern: ParsedPattern;
	readonly #classes: CharClasses;
	readonly #multiline: boolean;
	readonly #ignoreCase: boolean;
	/** Nullable loops enclosing the node being compiled, within the current (sub)program. */
	#depth = 0;

	constructor(pattern: ParsedPattern, classes: CharClasses, flags: { ignoreCase: boolean; multiline: boolean }) {
		this.#pattern = pattern;
		this.#classes = classes;
		this.#multiline = flags.multiline;
		this.#ignoreCase = flags.ignoreCase;
	}

	add(op: number, next: number, x = 0, y = 0, z = 0): number {
		if (this.op.length >= MAX_NODES) throw new RangeError(`more than ${MAX_NODES} instructions`);
		this.op.push(op);
		this.next.push(next);
		this.x.push(x);
		this.y.push(y);
		this.z.push(z);
		return this.op.length - 1;
	}

	/** Entry instruction of `node` followed by `next`, matching backwards when `backward`. */
	compile(node: RegexNode, next: number, backward: boolean): number {
		const direction = backward ? 1 : 0;
		switch (node.type) {
			case "unit":
				return this.add(CHAR, next, this.#classes.setOf(node), direction);
			case "string":
				this.add(STRING_RETRY, next);
				return this.add(STRING, next, this.strings.push(node.atom) - 1, direction);
			case "seq": {
				// Backwards the last item is matched first.
				const { items } = node;
				let entry = next;
				{
					let cursor = 0;
					const spin = (index: number, budget: number): Break | undefined => {
						if (!(index < items.length)) return BREAK;
						entry = this.compile(items[backward ? index : items.length - 1 - index]!, entry, backward);

						if (budget === 0) {
							cursor = index + 1;
							return;
						}
						return spin(index + 1, budget - 1);
					};
					unfold(() => spin(cursor, 64));
				}
				return entry;
			}
			case "alt": {
				const entries = node.options.map(option => this.compile(option, next, backward));
				let entry = entries[entries.length - 1]!;
				{
					let cursor2 = entries.length - 2;
					const spin2 = (index: number, budget2: number): Break | undefined => {
						if (!(index >= 0)) return BREAK;
						entry = this.add(SPLIT, entries[index]!, entry);
						if (budget2 === 0) {
							cursor2 = index - 1;
							return;
						}
						return spin2(index - 1, budget2 - 1);
					};
					unfold(() => spin2(cursor2, 64));
				}
				return entry;
			}
			case "group": {
				if (node.capture === undefined) return this.compile(node.body, next, backward);
				const close = this.add(CLOSE, next, node.capture, direction);
				return this.add(OPEN, this.compile(node.body, close, backward), node.capture);
			}
			case "assert":
				// Assertions read both neighbours of the position, whichever way the match runs.
				return this.add(
					ASSERT,
					next,
					assertionOf(node.kind, node.multiline ?? this.#multiline, false, node.unicodeWord),
				);
			case "look": {
				const depth = this.#depth;
				this.#depth = 0;
				try {
					const body = this.compile(node.body, this.add(SUCCEED, -1), node.behind);
					return this.add(LOOK, next, body, node.negate ? 1 : 0);
				} finally {
					this.#depth = depth;
				}
			}
			case "backref": {
				const { target } = node;
				const groups = typeof target === "number" ? [target] : (this.#pattern.names.get(target) ?? []);
				const ignoreCase = node.ignoreCase ?? this.#ignoreCase;
				return this.add(BACKREF, next, this.refs.push(groups) - 1, direction, ignoreCase ? 1 : 0);
			}
			case "repeat":
				return this.#repeat(node.body, node.min, node.max, node.greedy, next, backward);
		}
	}

	#repeat(body: RegexNode, min: number, max: number, greedy: boolean, next: number, backward: boolean): number {
		if (min > MAX_NODES || (max !== Infinity && max > MAX_NODES)) {
			throw new RangeError(`quantifier bound past ${MAX_NODES}`);
		}
		if (greedy && !backward && body.type === "unit") {
			// One instruction instead of a split per code unit; its retry sits right before it.
			this.add(RETRY, next);
			return this.add(RUN, next, this.#classes.setOf(body), min, max === Infinity ? -1 : max);
		}
		const captures = capturesWithin(body);
		const emptyFails = nullable(body);
		/** One iteration: clears the body's captures; past the minimum, an empty pass fails. */
		const iteration = (optional: boolean, then: number): number => {
			const checked = optional && emptyFails;
			const bit = this.#depth;
			if (checked) {
				if (bit >= MAX_NULLABLE_DEPTH) throw new RangeError(`nullable loops nested past ${MAX_NULLABLE_DEPTH}`);
				this.#depth++;
			}
			try {
				let entry = this.compile(body, checked ? this.add(CHECK, then, bit) : then, backward);
				if (captures) entry = this.add(CLEAR, entry, captures[0], captures[1]);
				return checked ? this.add(MARK, entry, bit) : entry;
			} finally {
				if (checked) this.#depth--;
			}
		};
		const split = (body: number, exit: number): number =>
			greedy ? this.add(SPLIT, body, exit) : this.add(SPLIT, exit, body);
		let entry = next;
		if (max === Infinity) {
			const loop = this.add(SPLIT, -1, -1);
			const body = iteration(true, loop);
			this.next[loop] = greedy ? body : next;
			this.x[loop] = greedy ? next : body;
			entry = loop;
		} else {
			// `x{0,n}` as nested optionals; each one exits straight to `next`.
			{
				let cursor3 = min;
				const spin3 = (count: number, budget3: number): Break | undefined => {
					if (!(count < max)) return BREAK;
					entry = split(iteration(true, entry), next);
					if (budget3 === 0) {
						cursor3 = count + 1;
						return;
					}
					return spin3(count + 1, budget3 - 1);
				};
				unfold(() => spin3(cursor3, 64));
			}
		}
		{
			let cursor4 = 0;
			const spin4 = (count: number, budget4: number): Break | undefined => {
				if (!(count < min)) return BREAK;
				entry = iteration(false, entry);
				if (budget4 === 0) {
					cursor4 = count + 1;
					return;
				}
				return spin4(count + 1, budget4 - 1);
			};
			unfold(() => spin4(cursor4, 64));
		}
		return entry;
	}
}

/**
 * Compiles a parsed pattern into a backtracking program.
 *
 * @throws {RangeError} past {@link MAX_NODES} instructions or nested nullable loops.
 */
function compileProgram(
	pattern: ParsedPattern,
	classes: CharClasses,
	flags: { ignoreCase: boolean; multiline: boolean },
): Program {
	const builder = new ProgramBuilder(pattern, classes, flags);
	const entry = builder.compile(pattern.root, builder.add(SUCCEED, -1), false);
	const op = Uint8Array.from(builder.op);
	const next = Int32Array.from(builder.next);
	const x = Int32Array.from(builder.x);
	const size = op.length;
	const successors = (pc: number): number[] => {
		switch (op[pc]) {
			case SUCCEED:
				return [];
			case SPLIT:
			case LOOK:
				return [next[pc]!, x[pc]!];
			default:
				return [next[pc]!];
		}
	};
	const inDegree = new Uint32Array(size);
	inDegree[entry]!++;
	{
		let cursor5 = 0;
		const spin5 = (pc: number, budget5: number): Break | undefined => {
			if (!(pc < size)) return BREAK;
			each(successors(pc), successor => {
				inDegree[successor]!++;
			});
			if (budget5 === 0) {
				cursor5 = pc + 1;
				return;
			}
			return spin5(pc + 1, budget5 - 1);
		};
		unfold(() => spin5(cursor5, 64));
	}
	// A failed unbounded run rules out the same endpoints from overlapping starts.
	const memo = Uint8Array.from(inDegree, (degree, pc) => (degree >= 2 || op[pc] === RUN ? 1 : 0));
	const y = Int32Array.from(builder.y);
	const follow = Array.from(op, (kind, pc): Uint8Array | undefined => {
		if (kind !== RUN && kind !== RETRY) return undefined;
		// Captures open and close without failing; the first thing that can fail decides.
		let after = next[pc]!;
		{
			const spin6 = (budget6: number): Break | undefined => {
				if (!(op[after] === OPEN || op[after] === CLOSE || op[after] === CLEAR)) return BREAK;
				after = next[after]!;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			};
			unfold(() => spin6(64));
		}
		return op[after] === CHAR && y[after] === 0 ? classes.sets[x[after]!] : undefined;
	});
	// Groups a reachable backreference reads, by fixpoint over the instruction graph.
	const reads = Array.from({ length: size }, (): Set<number> | undefined => undefined);
	if (builder.refs.length > 0) {
		{
			let pc = 0;
			const spin7 = (budget7: number): Break | undefined => {
				if (!(pc < size)) return BREAK;
				if (op[pc] === BACKREF) reads[pc] = new Set(builder.refs[x[pc]!]);
				pc++;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			};
			unfold(() => spin7(64));
		}
		{
			let changed = true;
			const spin9 = (budget8: number): Break | undefined => {
				if (!changed) return BREAK;
				changed = false;
				{
					let pc = size - 1;
					const spin8 = (budget9: number): Break | undefined => {
						if (!(pc >= 0)) return BREAK;
						each(successors(pc), successor => {
							const downstream = reads[successor];
							if (!downstream) return;
							const own = (reads[pc] ??= new Set());
							each(downstream, group => {
								if (!own.has(group)) {
									own.add(group);
									changed = true;
								}
							});
						});

						pc--;
						return budget9 === 0 ? undefined : spin8(budget9 - 1);
					};
					unfold(() => spin8(64));
				}

				return budget8 === 0 ? undefined : spin9(budget8 - 1);
			};
			unfold(() => spin9(64));
		}
	}
	const readGroups: number[][] = [[]];
	const readIds = new Map<string, number>();
	const readsOf = Int32Array.from(reads, groups => {
		if (!groups || groups.size === 0) return 0;
		const sorted = [...groups].sort((a, b) => a - b);
		const key = sorted.join(",");
		let id = readIds.get(key);
		if (id === undefined) {
			id = readGroups.push(sorted) - 1;
			readIds.set(key, id);
		}
		return id;
	});
	return {
		op,
		next,
		x,
		y,
		z: Int32Array.from(builder.z),
		follow,
		entry,
		groupCount: pattern.groups.length === 0 ? 0 : pattern.groups.length - 1,
		refs: builder.refs,
		strings: builder.strings,
		memo,
		reads: readsOf,
		readGroups,
	};
}

/** Runs a compiled program; keeps the failure memo while it is asked about the same text. */
export class Backtracker {
	readonly #program: Program;
	readonly #greedy: GreedyRuns | undefined;
	readonly #pattern: ParsedPattern;
	readonly #multiline: boolean;
	/** Compiled on first use; null when the pattern has no scanner. */
	#scanner: Scanner | null | undefined;
	/** The literal-only part of the scanner when the full scanner cannot be generated. */
	#literalProbe: RequiredProbe | null | undefined;
	/** Where the scanner's match starts, or the start it left undecided. */
	readonly #scanOut = new Int32Array(1);
	readonly #classes: CharClasses;
	readonly #ignoreCase: boolean;
	readonly #limits: MemoLimits;
	/** Capture start/end at `2g`/`2g + 1`; the position a group opened at, at `pending + g`. */
	readonly #registers: Int32Array;
	readonly #pending: number;
	/** (register, previous value) pairs, undone on backtracking. */
	readonly #undo: number[] = [];
	/**
	 * Choice points (instruction, position, mask, undo length, path length).
	 * A STRING_RETRY also stores its bound before those fields. Each run owns the entries above its base.
	 */
	readonly #choices: number[] = [];
	/** Pending failures (memo key, bit), or (key, complement of packed first..last bits) for a run. */
	readonly #path: number[] = [];
	#text: string | undefined;
	#pageCount = 1;
	/** Failed configurations, one bit per position, in pages keyed by context, page and instruction. */
	readonly #failed = new Map<number, Uint8Array>();
	readonly #freePages: Uint8Array[] = [];
	/** Failures recorded for the current text. */
	#recorded = 0;
	/** Context ids by the captures and iteration mask a configuration depends on; 0 is "neither". */
	readonly #contexts = new Map<string, number>();
	readonly #maskContexts = new Map<number, number>();
	#nextContext = 1;
	/** Bumped whenever a register changes; validates the context cached per read set. */
	#version = 0;
	readonly #cachedVersion: Float64Array;
	readonly #cachedMask: Int32Array;
	readonly #cachedContext: Int32Array;
	/** Capture-dependent configurations the current attempt visited, up to {@link MemoLimits.memoAfter}. */
	#contextVisits = 0;

	/**
	 * @throws {RangeError} past {@link MAX_NODES} instructions or nested nullable loops.
	 */
	constructor(
		pattern: ParsedPattern,
		classes: CharClasses,
		flags: { ignoreCase: boolean; multiline: boolean },
		limits: MemoLimits,
	) {
		this.#program = compileProgram(pattern, classes, flags);
		this.#greedy = GreedyRuns.compile(pattern.root, classes);
		this.#pattern = pattern;
		this.#multiline = flags.multiline;
		this.#classes = classes;
		this.#ignoreCase = flags.ignoreCase;
		this.#limits = limits;
		const groups = this.#program.groupCount;
		this.#pending = 2 * groups + 2;
		this.#registers = new Int32Array(3 * groups + 3);
		const readSets = this.#program.readGroups.length;
		this.#cachedVersion = new Float64Array(readSets).fill(-1);
		this.#cachedMask = new Int32Array(readSets);
		this.#cachedContext = new Int32Array(readSets);
	}

	/**
	 * Resolves an unanchored match without scanning the automata: from a required
	 * literal, then with the pattern's {@link Scanner}. Returns the match, null
	 * when there is none, or the position from which the search is still
	 * undecided (every start before it is ruled out).
	 */
	probe(text: string, from: number): BacktrackMatch | null | number {
		const greedy = this.#greedy;
		if (greedy) {
			const end = greedy.probe(text, from, this.#registers, this.#scanOut);
			if (end === NONE) return null;
			const start = this.#scanOut[0]!;
			if (end !== REPLAY_LIMIT) {
				if (this.#text !== undefined && text !== this.#text) this.release();
				return this.#matched(text, start, end);
			}
			from = start;
		}
		const scan = this.#scan();
		if (!scan) {
			if (this.#literalProbe === undefined) {
				this.#literalProbe = compileLiteralProbe(this.#pattern.root, this.#classes) ?? null;
			}
			const start = this.#literalProbe?.(text, from) ?? from;
			return start < 0 ? null : start;
		}
		const end = scan(text, from, text.length, this.#registers, this.#scanOut);
		if (end === NONE) return null;
		if (end === BAIL) return this.#scanOut[0]!;
		if (this.#text !== undefined && text !== this.#text) this.release();
		return this.#matched(text, this.#scanOut[0]!, end);
	}

	#scan(): Scanner | null {
		if (this.#scanner === undefined) {
			const flags = { ignoreCase: this.#ignoreCase, multiline: this.#multiline };
			this.#scanner = this.#pattern.unicode
				? null
				: (compileScanner(this.#pattern, this.#classes, flags, this.#limits.scanSteps) ?? null);
		}
		return this.#scanner;
	}

	/**
	 * The match JavaScript's `exec` finds among the `count` start positions
	 * `lo + i` with `marks[i]` set (a superset of the real starts), tried in order;
	 * without `marks`, all of them. A memo worth more than re-reading the text is
	 * kept for the next search of the same text.
	 */
	search(text: string, lo: number, marks: Uint8Array | undefined, count: number): BacktrackMatch | undefined {
		// An empty memo holds for any text: only a kept one needs the texts compared.
		if (this.#text === undefined || text !== this.#text) {
			this.release();
			this.#text = text;
			this.#pageCount = (text.length >>> PAGE_SHIFT) + 1;
		}
		// A scanner that keeps running out of steps here is only delaying the memoized search.
		let scans = SCAN_BAILS;
		{
			let offset = 0;
			const spin10 = (budget10: number): Returned<BacktrackMatch | undefined> | Break | undefined => {
				if (!(offset < count)) return BREAK;
				if (marks) {
					offset = marks.indexOf(1, offset);
					if (offset < 0 || offset >= count) return BREAK;
				}
				const start = lo + offset;
				let end = this.#greedy?.match(text, start, this.#registers) ?? REPLAY_LIMIT;
				if (end === REPLAY_LIMIT && scans > 0) {
					end = this.#scan()?.(text, start, start, this.#registers, this.#scanOut) ?? BAIL;
					if (end === BAIL) scans--;
				}
				if (end === BAIL) {
					this.#registers.fill(-1);
					this.#version++;
					this.#undo.length = 0;
					this.#contextVisits = 0;
					end = this.#run(this.#program.entry, start);
				}
				if (end >= 0) return returning(this.#matched(text, start, end));

				offset++;
				return budget10 === 0 ? undefined : spin10(budget10 - 1);
			};
			{
				const walked = unfold(() => spin10(64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		return undefined;
	}

	#matched(text: string, start: number, end: number): BacktrackMatch {
		const registers = this.#pending === 2 ? NO_CAPTURES : this.#registers.slice(0, this.#pending);
		if (this.#recorded * KEEP_MEMO_RATIO < text.length) this.release();
		return { start, end, registers };
	}

	/** Forgets the text and its memo, so neither outlives the scan that used them. */
	release(): void {
		if (this.#text === undefined) return;
		this.#text = undefined;
		this.#resetMemo();
	}

	/**
	 * Depth-first search from `entry` at `start`; returns the end position of the
	 * first success or -1. Memoized configurations go on {@link Backtracker.#path}
	 * when visited and are recorded as failed once the search backtracks past them.
	 */
	#run(entry: number, start: number): number {
		const { op, next, x, y, z, follow, memo, refs, strings, reads } = this.#program;
		const { sets } = this.#classes;
		const { blockIndex, blocks } = this.#classes.alphabet;
		const size = op.length;
		const text = this.#text!;
		const length = text.length;
		const registers = this.#registers;
		const pending = this.#pending;
		const undo = this.#undo;
		const failed = this.#failed;
		const choices = this.#choices;
		const base = choices.length;
		const path = this.#path;
		const pathBase = path.length;
		let pc = entry;
		let position = start;
		let mask = 0;
		let stringLimit = -1;
		{
			const spin16 = (budget11: number): Returned<number> | undefined => {
				fail: {
					if (memo[pc]) {
						const context = reads[pc] === 0 && mask === 0 ? 0 : this.#contextOf(reads[pc]!, mask);
						if (context >= 0) {
							const key = (context * this.#pageCount + (position >>> PAGE_SHIFT)) * size + pc;
							const bit = position & PAGE_MASK;
							const page = failed.get(key);
							if (page !== undefined && page[bit >> 3]! & (1 << (bit & 7))) break fail;
							path.push(key, bit);
						}
					}
					switch (op[pc]) {
						case CHAR: {
							const at = y[pc] ? position - 1 : position;
							if (at < 0 || at >= length) break fail;
							const unit = text.charCodeAt(at);
							if (!sets[x[pc]!]![blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!]) break fail;
							position = y[pc] ? at : at + 1;
							mask = 0;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						case STRING:
						case STRING_RETRY: {
							const retry = op[pc] === STRING_RETRY;
							const atomPc = retry ? pc + 1 : pc;
							const atom = strings[x[atomPc]!]!;
							const backward = y[atomPc] === 1;
							const end = retry
								? atom.retry(text, position, stringLimit, backward)
								: atom.first(text, position, backward);
							if (end < 0) break fail;
							const then = next[atomPc]!;
							if (end === position) {
								const single = atom.singleAfterEmpty(text, position, backward);
								if (single >= 0) choices.push(then, single, 0, undo.length, path.length);
							} else {
								const shorter = stepCodePoint(text, end, !backward);
								if (shorter !== position) {
									choices.push(shorter, atomPc - 1, position, mask, undo.length, path.length);
								} else if (atom.nullable) {
									choices.push(then, position, mask, undo.length, path.length);
								}
								mask = 0;
							}
							position = end;
							pc = then;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						case SPLIT:
							choices.push(x[pc]!, position, mask, undo.length, path.length);
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						case RUN: {
							const members = sets[x[pc]!]!;
							const most = z[pc]!;
							let lowest = position + y[pc]!;
							let limit = most < 0 || length - position < most ? length : position + most;
							// Backtracking visits starts in descending order, not necessarily
							// adjacent ones (e.g. (?:aa)+[a-z]+). A failed unbounded run at
							// p has tried all reachable endpoints >= p + min. Check *while*
							// scanning so each earlier start only reads up to that frontier.
							let context = -1;
							if (most < 0 && limit > lowest && failed.size) {
								context = reads[pc] === 0 ? 0 : this.#contextOf(reads[pc]!, 0);
							}
							let page: Uint8Array | undefined;
							let end = position;
							{
								const spin11 = (budget12: number): Break | undefined => {
									if (!(end < limit)) return BREAK;
									if (context >= 0) {
										const bit = (end + 1) & PAGE_MASK;
										if (end === position || bit === 0) {
											page = failed.get(
												(context * this.#pageCount + ((end + 1) >>> PAGE_SHIFT)) * size + pc,
											);
										}
										if (page && page[bit >> 3]! & (1 << (bit & 7))) {
											limit = Math.min(limit, end + y[pc]!);
											if (limit === end) return BREAK;
											context = -1;
										}
									}
									const unit = text.charCodeAt(end);
									if (!members[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!]) return BREAK;
									end++;

									return budget12 === 0 ? undefined : spin11(budget12 - 1);
								};
								unfold(() => spin11(64));
							}
							if (end < lowest) break fail;
							// Unanchored search visits starts in ascending order. Every suffix
							// of this run can only try endpoints we are about to try ourselves.
							// Keep the range speculative until *all* retries fail; only merge
							// starts with identical (empty) iteration and capture context.
							if (most < 0 && end > lowest && mask === 0 && reads[pc] === 0) {
								const last = end - y[pc]!;
								// Replace this instruction's single pending bit with one interval per page.
								path.length -= 2;
								{
									let at = position;
									const spin12 = (budget13: number): Break | undefined => {
										if (!(at <= last)) return BREAK;
										const stop = Math.min(last, at | PAGE_MASK);
										const range = ((at & PAGE_MASK) << PAGE_SHIFT) | (stop & PAGE_MASK);
										path.push((at >>> PAGE_SHIFT) * size + pc, ~range);
										at = stop + 1;

										return budget13 === 0 ? undefined : spin12(budget13 - 1);
									};
									unfold(() => spin12(64));
								}
							}
							if (lowest === position) {
								// Taking nothing keeps the iteration mask, so it is its own, last choice.
								if (end === position) {
									pc = next[pc]!;
									return budget11 === 0 ? undefined : spin16(budget11 - 1);
								}
								choices.push(next[pc]!, position, mask, undo.length, path.length);
								lowest++;
							}
							const after = follow[pc];
							if (after) {
								{
									const spin13 = (budget14: number): Break | undefined => {
										if (!(end >= lowest)) return BREAK;
										if (end < length) {
											const unit = text.charCodeAt(end);
											if (after[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!]) return BREAK;
										}
										end--;

										return budget14 === 0 ? undefined : spin13(budget14 - 1);
									};
									unfold(() => spin13(64));
								}
								if (end < lowest) break fail;
							}
							// The choice's mask slot carries the shortest length left to try.
							if (end > lowest) choices.push(pc - 1, end - 1, lowest, undo.length, path.length);
							position = end;
							mask = 0;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						case RETRY: {
							const lowest = mask;
							const after = follow[pc];
							if (after) {
								{
									const spin14 = (budget15: number): Break | undefined => {
										if (!(position >= lowest)) return BREAK;
										if (position < length) {
											const unit = text.charCodeAt(position);
											if (after[blocks[(blockIndex[unit >>> 8]! << 8) | (unit & 255)]!]) return BREAK;
										}
										position--;

										return budget15 === 0 ? undefined : spin14(budget15 - 1);
									};
									unfold(() => spin14(64));
								}
								if (position < lowest) break fail;
							}
							if (position > lowest) choices.push(pc, position - 1, lowest, undo.length, path.length);
							mask = 0;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						case OPEN:
							this.#set(pending + x[pc]!, position);
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						case CLOSE: {
							const group = x[pc]!;
							const opened = registers[pending + group]!;
							this.#set(2 * group, y[pc] ? position : opened);
							this.#set(2 * group + 1, y[pc] ? opened : position);
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						case CLEAR:
							{
								let cursor6 = x[pc]!;
								const spin15 = (group: number, budget16: number): Break | undefined => {
									if (!(group <= y[pc]!)) return BREAK;
									if (registers[2 * group]! >= 0) {
										this.#set(2 * group, -1);
										this.#set(2 * group + 1, -1);
									}

									if (budget16 === 0) {
										cursor6 = group + 1;
										return;
									}
									return spin15(group + 1, budget16 - 1);
								};
								unfold(() => spin15(cursor6, 64));
							}
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						case MARK:
							mask |= 1 << x[pc]!;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						case CHECK:
							if (mask & (1 << x[pc]!)) break fail;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						case ASSERT: {
							const before = this.#classes.flagsBefore(text, position);
							if (!holds(x[pc]!, before, position === length, this.#classes.flagsAt(text, position))) break fail;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						case BACKREF: {
							const consumed = this.#backreference(refs[x[pc]!]!, position, y[pc] === 1, z[pc] === 1);
							if (consumed < 0) break fail;
							position += y[pc] ? -consumed : consumed;
							if (consumed > 0) mask = 0;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						case LOOK: {
							const mark = undo.length;
							const found = this.#run(x[pc]!, position) >= 0;
							// A positive lookaround keeps the captures of its first success; nothing else does.
							if (!found || y[pc]) this.#undoTo(mark);
							if (found === (y[pc] === 1)) break fail;
							pc = next[pc]!;
							return budget11 === 0 ? undefined : spin16(budget11 - 1);
						}
						default:
							// Success: what is still on the path led here, so none of it failed.
							choices.length = base;
							if (path.length > pathBase) path.length = pathBase;
							return returning(position);
					}
				}
				if (choices.length === base) {
					this.#confirm(pathBase);
					return returning(-1);
				}
				this.#confirm(choices.pop()!);
				this.#undoTo(choices.pop()!);
				mask = choices.pop()!;
				position = choices.pop()!;
				pc = choices.pop()!;
				if (op[pc] === STRING_RETRY) stringLimit = choices.pop()!;

				return budget11 === 0 ? undefined : spin16(budget11 - 1);
			};
			return unfold(() => spin16(64)).value;
		}
	}

	/** Records the configurations put on the path since `length` as failed: their subtrees are exhausted. */
	#confirm(length: number): void {
		const path = this.#path;
		const failed = this.#failed;
		{
			let index = length;
			{
				const walked1 = unfold(() => {
					if (!(index < path.length)) return BREAK;
					const key = path[index]!;
					let page = failed.get(key);
					if (page === undefined) {
						if (failed.size >= this.#limits.memoPages) {
							this.#resetMemo();
							return returning(undefined);
						}
						page = this.#freePages.pop()?.fill(0) ?? new Uint8Array(PAGE_BYTES);
						failed.set(key, page);
					}
					const bit = path[index + 1]!;
					if (bit >= 0) {
						page[bit >> 3]! |= 1 << (bit & 7);
						this.#recorded++;
					} else {
						const first = ~bit >>> PAGE_SHIFT;
						const last = ~bit & PAGE_MASK;
						{
							let i = first;
							const spin17 = (budget17: number): Break | undefined => {
								if (!(i <= last)) return BREAK;
								page[i >> 3]! |= 1 << (i & 7);
								i++;
								return budget17 === 0 ? undefined : spin17(budget17 - 1);
							};
							unfold(() => spin17(64));
						}
						this.#recorded += last - first + 1;
					}

					index += 2;
				});
				if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
			}
		}
		if (path.length > length) path.length = length;
	}

	/**
	 * Context id of a configuration that depends on the captures of read set
	 * `reads` or on `mask`; -1 while the attempt has not earned capture memoization.
	 */
	#contextOf(reads: number, mask: number): number {
		if (reads === 0) {
			let id = this.#maskContexts.get(mask);
			if (id === undefined) {
				id = this.#newContext();
				this.#maskContexts.set(mask, id);
			}
			return id;
		}
		if (this.#contextVisits < this.#limits.memoAfter) {
			this.#contextVisits++;
			return -1;
		}
		if (this.#cachedVersion[reads] === this.#version && this.#cachedMask[reads] === mask) {
			return this.#cachedContext[reads]!;
		}
		const registers = this.#registers;
		let key = `${reads}:${mask}`;
		each(this.#program.readGroups[reads]!, group => {
			key += `:${registers[2 * group]},${registers[2 * group + 1]},${registers[this.#pending + group]}`;
		});
		let id = this.#contexts.get(key);
		if (id === undefined) {
			id = this.#newContext();
			this.#contexts.set(key, id);
		}
		this.#cachedVersion[reads] = this.#version;
		this.#cachedMask[reads] = mask;
		this.#cachedContext[reads] = id;
		return id;
	}

	#newContext(): number {
		if (this.#nextContext >= this.#limits.memoContexts) this.#resetMemo();
		return this.#nextContext++;
	}

	/** Drops every recorded failure; keys on the path would name contexts that no longer exist. */
	#resetMemo(): void {
		if (this.#failed.size > 0) {
			firstKernel(this.#failed.values(), page => {
				if (this.#freePages.length >= PAGE_POOL) return BREAK;
				this.#freePages.push(page);
			});
			this.#failed.clear();
		}
		if (this.#nextContext > 1) {
			this.#contexts.clear();
			this.#maskContexts.clear();
			this.#nextContext = 1;
			this.#cachedVersion.fill(-1);
		}
		this.#recorded = 0;
		this.#path.length = 0;
	}

	/** Units a backreference consumes at `position`, or -1 when it does not match. */
	#backreference(groups: number[], position: number, backward: boolean, ignoreCase: boolean): number {
		const registers = this.#registers;
		const text = this.#text!;
		{
			const walked3 = firstKernel(groups, (group): Returned<number> | undefined => {
				const start = registers[2 * group]!;
				if (start < 0) return;
				const end = registers[2 * group + 1]!;
				if (start === end) return returning(0);
				if (ignoreCase && this.#pattern.unicode)
					return returning(this.#foldedReference(text, start, end, position, backward));
				const length = end - start;
				const at = backward ? position - length : position;
				if (at < 0 || at + length > text.length) return returning(-1);
				if (this.#pattern.unicode && insideSurrogatePair(text, backward ? at : at + length)) return returning(-1);
				{
					let cursor7 = 0;
					const spin18 = (offset: number, budget18: number): Returned<number> | Break | undefined => {
						if (!(offset < length)) return BREAK;
						const expected = text.charCodeAt(start + offset);
						const actual = text.charCodeAt(at + offset);
						if (expected !== actual && !(ignoreCase && caseFoldEquals(expected, actual))) return returning(-1);

						if (budget18 === 0) {
							cursor7 = offset + 1;
							return;
						}
						return spin18(offset + 1, budget18 - 1);
					};
					{
						const walked2 = unfold(() => spin18(cursor7, 64));
						if (walked2 !== undefined && walked2 !== BREAK) return walked2;
					}
				}
				return returning(length);
			});
			if (walked3) return walked3.value;
		}
		// A reference to a group that did not participate matches the empty string.
		return 0;
	}

	/** Unicode captures compare code points, including in right-to-left lookbehind. */
	#foldedReference(text: string, start: number, end: number, position: number, backward: boolean): number {
		if (insideSurrogatePair(text, position)) return -1;
		let at = position;
		if (backward) {
			{
				const spin19 = (budget19: number): Returned<number> | Break | undefined => {
					if (!(end > start)) return BREAK;
					if (at === 0) return returning(-1);
					end -= insideSurrogatePair(text, end - 1) ? 2 : 1;
					at -= insideSurrogatePair(text, at - 1) ? 2 : 1;
					if (!unicodeCaseFoldEquals(text.codePointAt(end)!, text.codePointAt(at)!)) return returning(-1);

					return budget19 === 0 ? undefined : spin19(budget19 - 1);
				};
				{
					const walked4 = unfold(() => spin19(64));
					if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
				}
			}
			return position - at;
		}
		{
			const spin20 = (budget20: number): Returned<number> | Break | undefined => {
				if (!(start < end)) return BREAK;
				if (at === text.length) return returning(-1);
				const expected = text.codePointAt(start)!;
				const actual = text.codePointAt(at)!;
				if (!unicodeCaseFoldEquals(expected, actual)) return returning(-1);
				start += expected > 0xffff ? 2 : 1;
				at += actual > 0xffff ? 2 : 1;

				return budget20 === 0 ? undefined : spin20(budget20 - 1);
			};
			{
				const walked5 = unfold(() => spin20(64));
				if (walked5 !== undefined && walked5 !== BREAK) return walked5.value;
			}
		}
		return at - position;
	}

	#set(register: number, value: number): void {
		this.#undo.push(register, this.#registers[register]!);
		this.#registers[register] = value;
		this.#version++;
	}

	#undoTo(length: number): void {
		const undo = this.#undo;
		if (undo.length <= length) return;
		const registers = this.#registers;
		{
			const spin21 = (budget21: number): Break | undefined => {
				if (!(undo.length > length)) return BREAK;
				const value = undo.pop()!;
				registers[undo.pop()!] = value;

				return budget21 === 0 ? undefined : spin21(budget21 - 1);
			};
			unfold(() => spin21(64));
		}
		this.#version++;
	}
}
