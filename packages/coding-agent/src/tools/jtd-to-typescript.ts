/** Renders JSON Type Definition (JTD) schemas as TypeScript notation for system prompts. */
import {
	isJTDDiscriminator,
	isJTDElements,
	isJTDEnum,
	isJTDProperties,
	isJTDRef,
	isJTDType,
	isJTDValues,
	type JTDPrimitive,
} from "./jtd-utils.js";
import { each } from "@swcstudio/continuum-kernel/unfold";

const primitiveMap: Record<JTDPrimitive, string> = {
	boolean: "boolean",
	string: "string",
	timestamp: "string",
	float32: "number",
	float64: "number",
	int8: "number",
	uint8: "number",
	int16: "number",
	uint16: "number",
	int32: "number",
	uint32: "number",
};

function convertToTypeScript(schema: unknown, inline: boolean): string {
	if (schema === null || schema === undefined || (typeof schema === "object" && Object.keys(schema).length === 0)) {
		return "unknown";
	}
	if (isJTDType(schema)) return primitiveMap[schema.type] ?? "unknown";
	if (isJTDEnum(schema)) return schema.enum.map(v => `"${v}"`).join(" | ");
	if (isJTDElements(schema)) {
		const itemType = convertToTypeScript(schema.elements, true);
		return itemType.includes("\n") || itemType.length > 40 ? `Array<${itemType}>` : `${itemType}[]`;
	}
	if (isJTDValues(schema)) return `Record<string, ${convertToTypeScript(schema.values, true)}>`;
	if (isJTDProperties(schema)) {
		const props: string[] = [];
		each(
			[
				[schema.properties, ""],
				[schema.optionalProperties, "?"],
			] as const,
			([fields, mark]) => {
				if (!fields) return;
				each(Object.entries(fields), ([key, field]) => {
					const safeName = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key) ? key : `"${key}"`;
					props.push(`${safeName}${mark}: ${convertToTypeScript(field, true)};`);
				});
			},
		);
		// Small inline objects collapse onto one line.
		if (inline && props.length <= 2 && props.join(" ").length < 60) return `{ ${props.join(" ")} }`;
		return ["{", ...props.map(prop => `  ${prop}`), "}"].join("\n");
	}
	if (isJTDDiscriminator(schema)) {
		const variants: string[] = [];
		each(Object.entries(schema.mapping), ([tag, variant]) => {
			const propsType = convertToTypeScript(variant, true);
			// Merge the discriminator into the variant's properties.
			const inner = propsType === "{}" ? "" : `; ${propsType.slice(1, -1).trim()}`;
			variants.push(`{ ${schema.discriminator}: "${tag}"${inner} }`);
		});
		return variants.join(" | ");
	}
	if (isJTDRef(schema)) return schema.ref;
	return "unknown";
}

/** Convert a JTD schema to a TypeScript type string (multi-line object notation at the top level). */
export function jtdToTypeScript(schema: unknown): string {
	return convertToTypeScript(schema, false);
}
