/** Receipts bind a decision to the exact arguments it was made on and the result that came of them. */
import type { Effect } from "./effects";
import type { Decision } from "./policy";

export interface Receipt {
	readonly decision: Decision;
	readonly effect: Effect;
	readonly argumentsSha256: string;
	readonly resultSha256: string;
	/** Present when a person (or an approval handler) answered for this call. */
	readonly approval?: { readonly approved: boolean; readonly by: string };
}

function sortKeys(_key: string, value: unknown): unknown {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
	return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** JSON with object keys sorted, so equal values have equal text. */
export function canonicalJson(value: unknown): string {
	return JSON.stringify(value, sortKeys) ?? "null";
}

/** Lowercase hex SHA-256 of the canonical JSON of `value`. */
export function digest(value: unknown): string {
	return new Bun.CryptoHasher("sha256").update(canonicalJson(value)).digest("hex");
}
