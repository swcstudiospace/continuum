/**
 * Chromium's canonical preference serialization (`base::WriteJson` + the empty-value pruning in
 * `services/preferences/tracked/pref_hash_calculator.cc`). Authenticators are HMACs over exactly these bytes, so a
 * difference of one escape character makes Chrome treat a written preference as tampered.
 */
import { isRecord } from "@swcstudio/continuum-utils";
import { type Returned, each, first, forInKeys, returning } from "@swcstudio/continuum-kernel/unfold";

/** JSON value accepted by {@link chromiumJson}. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** Removes empty dictionaries and lists bottom-up, as Chrome does before hashing. */
function prune(value: JsonValue): JsonValue {
	if (Array.isArray(value)) {
		const items: JsonValue[] = [];
		each(value, item => {
			const pruned = prune(item);
			if (Array.isArray(pruned) && pruned.length === 0) return;
			if (isRecord(pruned) && isEmptyRecord(pruned)) return;
			items.push(pruned);
		});
		return items;
	}
	if (isRecord(value)) {
		const entries: Record<string, JsonValue> = {};
		each(forInKeys(value), key => {
			const pruned = prune(value[key] as JsonValue);
			if (Array.isArray(pruned) && pruned.length === 0) return;
			if (isRecord(pruned) && isEmptyRecord(pruned)) return;
			entries[key] = pruned;
		});
		return entries;
	}
	return value;
}

function isEmptyRecord(value: Record<string, unknown>): boolean {
	{
		const walked = first(forInKeys(value), (_): Returned<boolean> | undefined => {
			return returning(false);
		});
		if (walked) return walked.value;
	}
	return true;
}

/**
 * Escapes a string like `base::EscapeJSONString`: control characters, quote, backslash, `<` (HTML safety), and the
 * Unicode line separators. `>` and `&` stay literal — Chromium only escapes `<`.
 */
function escapeString(value: string): string {
	const parts: string[] = ['"'];
	each(value, char => {
		const code = char.codePointAt(0)!;
		switch (char) {
			case '"':
				parts.push('\\"');
				return;
			case "\\":
				parts.push("\\\\");
				return;
			case "\b":
				parts.push("\\b");
				return;
			case "\f":
				parts.push("\\f");
				return;
			case "\n":
				parts.push("\\n");
				return;
			case "\r":
				parts.push("\\r");
				return;
			case "\t":
				parts.push("\\t");
				return;
			case "<":
				parts.push("\\u003C");
				return;
		}
		if (code === 0x2028) parts.push("\\u2028");
		else if (code === 0x2029) parts.push("\\u2029");
		else if (code < 0x20) parts.push(`\\u${code.toString(16).toUpperCase().padStart(4, "0")}`);
		else parts.push(char);
	});
	parts.push('"');
	return parts.join("");
}

function write(value: JsonValue): string {
	if (value === null) return "null";
	if (typeof value === "boolean") return value ? "true" : "false";
	if (typeof value === "number") return String(value);
	if (typeof value === "string") return escapeString(value);
	if (Array.isArray(value)) {
		const items: string[] = [];
		each(value, item => {
			items.push(write(item));
		});
		return `[${items.join(",")}]`;
	}
	const fields: string[] = [];
	each(forInKeys(value), key => {
		fields.push(`${escapeString(key)}:${write(value[key] as JsonValue)}`);
	});
	return `{${fields.join(",")}}`;
}

/**
 * Serializes `value` to the bytes Chromium hashes for a tracked preference. The value is pruned and written compactly
 * (no whitespace) with Chromium's escapes.
 */
export function chromiumJson(value: JsonValue): string {
	return write(prune(value));
}
