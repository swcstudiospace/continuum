/** One phase transition of one node, as a serializable record. */
import type { ContinuumEvent, Phase } from "../machine";
import type { Decision, Effect, Receipt } from "../wanda";

export interface TransitionData {
	readonly tool?: string;
	/** Node id of the call that dispatched this one. */
	readonly parent?: string;
	readonly effect?: Effect;
	readonly decision?: Decision;
	/** Why the node was gated or held. */
	readonly reason?: string;
	readonly receipt?: Receipt;
}

export interface TransitionRecord {
	/** `${graph}/${node}/${event}/${ordinal}`: the same history yields the same ids. */
	readonly id: string;
	readonly graph: string;
	readonly node: string;
	readonly event: ContinuumEvent;
	readonly from: Phase;
	readonly to: Phase;
	/** Epoch milliseconds. */
	readonly at: number;
	readonly data?: TransitionData;
}

/** Whether a value read back from storage is a transition record. */
export function isTransitionRecord(value: unknown): value is TransitionRecord {
	if (typeof value !== "object" || value === null) return false;
	const record = value as Partial<TransitionRecord>;
	return (
		typeof record.id === "string" &&
		typeof record.graph === "string" &&
		typeof record.node === "string" &&
		typeof record.event === "string" &&
		typeof record.to === "string"
	);
}
