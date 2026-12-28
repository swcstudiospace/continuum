/**
 * The Graph Phase Continuum phase machine: the life of one unit of work.
 *
 * Design shared with Superintelligence and Cosmo (`docs/continuums-not-loops.md`):
 * waiting is a `held` node with a recorded origin, and `landed` is the only
 * terminal phase.
 */

export type Phase = "proposed" | "active" | "gated" | "held" | "landed";

export type ContinuumEvent =
	| "ACTIVATE"
	| "GATE"
	| "GATE_APPROVE"
	| "GATE_REJECT"
	| "HOLD"
	| "BLOCK"
	| "RESUME"
	| "REPROPOSE"
	| "LAND";

export interface NodeState {
	readonly phase: Phase;
	/** Where a held node resumes. */
	readonly origin?: Phase;
}

export type StepResult =
	| { readonly ok: true; readonly node: NodeState }
	| { readonly ok: false; readonly reason: string };

/** A new unit of work. */
export const PROPOSED: NodeState = Object.freeze({ phase: "proposed" });

const HOLD_ACTIVE: NodeState = Object.freeze({ phase: "held", origin: "active" });
const HOLD_GATED: NodeState = Object.freeze({ phase: "held", origin: "gated" });
const ACTIVE: NodeState = Object.freeze({ phase: "active" });

const EDGES: Readonly<Record<Phase, Partial<Record<ContinuumEvent, NodeState>>>> = {
	proposed: { ACTIVATE: ACTIVE },
	active: {
		HOLD: HOLD_ACTIVE,
		BLOCK: HOLD_ACTIVE,
		GATE: Object.freeze({ phase: "gated" }),
		LAND: Object.freeze({ phase: "landed" }),
	},
	gated: { GATE_APPROVE: ACTIVE, GATE_REJECT: HOLD_GATED, HOLD: HOLD_GATED, BLOCK: HOLD_GATED },
	held: { REPROPOSE: PROPOSED },
	landed: {},
};

/**
 * The node after `event`, or why the event is refused. A refused event changes
 * nothing. `LAND` needs evidence: a value other than `undefined`, `null`,
 * `false` or an empty string.
 */
export function step(node: NodeState, event: ContinuumEvent, evidence?: unknown): StepResult {
	const next =
		node.phase === "held" && event === "RESUME" ? { phase: node.origin ?? "active" } : EDGES[node.phase][event];
	if (next === undefined) return { ok: false, reason: `${event} is not allowed from ${node.phase}` };
	if (event === "LAND" && (evidence === undefined || evidence === null || evidence === false || evidence === "")) {
		return { ok: false, reason: "LAND needs evidence" };
	}
	return { ok: true, node: next };
}
