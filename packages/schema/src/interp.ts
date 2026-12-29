/**
 * Tree-walking validator used for a schema's first few calls and as the
 * targeted fallback for recursive or predicate-only JIT subtrees.
 *
 * Semantics must stay in lockstep with `compile.ts`:
 * - success returns the output value; the input is returned as-is unless the
 *   schema morphs (defaults, `"+": "delete"`, embedded stepped schemas), in
 *   which case a fresh object/array is produced and the input is untouched
 * - failure returns an `ContinuumErrors` with a single fast-fail entry
 */
import { MISSING, ContinuumErrors } from "./errors";
import { expectedOf, hasAlias, hasMorph, type IR } from "./ir";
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

const own = Object.prototype.hasOwnProperty;
/** Return an independent runtime value for a prevalidated static default. */
export function materializeDefault(payload: unknown): unknown {
	if (payload === null || typeof payload !== "object") return payload;
	if (payload instanceof Date) return new Date(payload);
	return structuredClone(payload);
}
let activeVisits: WeakMap<object, Set<IR>> | undefined;
let activeChecks: WeakMap<object, Set<IR>> | undefined;

/**
 * Validate `value` against `ir`; returns output value or `ContinuumErrors`.
 * `path` seeds the traversal location so nested step callbacks observe
 * absolute ctx.path values when a compiled parent delegates a subtree;
 * resulting error paths are then already absolute.
 */
export function walk(ir: IR, value: unknown, path: PropertyKey[] = []): unknown {
	const previousVisits = activeVisits;
	const previousChecks = activeChecks;
	// Created lazily by visit/checks only when a recursive-alias node is reached.
	activeVisits = undefined;
	activeChecks = undefined;
	try {
		return visit(ir, value, path);
	} finally {
		activeVisits = previousVisits;
		activeChecks = previousChecks;
	}
}

function fail(path: PropertyKey[], expected: string, data: unknown): ContinuumErrors {
	const storedPath = path.length === 0 ? undefined : path.length === 1 ? path[0] : [...path];
	return new ContinuumErrors(storedPath, expected, data);
}

/**
 * Visits `value` at `key` (pushed onto `path`): a failure merges into `errors`, a pass is stored
 * at `target[key]` when morphing. Returns the merged errors.
 */
function visitInto<K extends PropertyKey>(
	errors: ContinuumErrors | undefined,
	ir: IR,
	value: unknown,
	key: K,
	path: PropertyKey[],
	target: { [P in K]?: unknown } | undefined,
): ContinuumErrors | undefined {
	path.push(key);
	const result = visit(ir, value, path);
	path.pop();
	return collectVisit(errors, result, key, target);
}

function collectVisit<K extends PropertyKey>(
	errors: ContinuumErrors | undefined,
	result: unknown,
	key: K,
	target: { [P in K]?: unknown } | undefined,
): ContinuumErrors | undefined {
	if (result instanceof ContinuumErrors) return errors ? errors.append(result) : result;
	if (target) target[key] = result;
	return errors;
}

/** Merges a failure at `key` (pushed onto `path`) into `errors`. */
function failInto(
	errors: ContinuumErrors | undefined,
	path: PropertyKey[],
	key: PropertyKey,
	expected: string,
	data: unknown,
): ContinuumErrors {
	path.push(key);
	const error = fail(path, expected, data);
	path.pop();
	return errors ? errors.append(error) : error;
}

/** Pure predicate used for union-member scanning (no morphs, no errors). */
function checks(ir: IR, v: unknown): boolean {
	// Cycle guards are only needed when the subtree can revisit nodes through
	// recursive aliases; plain schemas skip the WeakMap bookkeeping entirely.
	if (typeof v !== "object" || v === null || !hasAlias(ir)) return checkNode(ir, v);
	activeChecks ??= new WeakMap();
	const visits = activeChecks;
	let visited = visits.get(v);
	if (visited?.has(ir)) return true;
	if (visited === undefined) {
		visited = new Set();
		visits.set(v, visited);
	}
	visited.add(ir);
	try {
		return checkNode(ir, v);
	} finally {
		visited.delete(ir);
	}
}

function checkNode(ir: IR, v: unknown): boolean {
	switch (ir.k) {
		case "unknown":
			return true;
		case "null":
			return v === null;
		case "undefined":
			return v === undefined;
		case "boolean":
			return typeof v === "boolean";
		case "bigint":
			return typeof v === "bigint";
		case "symbol":
			return typeof v === "symbol";
		case "never":
			return false;
		case "anyobject":
			return typeof v === "object" && v !== null;
		case "string":
			return (
				typeof v === "string" &&
				(ir.min === undefined || v.length >= ir.min) &&
				(ir.max === undefined || v.length <= ir.max) &&
				(!ir.url || URL.canParse(v))
			);
		case "number":
			if (typeof v !== "number") return false;
			return (
				(ir.int ? Number.isInteger(v) : Number.isFinite(v)) &&
				(ir.divisor === undefined || v % ir.divisor === 0) &&
				(ir.min === undefined || (ir.xmin ? v > ir.min : v >= ir.min)) &&
				(ir.max === undefined || (ir.xmax ? v < ir.max : v <= ir.max))
			);
		case "lit":
			return ir.v instanceof Date ? v instanceof Date && v.valueOf() === ir.v.valueOf() : v === ir.v;
		case "union":
			return ir.members.some(m => checks(m, v));
		case "intersection":
			return ir.members.every(member => checks(member, v));
		case "array": {
			if (!Array.isArray(v)) return false;
			if (ir.min !== undefined && v.length < ir.min) return false;
			if (ir.max !== undefined && v.length > ir.max) return false;
			{
				const walked = firstKernel(v, (element): Returned<boolean> | undefined => {
					if (!checks(ir.el, element)) return returning(false);
				});
				if (walked) return walked.value;
			}
			return true;
		}
		case "tuple": {
			if (!Array.isArray(v)) return false;
			let required = ir.postfix.length;
			each(ir.prefix, item => {
				if (!item.opt && !item.hasDefault) required++;
			});
			if (v.length < required) return false;
			if (ir.variadic === undefined && v.length > ir.prefix.length + ir.postfix.length) return false;
			const postfixStart = v.length - ir.postfix.length;
			const prefixCount = Math.min(ir.prefix.length, postfixStart);
			{
				let cursor2 = 0;
				const spin = (index: number, budget: number): Returned<boolean> | Break | undefined => {
					if (!(index < prefixCount)) return BREAK;
					if (!checks(ir.prefix[index].val, v[index])) return returning(false);

					if (budget === 0) {
						cursor2 = index + 1;
						return;
					}
					return spin(index + 1, budget - 1);
				};
				{
					const walked1 = unfold(() => spin(cursor2, 64));
					if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
				}
			}
			{
				let cursor3 = prefixCount;
				const spin2 = (index: number, budget2: number): Returned<boolean> | Break | undefined => {
					if (!(index < ir.prefix.length)) return BREAK;
					const item = ir.prefix[index];
					if (!item.opt && !item.hasDefault) return returning(false);

					if (budget2 === 0) {
						cursor3 = index + 1;
						return;
					}
					return spin2(index + 1, budget2 - 1);
				};
				{
					const walked2 = unfold(() => spin2(cursor3, 64));
					if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
				}
			}
			if (ir.variadic !== undefined) {
				{
					let cursor4 = prefixCount;
					const spin3 = (index: number, budget3: number): Returned<boolean> | Break | undefined => {
						if (!(index < postfixStart)) return BREAK;
						if (!checks(ir.variadic!, v[index])) return returning(false);

						if (budget3 === 0) {
							cursor4 = index + 1;
							return;
						}
						return spin3(index + 1, budget3 - 1);
					};
					{
						const walked3 = unfold(() => spin3(cursor4, 64));
						if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
					}
				}
			}
			{
				let cursor5 = 0;
				const spin4 = (index: number, budget4: number): Returned<boolean> | Break | undefined => {
					if (!(index < ir.postfix.length)) return BREAK;
					if (!checks(ir.postfix[index], v[postfixStart + index])) return returning(false);

					if (budget4 === 0) {
						cursor5 = index + 1;
						return;
					}
					return spin4(index + 1, budget4 - 1);
				};
				{
					const walked4 = unfold(() => spin4(cursor5, 64));
					if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
				}
			}
			return true;
		}
		case "object": {
			if (typeof v !== "object" || v === null) return false;
			const rec = v as Record<PropertyKey, unknown>;
			{
				const walked5 = firstKernel(ir.props, (p): Returned<boolean> | undefined => {
					const present = p.key in rec;
					if (!present) {
						if (!p.opt && !p.hasDefault) return returning(false);
						return;
					}
					if (!checks(p.val, rec[p.key])) return returning(false);
				});
				if (walked5) return walked5.value;
			}
			{
				const walked7 = firstKernel(forInKeys(rec), (key): Returned<boolean> | undefined => {
					if (!own.call(rec, key)) return;
					if (ir.index !== undefined && !checks(ir.index, rec[key])) return returning(false);
					let patternMatched = false;
					if (ir.patternIndexes !== undefined) {
						{
							const walked6 = firstKernel(ir.patternIndexes, (pattern): Returned<boolean> | undefined => {
								if (!checks(pattern.key, key)) return;
								patternMatched = true;
								if (!checks(pattern.val, rec[key])) return returning(false);
							});
							if (walked6) return walked6;
						}
					}
					if (
						ir.extras === "reject" &&
						ir.index === undefined &&
						!patternMatched &&
						!ir.props.some(prop => prop.key === key)
					) {
						return returning(false);
					}
				});
				if (walked7) return walked7.value;
			}
			{
				const walked8 = firstKernel(Object.getOwnPropertySymbols(rec), (key): Returned<boolean> | undefined => {
					if (!Object.prototype.propertyIsEnumerable.call(rec, key)) return;
					if (ir.symbolIndex !== undefined && !checks(ir.symbolIndex, rec[key])) return returning(false);
					if (ir.extras === "reject" && ir.symbolIndex === undefined && !ir.props.some(prop => prop.key === key)) {
						return returning(false);
					}
				});
				if (walked8) return walked8.value;
			}
			return true;
		}
		case "instance":
			return v instanceof ir.ctor;
		case "refine":
			if (!checks(ir.base, v)) return false;
			if (ir.check !== undefined) return ir.check(v);
			try {
				return ir.pred(v) === true;
			} catch {
				return false;
			}
		case "alias":
			return checks(ir.resolve(), v);
		case "morph":
			return checks(ir.input, v);
		case "sub":
			return !(ir.schema.run(v) instanceof ContinuumErrors);
	}
}

function visit(ir: IR, v: unknown, path: PropertyKey[]): unknown {
	if (typeof v !== "object" || v === null || !hasAlias(ir)) return visitFinish(ir, v, path);
	activeVisits ??= new WeakMap();
	const visits = activeVisits;
	let visited = visits.get(v);
	if (visited?.has(ir)) return v;
	if (visited === undefined) {
		visited = new Set();
		visits.set(v, visited);
	}
	visited.add(ir);
	try {
		return visitFinish(ir, v, path);
	} finally {
		visited.delete(ir);
	}
}

/** Run the node visitor, then apply node-local error configuration. */
function visitFinish(ir: IR, v: unknown, path: PropertyKey[]): unknown {
	const out = visitNode(ir, v, path);
	if (!(out instanceof ContinuumErrors) || ir.cfg === undefined) return out;
	{
		const walked9 = firstKernel(out, (error): Returned<unknown> | undefined => {
			if (error.path.length !== path.length) return returning(out);
		});
		if (walked9) return walked9.value;
	}
	return out.configure(ir.cfg);
}

function visitNode(ir: IR, v: unknown, path: PropertyKey[]): unknown {
	switch (ir.k) {
		case "alias":
			return visit(ir.resolve(), v, path);
		case "refine": {
			const base = visit(ir.base, v, path);
			if (base instanceof ContinuumErrors) return base;
			try {
				const result = ir.pred(base);
				if (result instanceof ContinuumErrors) return path.length === 0 ? result : prefixAll(result, path);
				return result ? base : fail(path, ir.expected, base);
			} catch {
				return fail(path, ir.expected, base);
			}
		}
		case "morph": {
			const input = visit(ir.input, v, path);
			if (input instanceof ContinuumErrors) return input;
			const context = {
				error: (expected: string, data: unknown = input) => fail(path, expected, data),
				reject: (problem: string, data: unknown = input) => fail(path, problem, data),
			};
			const output = ir.fn(input, context);
			if (output instanceof ContinuumErrors) return output;
			return ir.out === undefined ? output : visit(ir.out, output, path);
		}
		case "intersection": {
			let output = v;
			{
				const walked10 = firstKernel(ir.members, (member): Returned<unknown> | undefined => {
					output = visit(member, output, path);
					if (output instanceof ContinuumErrors) return returning(output);
				});
				if (walked10) return walked10.value;
			}
			return output;
		}
		case "sub": {
			const out = ir.schema.run(v, path);
			if (out instanceof ContinuumErrors) {
				return path.length === 0 ? out : prefixAll(out, path);
			}
			return out;
		}
		case "union": {
			// fast path: any pure member matching returns the input unchanged
			{
				const walked11 = firstKernel(ir.members, (m): Returned<unknown> | Break | undefined => {
					if (m.k !== "sub" && checks(m, v)) {
						if (hasMorph(m)) return BREAK;
						return returning(v);
					}
				});
				if (walked11 !== undefined && walked11 !== BREAK) return walked11.value;
			}
			let targeted: ContinuumErrors | undefined;
			let targetCount = 0;
			{
				const walked12 = firstKernel(ir.members, (member): Returned<unknown> | undefined => {
					if (member.k === "sub" || hasMorph(member)) {
						const out = visit(member, v, path);
						if (!(out instanceof ContinuumErrors)) return returning(out);
						if (kindMatches(unwrapBase(member), v)) {
							targetCount++;
							targeted ??= out;
						}
					}
				});
				if (walked12) return walked12.value;
			}
			if (targetCount === 1 && targeted !== undefined) return targeted;
			return ir.members.some(canRefineUnionFailure) ? unionFail(ir, v, path) : fail(path, expectedOf(ir), v);
		}
		case "array": {
			if (!Array.isArray(v)) return fail(path, "an array", v);
			if (ir.min !== undefined && v.length < ir.min) return fail(path, `at least length ${ir.min}`, v.length);
			if (ir.max !== undefined && v.length > ir.max) return fail(path, `at most length ${ir.max}`, v.length);
			const morph = hasMorph(ir.el);
			// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
			const out = morph ? new Array<unknown>(v.length) : v;
			let errors: ContinuumErrors | undefined;
			const target = morph ? out : undefined;
			{
				let cursor6 = 0;
				const spin5 = (index: number, budget5: number): Break | undefined => {
					if (!(index < v.length)) return BREAK;
					errors = visitInto(errors, ir.el, v[index], index, path, target);

					if (budget5 === 0) {
						cursor6 = index + 1;
						return;
					}
					return spin5(index + 1, budget5 - 1);
				};
				unfold(() => spin5(cursor6, 64));
			}
			return errors ?? out;
		}
		case "tuple": {
			if (!Array.isArray(v)) return fail(path, "an array", v);
			let required = ir.postfix.length;
			each(ir.prefix, item => {
				if (!item.opt && !item.hasDefault) required++;
			});
			if (v.length < required) return fail(path, `an array of at least length ${required}`, v);
			const maximum = ir.prefix.length + ir.postfix.length;
			if (ir.variadic === undefined && v.length > maximum) {
				return fail(path, `an array of at most length ${maximum}`, v);
			}
			const postfixStart = v.length - ir.postfix.length;
			const prefixCount = Math.min(ir.prefix.length, postfixStart);
			const morph = hasMorph(ir);
			const output = morph ? [...v] : v;
			const target = morph ? output : undefined;
			let errors: ContinuumErrors | undefined;
			{
				let cursor7 = 0;
				const spin6 = (index: number, budget6: number): Break | undefined => {
					if (!(index < prefixCount)) return BREAK;
					errors = visitInto(errors, ir.prefix[index].val, v[index], index, path, target);

					if (budget6 === 0) {
						cursor7 = index + 1;
						return;
					}
					return spin6(index + 1, budget6 - 1);
				};
				unfold(() => spin6(cursor7, 64));
			}
			{
				let index = prefixCount;
				const spin7 = (budget7: number): Break | undefined => {
					if (!(index < ir.prefix.length)) return BREAK;
					const item = ir.prefix[index];
					if (item.hasDefault && morph) {
						const payload = item.def;
						if (item.defFactory && typeof payload === "function") {
							errors = visitInto(errors, item.val, payload(), index, path, output);
						} else {
							output[index] = materializeDefault(payload);
						}
					} else if (!item.opt) {
						errors = failInto(errors, path, index, expectedOf(item.val), MISSING);
					}

					index++;
					return budget7 === 0 ? undefined : spin7(budget7 - 1);
				};
				unfold(() => spin7(64));
			}
			if (ir.variadic !== undefined) {
				{
					let cursor8 = prefixCount;
					const spin8 = (index: number, budget8: number): Break | undefined => {
						if (!(index < postfixStart)) return BREAK;
						errors = visitInto(errors, ir.variadic!, v[index], index, path, target);

						if (budget8 === 0) {
							cursor8 = index + 1;
							return;
						}
						return spin8(index + 1, budget8 - 1);
					};
					unfold(() => spin8(cursor8, 64));
				}
			}
			{
				let cursor9 = 0;
				const spin9 = (index: number, budget9: number): Break | undefined => {
					if (!(index < ir.postfix.length)) return BREAK;
					const inputIndex = postfixStart + index;
					errors = visitInto(errors, ir.postfix[index], v[inputIndex], inputIndex, path, target);

					if (budget9 === 0) {
						cursor9 = index + 1;
						return;
					}
					return spin9(index + 1, budget9 - 1);
				};
				unfold(() => spin9(cursor9, 64));
			}
			return errors ?? output;
		}
		case "object": {
			if (typeof v !== "object" || v === null) return fail(path, "an object", v);
			const rec = v as Record<PropertyKey, unknown>;
			const morph = hasMorph(ir);
			let out: Record<PropertyKey, unknown> | undefined;
			let errors: ContinuumErrors | undefined;
			if (morph) {
				if (
					ir.extras === "delete" &&
					ir.index === undefined &&
					ir.symbolIndex === undefined &&
					ir.patternIndexes === undefined
				) {
					out = {};
				} else {
					out = { ...rec };
				}
			}
			each(ir.props, p => {
				if (!(p.key in rec)) {
					if (p.hasDefault && out) {
						const payload = p.def;
						if (p.defFactory && typeof payload === "function") {
							path.push(p.key);
							const result = visit(p.val, payload(), path);
							path.pop();
							errors = collectVisit(errors, result, p.key, out);
						} else {
							out[p.key] = materializeDefault(payload);
						}
						return;
					}
					if (p.opt || p.hasDefault) return;
					errors = failInto(errors, path, p.key, expectedOf(p.val), MISSING);
					return;
				}
				path.push(p.key);
				const result = visit(p.val, rec[p.key], path);
				path.pop();
				errors = collectVisit(errors, result, p.key, out);
			});
			each(forInKeys(rec), key => {
				if (!own.call(rec, key)) return;
				let indexed = false;
				if (ir.index !== undefined) {
					indexed = true;
					errors = visitInto(errors, ir.index, rec[key], key, path, out);
				}
				if (ir.patternIndexes !== undefined) {
					each(ir.patternIndexes, pattern => {
						if (!checks(pattern.key, key)) return;
						indexed = true;
						errors = visitInto(errors, pattern.val, rec[key], key, path, out);
					});
				}
				if (ir.extras === "reject" && !indexed && !ir.props.some(prop => prop.key === key)) {
					errors = failInto(errors, path, key, "removed", rec[key]);
				}
			});
			each(Object.getOwnPropertySymbols(rec), key => {
				if (!Object.prototype.propertyIsEnumerable.call(rec, key)) return;
				if (ir.symbolIndex !== undefined) {
					errors = visitInto(errors, ir.symbolIndex, rec[key], key, path, out);
				} else if (ir.extras === "reject" && !ir.props.some(prop => prop.key === key)) {
					errors = failInto(errors, path, key, "removed", rec[key]);
				}
			});
			return errors ?? out ?? v;
		}
		case "string": {
			if (typeof v !== "string") return fail(path, "a string", v);
			if (ir.min !== undefined && v.length < ir.min) return fail(path, `at least length ${ir.min}`, v.length);
			if (ir.max !== undefined && v.length > ir.max) return fail(path, `at most length ${ir.max}`, v.length);
			if (ir.url && !URL.canParse(v)) return fail(path, "a URL string", v);
			return v;
		}
		case "number": {
			if (typeof v !== "number" || !Number.isFinite(v)) return fail(path, ir.int ? "an integer" : "a number", v);
			let errors: ContinuumErrors | undefined;
			const add = (expected: string): void => {
				const error = fail(path, expected, v);
				if (errors) errors.append(error);
				else errors = error;
			};
			if (ir.int && !Number.isInteger(v)) add("an integer");
			if (ir.divisor !== undefined && v % ir.divisor !== 0) add(`a number divisible by ${ir.divisor}`);
			if (ir.min !== undefined && (ir.xmin ? v <= ir.min : v < ir.min)) {
				add(
					ir.min === 0
						? ir.xmin
							? "positive"
							: "non-negative"
						: `a number ${ir.xmin ? "more than" : "at least"} ${ir.min}`,
				);
			}
			if (ir.max !== undefined && (ir.xmax ? v >= ir.max : v > ir.max)) {
				add(
					ir.max === 0
						? ir.xmax
							? "negative"
							: "non-positive"
						: `a number ${ir.xmax ? "less than" : "at most"} ${ir.max}`,
				);
			}
			return errors ?? v;
		}
		case "lit": {
			if (checks(ir, v)) return v;
			if ((typeof ir.v === "object" && ir.v !== null) || typeof ir.v === "function") {
				let expected = "the specified reference";
				try {
					const serialized = JSON.stringify(ir.v);
					if (serialized !== undefined) {
						expected = `reference equal to ${serialized}`;
						if (typeof v === "object" && v !== null && JSON.stringify(v) === serialized) {
							expected += " (serialized to the same value)";
						}
					}
				} catch {
					// Cyclic values still get a useful reference-identity expectation.
				}
				return fail(path, expected, v);
			}
			return fail(path, expectedOf(ir), v);
		}
		default:
			return checks(ir, v) ? v : fail(path, expectedOf(ir), v);
	}
}

function prefixAll(errs: ContinuumErrors, path: PropertyKey[]): ContinuumErrors {
	{
		let cursor10 = path.length - 1;
		const spin10 = (i: number, budget10: number): Break | undefined => {
			if (!(i >= 0)) return BREAK;
			errs.prefix(path[i]);
			if (budget10 === 0) {
				cursor10 = i - 1;
				return;
			}
			return spin10(i - 1, budget10 - 1);
		};
		unfold(() => spin10(cursor10, 64));
	}
	return errs;
}

/** True when a union failure can be replaced with a more specific nested error. */
export function canRefineUnionFailure(member: IR): boolean {
	const base = unwrapBase(member);
	if (base.k === "array" || base.k === "object") return true;
	if (base.k === "string") return base.min !== undefined || base.max !== undefined || base.url === true;
	return base.k === "number" && (base.int === true || base.min !== undefined || base.max !== undefined);
}

/**
 * Detailed failure for a union: descend into the member the value was clearly
 * aimed at — unique runtime-kind match, else an object member whose literal
 * discriminant property (e.g. `type: "'computer_call'"`) equals the value's —
 * for a precise nested error (paths, narrow messages) instead of the coarse
 * "A or B" expectation.
 */
export function unionFail(
	ir: IR & { k: "union" },
	v: unknown,
	path: PropertyKey[],
	expected?: string,
): ContinuumErrors {
	let best: IR | undefined;
	firstKernel(ir.members, member => {
		const base = unwrapBase(member);
		if (!kindMatches(base, v)) return;
		if (best !== undefined) {
			best = undefined;
			return BREAK;
		}
		best = member;
	});
	if (best === undefined) {
		const discriminated = discriminateFailure(ir.members, v, path);
		if (discriminated !== undefined) return discriminated;
	}
	if (best !== undefined) {
		const out = visit(best, v, path);
		if (out instanceof ContinuumErrors) return out;
	}
	if (ir.members.every(member => unwrapBase(member).k === "object")) {
		const branches = ir.members.flatMap(member => {
			const result = visit(member, v, path);
			return result instanceof ContinuumErrors ? [[...result]] : [];
		});
		if (branches.length !== 0) {
			const common = branches[0].filter(
				(entry, index, first) =>
					first.findIndex(candidate => pathsEqual(candidate.path, entry.path)) === index &&
					branches.every(branch => branch.some(candidate => pathsEqual(candidate.path, entry.path))),
			);
			const alternatives: ContinuumErrors[] = [];
			if (common.length !== 0) {
				each(common, entry => {
					const expectations = new Set<string>();
					each(branches, branch => {
						each(branch, candidate => {
							if (pathsEqual(candidate.path, entry.path)) {
								expectations.add(candidate.expected.endsWith(" instance") ? "an object" : candidate.expected);
							}
						});
					});
					alternatives.push(
						new ContinuumErrors(entry.path, [...expectations].join(" or "), entry.data, { preserveActual: true }),
					);
				});
			} else {
				each(branches, branch => {
					each(branch, entry => {
						alternatives.push(
							new ContinuumErrors(
								entry.path,
								entry.expected.endsWith(" instance") ? "an object" : entry.expected,
								entry.data,
								{ preserveActual: true },
							),
						);
					});
				});
			}
			const combined = alternatives[0];
			{
				let cursor11 = 1;
				const spin11 = (index: number, budget11: number): Break | undefined => {
					if (!(index < alternatives.length)) return BREAK;
					combined.append(alternatives[index]);
					if (budget11 === 0) {
						cursor11 = index + 1;
						return;
					}
					return spin11(index + 1, budget11 - 1);
				};
				unfold(() => spin11(cursor11, 64));
			}
			return alternatives.length === 1 ? combined : combined.asAlternatives();
		}
	}
	return fail(path, expected ?? expectedOf(ir), v);
}

interface LiteralDiscriminant {
	path: PropertyKey[];
	value: unknown;
}

function unwrapBase(member: IR, seen = new Set<IR>()): IR {
	if (seen.has(member)) return member;
	seen.add(member);
	if (member.k === "sub") return unwrapBase(member.schema.ir, seen);
	if (member.k === "alias") return unwrapBase(member.resolve(), seen);
	if (member.k === "refine") return unwrapBase(member.base, seen);
	return member;
}

function collectDiscriminants(member: IR, prefix: PropertyKey[] = [], seen = new Set<IR>()): LiteralDiscriminant[] {
	if (seen.has(member)) return [];
	seen.add(member);
	if (member.k === "alias") return collectDiscriminants(member.resolve(), prefix, seen);
	if (member.k === "sub") return collectDiscriminants(member.schema.ir, prefix, seen);
	if (member.k === "refine") return collectDiscriminants(member.base, prefix, seen);
	if (member.k !== "object") return [];
	const result: LiteralDiscriminant[] = [];
	each(member.props, property => {
		const propertyPath = [...prefix, property.key];
		const value = unwrapBase(property.val);
		if (value.k === "lit") result.push({ path: propertyPath, value: value.v });
		else result.push(...collectDiscriminants(property.val, propertyPath, new Set(seen)));
	});
	return result;
}

function pathsEqual(left: readonly PropertyKey[], right: readonly PropertyKey[]): boolean {
	return left.length === right.length && left.every((key, index) => key === right[index]);
}

function valueAtPath(value: unknown, path: readonly PropertyKey[]): { present: boolean; value?: unknown } {
	let cursor = value;
	{
		const walked13 = firstKernel(path, (key): Returned<{ present: boolean; value?: unknown }> | undefined => {
			if ((typeof cursor !== "object" && typeof cursor !== "function") || cursor === null || !(key in cursor)) {
				return returning({ present: false });
			}
			cursor = (cursor as Record<PropertyKey, unknown>)[key];
		});
		if (walked13) return walked13.value;
	}
	return { present: true, value: cursor };
}

function discriminateFailure(members: IR[], value: unknown, path: PropertyKey[]): ContinuumErrors | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const byMember = members.map(member => collectDiscriminants(member));
	const candidates: { path: PropertyKey[]; distinct: number; declared: number }[] = [];
	each(byMember, discriminants => {
		each(discriminants, discriminant => {
			if (candidates.some(candidate => pathsEqual(candidate.path, discriminant.path))) return;
			const values: unknown[] = [];
			let declared = 0;
			each(byMember, branch => {
				const match = branch.find(candidate => pathsEqual(candidate.path, discriminant.path));
				if (match === undefined) return;
				declared++;
				if (!values.some(candidate => Object.is(candidate, match.value))) values.push(match.value);
			});
			if (values.length > 1) candidates.push({ path: discriminant.path, distinct: values.length, declared });
		});
	});
	candidates.sort((left, right) => right.distinct - left.distinct || right.declared - left.declared);
	{
		const walked14 = firstKernel(candidates, (candidate): Returned<ContinuumErrors | undefined> | undefined => {
			const actual = valueAtPath(value, candidate.path);
			const exact: IR[] = [];
			const defaults: IR[] = [];
			const expectedMembers: IR[] = [];
			{
				let cursor12 = 0;
				const spin12 = (index: number, budget12: number): Break | undefined => {
					if (!(index < members.length)) return BREAK;
					const discriminant = byMember[index].find(item => pathsEqual(item.path, candidate.path));
					if (discriminant === undefined) {
						defaults.push(members[index]);
						{
							if (budget12 === 0) {
								cursor12 = index + 1;
								return;
							}
							return spin12(index + 1, budget12 - 1);
						}
					}
					expectedMembers.push({ k: "lit", v: discriminant.value });
					if (actual.present && Object.is(actual.value, discriminant.value)) exact.push(members[index]);

					if (budget12 === 0) {
						cursor12 = index + 1;
						return;
					}
					return spin12(index + 1, budget12 - 1);
				};
				unfold(() => spin12(cursor12, 64));
			}
			if (!actual.present) {
				if (defaults.length !== 0 && defaults.length < members.length) {
					return returning(discriminateFailure(defaults, value, path));
				}
				return returning(
					fail([...path, ...candidate.path], expectedOf({ k: "union", members: expectedMembers }), undefined),
				);
			}
			if (exact.length === 0) {
				if (defaults.length !== 0) return returning(discriminateFailure(defaults, value, path));
				return returning(
					fail([...path, ...candidate.path], expectedOf({ k: "union", members: expectedMembers }), actual.value),
				);
			}
			if (exact.length === 1) {
				const result = visit(exact[0], value, path);
				return returning(result instanceof ContinuumErrors ? result : undefined);
			}
			const nested = discriminateFailure(exact, value, path);
			if (nested !== undefined) return returning(nested);
		});
		if (walked14) return walked14.value;
	}
	return undefined;
}

/** True when a value's runtime shape could only be aimed at this member. */
function kindMatches(base: IR, v: unknown): boolean {
	switch (base.k) {
		case "array":
			return Array.isArray(v);
		case "object":
		case "anyobject":
			return typeof v === "object" && v !== null && !Array.isArray(v);
		case "string":
			return typeof v === "string";
		case "number":
			return typeof v === "number";
		default:
			return false;
	}
}
