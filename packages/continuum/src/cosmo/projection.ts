/** The graph as a pure function of its records. */
import type { Phase } from "../machine";
import type { TransitionData, TransitionRecord } from "./records";

export interface GraphNode extends TransitionData {
	readonly id: string;
	readonly graph: string;
	readonly phase: Phase;
}

/**
 * The current phase of every node, in the order nodes first appear. Records are
 * applied in order; a repeated record id is applied once.
 */
export function projectGraph(records: readonly TransitionRecord[]): GraphNode[] {
	const applied = new Set<string>();
	const nodes = new Map<string, GraphNode>();
	records.forEach(record => {
		if (applied.has(record.id)) return;
		applied.add(record.id);
		const key = `${record.graph}/${record.node}`;
		nodes.set(key, {
			...nodes.get(key),
			...record.data,
			id: record.node,
			graph: record.graph,
			phase: record.to,
		});
	});
	return [...nodes.values()];
}
