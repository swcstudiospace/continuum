import { type } from "@swcstudio/continuum-schema";
import { IR_BRAND } from "@swcstudio/continuum-schema/ir";
import {
	type AnySchema,
	type ObjectOpts,
	Type as ContinuumType,
	type TypeBuilder as ContinuumTypeBuilder,
	type TUnsafe,
} from "@swcstudio/continuum-schema/typebox";
import { upgradeJsonSchemaTo202012, validateJsonSchemaValue } from "@swcstudio/continuum-ai/utils/schema";
import { BREAK, each, first, forInKeys } from "@swcstudio/continuum-kernel/unfold";

export * from "@swcstudio/continuum-schema/typebox";

const VALIDATION_FAILURE = Symbol("continuum.typebox.validationFailure");

interface ValidationFailure {
	message: string;
	readonly [VALIDATION_FAILURE]: true;
}

interface SafeParseSuccess<T> {
	success: true;
	data: T;
}

interface SafeParseFailure {
	success: false;
	error: ValidationFailure;
}

type LegacyUnsafeSchema<T> = TUnsafe<T> & {
	__validator(data: unknown): T | ValidationFailure;
	safeParse(input: unknown): SafeParseSuccess<T> | SafeParseFailure;
};

function isValidationFailure<T>(result: T | ValidationFailure): result is ValidationFailure {
	return typeof result === "object" && result !== null && VALIDATION_FAILURE in result;
}

function isRuntimeSchema(value: unknown): value is AnySchema {
	return typeof value === "function";
}

/**
 * Deep-copy a legacy `Type.Unsafe` document into a plain, structured-cloneable
 * JSON Schema, lowering any embedded continuum-schema schema to its wire JSON. Legacy
 * Pi extensions were written against real TypeBox, whose `Type.*` builders
 * return plain JSON-Schema objects; continuum-schema's builders return callable schema
 * values instead, which breaks two idioms extensions use inside raw documents:
 *
 *  - Direct embedding — `Type.Unsafe({ anyOf: [Type.Array(...), Other] })`.
 *    The nested schema is a function; `structuredClone` throws
 *    `DataCloneError: The object can not be cloned.` (issue #8420) and continuum-schema
 *    would drop its `toJsonSchema()` override during composition anyway.
 *  - Spreading — `Type.Unsafe({ ...Schema, description })`. Spreading a
 *    callable copies continuum-schema's internal fields (`ir`, `run`, `$`, …) instead
 *    of JSON keywords. The copied `run` is a self-reference to the original
 *    schema, so its `toJsonSchema()` recovers the real wire document; the
 *    caller's own additions (everything not an continuum-schema internal) are overlaid.
 */
function lowerEmbeddedSchemas(value: unknown): unknown {
	if (isRuntimeSchema(value)) return value.toJsonSchema();
	if (Array.isArray(value)) return value.map(lowerEmbeddedSchemas);
	if (value !== null && typeof value === "object") {
		const source = value as Record<string, unknown>;
		const canonical = source.run;
		if (IR_BRAND in value && isRuntimeSchema(canonical)) {
			const base = canonical.toJsonSchema();
			const internalKeys = new Set(Object.keys(canonical));
			each(forInKeys(source), key => {
				if (!internalKeys.has(key)) base[key] = lowerEmbeddedSchemas(source[key]);
			});
			return base;
		}
		const result: Record<string, unknown> = {};
		each(forInKeys(source), key => {
			result[key] = lowerEmbeddedSchemas(source[key]);
		});
		return result;
	}
	return value;
}

function defineHidden(target: object, key: PropertyKey, value: unknown): void {
	Object.defineProperty(target, key, {
		value,
		writable: true,
		configurable: true,
	});
}

function unsafe<T = unknown>(jsonSchema: Record<string, unknown> = {}): LegacyUnsafeSchema<T> {
	// `document` is the verbatim wire schema; keep it isolated from the validator.
	// `lowerEmbeddedSchemas` returns a fresh plain-JSON copy (lowering any nested
	// continuum-schema builder to its wire form), so it doubles as the detaching clone.
	// `upgradeJsonSchemaTo202012` returns its input untouched when no upgrade is
	// needed, and `validateJsonSchemaValue` then annotates that object with JIT
	// epoch metadata and normalized keywords — which would leak into emission if
	// the two shared a reference, so give the validator its own structured clone.
	const document = lowerEmbeddedSchemas(jsonSchema) as Record<string, unknown>;
	const upgradedSchema = upgradeJsonSchemaTo202012(structuredClone(document));
	const validate = (data: unknown): T | ValidationFailure => {
		const result = validateJsonSchemaValue(upgradedSchema, data);
		if (result.success) return data as T;
		let message = "";
		each(result.issues, issue => {
			if (message) message += "; ";
			message += issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message;
		});
		const failure = { message: message || "Invalid value" } as ValidationFailure;
		defineHidden(failure, VALIDATION_FAILURE, true);
		return failure;
	};
	// Validate through the authoritative JSON Schema validator, not
	// `fromJsonSchema`: lowering `additionalProperties: false` while dropping the
	// keywords it cannot model (e.g. `patternProperties`) would reject values the
	// raw document accepts. `type.withJsonSchema` then emits the raw document
	// verbatim so nested composition (`Type.Object`, `Type.Optional`) keeps every
	// keyword in the wire schema, not just at the top level.
	const runtime = type.unknown.narrow((data, ctx) => {
		const result = validate(data);
		return isValidationFailure(result) ? ctx.mustBe(result.message) : true;
	});
	const schema = type.withJsonSchema(runtime, document) as unknown as LegacyUnsafeSchema<T>;
	defineHidden(schema, "__validator", validate);
	defineHidden(schema, "safeParse", (input: unknown): SafeParseSuccess<T> | SafeParseFailure => {
		const result = validate(input);
		return isValidationFailure(result) ? { success: false, error: result } : { success: true, data: result };
	});
	return schema;
}

const object = ((properties: Record<string, unknown>, opts?: ObjectOpts) => {
	let normalizedOpts = opts;
	const additionalProperties: unknown = opts?.additionalProperties;
	if (
		additionalProperties !== undefined &&
		typeof additionalProperties !== "boolean" &&
		!isRuntimeSchema(additionalProperties)
	) {
		normalizedOpts = {
			...opts,
			additionalProperties: unsafe(additionalProperties as Record<string, unknown>),
		};
	}

	let hasRawProperty = false;
	first(forInKeys(properties), key => {
		if (!isRuntimeSchema(properties[key])) {
			hasRawProperty = true;
			return BREAK;
		}
	});
	if (!hasRawProperty) {
		return ContinuumType.Object(properties as Record<string, AnySchema>, normalizedOpts);
	}

	const normalizedProperties: Record<string, AnySchema> = {};
	each(forInKeys(properties), key => {
		const property = properties[key];
		normalizedProperties[key] = isRuntimeSchema(property) ? property : unsafe(property as Record<string, unknown>);
	});
	if (additionalProperties !== undefined && typeof additionalProperties !== "boolean") {
		// continuum-schema index signatures validate every string key, including declared
		// properties. JSON Schema `additionalProperties` validates only undeclared
		// keys, so preserve the whole document on this legacy raw-property path.
		const { additionalProperties: _, ...objectOpts } = opts ?? {};
		const document = ContinuumType.Object(normalizedProperties, objectOpts).toJsonSchema();
		document.additionalProperties = isRuntimeSchema(additionalProperties)
			? additionalProperties.toJsonSchema()
			: lowerEmbeddedSchemas(additionalProperties);
		return unsafe(document);
	}
	return ContinuumType.Object(normalizedProperties, normalizedOpts);
}) as typeof ContinuumType.Object;

export const Type = { ...ContinuumType, Object: object, Unsafe: unsafe } as unknown as ContinuumTypeBuilder;
export type TypeBuilder = ContinuumTypeBuilder;

const legacyTypeBox: { Type: ContinuumTypeBuilder } = { Type };
export default legacyTypeBox;
