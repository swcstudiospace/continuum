import type { JsonObject } from "./types";
import { isJsonObject } from "./types";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

export function areJsonValuesEqual(left: unknown, right: unknown): boolean {
	if (Object.is(left, right)) {
		return true;
	}
	if (Array.isArray(left) || Array.isArray(right)) {
		if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
			return false;
		}
		{
			let cursor = 0;
			const spin = (i: number, budget: number): Returned<boolean> | Break | undefined => {
				if (!(i < left.length)) return BREAK;
				if (!areJsonValuesEqual(left[i], right[i])) {
					return returning(false);
				}

				if (budget === 0) {
					cursor = i + 1;
					return;
				}
				return spin(i + 1, budget - 1);
			};
			{
				const walked = unfold(() => spin(cursor, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		return true;
	}
	if (!isJsonObject(left) || !isJsonObject(right)) {
		return false;
	}
	let rightLen = 0;
	each(forInKeys(right), _ => {
		rightLen++;
	});
	let leftLen = 0;
	{
		const walked1 = first(forInKeys(left), (key): Returned<boolean> | undefined => {
			leftLen++;
			if (!(key in right) || !areJsonValuesEqual(left[key], right[key])) return returning(false);
		});
		if (walked1) return walked1.value;
	}
	return leftLen === rightLen;
}

export function mergeCompatibleEnumSchemas(existing: unknown, incoming: unknown): JsonObject | null {
	if (!isJsonObject(existing) || !isJsonObject(incoming)) {
		return null;
	}
	const existingEnum = Array.isArray(existing.enum) ? existing.enum : null;
	const incomingEnum = Array.isArray(incoming.enum) ? incoming.enum : null;
	if (!existingEnum || !incomingEnum) {
		return null;
	}
	if (!areJsonValuesEqual(existing.type, incoming.type)) {
		return null;
	}
	let existingNonEnumCount = 0;
	each(forInKeys(existing), key => {
		if (key !== "enum") existingNonEnumCount++;
	});
	let incomingNonEnumCount = 0;
	each(forInKeys(incoming), key => {
		if (key !== "enum") incomingNonEnumCount++;
	});
	if (existingNonEnumCount !== incomingNonEnumCount) {
		return null;
	}
	{
		const walked2 = first(forInKeys(existing), (key): Returned<JsonObject | null> | undefined => {
			if (key === "enum") return;
			if (!(key in incoming) || !areJsonValuesEqual(existing[key], incoming[key])) {
				return returning(null);
			}
		});
		if (walked2) return walked2.value;
	}

	const mergedEnum = [...existingEnum];
	each(incomingEnum, enumValue => {
		if (!mergedEnum.some(existingValue => areJsonValuesEqual(existingValue, enumValue))) {
			mergedEnum.push(enumValue);
		}
	});
	return {
		...existing,
		enum: mergedEnum,
	};
}

function getAnyOfVariants(schema: unknown): unknown[] {
	if (isJsonObject(schema) && Array.isArray(schema.anyOf)) {
		return schema.anyOf;
	}
	return [schema];
}

export function mergePropertySchemas(existing: unknown, incoming: unknown): unknown {
	if (areJsonValuesEqual(existing, incoming)) {
		return existing;
	}
	const mergedEnumSchema = mergeCompatibleEnumSchemas(existing, incoming);
	if (mergedEnumSchema !== null) {
		return mergedEnumSchema;
	}

	const mergedAnyOf = [...getAnyOfVariants(existing)];
	each(getAnyOfVariants(incoming), variant => {
		if (!mergedAnyOf.some(existingVariant => areJsonValuesEqual(existingVariant, variant))) {
			mergedAnyOf.push(variant);
		}
	});
	return mergedAnyOf.length === 1 ? mergedAnyOf[0] : { anyOf: mergedAnyOf };
}
