/**
 * Plan interpreter: validates values directly against a {@link Plan} graph.
 * It serves a schema's first calls (before the JIT in `codegen.ts` takes
 * over), runtimes that forbid code generation, error explanations, and the
 * annotation tracking behind `unevaluatedProperties`/`unevaluatedItems`.
 *
 * {@link validate} takes two optional collectors:
 * - `sink` gathers {@link Issue}s with paths (explain mode); validation then
 *   keeps going past the first failure so every issue surfaces.
 * - `ann` receives evaluated property names and item indices. Only in-place
 *   applicators (`allOf`, `anyOf`, `$ref`, ...) forward it; child instances
 *   start fresh.
 */
import { MISSING } from "../errors";
import {
	F_APPLICATORS,
	F_ARRAY,
	F_CONST,
	F_DEPENDENT,
	F_ENUM,
	F_KEYS,
	F_NUMBER,
	F_PROPERTIES,
	F_REFS,
	F_STRING,
	F_UNEVALUATED,
	type Plan,
	T_ANY,
	T_ARRAY,
	T_BOOLEAN,
	T_INTEGER,
	T_NULL,
	T_NUMBER,
	T_OBJECT,
	T_STRING,
} from "./plan";
import { codePointLength, isMultipleOf, jsonEqual, jsonIncludes, uniqueItems } from "./runtime";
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

/** One failure found while explaining an invalid value. */
export interface Issue {
	readonly path: PropertyKey[];
	readonly expected: string;
	readonly data: unknown;
}

/** Issue collector for explain mode. */
export class Sink {
	readonly issues: Issue[] = [];

	add(expected: string, data: unknown, key?: PropertyKey): void {
		this.issues.push({ path: key === undefined ? [] : [key], expected, data });
	}

	/** Prefix the paths of issues recorded since `from` with `key`. */
	prefix(from: number, key: PropertyKey): void {
		const issues = this.issues;
		{
			let cursor = from;
			const spin = (index: number, budget: number): Break | undefined => {
				if (!(index < issues.length)) return BREAK;
				issues[index].path.unshift(key);
				if (budget === 0) {
					cursor = index + 1;
					return;
				}
				return spin(index + 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
	}
}

/** Locations of the current instance evaluated so far by successful subschemas. */
export interface Ann {
	/** Evaluated property names, or `true` once every property is evaluated. */
	props: Set<string> | true | undefined;
	/** Every index below this is evaluated (`Infinity` for all). */
	items: number;
	/** Indices evaluated by `contains`. */
	contained: Set<number> | undefined;
}

const hasOwn = Object.hasOwn;
const isArray = Array.isArray;

function newAnn(): Ann {
	return { props: undefined, items: 0, contained: undefined };
}

function mergeAnn(into: Ann, from: Ann): void {
	if (from.props === true) into.props = true;
	else if (from.props !== undefined && into.props !== true) {
		const props = into.props;
		if (props === undefined) into.props = new Set(from.props);
		else
			each(from.props, key => {
				props.add(key);
			});
	}
	if (from.items > into.items) into.items = from.items;
	if (from.contained !== undefined) {
		if (into.contained === undefined) into.contained = new Set(from.contained);
		else
			each(from.contained, index => {
				into.contained!.add(index);
			});
	}
}

function annotateProp(ann: Ann, key: string): void {
	if (ann.props === true) return;
	if (ann.props === undefined) ann.props = new Set([key]);
	else ann.props.add(key);
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !isArray(value);
}

/** Own-property read; `inherited` names (`constructor`, `__proto__`, ...) need the own check. */
function ownValue(object: Record<string, unknown>, key: string, inherited: boolean): unknown {
	return inherited && !hasOwn(object, key) ? undefined : object[key];
}

const TYPE_NAMES: [number, string][] = [
	[T_OBJECT, "an object"],
	[T_ARRAY, "an array"],
	[T_STRING, "a string"],
	[T_NUMBER, "a number"],
	[T_INTEGER, "an integer"],
	[T_BOOLEAN, "boolean"],
	[T_NULL, "null"],
];

/** Human-readable expectation for a `T_*` mask. */
export function describeTypes(types: number): string {
	if (types === 0) return "never";
	const names: string[] = [];
	each(TYPE_NAMES, ([flag, name]) => {
		if (!(types & flag)) return;
		if (flag === T_INTEGER && types & T_NUMBER) return;
		names.push(name);
	});
	return names.join(" or ");
}

function describeValue(value: unknown): string {
	return JSON.stringify(value) ?? String(value);
}

/** What a missing or mismatched value of `plan` was expected to be. */
function expectedOf(schema: Plan): string {
	const plan = unwrapRef(schema);
	if (plan.hasConst) return describeValue(plan.constValue);
	if (plan.enumValues !== undefined) return plan.enumValues.map(describeValue).join(" or ");
	if (plan.types !== T_ANY) return describeTypes(plan.types);
	return "present";
}

function matchesTypes(value: unknown, types: number): boolean {
	switch (typeof value) {
		case "string":
			return (types & T_STRING) !== 0;
		case "number":
			return (types & T_NUMBER) !== 0
				? Number.isFinite(value)
				: (types & T_INTEGER) !== 0 && Number.isInteger(value);
		case "boolean":
			return (types & T_BOOLEAN) !== 0;
		case "object":
			if (value === null) return (types & T_NULL) !== 0;
			return (types & (isArray(value) ? T_ARRAY : T_OBJECT)) !== 0;
		default:
			return false;
	}
}

function isPrimitive(value: unknown): boolean {
	return value === null || (typeof value !== "object" && typeof value !== "function");
}

/**
 * Object property whose value selects the only `anyOf`/`oneOf` branch that can
 * pass: every branch is an object schema requiring the property with distinct
 * primitive `const`/`enum` values.
 */
export interface Discriminator {
	readonly key: string;
	/** Tag value → branch index. */
	readonly branches: Map<unknown, number>;
}

/** Follow plans that are a bare single `$ref`. */
export function unwrapRef(plan: Plan): Plan {
	let current = plan;
	{
		let cursor2 = 0;
		const spin2 = (depth: number, budget2: number): Break | undefined => {
			if (!(depth < 32 && current.refs?.length === 1 && isRefOnly(current))) return BREAK;
			current = current.refs[0];

			if (budget2 === 0) {
				cursor2 = depth + 1;
				return;
			}
			return spin2(depth + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
	return current;
}

/** True when the plan's only constraint is its `refs`. */
export function isRefOnly(plan: Plan): boolean {
	return plan.flags === F_REFS && plan.types === T_ANY;
}

function tagValues(plan: Plan): unknown[] | undefined {
	if (plan.hasConst) return isPrimitive(plan.constValue) ? [plan.constValue] : undefined;
	if (plan.enumValues !== undefined && plan.enumValues.every(isPrimitive)) return [...plan.enumValues];
	return undefined;
}

/** Find a {@link Discriminator} for union branches, if one exists. */
export function findDiscriminator(branches: readonly Plan[]): Discriminator | undefined {
	if (branches.length < 2) return undefined;
	const plans = branches.map(unwrapRef);
	const first = plans[0];
	if (first.types !== T_OBJECT || first.properties === undefined || first.required === undefined) return undefined;
	{
		const walked = firstKernel(first.properties, (candidate): Returned<Discriminator | undefined> | undefined => {
			if (candidate.inherited) return;
			const key = candidate.key;
			const map = new Map<unknown, number>();
			let ok = true;
			{
				let cursor3 = 0;
				const spin3 = (index: number, budget3: number): Break | undefined => {
					if (!(index < plans.length && ok)) return BREAK;
					const plan = plans[index];
					if (plan.types !== T_OBJECT || plan.required?.includes(key) !== true) {
						ok = false;
						return BREAK;
					}
					const property = plan.properties?.find(entry => entry.key === key);
					const values = property === undefined ? undefined : tagValues(unwrapRef(property.plan));
					if (values === undefined) {
						ok = false;
						return BREAK;
					}
					firstKernel(values, value => {
						if (map.has(value)) {
							ok = false;
							return BREAK;
						}
						map.set(value, index);
					});

					if (budget3 === 0) {
						cursor3 = index + 1;
						return;
					}
					return spin3(index + 1, budget3 - 1);
				};
				unfold(() => spin3(cursor3, 64));
			}
			if (ok) return returning({ key, branches: map });
		});
		if (walked) return walked.value;
	}
	return undefined;
}

const kAnyOf = Symbol("continuum-schema.jsonschema.anyOfTag");
const kOneOf = Symbol("continuum-schema.jsonschema.oneOfTag");

/** A plan with its union discriminators, found on first use (`null`: none). */
interface TaggedPlan extends Plan {
	[kAnyOf]?: Discriminator | null;
	[kOneOf]?: Discriminator | null;
}

/**
 * Whether `value` satisfies `plan`.
 *
 * Infinite `$ref` cycles that never descend into the value (`{"$ref": "#"}`)
 * overflow the stack, as they would in any evaluator.
 */
export function validate(plan: Plan, value: unknown, sink?: Sink, ann?: Ann): boolean {
	if (plan.empty) return true;
	if (plan.types !== T_ANY && !matchesTypes(value, plan.types)) {
		sink?.add(describeTypes(plan.types), value);
		return false;
	}
	const flags = plan.flags;
	if (flags === 0) return true;
	if (flags & F_UNEVALUATED) return validateUnevaluated(plan, value, sink, ann);
	return validateKeywords(plan, flags, value, sink, ann);
}

function validateKeywords(
	plan: Plan,
	flags: number,
	value: unknown,
	sink: Sink | undefined,
	ann: Ann | undefined,
): boolean {
	let ok = true;
	if (
		flags & F_CONST &&
		!(isPrimitive(plan.constValue) ? value === plan.constValue : jsonEqual(value, plan.constValue))
	) {
		if (sink === undefined) return false;
		sink.add(describeValue(plan.constValue), value);
		ok = false;
	}
	if (flags & F_ENUM) {
		const values = plan.enumValues!;
		if (!(isPrimitive(value) ? values.includes(value) : jsonIncludes(values, value))) {
			if (sink === undefined) return false;
			sink.add(values.map(describeValue).join(" or "), value);
			ok = false;
		}
	}
	let valid = true;
	switch (typeof value) {
		case "number":
			if (flags & F_NUMBER) valid = validateNumber(plan, value, sink);
			break;
		case "string":
			if (flags & F_STRING) valid = validateString(plan, value, sink);
			break;
		case "object":
			if (value === null) break;
			if (isArray(value)) {
				if (flags & F_ARRAY) valid = validateArray(plan, value, sink, ann);
			} else if (flags & (F_PROPERTIES | F_KEYS | F_DEPENDENT)) {
				valid = validateObject(plan, flags, value as Record<string, unknown>, sink, ann);
			}
			break;
	}
	if (!valid) {
		if (sink === undefined) return false;
		ok = false;
	}
	if (flags & F_REFS) {
		{
			const walked1 = firstKernel(plan.refs!, (ref): Returned<boolean> | undefined => {
				if (validate(ref, value, sink, ann)) return;
				if (sink === undefined) return returning(false);
				ok = false;
			});
			if (walked1) return walked1.value;
		}
	}
	if (!(flags & F_APPLICATORS)) return ok;
	if (plan.allOf !== undefined) {
		{
			const walked2 = firstKernel(plan.allOf, (branch): Returned<boolean> | undefined => {
				if (validate(branch, value, sink, ann)) return;
				if (sink === undefined) return returning(false);
				ok = false;
			});
			if (walked2) return walked2.value;
		}
	}
	if (plan.anyOf !== undefined && !validateUnion(plan, plan.anyOf, false, value, sink, ann)) {
		if (sink === undefined) return false;
		ok = false;
	}
	if (plan.oneOf !== undefined && !validateUnion(plan, plan.oneOf, true, value, sink, ann)) {
		if (sink === undefined) return false;
		ok = false;
	}
	if (plan.not !== undefined && validate(plan.not, value)) {
		if (sink === undefined) return false;
		sink.add("not matching the negated schema", value);
		ok = false;
	}
	if (plan.if !== undefined && !validateConditional(plan, plan.if, value, sink, ann)) {
		if (sink === undefined) return false;
		ok = false;
	}
	return ok;
}

function validateNumber(plan: Plan, value: number, sink: Sink | undefined): boolean {
	const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf } = plan;
	let ok = true;
	if (minimum !== undefined && value < minimum) {
		if (sink === undefined) return false;
		sink.add(`at least ${minimum}`, value);
		ok = false;
	}
	if (exclusiveMinimum !== undefined && value <= exclusiveMinimum) {
		if (sink === undefined) return false;
		sink.add(`more than ${exclusiveMinimum}`, value);
		ok = false;
	}
	if (maximum !== undefined && value > maximum) {
		if (sink === undefined) return false;
		sink.add(`at most ${maximum}`, value);
		ok = false;
	}
	if (exclusiveMaximum !== undefined && value >= exclusiveMaximum) {
		if (sink === undefined) return false;
		sink.add(`less than ${exclusiveMaximum}`, value);
		ok = false;
	}
	if (multipleOf !== undefined && !isMultipleOf(value, multipleOf)) {
		if (sink === undefined) return false;
		sink.add(`divisible by ${multipleOf}`, value);
		ok = false;
	}
	return ok;
}

function validateString(plan: Plan, value: string, sink: Sink | undefined): boolean {
	const { minLength, maxLength, pattern, format } = plan;
	let ok = true;
	if (minLength !== undefined && value.length < minLength * 2 && codePointLength(value) < minLength) {
		if (sink === undefined) return false;
		sink.add(`at least length ${minLength}`, value);
		ok = false;
	}
	if (maxLength !== undefined && value.length > maxLength && codePointLength(value) > maxLength) {
		if (sink === undefined) return false;
		sink.add(`at most length ${maxLength}`, value);
		ok = false;
	}
	if (pattern !== undefined && !pattern.test(value)) {
		if (sink === undefined) return false;
		sink.add(`matching /${pattern.source}/`, value);
		ok = false;
	}
	if (format !== undefined && !format(value)) {
		if (sink === undefined) return false;
		sink.add(`a string in ${plan.formatName} format`, value);
		ok = false;
	}
	return ok;
}

function validateArray(plan: Plan, value: unknown[], sink: Sink | undefined, ann: Ann | undefined): boolean {
	const { minItems, maxItems, prefixItems, items, contains, maxContains } = plan;
	const n = value.length;
	let ok = true;
	if (minItems !== undefined && n < minItems) {
		if (sink === undefined) return false;
		sink.add(`an array of at least length ${minItems}`, value);
		ok = false;
	}
	if (maxItems !== undefined && n > maxItems) {
		if (sink === undefined) return false;
		sink.add(`an array of at most length ${maxItems}`, value);
		ok = false;
	}
	const prefixLength = prefixItems?.length ?? 0;
	if (prefixItems !== undefined) {
		const end = n < prefixLength ? n : prefixLength;
		{
			let cursor4 = 0;
			const spin4 = (index: number, budget4: number): Returned<boolean> | Break | undefined => {
				if (!(index < end)) return BREAK;
				const from = sink === undefined ? 0 : sink.issues.length;
				if (validate(prefixItems[index], value[index], sink)) {
					if (budget4 === 0) {
						cursor4 = index + 1;
						return;
					}
					return spin4(index + 1, budget4 - 1);
				}
				if (sink === undefined) return returning(false);
				sink.prefix(from, index);
				ok = false;

				if (budget4 === 0) {
					cursor4 = index + 1;
					return;
				}
				return spin4(index + 1, budget4 - 1);
			};
			{
				const walked3 = unfold(() => spin4(cursor4, 64));
				if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
			}
		}
		if (ann !== undefined && end > ann.items) ann.items = end;
	}
	if (items !== undefined) {
		if (!items.empty) {
			{
				let cursor5 = prefixLength;
				const spin5 = (index: number, budget5: number): Returned<boolean> | Break | undefined => {
					if (!(index < n)) return BREAK;
					const from = sink === undefined ? 0 : sink.issues.length;
					if (validate(items, value[index], sink)) {
						if (budget5 === 0) {
							cursor5 = index + 1;
							return;
						}
						return spin5(index + 1, budget5 - 1);
					}
					if (sink === undefined) return returning(false);
					sink.prefix(from, index);
					ok = false;

					if (budget5 === 0) {
						cursor5 = index + 1;
						return;
					}
					return spin5(index + 1, budget5 - 1);
				};
				{
					const walked4 = unfold(() => spin5(cursor5, 64));
					if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
				}
			}
		}
		if (ann !== undefined) ann.items = Infinity;
	}
	if (contains !== undefined) {
		const atLeast = plan.minContains ?? 1;
		let count = 0;
		{
			let cursor6 = 0;
			const spin6 = (index: number, budget6: number): Break | undefined => {
				if (!(index < n)) return BREAK;
				if (!validate(contains, value[index])) {
					if (budget6 === 0) {
						cursor6 = index + 1;
						return;
					}
					return spin6(index + 1, budget6 - 1);
				}
				count++;
				if (ann !== undefined) (ann.contained ??= new Set()).add(index);
				else if (count >= atLeast && maxContains === undefined) return BREAK;

				if (budget6 === 0) {
					cursor6 = index + 1;
					return;
				}
				return spin6(index + 1, budget6 - 1);
			};
			unfold(() => spin6(cursor6, 64));
		}
		if (count < atLeast) {
			if (sink === undefined) return false;
			sink.add(`an array containing at least ${atLeast} matching item${atLeast === 1 ? "" : "s"}`, value);
			ok = false;
		}
		if (maxContains !== undefined && count > maxContains) {
			if (sink === undefined) return false;
			sink.add(`an array containing at most ${maxContains} matching items`, value);
			ok = false;
		}
	}
	if (plan.uniqueItems && !uniqueItems(value)) {
		if (sink === undefined) return false;
		sink.add("an array of unique items", value);
		ok = false;
	}
	return ok;
}

function declares(plan: Plan, key: string): boolean {
	const properties = plan.properties;
	if (properties === undefined) return false;
	{
		const walked5 = firstKernel(properties, (property): Returned<boolean> | undefined => {
			if (property.key === key) return returning(true);
		});
		if (walked5) return walked5.value;
	}
	return false;
}

function validateObject(
	plan: Plan,
	flags: number,
	object: Record<string, unknown>,
	sink: Sink | undefined,
	ann: Ann | undefined,
): boolean {
	let ok = true;
	const { required, properties } = plan;
	if (required !== undefined) {
		{
			const walked6 = firstKernel(required, (key): Returned<boolean> | undefined => {
				if (object[key] !== undefined && hasOwn(object, key)) return;
				if (sink === undefined) return returning(false);
				const property = properties?.find(entry => entry.key === key);
				sink.add(property === undefined ? "present" : expectedOf(property.plan), MISSING, key);
				ok = false;
			});
			if (walked6) return walked6.value;
		}
	}
	if (properties !== undefined) {
		{
			const walked7 = firstKernel(
				properties,
				({ key, plan: property, inherited }): Returned<boolean> | undefined => {
					const item = ownValue(object, key, inherited);
					if (item === undefined) return;
					if (ann !== undefined) annotateProp(ann, key);
					const from = sink === undefined ? 0 : sink.issues.length;
					if (validate(property, item, sink)) return;
					if (sink === undefined) return returning(false);
					sink.prefix(from, key);
					ok = false;
				},
			);
			if (walked7) return walked7.value;
		}
	}
	if (flags & F_KEYS) {
		const { patternProperties, additionalProperties, propertyNames, minProperties, maxProperties } = plan;
		let count = 0;
		{
			const walked9 = firstKernel(forInKeys(object), (key): Returned<boolean> | undefined => {
				count++;
				if (propertyNames !== undefined) {
					const from = sink === undefined ? 0 : sink.issues.length;
					if (!validate(propertyNames, key, sink)) {
						if (sink === undefined) return returning(false);
						sink.prefix(from, key);
						ok = false;
					}
				}
				if (patternProperties === undefined && additionalProperties === undefined) return;
				let matched = declares(plan, key);
				if (patternProperties !== undefined) {
					{
						const walked8 = firstKernel(
							patternProperties,
							({ pattern, plan: patternPlan }): Returned<boolean> | undefined => {
								if (!pattern.test(key)) return;
								matched = true;
								if (ann !== undefined) annotateProp(ann, key);
								const from = sink === undefined ? 0 : sink.issues.length;
								if (validate(patternPlan, object[key], sink)) return;
								if (sink === undefined) return returning(false);
								sink.prefix(from, key);
								ok = false;
							},
						);
						if (walked8) return walked8;
					}
				}
				if (matched || additionalProperties === undefined) return;
				if (additionalProperties.types === 0) {
					if (sink === undefined) return returning(false);
					sink.add("removed", object[key], key);
					ok = false;
					return;
				}
				const from = sink === undefined ? 0 : sink.issues.length;
				if (validate(additionalProperties, object[key], sink)) return;
				if (sink === undefined) return returning(false);
				sink.prefix(from, key);
				ok = false;
			});
			if (walked9) return walked9.value;
		}
		if (additionalProperties !== undefined && ann !== undefined) ann.props = true;
		if (minProperties !== undefined && count < minProperties) {
			if (sink === undefined) return false;
			sink.add(`an object with at least ${minProperties} properties`, object);
			ok = false;
		}
		if (maxProperties !== undefined && count > maxProperties) {
			if (sink === undefined) return false;
			sink.add(`an object with at most ${maxProperties} properties`, object);
			ok = false;
		}
	}
	if (!(flags & F_DEPENDENT)) return ok;
	if (plan.dependentRequired !== undefined) {
		{
			const walked11 = firstKernel(plan.dependentRequired, (dependency): Returned<boolean> | undefined => {
				if (object[dependency.key] === undefined || !hasOwn(object, dependency.key)) return;
				{
					const walked10 = firstKernel(dependency.required, (key): Returned<boolean> | undefined => {
						if (object[key] !== undefined && hasOwn(object, key)) return;
						if (sink === undefined) return returning(false);
						sink.add(`present when ${dependency.key} is present`, MISSING, key);
						ok = false;
					});
					if (walked10) return walked10;
				}
			});
			if (walked11) return walked11.value;
		}
	}
	if (plan.dependentSchemas !== undefined) {
		{
			const walked12 = firstKernel(
				plan.dependentSchemas,
				({ key, plan: dependency, inherited }): Returned<boolean> | undefined => {
					if (ownValue(object, key, inherited) === undefined) return;
					if (validate(dependency, object, sink, ann)) return;
					if (sink === undefined) return returning(false);
					ok = false;
				},
			);
			if (walked12) return walked12.value;
		}
	}
	return ok;
}

function validateUnion(
	plan: Plan,
	branches: readonly Plan[],
	exclusive: boolean,
	value: unknown,
	sink: Sink | undefined,
	ann: Ann | undefined,
): boolean {
	const tagged = plan as TaggedPlan;
	const slot = exclusive ? kOneOf : kAnyOf;
	let discriminator = tagged[slot];
	if (discriminator === undefined) {
		discriminator = findDiscriminator(branches) ?? null;
		tagged[slot] = discriminator;
	}
	if (discriminator !== null) {
		if (!isObject(value)) {
			sink?.add("an object", value);
			return false;
		}
		const tag = value[discriminator.key];
		const index = discriminator.branches.get(tag);
		if (index !== undefined) return validate(branches[index], value, sink, ann);
		sink?.add(
			[...discriminator.branches.keys()].map(describeValue).join(" or "),
			tag === undefined ? MISSING : tag,
			discriminator.key,
		);
		return false;
	}
	if (exclusive) {
		let matched = -1;
		let matchedAnn: Ann | undefined;
		{
			let cursor7 = 0;
			const spin7 = (index: number, budget7: number): Returned<boolean> | Break | undefined => {
				if (!(index < branches.length)) return BREAK;
				const local = ann === undefined ? undefined : newAnn();
				if (!validate(branches[index], value, undefined, local)) {
					if (budget7 === 0) {
						cursor7 = index + 1;
						return;
					}
					return spin7(index + 1, budget7 - 1);
				}
				if (matched >= 0) {
					sink?.add("exactly one matching oneOf schema", value);
					return returning(false);
				}
				matched = index;
				matchedAnn = local;

				if (budget7 === 0) {
					cursor7 = index + 1;
					return;
				}
				return spin7(index + 1, budget7 - 1);
			};
			{
				const walked13 = unfold(() => spin7(cursor7, 64));
				if (walked13 !== undefined && walked13 !== BREAK) return walked13.value;
			}
		}
		if (matched >= 0) {
			if (ann !== undefined && matchedAnn !== undefined) mergeAnn(ann, matchedAnn);
			return true;
		}
	} else if (ann === undefined) {
		{
			const walked14 = firstKernel(branches, (branch): Returned<boolean> | undefined => {
				if (validate(branch, value)) return returning(true);
			});
			if (walked14) return walked14.value;
		}
	} else {
		let ok = false;
		each(branches, branch => {
			const local = newAnn();
			if (!validate(branch, value, undefined, local)) return;
			ok = true;
			mergeAnn(ann, local);
		});
		if (ok) return true;
	}
	if (sink !== undefined) explainBranches(branches, value, sink);
	return false;
}

function validateConditional(
	plan: Plan,
	condition: Plan,
	value: unknown,
	sink: Sink | undefined,
	ann: Ann | undefined,
): boolean {
	const { ifThen: then, ifElse: otherwise } = plan;
	if (ann === undefined) {
		if (then === undefined && otherwise === undefined) return true;
		if (validate(condition, value)) return then === undefined || validate(then, value, sink);
		return otherwise === undefined || validate(otherwise, value, sink);
	}
	const local = newAnn();
	if (validate(condition, value, undefined, local)) {
		mergeAnn(ann, local);
		return then === undefined || validate(then, value, sink, ann);
	}
	return otherwise === undefined || validate(otherwise, value, sink, ann);
}

/** Plans with `unevaluated*`: run every other keyword collecting annotations, then check what is left. */
function validateUnevaluated(plan: Plan, value: unknown, sink: Sink | undefined, ann: Ann | undefined): boolean {
	const local = newAnn();
	let ok = validateKeywords(plan, plan.flags, value, sink, local);
	if (!ok && sink === undefined) return false;
	const properties = plan.unevaluatedProperties;
	if (properties !== undefined && isObject(value)) {
		const evaluated = local.props;
		if (evaluated !== true) {
			{
				const walked15 = firstKernel(forInKeys(value), (key): Returned<boolean> | undefined => {
					if (evaluated?.has(key) === true) return;
					const from = sink === undefined ? 0 : sink.issues.length;
					if (validate(properties, value[key], sink)) return;
					if (sink === undefined) return returning(false);
					if (properties.types === 0) {
						sink.issues.length = from;
						sink.add("removed", value[key], key);
					} else {
						sink.prefix(from, key);
					}
					ok = false;
				});
				if (walked15) return walked15.value;
			}
		}
		local.props = true;
	}
	const items = plan.unevaluatedItems;
	if (items !== undefined && isArray(value)) {
		{
			let cursor8 = local.items;
			const spin8 = (index: number, budget8: number): Returned<boolean> | Break | undefined => {
				if (!(index < value.length)) return BREAK;
				if (local.contained?.has(index) === true) {
					if (budget8 === 0) {
						cursor8 = index + 1;
						return;
					}
					return spin8(index + 1, budget8 - 1);
				}
				const from = sink === undefined ? 0 : sink.issues.length;
				if (validate(items, value[index], sink)) {
					if (budget8 === 0) {
						cursor8 = index + 1;
						return;
					}
					return spin8(index + 1, budget8 - 1);
				}
				if (sink === undefined) return returning(false);
				sink.prefix(from, index);
				ok = false;

				if (budget8 === 0) {
					cursor8 = index + 1;
					return;
				}
				return spin8(index + 1, budget8 - 1);
			};
			{
				const walked16 = unfold(() => spin8(cursor8, 64));
				if (walked16 !== undefined && walked16 !== BREAK) return walked16.value;
			}
		}
		local.items = Infinity;
	}
	if (ok && ann !== undefined) mergeAnn(ann, local);
	return ok;
}

/**
 * Report why no union branch matched: the branch that got deepest into the
 * value explains it best; failures at the value itself become one
 * alternatives issue (`a string or null`).
 */
function explainBranches(branches: readonly Plan[], value: unknown, sink: Sink): void {
	let best: Issue[] | undefined;
	let bestDepth = -1;
	const shallow: string[] = [];
	each(branches, branch => {
		const local = new Sink();
		validate(branch, value, local);
		let depth = 0;
		each(local.issues, issue => {
			if (issue.path.length > depth) depth = issue.path.length;
		});
		if (depth === 0) {
			each(local.issues, issue => {
				if (!shallow.includes(issue.expected)) shallow.push(issue.expected);
			});
		}
		if (depth > bestDepth || (depth === bestDepth && best !== undefined && local.issues.length < best.length)) {
			best = local.issues;
			bestDepth = depth;
		}
	});
	if (bestDepth > 0 && best !== undefined) {
		sink.issues.push(...best);
		return;
	}
	sink.add(shallow.length > 0 ? shallow.join(" or ") : "matching a union branch", value);
}
