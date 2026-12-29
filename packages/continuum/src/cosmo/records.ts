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

const PHASES: Readonly<Record<Phase, true>> = { proposed: true, active: true, gated: true, held: true, landed: true };
const EVENTS: Readonly<Record<ContinuumEvent, true>> = {
	ACTIVATE: true,
	GATE: true,
	GATE_APPROVE: true,
	GATE_REJECT: true,
	HOLD: true,
	BLOCK: true,
	RESUME: true,
	REPROPOSE: true,
	LAND: true,
};
const EFFECTS: Readonly<Record<Effect, true>> = { read: true, write: true, execute: true, external: true };
const DECISIONS: Readonly<Record<Decision, true>> = { allow: true, ask: true, deny: true };

function isObject(value: unknown): value is object {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<K extends string>(members: Readonly<Record<K, true>>, value: unknown): value is K {
	return typeof value === "string" && Object.hasOwn(members, value);
}

function isOptionalString(value: unknown): boolean {
	return value === undefined || typeof value === "string";
}

function isReceipt(value: unknown): value is Receipt {
	if (!isObject(value)) return false;
	const { decision, effect, argumentsSha256, resultSha256, approval } = value as Partial<Receipt>;
	return (
		isOneOf(DECISIONS, decision) &&
		isOneOf(EFFECTS, effect) &&
		typeof argumentsSha256 === "string" &&
		typeof resultSha256 === "string" &&
		(approval === undefined ||
			(isObject(approval) && typeof approval.approved === "boolean" && typeof approval.by === "string"))
	);
}

function isTransitionData(value: unknown): value is TransitionData {
	if (!isObject(value)) return false;
	const { tool, parent, effect, decision, reason, receipt } = value as Partial<TransitionData>;
	return (
		isOptionalString(tool) &&
		isOptionalString(parent) &&
		isOptionalString(reason) &&
		(effect === undefined || isOneOf(EFFECTS, effect)) &&
		(decision === undefined || isOneOf(DECISIONS, decision)) &&
		(receipt === undefined || isReceipt(receipt))
	);
}

/** Whether a value read back from storage is a transition record. */
export function isTransitionRecord(value: unknown): value is TransitionRecord {
	if (!isObject(value)) return false;
	const { id, graph, node, event, from, to, at, data } = value as Partial<TransitionRecord>;
	return (
		typeof id === "string" &&
		typeof graph === "string" &&
		typeof node === "string" &&
		isOneOf(EVENTS, event) &&
		isOneOf(PHASES, from) &&
		isOneOf(PHASES, to) &&
		Number.isFinite(at) &&
		(data === undefined || isTransitionData(data))
	);
}
