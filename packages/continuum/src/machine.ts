/**
 * The Graph Phase Continuum phase machine: the life of one unit of work, as an
 * XState statechart. Each node of the graph is an actor running this chart.
 *
 * Design shared with Superintelligence and Cosmo (`docs/continuums-not-loops.md`):
 * waiting is a `held` node with a recorded origin, and `landed` is the only
 * terminal phase.
 */
import { assign, type SnapshotFrom, setup, transition } from "xstate";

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

/** An event as the statechart receives it; only `LAND` reads `evidence`. */
export interface PhaseEvent {
	readonly type: ContinuumEvent;
	readonly evidence?: unknown;
}

/** A new unit of work. */
export const PROPOSED: NodeState = Object.freeze({ phase: "proposed" });

const holdFromActive = { target: "held", actions: "holdFromActive" } as const;
const holdFromGated = { target: "held", actions: "holdFromGated" } as const;

export const phaseMachine = setup({
	types: {
		context: {} as { origin: Phase | undefined },
		events: {} as PhaseEvent,
	},
	guards: {
		/** A value other than `undefined`, `null`, `false` or an empty string. */
		hasEvidence: ({ event }) =>
			event.evidence !== undefined && event.evidence !== null && event.evidence !== false && event.evidence !== "",
		heldFromGated: ({ context }) => context.origin === "gated",
	},
	actions: {
		holdFromActive: assign({ origin: "active" }),
		holdFromGated: assign({ origin: "gated" }),
		release: assign({ origin: undefined }),
	},
}).createMachine({
	id: "phase",
	context: { origin: undefined },
	initial: "proposed",
	states: {
		proposed: { on: { ACTIVATE: "active" } },
		active: {
			on: {
				HOLD: holdFromActive,
				BLOCK: holdFromActive,
				GATE: "gated",
				LAND: { guard: "hasEvidence", target: "landed" },
			},
		},
		gated: { on: { GATE_APPROVE: "active", GATE_REJECT: holdFromGated, HOLD: holdFromGated, BLOCK: holdFromGated } },
		held: {
			on: {
				RESUME: [
					{ guard: "heldFromGated", target: "gated", actions: "release" },
					{ target: "active", actions: "release" },
				],
				REPROPOSE: { target: "proposed", actions: "release" },
			},
		},
		landed: { type: "final" },
	},
});

export type PhaseSnapshot = SnapshotFrom<typeof phaseMachine>;

/** The plain state of a node actor's snapshot. */
export function nodeState(snapshot: PhaseSnapshot): NodeState {
	const phase = snapshot.value as Phase;
	if (phase === "proposed") return PROPOSED;
	const { origin } = snapshot.context;
	return phase === "held" && origin !== undefined ? { phase, origin } : { phase };
}

/**
 * The node after `event`, or why the event is refused. A refused event changes
 * nothing. `LAND` needs evidence. Pure: it reads the statechart and starts no actor.
 */
export function step(node: NodeState, event: ContinuumEvent, evidence?: unknown): StepResult {
	const snapshot = phaseMachine.resolveState({ value: node.phase, context: { origin: node.origin } });
	const candidate: PhaseEvent = { type: event, evidence };
	if (!snapshot.can(candidate)) {
		const needsEvidence = event === "LAND" && snapshot.can({ type: event, evidence: true });
		return {
			ok: false,
			reason: needsEvidence ? "LAND needs evidence" : `${event} is not allowed from ${node.phase}`,
		};
	}
	const [next] = transition(phaseMachine, snapshot, candidate);
	return { ok: true, node: nodeState(next) };
}
