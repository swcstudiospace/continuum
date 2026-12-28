/**
 * What a tool call can do, as Wanda sees it: `read` observes, `write` changes
 * files, `execute` runs opaque code, `external` reaches a system outside the host.
 */
export type Effect = "read" | "write" | "execute" | "external";

/** What a host knows about the tool behind one call. */
export interface EffectSubject {
	/** The host's capability level for these arguments. */
	readonly tier?: "read" | "write" | "exec";
	/** Set for a tool served by an external server (MCP). */
	readonly external?: { readonly readOnly?: boolean };
}

/**
 * The effect of a call. An external tool is `external` unless its server declares
 * it read-only; a tool that states no capability is assumed to run code.
 */
export function effectOf({ tier, external }: EffectSubject): Effect {
	if (external) return external.readOnly === true ? "read" : "external";
	return tier === "read" || tier === "write" ? tier : "execute";
}
