import { compilePattern } from "@swcstudio/continuum-schema/jsonschema/runtime";
import { isRecord } from "@swcstudio/continuum-utils";
import { areJsonValuesEqual } from "./equality";
import { epochNext, once } from "./stamps";
import {
	type Break,
	type Returned,
	BREAK,
	first,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

/**
 * Hand-rolled JSON Schema meta-validator.
 *
 * Replaces the old AJV meta-schema check in request hot paths with a small
 * structural validator for the JSON Schema subset this repo emits and forwards.
 * Unknown keywords are accepted for forward compatibility; known keywords are
 * checked so malformed provider payloads still fall back instead of being sent.
 */

type Json = unknown;

const TYPE_NAMES: Record<string, true> = {
	string: true,
	number: true,
	integer: true,
	boolean: true,
	object: true,
	array: true,
	null: true,
};

function isNonNegativeInteger(value: Json): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function hasUniqueJsonValues(values: readonly unknown[]): boolean {
	{
		let cursor = 0;
		const spin2 = (i: number, budget: number): Returned<boolean> | Break | undefined => {
			if (!(i < values.length)) return BREAK;
			{
				let cursor2 = i + 1;
				const spin = (j: number, budget2: number): Returned<boolean> | Break | undefined => {
					if (!(j < values.length)) return BREAK;
					if (areJsonValuesEqual(values[i], values[j])) return returning(false);

					if (budget2 === 0) {
						cursor2 = j + 1;
						return;
					}
					return spin(j + 1, budget2 - 1);
				};
				{
					const walked = unfold(() => spin(cursor2, 64));
					if (walked !== undefined && walked !== BREAK) return walked;
				}
			}

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin2(i + 1, budget - 1);
		};
		{
			const walked1 = unfold(() => spin2(cursor, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return true;
}

function checkTypeKeyword(value: Json): boolean {
	if (typeof value === "string") return value in TYPE_NAMES;
	if (!Array.isArray(value) || value.length === 0) return false;
	const seen = new Set<string>();
	{
		const walked2 = first(value, (entry): Returned<boolean> | undefined => {
			if (typeof entry !== "string" || !(entry in TYPE_NAMES) || seen.has(entry)) return returning(false);
			seen.add(entry);
		});
		if (walked2) return walked2.value;
	}
	return true;
}

function checkSchemaArray(value: Json, epoch: number): boolean {
	return Array.isArray(value) && value.every(entry => checkNode(entry, epoch));
}

function checkSchemaMap(value: Json, epoch: number): boolean {
	if (!isRecord(value)) return false;
	{
		const walked3 = first(forInKeys(value), (k): Returned<boolean> | undefined => {
			if (!checkNode(value[k], epoch)) return returning(false);
		});
		if (walked3) return walked3.value;
	}
	return true;
}

/** Validate a single sub-schema node. */
function checkNode(node: Json, epoch: number): boolean {
	// Boolean schemas (`true` / `false`) are valid JSON Schema.
	if (node === true || node === false) return true;
	if (!isRecord(node)) return false;
	if (!once(node, epoch)) return true;

	if ("type" in node && !checkTypeKeyword(node.type)) return false;

	{
		const walked4 = first(["anyOf", "oneOf", "allOf"] as const, (key): Returned<boolean> | undefined => {
			if (key in node && !checkSchemaArray(node[key], epoch)) return returning(false);
		});
		if (walked4) return walked4.value;
	}
	if ("not" in node && !checkNode(node.not, epoch)) return false;
	{
		const walked5 = first(["if", "then", "else"] as const, (key): Returned<boolean> | undefined => {
			if (key in node && !checkNode(node[key], epoch)) return returning(false);
		});
		if (walked5) return walked5.value;
	}

	{
		const walked6 = first(
			["properties", "patternProperties", "$defs", "definitions"] as const,
			(key): Returned<boolean> | undefined => {
				if (key in node && !checkSchemaMap(node[key], epoch)) return returning(false);
			},
		);
		if (walked6) return walked6.value;
	}

	if ("propertyNames" in node && !checkNode(node.propertyNames, epoch)) return false;
	if ("contains" in node && !checkNode(node.contains, epoch)) return false;

	if ("required" in node) {
		const value = node.required;
		if (!Array.isArray(value)) return false;
		const seenRequired = new Set<string>();
		{
			const walked7 = first(value, (entry): Returned<boolean> | undefined => {
				if (typeof entry !== "string" || seenRequired.has(entry)) return returning(false);
				seenRequired.add(entry);
			});
			if (walked7) return walked7.value;
		}
	}

	if ("items" in node) {
		const items = node.items;
		if (Array.isArray(items)) return false;
		if (!checkNode(items, epoch)) return false;
	}
	if ("prefixItems" in node && !checkSchemaArray(node.prefixItems, epoch)) return false;
	// Obsolete tuple/dependency keywords are not valid in the 2020-12 schema
	// shape we emit and forward.
	if ("additionalItems" in node || "dependencies" in node) return false;

	{
		const walked8 = first(
			["additionalProperties", "unevaluatedProperties", "unevaluatedItems"] as const,
			(key): Returned<boolean> | undefined => {
				if (!(key in node)) return;
				const value = node[key];
				if (typeof value !== "boolean" && !checkNode(value, epoch)) return returning(false);
			},
		);
		if (walked8) return walked8.value;
	}

	if ("dependentSchemas" in node && !checkSchemaMap(node.dependentSchemas, epoch)) return false;
	if ("dependentRequired" in node) {
		const value = node.dependentRequired;
		if (!isRecord(value)) return false;
		{
			const walked9 = first(forInKeys(value), (k): Returned<boolean> | undefined => {
				const entry = value[k];
				if (!Array.isArray(entry) || !entry.every(item => typeof item === "string")) return returning(false);
			});
			if (walked9) return walked9.value;
		}
	}

	if ("enum" in node) {
		if (!Array.isArray(node.enum) || node.enum.length === 0 || !hasUniqueJsonValues(node.enum)) return false;
	}

	{
		const walked10 = first(["minimum", "maximum", "multipleOf"] as const, (key): Returned<boolean> | undefined => {
			if (key in node && typeof node[key] !== "number") return returning(false);
		});
		if (walked10) return walked10.value;
	}
	if (node.multipleOf !== undefined && typeof node.multipleOf === "number" && node.multipleOf <= 0) return false;
	{
		const walked11 = first(
			["exclusiveMinimum", "exclusiveMaximum"] as const,
			(key): Returned<boolean> | undefined => {
				if (key in node && typeof node[key] !== "number" && typeof node[key] !== "boolean") return returning(false);
			},
		);
		if (walked11) return walked11.value;
	}
	{
		const walked12 = first(
			["minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties"] as const,
			(key): Returned<boolean> | undefined => {
				if (key in node && !isNonNegativeInteger(node[key])) return returning(false);
			},
		);
		if (walked12) return walked12.value;
	}
	{
		const walked13 = first(["minContains", "maxContains"] as const, (key): Returned<boolean> | undefined => {
			if (key in node && !isNonNegativeInteger(node[key])) return returning(false);
		});
		if (walked13) return walked13.value;
	}
	if ("uniqueItems" in node && typeof node.uniqueItems !== "boolean") return false;
	if ("pattern" in node) {
		if (typeof node.pattern !== "string") return false;
		try {
			compilePattern(node.pattern);
		} catch {
			return false;
		}
	}
	if ("format" in node && typeof node.format !== "string") return false;
	if ("nullable" in node && typeof node.nullable !== "boolean") return false;
	if ("readOnly" in node && typeof node.readOnly !== "boolean") return false;
	if ("writeOnly" in node && typeof node.writeOnly !== "boolean") return false;
	if ("deprecated" in node && typeof node.deprecated !== "boolean") return false;

	return true;
}

/** Validate that `schema` is structurally a valid JSON Schema (subset). */
export function isValidJsonSchema(schema: unknown): boolean {
	try {
		return checkNode(schema, epochNext());
	} catch {
		return false;
	}
}
