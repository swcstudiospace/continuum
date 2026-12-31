/** How a phase is drawn, shared by the panel, the tool cards, the input box and the status line. */
import type { Phase } from "@swcstudio/continuum-kernel/machine";

export type PhaseColor = "dim" | "accent" | "warning" | "error" | "success";

/** Glyph (a theme symbol key) and theme color of each phase. */
export const PHASE_LOOK: Readonly<Record<Phase, { readonly symbol: string; readonly color: PhaseColor }>> = {
	proposed: { symbol: "status.shadowed", color: "dim" },
	active: { symbol: "status.running", color: "accent" },
	gated: { symbol: "status.warning", color: "warning" },
	held: { symbol: "status.aborted", color: "error" },
	landed: { symbol: "status.success", color: "success" },
};

/** A session with nothing open: no call waits, runs or was just held. */
export const READY_LOOK: { readonly symbol: string; readonly color: PhaseColor } = {
	symbol: "status.enabled",
	color: "dim",
};

/** Where the session stands: the phase that needs attention first, and how many calls are in it. */
export interface SessionPhase {
	/** Undefined while nothing is open (ready). */
	readonly phase: Phase | undefined;
	readonly count: number;
}

/** How many recorded calls sit in each phase of the Graph Phase Continuum. */
export interface SessionGraph {
	readonly counts: Readonly<Record<Phase, number>>;
	readonly total: number;
}

/** The glyph, color and words a session's phase is shown with. */
export function sessionPhaseLook(session: SessionPhase): {
	readonly symbol: string;
	readonly color: PhaseColor;
	readonly text: string;
} {
	const { phase, count } = session;
	if (phase === undefined) return { ...READY_LOOK, text: "ready" };
	return { ...PHASE_LOOK[phase], text: count > 1 ? `${count} ${phase}` : phase };
}
