import { randomBytes } from "node:crypto";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

export const SECRET_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Normalize a user-provided name into a canonical secret ID. */
export function normalizeSecretId(raw: string): string | undefined {
	const normalized = raw
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/-{2,}/g, "-")
		.replace(/^[-._]+|[-._]+$/g, "");
	// A slice can expose punctuation at the right edge. Keep normalization
	// idempotent when callers normalize a label before saving or looking it up.
	const id = normalized.length <= 64 ? normalized : normalized.slice(0, 64).replace(/[-._]+$/, "");
	return SECRET_ID_RE.test(id) ? id : undefined;
}

/** Allocate an opaque ID so session-only values need not have user-visible names. */
export function generateEphemeralSecretId(existing?: ReadonlySet<string>): string {
	let id!: string;
	{
		const spin = (budget: number): Break | undefined => {
			const suffix = randomBytes(5).readUIntBE(0, 5).toString(36).slice(-6).padStart(6, "0");
			id = `e-${suffix}`;

			if (!existing?.has(id)) return BREAK;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return id;
}
