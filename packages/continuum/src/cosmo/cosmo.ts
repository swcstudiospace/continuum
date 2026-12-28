/**
 * Cosmo, the Graph Phase Continuum: work is a node in a graph, and it advances
 * only by recorded phase transitions.
 */
import { type ContinuumEvent, type NodeState, type Phase, PROPOSED, step } from "../machine";
import { unfold } from "../unfold";
import type { TransitionData, TransitionRecord } from "./records";

export type RecordSink = (record: TransitionRecord) => void;

export class CosmoNode {
	readonly id: string;
	readonly #graph: string;
	readonly #sink: RecordSink;
	#state: NodeState = PROPOSED;
	#ordinal = 0;

	constructor(graph: string, id: string, sink: RecordSink) {
		this.#graph = graph;
		this.id = id;
		this.#sink = sink;
	}

	get phase(): Phase {
		return this.#state.phase;
	}

	/** Takes one transition and records it. Throws when the machine refuses the event. */
	advance(event: ContinuumEvent, data?: TransitionData, evidence?: unknown): void {
		const from = this.#state.phase;
		const result = step(this.#state, event, evidence);
		if (!result.ok) throw new Error(`${this.id}: ${result.reason}`);
		// Recorded first: if the sink throws, the node keeps its phase and the transition counts as not taken.
		this.#sink({
			id: `${this.#graph}/${this.id}/${event}/${this.#ordinal}`,
			graph: this.#graph,
			node: this.id,
			event,
			from,
			to: result.node.phase,
			at: Date.now(),
			...(data && { data }),
		});
		this.#state = result.node;
		this.#ordinal++;
	}
}

export class Cosmo {
	readonly graph: string;
	readonly #sink: RecordSink;
	readonly #nodes: Set<string>;

	/** `recorded` is the graph's history, so a resumed graph never reuses a node id. */
	constructor(graph: string, sink: RecordSink, recorded: readonly TransitionRecord[] = []) {
		this.graph = graph;
		this.#sink = sink;
		this.#nodes = new Set(recorded.filter(record => record.graph === graph).map(record => record.node));
	}

	/** A new proposed node. A name already in the graph gets a numbered successor. */
	open(name: string): CosmoNode {
		let next = 2;
		let id = name;
		if (this.#nodes.has(id)) {
			id = unfold(() => {
				const candidate = `${name}~${next++}`;
				return this.#nodes.has(candidate) ? undefined : candidate;
			});
		}
		this.#nodes.add(id);
		return new CosmoNode(this.graph, id, this.#sink);
	}
}
