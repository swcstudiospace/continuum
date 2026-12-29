/**
 * Schema IR and the ArkType-compatible definition parser.
 *
 * `parseDef` turns the definition subset this repo uses — string DSL
 * (primitives, literals, unions, arrays, bounds, `number.integer`,
 * `string.url`, inline `= literal` defaults), object literals (optional `?`
 * keys, `"+"` undeclared-key policy, `"[string]"` index signatures), tuple
 * `[def, "[]"]` arrays, and embedded `Type` instances — into a small IR tree
 * consumed by the interpreter (`interp.ts`), the JIT compiler (`compile.ts`),
 * and the JSON Schema emitter (`json-schema.ts`).
 */

import { type ErrorConfig, ContinuumErrors, ContinuumTypeError } from "./errors";
import { keywordIR, patternIR, templateIR } from "./keywords";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

/** Brand carried by `Type` instances so the parser can embed them in defs. */
export const IR_BRAND: unique symbol = Symbol("continuum-schema.schema");

const kMorph: unique symbol = Symbol("continuum-schema.hasMorph");
const kMorphOwner: unique symbol = Symbol("continuum-schema.hasMorphOwner");
const kAlias: unique symbol = Symbol("continuum-schema.hasAlias");
const kAliasOwner: unique symbol = Symbol("continuum-schema.hasAliasOwner");
const kSimple: unique symbol = Symbol("continuum-schema.simple");
const kSimpleOwner: unique symbol = Symbol("continuum-schema.simpleOwner");

interface IRAnalysis {
	[kMorph]?: boolean;
	[kMorphOwner]?: object;
	[kAlias]?: boolean;
	[kAliasOwner]?: object;
	[kSimple]?: boolean;
	[kSimpleOwner]?: object;
	/** Node-local metadata used for shallow error formatting. */
	cfg?: ErrorConfig;
	/** True when `desc` was derived from the node itself rather than authored via `.describe()`. */
	descAuto?: boolean;
}

/**
 * The parser-facing surface of an embedded `Type` instance.
 * `type.ts` implements this on every schema it creates.
 */
export interface EmbeddableSchema {
	[IR_BRAND]: true;
	/** Structural IR of the schema (base type when runtime steps exist). */
	ir: IR;
	/** True when the schema carries `.pipe()`/`.narrow()` steps. */
	hasSteps: boolean;
	/** Output IR of the last `.to(target)` step, when statically known. */
	stepOut?: IR;
	/** True when the last pipe step is bare — output shape statically unknown. */
	opaqueOutput?: boolean;
	/** `.default()` payload; a function is a factory invoked per fill. */
	defaultValue?: unknown;
	hasDefault: boolean;
	/** Precomputed output for a non-factory default after validation and morphs. */
	defaultOutput?: unknown;
	hasDefaultOutput?: boolean;
	/** `.describe()` annotation, emitted into JSON Schema. */
	description?: string;
	/** Full validate+morph pipeline (identical to calling the schema). */
	run(value: unknown, path?: readonly PropertyKey[]): unknown;
}

/** Policy for undeclared object keys. */
export type Extras = "keep" | "reject" | "delete";

/** Constructor accepted by `type.instanceOf` and tuple `instanceof` expressions. */
export type Constructor = abstract new (...args: never[]) => object;

/** Context available to in-definition morph callbacks. */
export interface MorphContext {
	/** Return a validation error at the current path. */
	error(expectation: string): ContinuumErrors;
	/** Alias of `error` matching ArkType's rejection vocabulary. */
	reject(expectation: string): ContinuumErrors;
}

/** One fixed tuple position, optionally absent or defaulted. */
export interface TupleItemIR {
	val: IR;
	opt: boolean;
	def?: unknown;
	defFactory?: boolean;
	hasDefault?: boolean;
	/** True once the default has been validated and static morph output precomputed. */
	defValidated?: boolean;
}

/** IR of an object schema. */
export type ObjectIR = Extract<IR, { k: "object" }>;

/** Fixed, optional, variadic, and postfix tuple sequence. */
export interface TupleIR {
	k: "tuple";
	prefix: TupleItemIR[];
	variadic?: IR;
	postfix: IR[];
	desc?: string;
}

export type IR = IRAnalysis &
	(
		| { k: "unknown"; desc?: string }
		| { k: "null"; desc?: string }
		| { k: "undefined"; desc?: string }
		| { k: "boolean"; desc?: string }
		| { k: "bigint"; desc?: string }
		| { k: "symbol"; desc?: string }
		| { k: "never"; desc?: string }
		/** Any non-null object (the bare `object` keyword). */
		| { k: "anyobject"; desc?: string }
		| { k: "string"; min?: number; max?: number; url?: boolean; desc?: string }
		| {
				k: "number";
				min?: number;
				max?: number;
				xmin?: boolean;
				xmax?: boolean;
				int?: boolean;
				divisor?: number;
				desc?: string;
		  }
		| { k: "lit"; v: unknown; desc?: string }
		| { k: "union"; members: IR[]; desc?: string }
		| { k: "intersection"; members: IR[]; desc?: string }
		| { k: "array"; el: IR; min?: number; max?: number; desc?: string }
		| TupleIR
		| {
				k: "object";
				props: PropIR[];
				index?: IR;
				symbolIndex?: IR;
				patternIndexes?: { key: IR; val: IR }[];
				extras: Extras;
				desc?: string;
		  }
		| {
				k: "refine";
				base: IR;
				pred: (value: unknown) => boolean | ContinuumErrors;
				/** Allocation-free equivalent of `pred(value) === true` for boolean-only paths (`allows`, unions). */
				check?: (value: unknown) => boolean;
				expected: string;
				json?: Record<string, unknown>;
				desc?: string;
		  }
		| {
				k: "morph";
				input: IR;
				fn: (value: unknown, context: MorphContext) => unknown;
				out?: IR;
				desc?: string;
		  }
		| { k: "instance"; ctor: Constructor; expected: string; desc?: string }
		| { k: "alias"; name: string; resolve: () => IR; desc?: string }
		/** Embedded schema with runtime steps; validated by calling `run`. */
		| { k: "sub"; schema: EmbeddableSchema; desc?: string }
	);

export interface PropIR {
	key: PropertyKey;
	opt: boolean;
	val: IR;
	/** Default payload (value, or factory when `defFactory`); missing key is filled. */
	def?: unknown;
	defFactory?: boolean;
	hasDefault?: boolean;
	/** True once the default has been validated and static morph output precomputed. */
	defValidated?: boolean;
}

/** Definition input accepted by `type()` and object property values. */
export type Def = string | RegExp | Date | EmbeddableSchema | readonly unknown[] | { readonly [k: string]: unknown };

// ── tokenizer ────────────────────────────────────────────────────────────────

type Tok =
	| { t: "id"; v: string }
	| { t: "num"; v: number }
	| { t: "bigint"; v: bigint }
	| { t: "date"; v: Date }
	| { t: "regex"; v: RegExp }
	| { t: "str"; v: string }
	| { t: "op"; v: string };

// Tokens are never mutated. Use one token per operator instead of allocating
// one for every bracket, pipe and comparator in every compound definition.
const operators: Record<string, Tok> = Object.create(null);
each(["|", "&", "(", ")", "[", "]", "=", "?", "%", ",", "#", "<", ">", "<=", ">=", "=="], v => {
	operators[v] = { t: "op", v };
});

function isIdentifierStart(code: number): boolean {
	return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36;
}

function tokenize(src: string): Tok[] {
	const toks: Tok[] = [];
	let i = 0;
	const n = src.length;
	{
		const spin6 = (budget: number): Break | undefined => {
			if (!(i < n)) return BREAK;
			const c = src[i];
			if (c === " " || c === "\t" || c === "\n" || c === "\r") {
				i++;
				return budget === 0 ? undefined : spin6(budget - 1);
			}
			const op = operators[c];
			if (op) {
				if ((c === "=" || c === "<" || c === ">") && src[i + 1] === "=") {
					toks.push(operators[`${c}=`]);
					i += 2;
				} else {
					toks.push(op);
					i++;
				}
				return budget === 0 ? undefined : spin6(budget - 1);
			}
			if (c === "d" && (src[i + 1] === "'" || src[i + 1] === '"')) {
				const quote = src[i + 1];
				const end = src.indexOf(quote, i + 2);
				if (end < 0) throw new ContinuumTypeError(`unterminated date literal in "${src}"`);
				const source = src.slice(i + 2, end).trim();
				const value = /^\d+$/.test(source) ? new Date(Number(source)) : new Date(source);
				if (Number.isNaN(value.valueOf())) throw new ContinuumTypeError(`invalid date literal in "${src}"`);
				toks.push({ t: "date", v: value });
				i = end + 1;
				return budget === 0 ? undefined : spin6(budget - 1);
			}
			if (c === "'" || c === '"') {
				let j = i + 1;
				let value = "";
				{
					const spin = (budget2: number): Break | undefined => {
						if (!(j < n && src[j] !== c)) return BREAK;
						if (src[j] === "\\") {
							j++;
							if (j >= n) return BREAK;
						}
						value += src[j];

						j++;
						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
				if (j >= n) throw new ContinuumTypeError(`unterminated string literal in "${src}"`);
				toks.push({ t: "str", v: value });
				i = j + 1;
				return budget === 0 ? undefined : spin6(budget - 1);
			}
			if (c === "/") {
				let j = i + 1;
				{
					const spin2 = (budget3: number): Break | undefined => {
						if (!(j < n)) return BREAK;
						if (src[j] === "\\") j++;
						else if (src[j] === "/") return BREAK;

						j++;
						return budget3 === 0 ? undefined : spin2(budget3 - 1);
					};
					unfold(() => spin2(64));
				}
				if (j >= n) throw new ContinuumTypeError(`unterminated regular expression in "${src}"`);
				let end = j + 1;
				{
					const spin3 = (budget4: number): Break | undefined => {
						if (!(end < n && /[dgimsuvy]/.test(src[end]))) return BREAK;
						end++;
						return budget4 === 0 ? undefined : spin3(budget4 - 1);
					};
					unfold(() => spin3(64));
				}
				const source = src.slice(i + 1, j);
				const flags = src.slice(j + 1, end);
				try {
					toks.push({ t: "regex", v: new RegExp(source, flags) });
				} catch {
					throw new ContinuumTypeError(`invalid regular expression "${src.slice(i, end)}"`);
				}
				i = end;
				return budget === 0 ? undefined : spin6(budget - 1);
			}
			if ((c >= "0" && c <= "9") || (c === "-" && i + 1 < n && src[i + 1] >= "0" && src[i + 1] <= "9")) {
				let j = i + 1;
				{
					const spin4 = (budget5: number): Break | undefined => {
						if (!(j < n && /[\w.+-]/.test(src[j]))) return BREAK;
						j++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					};
					unfold(() => spin4(64));
				}
				const raw = src.slice(i, j);
				if (/^-?(?:0|[1-9]\d*)n$/.test(raw) && raw !== "-0n") {
					toks.push({ t: "bigint", v: BigInt(raw.slice(0, -1)) });
				} else {
					const value = Number(raw);
					const valid = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw) && !Object.is(value, -0) && String(value) === raw;
					if (!valid) throw new ContinuumTypeError(`Malformed number literal '${raw}'`);
					toks.push({ t: "num", v: value });
				}
				i = j;
				return budget === 0 ? undefined : spin6(budget - 1);
			}
			if (isIdentifierStart(src.charCodeAt(i))) {
				let j = i + 1;
				{
					const spin5 = (budget6: number): Break | undefined => {
						if (!(j < n)) return BREAK;
						const code = src.charCodeAt(j);
						if (!isIdentifierStart(code) && (code < 48 || code > 57) && code !== 46) return BREAK;

						j++;
						return budget6 === 0 ? undefined : spin5(budget6 - 1);
					};
					unfold(() => spin5(64));
				}
				toks.push({ t: "id", v: src.slice(i, j) });
				i = j;
				return budget === 0 ? undefined : spin6(budget - 1);
			}
			throw new ContinuumTypeError(`unexpected character '${c}' in "${src}"`);
		};
		unfold(() => spin6(64));
	}
	return toks;
}

// ── string-definition parser ─────────────────────────────────────────────────

const CMP: Record<string, true> = { "<": true, "<=": true, ">": true, ">=": true };

/** Resolve named scope aliases and, when present, scoped generic invocations. */
export interface AliasResolver {
	(name: string): IR | undefined;
	hasGeneric?(name: string): boolean;
	generic?(name: string, arguments_: readonly IR[]): IR | undefined;
}

/**
 * Resolvers that only intercept the `this` self-reference. A parse under such
 * a resolver of a source with no `this` token is identical to a resolver-free
 * parse, so it may read and populate the string-definition cache.
 */
const THIS_ONLY_RESOLVERS = new WeakSet<AliasResolver>();

/** Declare that `resolve` only intercepts `this` (see THIS_ONLY_RESOLVERS). */
export function markThisOnlyResolver(resolve: AliasResolver): void {
	THIS_ONLY_RESOLVERS.add(resolve);
}

function resolveIdentifier(name: string, src: string, resolve?: AliasResolver): IR {
	const ir = resolve?.(name) ?? keywordIR(name);
	if (!ir) throw new ContinuumTypeError(`unknown keyword "${name}" in "${src}"`);
	return ir;
}

interface ParsedTop {
	ir: IR;
	def?: unknown;
	hasDefault: boolean;
	/** Trailing `?` marker — only legal on object property values. */
	optional: boolean;
}

class StrParser {
	#toks: Tok[];
	#pos = 0;
	#src: string;
	#resolve: AliasResolver | undefined;

	constructor(src: string, resolve?: AliasResolver) {
		this.#src = src;
		this.#resolve = resolve;
		this.#toks = tokenize(src);
	}

	#peek(offset = 0): Tok | undefined {
		return this.#toks[this.#pos + offset];
	}

	#next(): Tok {
		const t = this.#toks[this.#pos++];
		if (!t) throw new ContinuumTypeError(`unexpected end of definition "${this.#src}"`);
		return t;
	}

	#eatOp(v: string): boolean {
		const t = this.#peek();
		if (t?.t === "op" && t.v === v) {
			this.#pos++;
			return true;
		}
		return false;
	}

	/** Full definition with optional trailing `= literal` default and/or `?` optional marker. */
	parseTop(): ParsedTop {
		const ir = this.parseUnion();
		let def: unknown;
		let hasDefault = false;
		if (this.#eatOp("=")) {
			const t = this.#next();
			if (t.t === "num" || t.t === "bigint" || t.t === "date" || t.t === "str") def = t.v;
			else if (t.t === "id" && (t.v === "true" || t.v === "false")) def = t.v === "true";
			else if (t.t === "id" && t.v === "null") def = null;
			else if (t.t === "id" && t.v === "undefined") def = undefined;
			else throw new ContinuumTypeError(`unsupported default literal in "${this.#src}"`);
			hasDefault = true;
		}
		const optional = this.#eatOp("?");
		this.#expectEnd();
		return { ir, def, hasDefault, optional };
	}

	#expectEnd(): void {
		if (this.#pos < this.#toks.length) {
			throw new ContinuumTypeError(`trailing tokens in definition "${this.#src}"`);
		}
	}

	parseUnion(): IR {
		const first = this.parseIntersection();
		if (!this.#eatOp("|")) return first;
		const members = [first, this.parseIntersection()];
		{
			const spin7 = (budget7: number): Break | undefined => {
				if (!this.#eatOp("|")) return BREAK;
				members.push(this.parseIntersection());
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			};
			unfold(() => spin7(64));
		}
		return { k: "union", members };
	}

	parseIntersection(): IR {
		const first = this.parseBounded();
		if (!this.#eatOp("&")) return first;
		const members = [first, this.parseBounded()];
		{
			const spin8 = (budget8: number): Break | undefined => {
				if (!this.#eatOp("&")) return BREAK;
				members.push(this.parseBounded());
				return budget8 === 0 ? undefined : spin8(budget8 - 1);
			};
			unfold(() => spin8(64));
		}
		const literal = members.find((member): member is Extract<IR, { k: "lit" }> => member.k === "lit");
		if (literal && typeof literal.v === "number") {
			const value = literal.v;
			each(members, member => {
				if (
					member.k === "number" &&
					((member.int && !Number.isInteger(value)) ||
						(member.divisor !== undefined && value % member.divisor !== 0) ||
						(member.min !== undefined && (member.xmin ? value <= member.min : value < member.min)) ||
						(member.max !== undefined && (member.xmax ? value >= member.max : value > member.max)))
				) {
					throw new ContinuumTypeError("literal is excluded by intersection");
				}
			});
			return literal;
		}
		return { k: "intersection", members };
	}

	/**
	 * `NUM CMP base (CMP NUM)?` or `base (CMP NUM)?`, with `[]*` postfix on the
	 * base AND after a trailing bound — `string>0[]` is an array of bounded
	 * strings, matching ArkType precedence (bounds bind tighter than `[]`).
	 */
	parseBounded(): IR {
		const t = this.#peek();
		const t1 = this.#peek(1);
		if ((t?.t === "num" || t?.t === "date") && t1?.t === "op" && (t1.v === "<" || t1.v === "<=")) {
			const lo = t.v;
			this.#pos += 2;
			let node = this.#eatDivisor(this.parsePostfix());
			node = applyBound(node, flip(t1.v), lo, this.#src);
			const t2 = this.#peek();
			if (!(t2?.t === "op" && CMP[t2.v])) {
				throw new ContinuumTypeError(`left bound requires a corresponding right bound in "${this.#src}"`);
			}
			if (t2.v === ">" || t2.v === ">=") {
				throw new ContinuumTypeError(`right bound must use < or <= in "${this.#src}"`);
			}
			this.#pos++;
			const hi = this.#next();
			if (hi.t !== "num" && hi.t !== "date") {
				throw new ContinuumTypeError(`expected bound after comparator in "${this.#src}"`);
			}
			node = applyBound(node, t2.v, hi.v, this.#src);
			return this.#eatArraySuffixes(node);
		}
		let node = this.#eatDivisor(this.parsePostfix());
		const t2 = this.#peek();
		if (t2?.t === "op" && t2.v === "==") {
			this.#pos++;
			const limit = this.#next();
			if (limit.t !== "num" && limit.t !== "bigint" && limit.t !== "date") {
				throw new ContinuumTypeError(`expected literal after == in "${this.#src}"`);
			}
			node = applyEquality(node, limit.v, this.#src);
		} else if (t2?.t === "op" && CMP[t2.v] && (this.#peek(1)?.t === "num" || this.#peek(1)?.t === "date")) {
			this.#pos++;
			const limit = this.#next() as Extract<Tok, { t: "num" | "date" }>;
			node = applyBound(node, t2.v, limit.v, this.#src);
			node = this.#eatArraySuffixes(node);
		}
		return node;
	}

	#eatDivisor(node: IR): IR {
		if (!this.#eatOp("%")) return node;
		const divisor = this.#next();
		if (divisor.t !== "num") throw new ContinuumTypeError(`expected number after % in "${this.#src}"`);
		if (node.k !== "number") throw new ContinuumTypeError(`% requires number in "${this.#src}"`);
		if (!Number.isFinite(divisor.v) || !Number.isInteger(divisor.v) || divisor.v === 0)
			throw new ContinuumTypeError(`divisor must be a non-zero integer in "${this.#src}"`);
		// Copy-on-write: the primary may be a shared node (string-def cache,
		// generic arguments); stamping it in place would leak into other schemas.
		return { ...node, divisor: Math.abs(divisor.v) };
	}

	/** Wrap `node` in array IR for each `[]` pair at the cursor. */
	#eatArraySuffixes(node: IR): IR {
		{
			const spin9 = (budget9: number): Returned<IR> | undefined => {
				const t = this.#peek();
				if (!(t?.t === "op" && t.v === "[")) return returning(node);
				this.#pos++;
				if (!this.#eatOp("]")) throw new ContinuumTypeError(`expected ']' in "${this.#src}"`);
				node = { k: "array", el: node };

				return budget9 === 0 ? undefined : spin9(budget9 - 1);
			};
			return unfold(() => spin9(64)).value;
		}
	}

	parsePostfix(): IR {
		let node = this.parsePrimary();
		{
			const spin10 = (budget10: number): Break | undefined => {
				const t = this.#peek();
				if (t?.t === "op" && t.v === "[") {
					this.#pos++;
					if (!this.#eatOp("]")) throw new ContinuumTypeError(`expected ']' in "${this.#src}"`);
					node = { k: "array", el: node };
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				}
				if (t?.t === "op" && t.v === "#") {
					this.#pos++;
					const name = this.#next();
					if (name.t !== "id") throw new ContinuumTypeError(`expected brand name after # in "${this.#src}"`);
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				}
				return BREAK;
			};
			unfold(() => spin10(64));
		}
		return node;
	}

	#parseGenericArguments(): IR[] {
		this.#eatOp("<");
		const arguments_: IR[] = [];
		if (this.#eatOp(">")) return arguments_;
		{
			const spin11 = (budget11: number): Returned<IR[]> | undefined => {
				arguments_.push(this.parseUnion());
				if (this.#eatOp(">")) return returning(arguments_);
				if (!this.#eatOp(",")) throw new ContinuumTypeError(`expected ',' or '>' in "${this.#src}"`);
				const next = this.#peek();
				if (next?.t === "op" && (next.v === "," || next.v === ">")) {
					throw new ContinuumTypeError(`generic arguments cannot be empty in "${this.#src}"`);
				}

				return budget11 === 0 ? undefined : spin11(budget11 - 1);
			};
			return unfold(() => spin11(64)).value;
		}
	}

	parsePrimary(): IR {
		const t = this.#next();
		if (t.t === "op" && t.v === "(") {
			const inner = this.parseUnion();
			if (!this.#eatOp(")")) throw new ContinuumTypeError(`expected ')' in "${this.#src}"`);
			return inner;
		}
		if (t.t === "str" || t.t === "num" || t.t === "bigint" || t.t === "date") return { k: "lit", v: t.v };
		if (t.t === "regex") return patternIR(t.v);
		if (t.t === "id") {
			if (t.v === "keyof") {
				try {
					return keyOf(this.parsePostfix());
				} catch (error) {
					if (error instanceof ContinuumTypeError) throw new ContinuumTypeError("keyof operand must be an object");
					throw error;
				}
			}
			if (t.v === "Array.liftFrom" && this.#peek()?.t === "op" && this.#peek()?.v === "<") {
				this.#pos++;
				const element = this.parsePrimary();
				if (!this.#eatOp(">")) throw new ContinuumTypeError(`expected '>' in "${this.#src}"`);
				return liftFromIR(element);
			}
			if (t.v === "Record" && this.#peek()?.t === "op" && this.#peek()?.v === "<") {
				const arguments_ = this.#parseGenericArguments();
				if (arguments_.length !== 2) throw new ContinuumTypeError("Record requires two arguments");
				return { k: "object", props: [], index: arguments_[1], extras: "keep" };
			}
			if (this.#peek()?.t === "op" && this.#peek()?.v === "<" && this.#resolve?.hasGeneric?.(t.v)) {
				const arguments_ = this.#parseGenericArguments();
				const instantiated = this.#resolve.generic?.(t.v, arguments_);
				if (!instantiated) throw new ContinuumTypeError(`unknown generic "${t.v}" in "${this.#src}"`);
				return instantiated;
			}
			return resolveIdentifier(t.v, this.#src, this.#resolve);
		}
		throw new ContinuumTypeError(`unexpected token in "${this.#src}"`);
	}
}

const STRING_DEF_CACHE_MAX = 1_024;
const stringDefCache = new Map<string, ParsedTop>();

function isWhitespaceAt(src: string, index: number): boolean {
	const code = src.charCodeAt(index);
	return code === 32 || (code >= 9 && code <= 13) || (code > 127 && /\s/.test(src[index]));
}

/** Fast path for the literal unions pervasive in command schemas. */
function parseLiteralUnion(src: string): IR | undefined {
	let members: Extract<IR, { k: "lit" }>[] | undefined;
	let index = 0;
	{
		const spin12 = (budget12: number): Break | undefined => {
			if (!(index < src.length && isWhitespaceAt(src, index))) return BREAK;
			index++;
			return budget12 === 0 ? undefined : spin12(budget12 - 1);
		};
		unfold(() => spin12(64));
	}
	{
		const spin15 = (budget13: number): Returned<IR | undefined> | undefined => {
			const quote = src[index];
			if (quote !== "'" && quote !== '"') return returning(undefined);
			const end = src.indexOf(quote, index + 1);
			if (end < 0) return returning(undefined);
			const value = src.slice(index + 1, end);
			if (value.includes("\\")) return returning(undefined); // Let the tokenizer decode escapes.
			const member = { k: "lit", v: value } as const;
			members?.push(member);
			index = end + 1;
			{
				const spin13 = (budget14: number): Break | undefined => {
					if (!(index < src.length && isWhitespaceAt(src, index))) return BREAK;
					index++;
					return budget14 === 0 ? undefined : spin13(budget14 - 1);
				};
				unfold(() => spin13(64));
			}
			if (index === src.length) {
				if (!members) return returning(member);
				const ir: IR = { k: "union", members };
				ir[kSimple] = isSimpleUnion(members);
				ir[kSimpleOwner] = ir;
				return returning(ir);
			}
			if (src[index] !== "|") return returning(undefined);
			members ??= [member];
			index++;
			{
				const spin14 = (budget15: number): Break | undefined => {
					if (!(index < src.length && isWhitespaceAt(src, index))) return BREAK;
					index++;
					return budget15 === 0 ? undefined : spin14(budget15 - 1);
				};
				unfold(() => spin14(64));
			}

			return budget13 === 0 ? undefined : spin15(budget13 - 1);
		};
		return unfold(() => spin15(64)).value;
	}
}

function genericArguments(src: string): { name: string; args: string[] } | undefined {
	const open = src.indexOf("<");
	if (open < 1 || !src.endsWith(">")) return undefined;
	const name = src.slice(0, open).trim();
	const body = src.slice(open + 1, -1);
	const args: string[] = [];
	let depth = 0;
	let quote = "";
	let start = 0;
	{
		let cursor = 0;
		const spin16 = (index: number, budget16: number): Break | undefined => {
			if (!(index < body.length)) return BREAK;
			const char = body[index];
			if (quote !== "") {
				if (char === quote && body[index - 1] !== "\\") quote = "";
				{
					if (budget16 === 0) {
						cursor = index + 1;
						return;
					}
					return spin16(index + 1, budget16 - 1);
				}
			}
			if (char === "'" || char === '"' || char === "`") {
				quote = char;
			} else if (char === "<" || char === "(" || char === "[") {
				depth++;
			} else if (char === ">" || char === ")" || char === "]") {
				depth--;
			} else if (char === "," && depth === 0) {
				args.push(body.slice(start, index).trim());
				start = index + 1;
			}

			if (budget16 === 0) {
				cursor = index + 1;
				return;
			}
			return spin16(index + 1, budget16 - 1);
		};
		unfold(() => spin16(cursor, 64));
	}
	args.push(body.slice(start).trim());
	return { name, args };
}

function genericKeys(ir: IR): Set<PropertyKey> {
	const keys = new Set<PropertyKey>();
	const visit = (node: IR): void => {
		if (node.k === "lit" && typeof node.v === "string") keys.add(node.v);
		else if (node.k === "union")
			each(node.members, member => {
				visit(member);
			});
	};
	visit(ir);
	return keys;
}

function resolveStructuralIR(ir: IR): IR {
	const seen = new Set<IR>();
	{
		const spin17 = (budget17: number): Break | undefined => {
			if (!(ir.k === "alias")) return BREAK;
			if (seen.has(ir)) throw new ContinuumTypeError(`cannot structurally transform recursive alias "${ir.name}"`);
			seen.add(ir);
			ir = ir.resolve();

			return budget17 === 0 ? undefined : spin17(budget17 - 1);
		};
		unfold(() => spin17(64));
	}
	return ir;
}

function mergeObjectIR(left: IR, right: IR): ObjectIR {
	left = resolveStructuralIR(left);
	right = resolveStructuralIR(right);
	if (left.k !== "object" || right.k !== "object") {
		throw new ContinuumTypeError("Merge requires object arguments");
	}
	return mergeObjects(left, right);
}

/** Merge two object IRs: `right`'s props, index signatures and extras win, as in TypeScript's `Merge`. */
export function mergeObjects(left: ObjectIR, right: ObjectIR): ObjectIR {
	const props = [...left.props];
	each(right.props, prop => {
		const index = props.findIndex(candidate => candidate.key === prop.key);
		if (index < 0) props.push(prop);
		else props[index] = prop;
	});
	return {
		k: "object",
		props,
		index: right.index ?? left.index,
		symbolIndex: right.symbolIndex ?? left.symbolIndex,
		patternIndexes:
			left.patternIndexes === undefined && right.patternIndexes === undefined
				? undefined
				: [...(left.patternIndexes ?? []), ...(right.patternIndexes ?? [])],
		extras: right.extras === "keep" ? left.extras : right.extras,
	};
}

/** `Array.liftFrom<T>`: accepts `T` or `T[]`, always yields an array. */
function liftFromIR(element: IR): IR {
	const array: IR = { k: "array", el: element, desc: "an object" };
	return {
		k: "morph",
		input: { k: "union", members: [element, array] },
		fn: value => (Array.isArray(value) ? value : [value]),
		out: array,
	};
}

function parseGeneric(src: string, resolve?: AliasResolver): IR | undefined {
	const generic = genericArguments(src);
	if (generic === undefined) return undefined;
	if (generic.name === "Array.liftFrom" && generic.args.length === 1) {
		return liftFromIR(parseDef(generic.args[0], resolve));
	}
	if (generic.name === "Record" && generic.args.length === 2) {
		return { k: "object", props: [], index: parseDef(generic.args[1], resolve), extras: "keep" };
	}
	if ((generic.name === "Extract" || generic.name === "Exclude") && generic.args.length === 2) {
		return distributeFilter(
			parseDef(generic.args[0], resolve),
			parseDef(generic.args[1], resolve),
			generic.name === "Extract",
		);
	}
	if ((generic.name === "Partial" || generic.name === "Required") && generic.args.length === 1) {
		const object = resolveStructuralIR(parseDef(generic.args[0], resolve));
		if (object.k !== "object") throw new ContinuumTypeError(`${generic.name} requires an object`);
		const optional = generic.name === "Partial";
		return { ...object, props: object.props.map(prop => ({ ...prop, opt: optional })) };
	}
	if ((generic.name === "Pick" || generic.name === "Omit") && generic.args.length === 2) {
		const object = resolveStructuralIR(parseDef(generic.args[0], resolve));
		if (object.k !== "object") throw new ContinuumTypeError(`${generic.name} requires an object`);
		const keys = genericKeys(parseDef(generic.args[1], resolve));
		const pick = generic.name === "Pick";
		return { ...object, props: object.props.filter(prop => keys.has(prop.key) === pick) };
	}
	if (generic.name === "Merge" && generic.args.length === 2) {
		return mergeObjectIR(parseDef(generic.args[0], resolve), parseDef(generic.args[1], resolve));
	}
	return undefined;
}

/**
 * Subtype comparison lives in `type.ts` (it needs full traversal), so it is
 * installed here at module load for the parser's `Extract`/`Exclude` support.
 */
let isAssignable: (source: IR, target: IR) => boolean = () => false;

/** Install the assignability comparator used by `Extract`/`Exclude`. */
export function useAssignability(compare: (source: IR, target: IR) => boolean): void {
	isAssignable = compare;
}

/**
 * Distribute `base` over its union members, keeping those assignable to
 * `target` (`keepAssignable`) or those that are not (`Exclude`).
 */
export function distributeFilter(base: IR, target: IR, keepAssignable: boolean): IR {
	const resolved = base.k === "alias" ? base.resolve() : base;
	const members = resolved.k === "union" ? resolved.members : [resolved];
	const retained = members.filter(member => isAssignable(member, target) === keepAssignable);
	if (retained.length === 0) return { k: "never" };
	return retained.length === 1 ? retained[0] : { k: "union", members: retained };
}

function parseRegexExec(src: string): IR {
	const end = src.lastIndexOf("/");
	if (end < 2) throw new ContinuumTypeError(`unterminated regular expression in "${src}"`);
	let regex: RegExp;
	try {
		regex = new RegExp(src.slice(2, end), src.slice(end + 1));
	} catch {
		throw new ContinuumTypeError(`invalid regular expression "${src.slice(1)}"`);
	}
	return {
		k: "morph",
		input: patternIR(regex),
		fn: (value, context) => {
			regex.lastIndex = 0;
			return regex.exec(value as string) ?? context.error(`a string matching ${regex}`);
		},
	};
}

/** Parse recurring global DSL fragments once; scoped aliases bypass the cache. */
function parseStringDef(src: string, resolve?: AliasResolver): ParsedTop {
	const cacheable = resolve === undefined || (!src.includes("this") && THIS_ONLY_RESOLVERS.has(resolve));
	if (cacheable) {
		const cached = stringDefCache.get(src);
		if (cached) return cached;
	}
	if (/^[A-Za-z_$][\w.$]*(?:\[\])?$/.test(src)) {
		const array = src.endsWith("]");
		const name = array ? src.slice(0, -2) : src;
		if (name !== "keyof") {
			const element = resolveIdentifier(name, src, resolve);
			const parsed: ParsedTop = {
				ir: array ? { k: "array", el: element } : element,
				hasDefault: false,
				optional: false,
			};
			if (cacheable && stringDefCache.size < STRING_DEF_CACHE_MAX) stringDefCache.set(src, parsed);
			return parsed;
		}
	}
	const pipeIndex = src.indexOf("|>");
	if (pipeIndex >= 0) {
		const input = src.slice(0, pipeIndex).trim();
		const output = src.slice(pipeIndex + 2).trim();
		if (input.length === 0 || output.length === 0) {
			throw new ContinuumTypeError(`pipe expression requires operands in "${src}"`);
		}
		const parsedInput = parseStringDef(input, resolve);
		if (parsedInput.hasDefault) {
			throw new ContinuumTypeError(`unexpected pipe expression after default in "${src}"`);
		}
		const parsed: ParsedTop = {
			ir: {
				k: "morph",
				input: parsedInput.ir,
				fn: value => value,
				out: parseStringDef(output, resolve).ir,
			},
			hasDefault: false,
			optional: false,
		};
		if (cacheable && stringDefCache.size < STRING_DEF_CACHE_MAX) stringDefCache.set(src, parsed);
		return parsed;
	}
	const first = src[0];
	let ir: IR | undefined;
	if (first === "'" || first === '"' || isWhitespaceAt(src, 0)) ir = parseLiteralUnion(src);
	if (ir === undefined) {
		if (src.startsWith("x/")) ir = parseRegexExec(src);
		else if (src.endsWith(">")) ir = parseGeneric(src, resolve);
		else if (first === "`" && src.endsWith("`")) ir = templateIR(src.slice(1, -1));
	}

	const parsed: ParsedTop =
		ir === undefined ? new StrParser(src, resolve).parseTop() : { ir, hasDefault: false, optional: false };
	if (cacheable && stringDefCache.size < STRING_DEF_CACHE_MAX) stringDefCache.set(src, parsed);
	return parsed;
}

function flip(op: string): string {
	switch (op) {
		case "<":
			return ">";
		case "<=":
			return ">=";
		case ">":
			return "<";
		default:
			return "<=";
	}
}

function applyEquality(node: IR, value: number | bigint | Date, src: string): IR {
	if (node.k === "union") {
		return { k: "union", members: node.members.map(member => applyEquality(member, value, src)) };
	}
	if (value instanceof Date) {
		if (!acceptsDate(node)) throw new ContinuumTypeError(`Date equality requires Date in "${src}"`);
		return { k: "lit", v: value };
	}
	if (node.k === "number" && typeof value === "number") return { k: "lit", v: value };
	if (node.k === "bigint" && typeof value === "bigint") return { k: "lit", v: value };
	if ((node.k === "string" || node.k === "array") && typeof value === "number") {
		if (!Number.isInteger(value) || value < 0) {
			throw new ContinuumTypeError(`exact length must be a non-negative integer in "${src}"`);
		}
		return { ...node, min: value, max: value };
	}
	throw new ContinuumTypeError(`equality literal is incompatible with ${node.k} in "${src}"`);
}

/**
 * Apply `node CMP value` — numeric/string/array ranges or Date bounds.
 * Copy-on-write: `node` may be shared (string-def cache, generic arguments,
 * resolved aliases), so bounds land on a fresh node, never in place.
 */
function applyBound(node: IR, op: string, value: number | Date, src: string): IR {
	if (node.k === "alias") return applyBound(node.resolve(), op, value, src);
	if (node.k === "refine" && !(value instanceof Date)) {
		return { ...node, base: applyBound(node.base, op, value, src) };
	}
	if (node.k === "union") {
		const kinds = new Set(node.members.map(boundKind));
		if (kinds.size !== 1) throw new ContinuumTypeError(`cannot apply one bound to multiple bound kinds in "${src}"`);
		return { k: "union", members: node.members.map(member => applyBound(member, op, value, src)) };
	}
	if (!(value instanceof Date) && acceptsDate(node)) {
		return applyBound(node, op, new Date(value), src);
	}
	if (value instanceof Date) {
		if (!acceptsDate(node)) throw new ContinuumTypeError(`date bound requires Date in "${src}"`);
		const limit = value.valueOf();
		const relation =
			op === ">=" ? "on or after" : op === ">" ? "later than" : op === "<=" ? "on or before" : "earlier than";
		return {
			k: "refine",
			base: node,
			pred: input => {
				if (!(input instanceof Date)) return false;
				const time = input.valueOf();
				return op === ">=" ? time >= limit : op === ">" ? time > limit : op === "<=" ? time <= limit : time < limit;
			},
			expected: `a Date ${relation} ${value.toISOString()}`,
		};
	}
	if (node.k === "number") {
		const bounded = { ...node };
		switch (op) {
			case ">=":
				bounded.min = value;
				bounded.xmin = false;
				break;
			case ">":
				bounded.min = value;
				bounded.xmin = true;
				break;
			case "<=":
				bounded.max = value;
				bounded.xmax = false;
				break;
			case "<":
				bounded.max = value;
				bounded.xmax = true;
				break;
		}
		if (
			bounded.min !== undefined &&
			bounded.max !== undefined &&
			(bounded.min > bounded.max || (bounded.min === bounded.max && (bounded.xmin || bounded.xmax)))
		) {
			throw new ContinuumTypeError(`numeric range is unsatisfiable in "${src}"`);
		}
		return bounded;
	}
	if (node.k === "string" || node.k === "array") {
		if (!Number.isInteger(value) || value < 0) {
			throw new ContinuumTypeError(`length bound must be a non-negative integer in "${src}"`);
		}
		const bounded = { ...node };
		switch (op) {
			case ">=":
				bounded.min = value;
				break;
			case ">":
				bounded.min = value + 1;
				break;
			case "<=":
				bounded.max = value;
				break;
			case "<":
				bounded.max = value - 1;
				break;
		}
		if (
			(bounded.min !== undefined && bounded.max !== undefined && bounded.min > bounded.max) ||
			(bounded.max ?? 0) < 0
		) {
			throw new ContinuumTypeError(`length range is unsatisfiable in "${src}"`);
		}
		return bounded;
	}
	throw new ContinuumTypeError(`cannot bound ${node.k} in "${src}"`);
}

function acceptsDate(node: IR): boolean {
	return (node.k === "instance" && node.ctor === Date) || (node.k === "refine" && acceptsDate(node.base));
}

// ── definition parser ────────────────────────────────────────────────────────

function isEmbedded(def: unknown): def is EmbeddableSchema {
	return (typeof def === "function" || (typeof def === "object" && def !== null)) && IR_BRAND in def;
}

/** Embed a schema value: inline pure structure, keep `sub` nodes for stepped schemas. */
export function embed(schema: EmbeddableSchema): IR {
	if (schema.hasSteps) return { k: "sub", schema, desc: schema.description, descAuto: schema.ir.desc === undefined };
	if (schema.description !== undefined && schema.ir.desc === undefined) {
		return { ...schema.ir, desc: schema.description, descAuto: true };
	}
	return schema.ir;
}
function boundKind(node: IR): "number" | "length" | "date" | undefined {
	if (node.k === "number") return "number";
	if (node.k === "string" || node.k === "array") return "length";
	if (acceptsDate(node)) return "date";
	return undefined;
}

function isCallback(value: unknown): value is (input: unknown, context: MorphContext) => unknown {
	return typeof value === "function";
}

function isConstructor(value: unknown): value is Constructor {
	return typeof value === "function" && value.prototype !== undefined;
}

function parseTupleItem(def: unknown, resolve?: AliasResolver): TupleItemIR {
	if (Array.isArray(def) && def.length === 2 && def[1] === "?") {
		return { val: parseDef(def[0], resolve), opt: true };
	}
	if (Array.isArray(def) && def.length === 3 && def[1] === "=") {
		return {
			val: parseDef(def[0], resolve),
			opt: true,
			def: def[2],
			defFactory: typeof def[2] === "function",
			hasDefault: true,
		};
	}
	if (typeof def === "string") {
		const parsed = parseStringDef(def, resolve);
		return {
			val: parsed.ir,
			opt: parsed.optional || parsed.hasDefault,
			def: parsed.def,
			hasDefault: parsed.hasDefault,
		};
	}
	return { val: parseDef(def, resolve), opt: false };
}

function cloneTuple(tuple: TupleIR): TupleIR {
	return {
		...tuple,
		prefix: tuple.prefix.map(item => ({ ...item })),
		postfix: [...tuple.postfix],
	};
}

function hasOptionalPrefix(tuple: TupleIR): boolean {
	return tuple.prefix.some(item => item.opt || item.hasDefault === true);
}

function appendTupleItem(tuple: TupleIR, item: TupleItemIR): void {
	if (tuple.variadic !== undefined) {
		if (item.opt || item.hasDefault) {
			throw new ContinuumTypeError("An optional element may not follow a variadic element");
		}
		if (hasOptionalPrefix(tuple)) {
			throw new ContinuumTypeError("A postfix required element cannot follow an optional or defaultable element");
		}
		tuple.postfix.push(item.val);
		return;
	}
	if (item.hasDefault && tuple.prefix.some(prefixItem => prefixItem.opt && !prefixItem.hasDefault)) {
		throw new ContinuumTypeError("A defaultable element may not follow an optional element without a default");
	}
	if (hasOptionalPrefix(tuple) && !item.opt) {
		throw new ContinuumTypeError("required tuple elements cannot follow optional elements");
	}
	tuple.prefix.push(item);
}

function appendTuple(target: TupleIR, spread: TupleIR): void {
	if (target.variadic !== undefined && spread.variadic !== undefined) {
		throw new ContinuumTypeError("a tuple may have one spread followed by an array definition");
	}
	each(spread.prefix, item => {
		appendTupleItem(target, { ...item });
	});
	if (spread.variadic !== undefined) {
		target.variadic = spread.variadic;
	}
	each(spread.postfix, item => {
		appendTupleItem(target, { val: item, opt: false });
	});
}

function spreadAlternatives(spread: IR): TupleIR[] {
	if (spread.k === "alias") return spreadAlternatives(spread.resolve());
	if (spread.k === "sub") return spreadAlternatives(spread.schema.ir);
	if (spread.k === "union") return spread.members.flatMap(spreadAlternatives);
	if (spread.k === "array") return [{ k: "tuple", prefix: [], variadic: spread.el, postfix: [] }];
	if (spread.k === "tuple") return [spread];
	throw new ContinuumTypeError("tuple spread element must be an array");
}

function parseTuple(def: readonly unknown[], resolve?: AliasResolver): IR {
	let branches: TupleIR[] = [{ k: "tuple", prefix: [], postfix: [] }];
	{
		let index = 0;
		const spin18 = (budget18: number): Break | undefined => {
			if (!(index < def.length)) return BREAK;
			if (def[index] === "...") {
				if (index + 1 >= def.length) {
					throw new ContinuumTypeError("a tuple may have one spread followed by an array definition");
				}
				const alternatives = spreadAlternatives(parseDef(def[++index], resolve));
				const distributed: TupleIR[] = [];
				each(branches, branch => {
					each(alternatives, alternative => {
						const next = cloneTuple(branch);
						appendTuple(next, alternative);
						distributed.push(next);
					});
				});
				branches = distributed;
				{
					index++;
					return budget18 === 0 ? undefined : spin18(budget18 - 1);
				}
			}
			const item = parseTupleItem(def[index], resolve);
			each(branches, branch => {
				appendTupleItem(branch, { ...item });
			});

			index++;
			return budget18 === 0 ? undefined : spin18(budget18 - 1);
		};
		unfold(() => spin18(64));
	}
	return branches.length === 1 ? branches[0] : { k: "union", members: branches };
}

/** Build the runtime schema for an object's or tuple's keys. */
export function keyOf(node: IR): IR {
	if (node.k === "alias") return keyOf(node.resolve());
	if (node.k === "sub") return keyOf(node.schema.ir);
	if (node.k === "refine") return keyOf(node.base);
	if (node.k === "intersection") {
		const members = node.members.flatMap(member => {
			const keys = keyOf(member);
			return keys.k === "union" ? keys.members : [keys];
		});
		return members.length === 1 ? members[0] : { k: "union", members };
	}
	if (node.k === "object") {
		const members: IR[] = node.props.map(prop => ({ k: "lit", v: prop.key }));
		if (node.index !== undefined || (node.patternIndexes?.length ?? 0) > 0) members.push({ k: "string" });
		if (node.symbolIndex !== undefined) members.push({ k: "symbol" });
		if (members.length === 0) return { k: "never" };
		return members.length === 1 ? members[0] : { k: "union", members };
	}
	if (node.k === "tuple") return { k: "number", int: true, min: 0 };
	if (node.k === "union") {
		if (node.members.length === 0) return { k: "never" };
		const literalSets = node.members.map(member => {
			const keyed = keyOf(member);
			const literals = keyed.k === "union" ? keyed.members : [keyed];
			const keys = new Set<PropertyKey>();
			each(literals, literal => {
				if (
					literal.k === "lit" &&
					(typeof literal.v === "string" || typeof literal.v === "number" || typeof literal.v === "symbol")
				) {
					keys.add(literal.v);
				}
			});
			return keys;
		});
		const common = [...literalSets[0]].filter(key => literalSets.slice(1).every(keys => keys.has(key)));
		if (common.length === 0) throw new ContinuumTypeError("keyof operand must be an object");
		const members = common.map(value => ({ k: "lit", v: value }) satisfies IR);
		return members.length === 1 ? members[0] : { k: "union", members };
	}
	throw new ContinuumTypeError("keyof operand must be an object");
}

function parseArrayExpression(def: readonly unknown[], resolve?: AliasResolver): IR {
	if (def.length === 2 && def[1] === "[]") return { k: "array", el: parseDef(def[0], resolve) };
	if (def.length === 2 && def[0] === "keyof") return keyOf(parseDef(def[1], resolve));
	if (def[0] === "instanceof") {
		const members: IR[] = [];
		{
			let cursor2 = 1;
			const spin19 = (index: number, budget19: number): Break | undefined => {
				if (!(index < def.length)) return BREAK;
				const ctor = def[index];
				if (!isConstructor(ctor)) throw new ContinuumTypeError("instanceof operands must be constructors");
				members.push({
					k: "instance",
					ctor,
					expected: ctor === Error ? "an Error" : `an instance of ${ctor.name || "the constructor"}`,
				});

				if (budget19 === 0) {
					cursor2 = index + 1;
					return;
				}
				return spin19(index + 1, budget19 - 1);
			};
			unfold(() => spin19(cursor2, 64));
		}
		return members.length === 1 ? members[0] : { k: "union", members };
	}
	if (def[0] === "===") {
		const members = def.slice(1).map(value => ({ k: "lit", v: value }) satisfies IR);
		if (members.length === 0) return { k: "never" };
		return members.length === 1 ? members[0] : { k: "union", members };
	}
	if (def.length >= 3 && def[1] === "|") {
		return { k: "union", members: [parseDef(def[0], resolve), parseDef(def[2], resolve)] };
	}
	if (def.length >= 3 && def[1] === "&") {
		return { k: "intersection", members: [parseDef(def[0], resolve), parseDef(def[2], resolve)] };
	}
	if (def.length === 3 && def[1] === "=>") {
		if (!isCallback(def[2])) throw new ContinuumTypeError("morph operator requires a function");
		return { k: "morph", input: parseDef(def[0], resolve), fn: def[2] };
	}
	if (def.length === 3 && def[1] === "|>") {
		return { k: "morph", input: parseDef(def[0], resolve), fn: value => value, out: parseDef(def[2], resolve) };
	}
	if (def.length === 3 && def[1] === ":") {
		if (!isCallback(def[2])) throw new ContinuumTypeError("narrow operator requires a predicate");
		const predicate = def[2];
		const name = predicate.name;
		const expected = name.length === 0 ? "valid according to an anonymous predicate" : `valid according to ${name}`;
		return {
			k: "refine",
			base: parseDef(def[0], resolve),
			pred: value => {
				let errors: ContinuumErrors | undefined;
				const error = (
					input:
						| string
						| {
								expected: string;
								actual?: unknown;
								path?: readonly PropertyKey[];
								relativePath?: readonly PropertyKey[];
						  },
				): ContinuumErrors => {
					const detail = typeof input === "string" ? { expected: input } : input;
					const next = ContinuumErrors.single(
						[...(detail.path ?? detail.relativePath ?? [])],
						detail.expected,
						value,
						{
							preserveActual: true,
							...(Object.hasOwn(detail, "actual") ? { actual: String(detail.actual) } : {}),
						},
					);
					if (errors) errors.append(next);
					else errors = next;
					return next;
				};
				const result = predicate(value, { error, reject: error });
				return errors ?? (result instanceof ContinuumErrors ? result : result === true);
			},
			expected,
		};
	}
	if (def.length >= 3 && def[1] === "@") {
		const base = parseDef(def[0], resolve);
		const meta = def[2];
		if (typeof meta === "string") return { ...base, desc: meta, cfg: { ...base.cfg, expected: meta } };
		if (typeof meta === "object" && meta !== null) {
			const config = meta as ErrorConfig & { description?: string };
			return {
				...base,
				cfg: {
					...(typeof config.description === "string" ? { expected: config.description } : {}),
					...config,
				},
				...(typeof config.description === "string" ? { desc: config.description } : {}),
			};
		}
		return base;
	}
	return parseTuple(def, resolve);
}

function isObjectDefinition(def: unknown): def is Record<PropertyKey, unknown> {
	return (
		typeof def === "object" &&
		def !== null &&
		!Array.isArray(def) &&
		!(def instanceof RegExp) &&
		!(def instanceof Date)
	);
}

function spreadObjectOf(ir: IR): Extract<IR, { k: "object" }> | undefined {
	if (ir.k === "alias") return spreadObjectOf(ir.resolve());
	if (ir.k === "sub") return spreadObjectOf(ir.schema.ir);
	if (ir.k === "refine") return spreadObjectOf(ir.base);
	if (ir.k === "anyobject") return { k: "object", props: [], extras: "keep" };
	if (ir.k === "object") return ir;
	if (ir.k !== "intersection") return undefined;
	let result: Extract<IR, { k: "object" }> = { k: "object", props: [], extras: "keep" };
	{
		const walked = firstKernel(
			ir.members,
			(member): Returned<Extract<IR, { k: "object" }> | undefined> | undefined => {
				const object = spreadObjectOf(member);
				if (object === undefined) return returning(undefined);
				result = mergeObjectIR(result, object);
			},
		);
		if (walked) return walked.value;
	}
	return result;
}

function indexKeyKind(
	key: IR,
	value: IR,
	props: PropIR[],
	indexes: {
		string?: IR;
		symbol?: IR;
		patterns: { key: IR; val: IR }[];
	},
): void {
	if (key.k === "alias") return indexKeyKind(key.resolve(), value, props, indexes);
	if (key.k === "union") {
		each(key.members, member => {
			indexKeyKind(member, value, props, indexes);
		});
		return;
	}
	if (key.k === "lit" && (typeof key.v === "string" || typeof key.v === "symbol")) {
		props.push({ key: key.v, opt: false, val: value });
		return;
	}
	if (key.k === "string") {
		indexes.string = value;
		return;
	}
	if (key.k === "symbol") {
		indexes.symbol = value;
		return;
	}
	if (key.k === "refine" && key.base.k === "string") {
		indexes.patterns.push({ key, val: value });
		return;
	}
	throw new ContinuumTypeError(`indexed key definition must resolve to a string or symbol (was ${expectedOf(key)})`);
}

function addObjectProp(props: PropIR[], spreadKeys: Set<PropertyKey> | undefined, prop: PropIR): void {
	if (spreadKeys === undefined) {
		props.push(prop);
		return;
	}
	const previous = props.findIndex(candidate => candidate.key === prop.key);
	if (previous < 0) {
		props.push(prop);
		return;
	}
	if (!spreadKeys.delete(prop.key)) throw new ContinuumTypeError(`duplicate object key ${String(prop.key)}`);
	props[previous] = prop;
}

/**
 * One object property from its definition value: a string def (`"T?"`, `"T = d"`), a `[T, "?"]` /
 * `[T, "=", d]` tuple, an embedded schema, a nested object definition, or any other def. `opt` is
 * the key's own optional marker.
 */
function parseProp(key: PropertyKey, opt: boolean, val: unknown, resolve: AliasResolver | undefined): PropIR {
	if (typeof val === "string") {
		const parsed = parseStringDef(val, resolve);
		const prop: PropIR = { key, opt: opt || parsed.optional, val: parsed.ir };
		if (parsed.hasDefault) {
			prop.def = parsed.def;
			prop.hasDefault = true;
		}
		return prop;
	}
	if (Array.isArray(val) && val.length === 2 && val[1] === "?") {
		return { key, opt: true, val: parseDef(val[0], resolve) };
	}
	if (Array.isArray(val) && val.length === 3 && val[1] === "=") {
		return {
			key,
			opt,
			val: parseDef(val[0], resolve),
			def: val[2],
			defFactory: typeof val[2] === "function",
			hasDefault: true,
		};
	}
	if (isEmbedded(val)) {
		return val.hasDefault
			? {
					key,
					opt,
					val: embed(val),
					def: val.hasDefaultOutput ? val.defaultOutput : val.defaultValue,
					defFactory: typeof val.defaultValue === "function",
					hasDefault: true,
					defValidated: val.hasDefaultOutput,
				}
			: { key, opt, val: embed(val) };
	}
	return {
		key,
		opt,
		val: isObjectDefinition(val) ? parseObjectDefinition(val, resolve) : parseDef(val, resolve),
	};
}

function parseObjectDefinition(def: Record<PropertyKey, unknown>, resolve?: AliasResolver): IR {
	const props: PropIR[] = [];
	let spreadKeys: Set<PropertyKey> | undefined;
	let normalizedKey: PropertyKey | undefined;
	let normalizedKeys: PropertyKey[] | undefined;
	// Distinct unescaped "key?" names remain distinct when the suffix is
	// stripped. A run of them need only check against the preceding properties.
	let optionalRunStart = 0;
	let indexes:
		| {
				string?: IR;
				symbol?: IR;
				patterns: { key: IR; val: IR }[];
		  }
		| undefined;
	let extras: Extras = "keep";
	let simple = true;
	each(forInKeys(def), originalKey => {
		if (!Object.hasOwn(def, originalKey)) return;
		const val = def[originalKey];
		if (originalKey === "+") {
			if (val === "reject" || val === "delete") {
				extras = val;
				if (val === "delete") simple = false;
			} else if (val === "ignore") extras = "keep";
			else throw new ContinuumTypeError(`bad "+" value ${String(val)}`);
			return;
		}
		if (originalKey === "...") {
			const parsed = parseDef(val, resolve);
			const spread = spreadObjectOf(parsed);
			if (spread === undefined) {
				throw new ContinuumTypeError(`object spread must resolve to an object literal (was ${expectedOf(parsed)})`);
			}
			if (simple && !isSimpleIR(spread)) simple = false;
			spreadKeys ??= new Set();
			each(spread.props, prop => {
				const previous = props.findIndex(candidate => candidate.key === prop.key);
				if (previous < 0) props.push(prop);
				else props[previous] = prop;
				spreadKeys!.add(prop.key);
			});
			if (spread.index !== undefined || spread.symbolIndex !== undefined || spread.patternIndexes !== undefined) {
				const objectIndexes = indexes ?? { patterns: [] };
				indexes = objectIndexes;
				objectIndexes.string ??= spread.index;
				objectIndexes.symbol ??= spread.symbolIndex;
				if (spread.patternIndexes !== undefined) objectIndexes.patterns.push(...spread.patternIndexes);
			}
			if (spread.extras !== "keep") extras = spread.extras;
			optionalRunStart = props.length;
			return;
		}
		if (originalKey[0] === "[" && originalKey.endsWith("]")) {
			let value: IR;
			if (typeof val === "string") {
				const parsed = parseStringDef(val, resolve);
				if (parsed.hasDefault) throw new ContinuumTypeError("index signatures cannot specify a default");
				value = parsed.ir;
			} else {
				if (Array.isArray(val) && val.length === 3 && val[1] === "=") {
					throw new ContinuumTypeError("index signatures cannot specify a default");
				}
				value = parseDef(val, resolve);
				if (isEmbedded(val) && val.hasDefault) {
					throw new ContinuumTypeError("index signatures cannot specify a default");
				}
			}
			const keyDefinition = originalKey.slice(1, -1);
			const regex = /^\/((?:\\.|[^\\/])*)\/([dgimsuvy]*)$/.exec(keyDefinition);
			let key: IR;
			if (regex === null) {
				key = parseDef(keyDefinition, resolve);
			} else {
				try {
					key = patternIR(new RegExp(regex[1], regex[2]));
				} catch {
					throw new ContinuumTypeError(`invalid index signature pattern ${keyDefinition}`);
				}
			}
			const objectIndexes = indexes ?? { patterns: [] };
			indexes = objectIndexes;
			indexKeyKind(key, value, props, objectIndexes);
			optionalRunStart = props.length;
			if (simple && (!isSimpleIR(key) || !isSimpleIR(value))) simple = false;
			return;
		}
		const question = originalKey.endsWith("?");
		const escapedOptional = question && originalKey.endsWith("\\?");
		const escapedMeta =
			originalKey[0] === "\\" && (originalKey === "\\+" || originalKey === "\\..." || originalKey.startsWith("\\["));
		const opt = question && !escapedOptional && !escapedMeta;
		const key = opt
			? originalKey.slice(0, -1)
			: escapedOptional
				? `${originalKey.slice(0, -2)}?`
				: escapedMeta
					? originalKey.slice(1)
					: originalKey;
		const prop = parseProp(key, opt, val, resolve);
		if (key !== originalKey) {
			if (!spreadKeys?.has(key)) {
				const end = opt ? optionalRunStart : props.length;
				{
					let cursor3 = 0;
					const spin20 = (i: number, budget20: number): Break | undefined => {
						if (!(i < end)) return BREAK;
						if (props[i].key === key) throw new ContinuumTypeError(`duplicate object key ${String(key)}`);

						if (budget20 === 0) {
							cursor3 = i + 1;
							return;
						}
						return spin20(i + 1, budget20 - 1);
					};
					unfold(() => spin20(cursor3, 64));
				}
			}
			if (normalizedKey === undefined) normalizedKey = key;
			else {
				normalizedKeys ??= [normalizedKey];
				normalizedKeys.push(key);
			}
		} else if (!spreadKeys?.has(key) && (key === normalizedKey || normalizedKeys?.includes(key))) {
			throw new ContinuumTypeError(`duplicate object key ${String(key)}`);
		}
		if (opt && prop.hasDefault) throw new ContinuumTypeError(`optional key ${String(key)} cannot specify a default`);
		if (simple && (prop.hasDefault || !isSimpleIR(prop.val))) simple = false;
		addObjectProp(props, spreadKeys, prop);
		if (!opt) optionalRunStart = props.length;
	});
	each(Object.getOwnPropertySymbols(def), key => {
		if (!Object.prototype.propertyIsEnumerable.call(def, key)) return;
		const val = def[key];
		const prop = parseProp(key, false, val, resolve);
		if (simple && (prop.hasDefault || !isSimpleIR(prop.val))) simple = false;
		addObjectProp(props, spreadKeys, prop);
	});
	const object: IR = {
		k: "object",
		props,
		index: indexes?.string,
		symbolIndex: indexes?.symbol,
		patternIndexes: indexes === undefined || indexes.patterns.length === 0 ? undefined : indexes.patterns,
		extras,
	};
	object[kSimple] = simple;
	object[kSimpleOwner] = object;
	return object;
}

/** Parse a definition, optionally resolving names from an enclosing scope. */
export function parseDef(def: unknown, resolve?: AliasResolver): IR {
	if (typeof def === "string") {
		const parsed = parseStringDef(def, resolve);
		if (parsed.hasDefault) {
			throw new ContinuumTypeError("A default may only be specified for an object property or tuple element");
		}
		if (parsed.optional) {
			throw new ContinuumTypeError(`optional "?" marker is only valid on object property values`);
		}
		return parsed.ir;
	}
	if (Array.isArray(def)) {
		if (def.length === 3 && def[1] === "=") {
			throw new ContinuumTypeError("A default may only be specified for an object property or tuple element");
		}
		return parseArrayExpression(def, resolve);
	}
	if (def instanceof RegExp) return patternIR(def);
	if (def instanceof Date) return { k: "lit", v: def };
	if (isEmbedded(def)) return embed(def);
	if (typeof def === "function") {
		const resolved = Reflect.apply(def, undefined, []);
		if (!isEmbedded(resolved)) {
			throw new ContinuumTypeError(`thunk must return a Type (was ${typeof resolved})`);
		}
		return embed(resolved);
	}
	if (isObjectDefinition(def)) return parseObjectDefinition(def, resolve);
	throw new ContinuumTypeError(`unsupported definition ${String(def)} (was ${typeof def})`);
}

/** Whether `ir` needs no construction-time normalization or morph analysis. */
export function isSimpleIR(ir: IR): boolean {
	const cached = ir[kSimpleOwner] === ir ? ir[kSimple] : undefined;
	if (cached !== undefined) return cached;
	const simple = scanSimpleIR(ir);
	ir[kSimple] = simple;
	ir[kSimpleOwner] = ir;
	return simple;
}

const nonUnit = Symbol("non-primitive-unit");

function primitiveUnit(ir: IR): unknown {
	if (ir.k === "null") return null;
	if (ir.k === "undefined") return undefined;
	if (ir.k === "lit" && (ir.v === null || (typeof ir.v !== "object" && typeof ir.v !== "function"))) return ir.v;
	return nonUnit;
}

/** Distinct primitive units cannot prune each other. Also recognize nullable
 * primitive domains, without allocating a set for the common binary unions. */
function isSimpleUnion(members: IR[]): boolean {
	if (members.length < 2) return false;
	if (members.length === 2) {
		const a = primitiveUnit(members[0]);
		const b = primitiveUnit(members[1]);
		if (a !== nonUnit && b !== nonUnit) return a !== b && !(typeof a === "boolean" && typeof b === "boolean");
		const other = a === null || a === undefined ? members[1] : b === null || b === undefined ? members[0] : undefined;
		return (
			other?.k === "string" ||
			other?.k === "number" ||
			other?.k === "boolean" ||
			other?.k === "bigint" ||
			other?.k === "symbol"
		);
	}
	const first = primitiveUnit(members[0]);
	if (first === nonUnit) return false;
	const values = new Set<unknown>();
	values.add(first);
	{
		let cursor4 = 1;
		const spin21 = (i: number, budget21: number): Returned<boolean> | Break | undefined => {
			if (!(i < members.length)) return BREAK;
			const value = primitiveUnit(members[i]);
			if (value === nonUnit || values.has(value)) return returning(false);
			values.add(value);

			if (budget21 === 0) {
				cursor4 = i + 1;
				return;
			}
			return spin21(i + 1, budget21 - 1);
		};
		{
			const walked1 = unfold(() => spin21(cursor4, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return true;
}

function scanSimpleIR(ir: IR): boolean {
	switch (ir.k) {
		case "intersection":
		case "morph":
		case "sub":
		case "alias":
			return false;
		case "refine":
			return scanSimpleIR(ir.base);
		case "union":
			return isSimpleUnion(ir.members);
		case "array":
			return scanSimpleIR(ir.el);
		case "tuple":
			{
				const walked2 = firstKernel(ir.prefix, (item): Returned<boolean> | undefined => {
					if (item.hasDefault || !scanSimpleIR(item.val)) return returning(false);
				});
				if (walked2) return walked2.value;
			}
			if (ir.variadic !== undefined && !scanSimpleIR(ir.variadic)) return false;
			{
				const walked3 = firstKernel(ir.postfix, (item): Returned<boolean> | undefined => {
					if (!scanSimpleIR(item)) return returning(false);
				});
				if (walked3) return walked3.value;
			}
			return true;
		case "object":
			if (ir.extras === "delete") return false;
			{
				const walked4 = firstKernel(ir.props, (prop): Returned<boolean> | undefined => {
					if (prop.hasDefault || !scanSimpleIR(prop.val)) return returning(false);
				});
				if (walked4) return walked4.value;
			}
			if (ir.index !== undefined && !scanSimpleIR(ir.index)) return false;
			if (ir.symbolIndex !== undefined && !scanSimpleIR(ir.symbolIndex)) return false;
			if (ir.patternIndexes !== undefined) {
				{
					const walked5 = firstKernel(ir.patternIndexes, (pattern): Returned<boolean> | undefined => {
						if (!scanSimpleIR(pattern.key) || !scanSimpleIR(pattern.val)) return returning(false);
					});
					if (walked5) return walked5.value;
				}
			}
			return true;
		default:
			return true;
	}
}

/** True when validating `ir` can produce an output different from its input. */
export function hasMorph(ir: IR): boolean {
	const cached = ir[kMorphOwner] === ir ? ir[kMorph] : undefined;
	if (cached !== undefined) return cached;
	const result = scanMorph(ir);
	ir[kMorph] = result;
	ir[kMorphOwner] = ir;
	return result;
}

function scanMorph(ir: IR, activeAliases?: Set<IR>): boolean {
	const cached = ir[kMorphOwner] === ir ? ir[kMorph] : undefined;
	if (cached !== undefined) return cached;

	let result = false;
	switch (ir.k) {
		case "sub":
		case "morph":
			result = true;
			break;
		case "alias": {
			if (activeAliases?.has(ir)) return false;
			const aliases = activeAliases ?? new Set<IR>();
			aliases.add(ir);
			result = scanMorph(ir.resolve(), aliases);
			aliases.delete(ir);
			return result;
		}
		case "object":
			result = ir.extras === "delete";
			{
				let cursor5 = 0;
				const spin22 = (index: number, budget22: number): Break | undefined => {
					if (!(!result && index < ir.props.length)) return BREAK;
					const prop = ir.props[index];
					result = prop.hasDefault === true || scanMorph(prop.val, activeAliases);

					if (budget22 === 0) {
						cursor5 = index + 1;
						return;
					}
					return spin22(index + 1, budget22 - 1);
				};
				unfold(() => spin22(cursor5, 64));
			}
			if (!result && ir.index !== undefined) result = scanMorph(ir.index, activeAliases);
			if (!result && ir.symbolIndex !== undefined) result = scanMorph(ir.symbolIndex, activeAliases);
			if (!result && ir.patternIndexes !== undefined) {
				firstKernel(ir.patternIndexes, pattern => {
					if (scanMorph(pattern.val, activeAliases)) {
						result = true;
						return BREAK;
					}
				});
			}
			break;
		case "array":
			result = scanMorph(ir.el, activeAliases);
			break;
		case "union":
		case "intersection":
			firstKernel(ir.members, member => {
				if (scanMorph(member, activeAliases)) {
					result = true;
					return BREAK;
				}
			});
			break;
		case "refine":
			result = scanMorph(ir.base, activeAliases);
			break;
		case "tuple":
			firstKernel(ir.prefix, item => {
				if (item.hasDefault === true || scanMorph(item.val, activeAliases)) {
					result = true;
					return BREAK;
				}
			});
			if (!result && ir.variadic !== undefined) result = scanMorph(ir.variadic, activeAliases);
			if (!result) {
				firstKernel(ir.postfix, item => {
					if (scanMorph(item, activeAliases)) {
						result = true;
						return BREAK;
					}
				});
			}
			break;
	}
	return result;
}

/**
 * True when a traversal of `ir` can revisit nodes through recursive aliases,
 * requiring cycle guards in the interpreter. Embedded sub-schemas run their
 * own guarded traversal and are intentionally not inspected.
 */
export function hasAlias(ir: IR): boolean {
	const cached = ir[kAliasOwner] === ir ? ir[kAlias] : undefined;
	if (cached !== undefined) return cached;
	const result = scanAlias(ir);
	ir[kAlias] = result;
	ir[kAliasOwner] = ir;
	return result;
}

function scanAlias(ir: IR): boolean {
	const cached = ir[kAliasOwner] === ir ? ir[kAlias] : undefined;
	if (cached !== undefined) return cached;
	switch (ir.k) {
		case "alias":
			return true;
		case "object":
			{
				const walked6 = firstKernel(ir.props, (prop): Returned<boolean> | undefined => {
					if (scanAlias(prop.val)) return returning(true);
				});
				if (walked6) return walked6.value;
			}
			if (ir.index !== undefined && scanAlias(ir.index)) return true;
			if (ir.symbolIndex !== undefined && scanAlias(ir.symbolIndex)) return true;
			if (ir.patternIndexes !== undefined) {
				{
					const walked7 = firstKernel(ir.patternIndexes, (pattern): Returned<boolean> | undefined => {
						if (scanAlias(pattern.key) || scanAlias(pattern.val)) return returning(true);
					});
					if (walked7) return walked7.value;
				}
			}
			return false;
		case "array":
			return scanAlias(ir.el);
		case "tuple":
			{
				const walked8 = firstKernel(ir.prefix, (item): Returned<boolean> | undefined => {
					if (scanAlias(item.val)) return returning(true);
				});
				if (walked8) return walked8.value;
			}
			if (ir.variadic !== undefined && scanAlias(ir.variadic)) return true;
			{
				const walked9 = firstKernel(ir.postfix, (item): Returned<boolean> | undefined => {
					if (scanAlias(item)) return returning(true);
				});
				if (walked9) return walked9.value;
			}
			return false;
		case "union":
		case "intersection":
			{
				const walked10 = firstKernel(ir.members, (member): Returned<boolean> | undefined => {
					if (scanAlias(member)) return returning(true);
				});
				if (walked10) return walked10.value;
			}
			return false;
		case "refine":
			return scanAlias(ir.base);
		case "morph":
			return scanAlias(ir.input) || (ir.out !== undefined && scanAlias(ir.out));
		default:
			return false;
	}
}

/** Human-readable expectation for error messages, e.g. `"a string"`. */
export function expectedOf(ir: IR): string {
	if (ir.desc !== undefined) return ir.desc;
	switch (ir.k) {
		case "unknown":
			return "unknown";
		case "null":
			return "null";
		case "undefined":
			return "undefined";
		case "boolean":
			return "boolean";
		case "bigint":
			return "a bigint";
		case "symbol":
			return "a symbol";
		case "never":
			return "never";
		case "anyobject":
			return "an object";
		case "string": {
			let out = ir.url ? "a URL string" : "a string";
			if (ir.min !== undefined && ir.max !== undefined) out += ` (length ${ir.min} to ${ir.max})`;
			else if (ir.min !== undefined) out += ` (length at least ${ir.min})`;
			else if (ir.max !== undefined) out += ` (length at most ${ir.max})`;
			return out;
		}
		case "number": {
			let out = ir.int ? "an integer" : "a number";
			if (ir.min !== undefined) out += ` ${ir.xmin ? "more than" : "at least"} ${ir.min}`;
			if (ir.max !== undefined)
				out += `${ir.min !== undefined ? " and" : ""} ${ir.xmax ? "less than" : "at most"} ${ir.max}`;
			if (ir.divisor !== undefined) out += ` divisible by ${ir.divisor}`;
			return out;
		}
		case "lit":
			return ir.v instanceof Date
				? `the date ${ir.v.toISOString()}`
				: typeof ir.v === "string"
					? JSON.stringify(ir.v)
					: String(ir.v);
		case "union": {
			if (ir.members.length === 0) return "";
			const first = expectedOf(ir.members[0]);
			if (ir.members.length === 1) return first;
			const second = expectedOf(ir.members[1]);
			if (ir.members.length === 2) return first === second ? first : `${first} or ${second}`;
			const expectations = first === second ? [first] : [first, second];
			{
				let cursor6 = 2;
				const spin23 = (i: number, budget23: number): Break | undefined => {
					if (!(i < ir.members.length)) return BREAK;
					const expected = expectedOf(ir.members[i]);
					if (!expectations.includes(expected)) expectations.push(expected);

					if (budget23 === 0) {
						cursor6 = i + 1;
						return;
					}
					return spin23(i + 1, budget23 - 1);
				};
				unfold(() => spin23(cursor6, 64));
			}
			return expectations.join(" or ");
		}
		case "intersection":
			return ir.members.map(expectedOf).join(" and ");
		case "array":
			return "an array";
		case "tuple":
			return "a tuple";
		case "object":
			return "an object";
		case "instance":
			return ir.expected;
		case "refine":
			return ir.expected;
		case "morph":
			return expectedOf(ir.input);
		case "alias":
			return ir.name === "this" ? expectedOf(ir.resolve()) : ir.name;
		case "sub":
			return ir.desc ?? ir.schema.description ?? expectedOf(ir.schema.ir);
	}
}
