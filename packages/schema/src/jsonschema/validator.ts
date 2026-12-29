/**
 * JSON Schema validator engine behind `fromJsonSchema`: plans the document,
 * interprets the plan for the first calls, and swaps in generated code once a
 * schema proves hot. Where code generation is forbidden (strict CSP) the
 * interpreter keeps serving every call.
 */
import { generate } from "./codegen";
import { type Issue, Sink, validate } from "./interpret";
import { type FormatCheck, type Plan, Planner } from "./plan";
import { Registry } from "./resolve";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Calls interpreted before the JIT generates code; generation costs about as much as a hundred interpreted checks. */
const JIT_THRESHOLD = 64;

/** Options shared by the validator engine and `fromJsonSchema`. */
export interface ValidatorOptions {
	/** Semantics for resources that declare no `$schema`: `"2020-12"` (default) or `"7"`. */
	readonly draft?: "2020-12" | "7";
	/** Documents by URI that `$ref`s may name: remote schemas, meta-schemas. */
	readonly schemas?: Readonly<Record<string, unknown>>;
	/** Assertions by `format` name. Without one, `format` is an annotation, as draft 2020-12 specifies. */
	readonly formats?: Readonly<Record<string, FormatCheck>>;
}

/** A compiled JSON Schema. */
export class Validator {
	/** Allocation-free validity test; safe to detach (`const check = validator.check`). */
	readonly check: (value: unknown) => boolean;
	/** Whether some `properties` subschema declares a `default` for {@link fillDefaults} to apply. */
	readonly hasDefaults: boolean;
	readonly #root: Plan;

	/**
	 * `onCompile` receives the steady-state check once the schema turns hot
	 * (generated code, or the interpreter where code generation is forbidden), so
	 * callers holding their own reference can drop the dispatch through `check`.
	 *
	 * # Errors
	 * Throws `ContinuumTypeError` for unresolvable or malformed `$ref`s, invalid
	 * patterns, and schema nodes that are neither booleans nor objects.
	 */
	constructor(
		schema: unknown,
		options: ValidatorOptions = {},
		onCompile?: (check: (value: unknown) => value is unknown) => void,
	) {
		const registry = new Registry(options.draft ?? "2020-12", options.schemas);
		const planner = new Planner(registry, options.formats);
		const root = planner.root(schema);
		this.hasDefaults = planner.sawDefaults;
		this.#root = root;
		let calls = 0;
		let impl = (value: unknown): value is unknown => {
			if (++calls < JIT_THRESHOLD) return validate(root, value);
			impl = generate(root) ?? ((input: unknown): input is unknown => validate(root, input));
			onCompile?.(impl);
			return impl(value);
		};
		this.check = value => impl(value);
	}

	/** Every issue that makes `value` invalid (empty when it is valid). */
	explain(value: unknown): Issue[] {
		const sink = new Sink();
		validate(this.#root, value, sink);
		return sink.issues;
	}

	/** `value` with absent declared properties set to their `default`, copied on write. */
	fillDefaults(value: unknown): unknown {
		return fill(this.#root, value);
	}
}

/** Defaults descend through in-place `$ref`/`allOf`, declared properties, and items. */
function fill(plan: Plan, value: unknown): unknown {
	let out = value;
	if (plan.refs !== undefined)
		each(plan.refs, ref => {
			out = fill(ref, out);
		});
	if (plan.allOf !== undefined)
		each(plan.allOf, branch => {
			out = fill(branch, out);
		});
	if (typeof out !== "object" || out === null) return out;
	if (Array.isArray(out)) {
		const prefix = plan.prefixItems ?? [];
		if (prefix.length === 0 && plan.items === undefined) return out;
		const source: unknown[] = out;
		let copy: unknown[] | undefined;
		{
			let index = 0;
			const spin = (budget: number): Break | undefined => {
				if (!(index < source.length)) return BREAK;
				const itemPlan = index < prefix.length ? prefix[index] : plan.items;
				if (itemPlan === undefined) {
					index++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
				const item = fill(itemPlan, source[index]);
				if (item === source[index]) {
					index++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
				copy ??= [...source];
				copy[index] = item;

				index++;
				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		return copy ?? out;
	}
	if (plan.properties === undefined) return out;
	const source = out as Record<string, unknown>;
	let copy: Record<string, unknown> | undefined;
	each(plan.properties, ({ key, plan: propertyPlan }) => {
		if (!Object.hasOwn(source, key) || source[key] === undefined) return;
		const filled = fill(propertyPlan, source[key]);
		if (filled === source[key]) return;
		copy ??= { ...source };
		copy[key] = filled;
	});
	if (plan.defaults !== undefined) {
		each(plan.defaults, ({ key, value: fallback }) => {
			if (Object.hasOwn(source, key) && source[key] !== undefined) return;
			copy ??= { ...source };
			copy[key] = typeof fallback === "object" && fallback !== null ? structuredClone(fallback) : fallback;
		});
	}
	return copy ?? out;
}
