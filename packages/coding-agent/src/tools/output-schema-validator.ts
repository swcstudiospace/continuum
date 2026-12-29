/**
 * Output-schema validation shared by the subagent `yield` tool and the executor's post-mortem
 * finalize path, so a payload accepted in-tool cannot be rejected post-mortem (or vice versa).
 */
import {
	dereferenceJsonSchema,
	isValidJsonSchema,
	type JsonSchemaValidationIssue,
	type JsonSchemaValidationResult,
	validateJsonSchemaValue,
} from "@swcstudio/continuum-ai/utils/schema";
import { isRecord } from "@swcstudio/continuum-utils";
import { LRUCache } from "@swcstudio/continuum-utils/lru";
import { jtdToJsonSchema, normalizeSchema } from "./jtd-to-json-schema";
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

type SchemaRecord = Record<string, unknown>;

/** A validator bound to a specific output schema. */
export interface OutputValidator {
	/** Run JSON Schema validation, returning every issue. */
	validate(value: unknown): JsonSchemaValidationResult;
	/** Treat strict-provider nulls for optional non-nullable properties as omitted. */
	normalize(value: unknown): unknown;
	/** Apply the same normalization to one incremental section (array sections carry one item). */
	normalizeSection(label: string, value: unknown): unknown;
	/** Top-level required property names. */
	readonly requiredFields: readonly string[];
	/** Per-label validators for incremental yields; array properties validate one item, scalars the property itself. */
	readonly validateSection: ReadonlyMap<string, (value: unknown) => JsonSchemaValidationResult>;
	/** Whether top-level schema closure makes unknown incremental yield labels invalid. */
	readonly rejectUnknownSections: boolean;
	/** Finite top-level section labels the schema declares; pattern-backed labels pass via `isKnownSection`. */
	readonly knownSectionLabels: readonly string[];
	/** Whether an incremental yield label is accepted by the top-level schema declaration. */
	isKnownSection(label: string): boolean;
}

export interface BuildOutputValidatorResult {
	/** Present for constraining schemas only. */
	validator?: OutputValidator;
	/** Raw JSON Schema from `jtdToJsonSchema`, for deriving related artifacts. */
	jsonSchema?: SchemaRecord;
	/** Parsed schema: separates "none provided" (`undefined`) from "unconstrained" (`true`). */
	normalized?: unknown;
	/** The schema cannot be used; callers accept loosely and surface this in diagnostics. */
	error?: string;
}

/** Builds keyed by declaration content, so a schema object edited in place gets a fresh validator. */
const schemaResults = new LRUCache<string, BuildOutputValidatorResult>({ max: 32 });

/**
 * Build the canonical validator for a JTD-or-JSON-Schema output declaration: `{ validator, … }` when
 * constraining, `{ normalized: true }` when unconstrained, `{}` when absent, `{ error }` when unusable.
 * Results are memoized and shared; callers MUST NOT mutate them.
 */
export function buildOutputValidator(schema: unknown): BuildOutputValidatorResult {
	let key: string | undefined;
	if (typeof schema === "string") key = `s${schema}`;
	else if (schema !== null && typeof schema === "object") {
		try {
			key = `o${JSON.stringify(schema)}`;
		} catch {
			// Unserializable (cyclic) declarations are rejected by the build itself.
		}
	}
	if (key === undefined) return buildOutputValidatorUncached(schema);
	let cached = schemaResults.get(key);
	if (!cached) {
		// Build from a private copy: the cached result must not alias an object the caller may edit later.
		cached = buildOutputValidatorUncached(typeof schema === "string" ? schema : JSON.parse(key.slice(1)));
		schemaResults.set(key, cached);
	}
	return cached;
}

function buildOutputValidatorUncached(schema: unknown): BuildOutputValidatorResult {
	const { normalized, error } = normalizeSchema(schema);
	if (error) return { error, normalized };
	if (normalized === undefined) return {};
	const jsonSchema = jtdToJsonSchema(normalized);
	if (jsonSchema === true) return { normalized };
	if (jsonSchema === false) return { error: "boolean false schema rejects all outputs", normalized };
	if (!isRecord(jsonSchema) || !isValidJsonSchema(jsonSchema)) return { error: "invalid JSON schema", normalized };

	// Label metadata lives on the node a root `$ref` points at, not the wrapper; reading the wrapper
	// let unknown labels past the yield gate.
	const dereferenced = dereferenceJsonSchema(jsonSchema);
	const labelSchema = isRecord(dereferenced) ? dereferenced : jsonSchema;
	// Array sections submit one element, so they validate against the items schema.
	const sectionSchemas = new Map<string, unknown>();
	const validateSection = new Map<string, (value: unknown) => JsonSchemaValidationResult>();
	const labelProperties = labelSchema.properties;
	if (isRecord(labelProperties)) {
		each(forInKeys(labelProperties), label => {
			const raw = labelProperties[label];
			const sectionSchema = isRecord(raw) && raw.type === "array" && raw.items != null ? raw.items : raw;
			sectionSchemas.set(label, sectionSchema);
			validateSection.set(label, value => validateJsonSchemaValue(sectionSchema, value));
		});
	}

	// The unknown-label gate engages for a closed conjunct (root or recursive `allOf` child with
	// `additionalProperties: false`) or a `oneOf`/`anyOf` union whose EVERY variant is closed; an open
	// variant accepts any label, so such unions never gate. A label is known iff every closed conjunct
	// accepts it AND, per closed union, at least one variant does (output matches one variant).
	const closedConjuncts = collectClosedTopLevelSchemas(labelSchema);
	const closedUnions = collectClosedTopLevelUnions(labelSchema);
	const closed = closedConjuncts.length > 0 || closedUnions.length > 0;
	const acceptedByAll = (conjuncts: readonly SchemaRecord[], label: string): boolean =>
		conjuncts.every(conjunct => schemaAcceptsSectionLabel(conjunct, label));
	const labels = new Set<string>();
	each([...closedConjuncts, ...closedUnions.flat(2)], conjunct => {
		if (isRecord(conjunct.properties))
			each(forInKeys(conjunct.properties), label => {
				labels.add(label);
			});
	});
	return {
		normalized,
		jsonSchema,
		validator: {
			requiredFields: extractRequiredFields(labelSchema),
			validate: value => validateJsonSchemaValue(jsonSchema, value),
			normalize: value => normalizeStrictOutput(value, labelSchema),
			normalizeSection: (label, value) => normalizeStrictOutput(value, sectionSchemas.get(label)),
			validateSection,
			rejectUnknownSections: closed,
			knownSectionLabels: [...labels],
			isKnownSection: label =>
				!closed ||
				(acceptedByAll(closedConjuncts, label) &&
					closedUnions.every(variants => variants.some(conjuncts => acceptedByAll(conjuncts, label)))),
		},
	};
}

// Remove provider-injected nulls only when the declared property schema rejects null.
function normalizeStrictOutput(value: unknown, schema: unknown): unknown {
	if (!isRecord(schema)) return value;
	if (Array.isArray(schema.anyOf) && schema.anyOf.length === 2) {
		const [first, second] = schema.anyOf;
		if (isRecord(first) && first.type === "null") return normalizeStrictOutput(value, second);
		if (isRecord(second) && second.type === "null") return normalizeStrictOutput(value, first);
	}
	if (Array.isArray(schema.allOf)) {
		each(schema.allOf, branch => {
			value = normalizeStrictOutput(value, branch);
		});
	}
	// For unions, accept a candidate only when it satisfies the entire original schema.
	{
		const walked1 = firstKernel(["oneOf", "anyOf"], (keyword): Returned<unknown> | undefined => {
			const branches = schema[keyword];
			if (!Array.isArray(branches)) return;
			if (validateJsonSchemaValue(schema, value).success) return returning(value);
			{
				const walked = firstKernel(branches, (branch): Returned<unknown> | undefined => {
					const candidate = normalizeStrictOutput(value, branch);
					if (candidate !== value && validateJsonSchemaValue(schema, candidate).success)
						return returning(candidate);
				});
				if (walked) return walked;
			}
		});
		if (walked1) return walked1.value;
	}
	const prefixItems = Array.isArray(schema.prefixItems) ? schema.prefixItems : undefined;
	if (Array.isArray(value) && (prefixItems !== undefined || schema.items !== undefined)) {
		let normalized: unknown[] | undefined;
		const array: unknown[] = value;
		{
			let index = 0;
			const spin = (budget: number): Break | undefined => {
				if (!(index < array.length)) return BREAK;
				const itemSchema = prefixItems && index < prefixItems.length ? prefixItems[index] : schema.items;
				const item = normalizeStrictOutput(array[index], itemSchema);
				if (item === array[index]) {
					index++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
				normalized ??= array.slice();
				normalized![index] = item;

				index++;
				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		return normalized ?? value;
	}
	const { properties } = schema;
	if (!isRecord(value) || !isRecord(properties)) return value;
	const record = value;
	let normalized: SchemaRecord | undefined;
	each(forInKeys(properties), key => {
		if (!Object.hasOwn(record, key)) return;
		const propertySchema = properties[key];
		if (
			record[key] === null &&
			!(Array.isArray(schema.required) && schema.required.includes(key)) &&
			!validateJsonSchemaValue(propertySchema, null).success
		) {
			normalized ??= { ...record };
			delete normalized![key];
			return;
		}
		const property = normalizeStrictOutput(record[key], propertySchema);
		if (property === record[key]) return;
		normalized ??= { ...record };
		normalized![key] = property;
	});
	return normalized ?? value;
}

function allOfRecords(jsonSchema: SchemaRecord): SchemaRecord[] {
	return Array.isArray(jsonSchema.allOf) ? jsonSchema.allOf.filter(isRecord) : [];
}

function collectClosedTopLevelSchemas(jsonSchema: SchemaRecord): SchemaRecord[] {
	const own = jsonSchema.additionalProperties === false ? [jsonSchema] : [];
	return own.concat(allOfRecords(jsonSchema).flatMap(collectClosedTopLevelSchemas));
}

/**
 * Collect top-level (or `allOf`-nested) `oneOf`/`anyOf` unions whose every variant has closed
 * conjuncts, as per-variant conjunct lists. JTD discriminators compile to exactly this shape.
 */
function collectClosedTopLevelUnions(jsonSchema: SchemaRecord): SchemaRecord[][][] {
	const unions: SchemaRecord[][][] = [];
	each(["oneOf", "anyOf"], key => {
		const rawVariants = jsonSchema[key];
		if (!Array.isArray(rawVariants) || rawVariants.length === 0) return;
		const variants = rawVariants.map(raw => (isRecord(raw) ? collectClosedTopLevelSchemas(raw) : []));
		if (variants.every(conjuncts => conjuncts.length > 0)) unions.push(variants);
	});
	return unions.concat(allOfRecords(jsonSchema).flatMap(collectClosedTopLevelUnions));
}

function schemaAcceptsSectionLabel(jsonSchema: SchemaRecord, label: string): boolean {
	if (isRecord(jsonSchema.properties) && label in jsonSchema.properties) return true;
	if (isRecord(jsonSchema.patternProperties)) {
		{
			const walked2 = firstKernel(
				forInKeys(jsonSchema.patternProperties),
				(pattern): Returned<boolean> | undefined => {
					try {
						if (new RegExp(pattern).test(label)) return returning(true);
					} catch {
						// `isValidJsonSchema` already rejected malformed regexes; ignore any unexpected runtime mismatch.
					}
				},
			);
			if (walked2) return walked2.value;
		}
	}
	return jsonSchema.additionalProperties !== false;
}

/** Produce the executor's headline+missing-required summary from a failed validation. */
export function summarizeValidationFailure(
	result: JsonSchemaValidationResult,
	value: unknown,
	requiredFields: readonly string[],
): { message: string; missingRequired: string[] } {
	if (result.success) return { message: "", missingRequired: [] };
	return {
		message: formatValidationIssueHeadline(result.issues[0]) ?? "schema validation failed",
		missingRequired: computeMissingRequired(requiredFields, value),
	};
}

export function extractRequiredFields(jsonSchema: unknown): string[] {
	const required = isRecord(jsonSchema) ? jsonSchema.required : undefined;
	return Array.isArray(required) ? required.filter((k): k is string => typeof k === "string") : [];
}

export function computeMissingRequired(required: readonly string[], value: unknown): string[] {
	if (required.length === 0) return [];
	if (value === null || value === undefined) return [...required];
	if (!isRecord(value)) return [];
	return required.filter(key => !(key in value) || value[key] === undefined);
}

/** Format one issue as `path.with.dots: message` for the executor's one-line `schema_violation` headline. */
export function formatValidationIssueHeadline(issue: JsonSchemaValidationIssue | undefined): string | undefined {
	if (!issue) return undefined;
	const path = issue.path.length > 0 ? issue.path.map(String).join(".") : "(root)";
	return `${path}: ${issue.message}`;
}

/**
 * Format every issue as `path/with/slashes: message; ...` for the yield tool's retry feedback, so the
 * model fixes everything in one retry; slashes (JSON Pointer style) disambiguate dotted field names.
 */
export function formatAllValidationIssues(issues: ReadonlyArray<JsonSchemaValidationIssue> | undefined): string {
	if (!issues || issues.length === 0) return "Unknown schema validation error.";
	return issues
		.map(issue => `${issue.path.length === 0 ? "" : `${issue.path.map(String).join("/")}: `}${issue.message}`)
		.join("; ");
}
