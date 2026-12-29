import { toolWireSchema } from "../utils/schema";
import type { InbandScanEvent, InbandTool } from "./types";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

export interface ToolArgShape {
	stringArgs: Set<string>;
	properties: Record<string, unknown>;
	parameterOrder: string[];
}

export function buildArgShapes(tools: readonly InbandTool[] = []): Map<string, ToolArgShape> {
	const shapes = new Map<string, ToolArgShape>();
	each(tools, tool => {
		const schema = resolveToolSchema(tool);
		const props = schema.properties;
		const properties =
			props && typeof props === "object" && !Array.isArray(props) ? (props as Record<string, unknown>) : {};
		const stringArgs = new Set<string>();
		const parameterOrder: string[] = [];
		each(forInKeys(properties), key => {
			parameterOrder.push(key);
			if (isStringOnlySchema(properties[key])) stringArgs.add(key);
		});
		shapes.set(tool.name, { stringArgs, properties, parameterOrder });
	});
	return shapes;
}

export function buildStringArgsResolver(tools: readonly InbandTool[] = []): (toolName: string) => ReadonlySet<string> {
	const shapes = buildArgShapes(tools);
	const empty = new Set<string>();
	return (toolName: string) => shapes.get(toolName)?.stringArgs ?? empty;
}

export function resolveToolSchema(tool: InbandTool): Record<string, unknown> {
	try {
		return toolWireSchema(tool);
	} catch {
		const params = tool.parameters;
		return params && typeof params === "object" && !Array.isArray(params) ? (params as Record<string, unknown>) : {};
	}
}

export function isStringOnlySchema(schema: unknown): boolean {
	const types = collectSchemaTypes(schema);
	types.delete("null");
	return types.size === 1 && types.has("string");
}

export function collectSchemaTypes(schema: unknown, out: Set<string> = new Set(), depth = 0): Set<string> {
	if (depth > 8 || !schema || typeof schema !== "object" || Array.isArray(schema)) return out;
	const node = schema as Record<string, unknown>;
	const type = node.type;
	if (typeof type === "string") out.add(type);
	else if (Array.isArray(type))
		each(type, t => {
			if (typeof t === "string") out.add(t);
		});
	if (type === undefined && Array.isArray(node.enum)) {
		each(node.enum, value => {
			out.add(jsonTypeOf(value));
		});
	}
	if (type === undefined && "const" in node) out.add(jsonTypeOf(node.const));
	each(["anyOf", "oneOf", "allOf"] as const, key => {
		const branch = node[key];
		if (Array.isArray(branch))
			each(branch, sub => {
				collectSchemaTypes(sub, out, depth + 1);
			});
	});
	return out;
}

export function jsonTypeOf(value: unknown): string {
	const type = typeof value;
	if (value === null) return "null";
	if (type === "number" || type === "bigint") return "number";
	if (type === "boolean") return "boolean";
	if (type === "string") return "string";
	return "object";
}

export function decodeValue(raw: string): unknown {
	const trimmed = raw.trim();
	if (trimmed.length === 0) return trimmed;
	try {
		return JSON.parse(trimmed) as unknown;
	} catch {
		return raw;
	}
}

export function coerceValue(raw: string, schema: unknown): unknown {
	return isStringOnlySchema(schema) ? raw : decodeValue(raw);
}

export function isArraySchema(schema: unknown): boolean {
	return collectSchemaTypes(schema).has("array");
}

export function isObjectSchema(schema: unknown): boolean {
	return collectSchemaTypes(schema).has("object");
}

export function getObjectProperties(schema: unknown): Record<string, unknown> {
	if (!schema || typeof schema !== "object" || Array.isArray(schema)) return {};
	const props = (schema as Record<string, unknown>).properties;
	return props && typeof props === "object" && !Array.isArray(props) ? (props as Record<string, unknown>) : {};
}

export function getArrayItemSchema(schema: unknown): unknown {
	if (!schema || typeof schema !== "object" || Array.isArray(schema)) return undefined;
	return (schema as Record<string, unknown>).items;
}

let idCounter = 0;
export function mintToolCallId(): string {
	idCounter = (idCounter + 1) % Number.MAX_SAFE_INTEGER;
	return `ptc_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export function partialSuffixOverlap(text: string, tag: string): number {
	const max = Math.min(text.length, tag.length - 1);
	{
		let cursor = max;
		const spin = (k: number, budget: number): Returned<number> | Break | undefined => {
			if (!(k > 0)) return BREAK;
			if (text.endsWith(tag.slice(0, k))) return returning(k);

			if (budget === 0) {
				cursor = k - 1;
				return;
			}
			return spin(k - 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return 0;
}

export function partialSuffixOverlapAny(text: string, tags: readonly string[]): number {
	let best = 0;
	each(tags, tag => {
		best = Math.max(best, partialSuffixOverlap(text, tag));
	});
	return best;
}

/**
 * Emits `buffer` as visible text except a trailing partial of any `tags` (held
 * for the next chunk unless `final`); returns the held tail. Shared by the
 * scanners' outside-of-markup state.
 */
export function emitTextHolding(
	buffer: string,
	tags: readonly string[],
	final: boolean,
	events: InbandScanEvent[],
): string {
	const keep = buffer.length - (final ? 0 : partialSuffixOverlapAny(buffer, tags));
	if (keep > 0) events.push({ type: "text", text: buffer.slice(0, keep) });
	return buffer.slice(keep);
}

/**
 * Outside-of-markup step shared by the scanners: emits the text before the earliest of `openers`
 * and returns that opener with the buffer advanced past it. With no opener present, emits the text
 * except a trailing partial of any `hold` tag (default `openers`) and returns no opener.
 */
export function scanToOpener(
	buffer: string,
	openers: readonly string[],
	final: boolean,
	events: InbandScanEvent[],
	hold: readonly string[] = openers,
): { rest: string; opener: string | undefined } {
	let index = -1;
	let opener: string | undefined;
	each(openers, tag => {
		const at = buffer.indexOf(tag);
		if (at !== -1 && (index === -1 || at < index)) {
			index = at;
			opener = tag;
		}
	});
	if (opener === undefined) return { rest: emitTextHolding(buffer, hold, final, events), opener };
	if (index > 0) events.push({ type: "text", text: buffer.slice(0, index) });
	return { rest: buffer.slice(index + opener.length), opener };
}

export function normalizeKimiFunctionName(rawId: string): string {
	const beforeIndex = rawId.split(":", 1)[0] ?? rawId;
	const parts = beforeIndex.split(".");
	return parts[parts.length - 1]?.trim() ?? beforeIndex.trim();
}

export function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Extract a COMPLETE tool name from a partial in-band JSON body.
 * Returns undefined until the name string is fully closed, so streaming
 * scanners never start a tool call under a truncated name.
 */
export function parseCompleteToolName(body: string): string | undefined {
	const match = /^\s*\{\s*"name"\s*:\s*("(?:\\.|[^"\\])*")/.exec(body);
	if (!match) return undefined;
	try {
		const name: unknown = JSON.parse(match[1]!);
		return typeof name === "string" && name.length > 0 ? name : undefined;
	} catch {
		return undefined;
	}
}
