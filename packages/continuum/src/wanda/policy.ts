/**
 * The rules every tool call passes. Pure: the host supplies the policy and the
 * call's effect, and acts on the verdict.
 */
import type { Effect } from "./effects";

export type Decision = "allow" | "ask" | "deny";

export interface Policy {
	/** Decision per tool name; `*` covers every tool without its own rule. */
	readonly rules?: Readonly<Record<string, Decision>>;
	/** Plan mode: only calls that read may run. */
	readonly plan?: boolean;
	/** Closed surface: when set, only these tools may run. */
	readonly tools?: readonly string[];
}

export interface Verdict {
	readonly decision: Decision;
	/** Why the call is asked about or denied. Absent for `allow`. */
	readonly reason?: string;
}

const ALLOW: Verdict = Object.freeze({ decision: "allow" });

/**
 * Decides one call. The closed surface and a deny rule come first, then plan
 * mode, which no `allow` rule overrides, then the tool's own rule or `*`.
 */
export function decide(policy: Policy, tool: string, effect: Effect): Verdict {
	const { rules, plan, tools } = policy;
	if (tools && !tools.includes(tool)) {
		return { decision: "deny", reason: `"${tool}" is not one of the allowed tools` };
	}
	const key = rules && Object.hasOwn(rules, tool) ? tool : rules && Object.hasOwn(rules, "*") ? "*" : undefined;
	const rule = key === undefined ? undefined : rules?.[key];
	// Anything that is not `allow` or `ask`, a mistyped rule included, denies.
	if (rule !== undefined && rule !== "allow" && rule !== "ask") {
		return { decision: "deny", reason: `the rule for "${key}" denies "${tool}"` };
	}
	if (plan && effect !== "read") {
		return { decision: "deny", reason: `plan mode only allows reading, and "${tool}" can ${effect}` };
	}
	if (rule === "ask") return { decision: "ask", reason: `the rule for "${key}" asks before "${tool}" runs` };
	return ALLOW;
}
