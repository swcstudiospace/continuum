/**
 * Cosmo, the Graph Phase Continuum: work is a node in a graph, and it advances
 * only by recorded phase transitions.
 */
import { createActor } from "xstate";
import { type ContinuumEvent, type NodeState, nodeState, type Phase, PROPOSED, phaseMachine, step } from "../machine";
import { unfold } from "../unfold";
import { createGraphActor, type GraphActor, type NodeActor, openNodeActor } from "./graph";
import type { TransitionData, TransitionRecord } from "./records";

export type RecordSink = (record: TransitionRecord) => void;

export class CosmoNode {
	readonly id: string;
	readonly #graph: string;
	readonly #sink: RecordSink;
	readonly #actor: NodeActor;
	#ordinal: number;

	/** Without an `actor` the node is unsupervised and starts proposed. */
	constructor(graph: string, id: string, sink: RecordSink, actor = createActor(phaseMachine).start(), ordinal = 0) {
		this.#graph = graph;
		this.id = id;
		this.#sink = sink;
		this.#actor = actor;
		this.#ordinal = ordinal;
	}

	get phase(): Phase {
		return this.#actor.getSnapshot().value as Phase;
	}

	/** Takes one transition and records it. Throws when the machine refuses the event. */
	advance(event: ContinuumEvent, data?: TransitionData, evidence?: unknown): void {
		const from = this.phase;
		const result = step(nodeState(this.#actor.getSnapshot()), event, evidence);
		if (!result.ok) throw new Error(`${this.id}: ${result.reason}`);
		// Recorded first: if the sink throws, the actor is not sent the event and the transition counts as not taken.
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
		this.#actor.send({ type: event, evidence });
		this.#ordinal++;
	}
}

/** What the graph knows about a node that has no live actor. */
interface Known {
	readonly state: NodeState;
	/** The ordinal of its next transition. */
	readonly next: number;
}

/** The events that take a proposed node to each phase that is not `held`. */
const ROUTES: Readonly<Record<Exclude<Phase, "held">, readonly ContinuumEvent[]>> = {
	proposed: [],
	active: ["ACTIVATE"],
	gated: ["ACTIVATE", "GATE"],
	landed: ["ACTIVATE", "LAND"],
};

function route({ phase, origin }: NodeState): readonly ContinuumEvent[] {
	if (phase !== "held") return ROUTES[phase];
	return [...ROUTES[origin === "gated" ? "gated" : "active"], "HOLD"];
}

/** The state a record left its node in. */
function stateAfter({ from, to }: TransitionRecord): NodeState {
	return to === "held" ? { phase: to, origin: from } : { phase: to };
}

export class Cosmo {
	readonly graph: string;
	readonly #sink: RecordSink;
	readonly #actor: GraphActor = createGraphActor();
	readonly #known = new Map<string, Known>();
	readonly #live = new Map<string, CosmoNode>();

	/**
	 * `recorded` is the graph's history, so a resumed graph never reuses a node id
	 * and can rebuild any of its nodes. A repeated record id is applied once.
	 */
	constructor(graph: string, sink: RecordSink, recorded: readonly TransitionRecord[] = []) {
		this.graph = graph;
		this.#sink = sink;
		const applied = new Set<string>();
		recorded.forEach(record => {
			if (record.graph !== graph || applied.has(record.id)) return;
			applied.add(record.id);
			const ordinal = Number(record.id.slice(record.id.lastIndexOf("/") + 1)) || 0;
			const next = Math.max(this.#known.get(record.node)?.next ?? 0, ordinal + 1);
			this.#known.set(record.node, { state: stateAfter(record), next });
		});
	}

	/** A new proposed node. A name already in the graph gets a numbered successor. */
	open(name: string): CosmoNode {
		let next = 2;
		let id = name;
		if (this.#known.has(id)) {
			id = unfold(() => {
				const candidate = `${name}~${next++}`;
				return this.#known.has(candidate) ? undefined : candidate;
			});
		}
		const known = { state: PROPOSED, next: 0 };
		this.#known.set(id, known);
		return this.#spawn(id, known);
	}

	/** The node called `id`, rebuilt from its history when it has no live actor. */
	node(id: string): CosmoNode | undefined {
		const live = this.#live.get(id);
		if (live) return live;
		const known = this.#known.get(id);
		return known && this.#spawn(id, known);
	}

	#spawn(id: string, known: Known): CosmoNode {
		const actor = openNodeActor(this.#actor, id);
		// The history was accepted when it was recorded, so any evidence replays it.
		route(known.state).forEach(type => actor.send({ type, evidence: true }));
		const sink: RecordSink = record => {
			this.#sink(record);
			this.#known.set(id, { state: stateAfter(record), next: (this.#known.get(id)?.next ?? 0) + 1 });
			if (record.to === "landed") this.#live.delete(id);
		};
		const node = new CosmoNode(this.graph, id, sink, actor, known.next);
		if (known.state.phase !== "landed") this.#live.set(id, node);
		return node;
	}
}
