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
	/** The accepted events, in order: replaying them rebuilds the node. */
	readonly events: readonly ContinuumEvent[];
	/** The ordinal of its next transition. */
	readonly next: number;
	/** The history is not one the machine allows, so the node is never rebuilt. */
	readonly broken?: boolean;
}

const OPENED: Known = Object.freeze({ state: PROPOSED, events: [], next: 0 });

/** `known` after `record`, checked against the chart: a record it does not allow breaks the node. */
function replayed(known: Known, record: TransitionRecord): Known {
	const ordinal = Number(record.id.slice(record.id.lastIndexOf("/") + 1));
	const next = Number.isSafeInteger(ordinal) ? Math.max(known.next, ordinal + 1) : known.next;
	const result = step(known.state, record.event, true);
	if (known.broken || record.from !== known.state.phase || !result.ok || result.node.phase !== record.to) {
		return { ...known, next, broken: true };
	}
	return { state: result.node, events: [...known.events, record.event], next };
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
			this.#known.set(record.node, replayed(this.#known.get(record.node) ?? OPENED, record));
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
		this.#known.set(id, OPENED);
		return this.#spawn(id, OPENED);
	}

	/**
	 * The node called `id`, rebuilt by replaying its history when it has no live
	 * actor. Undefined for an unknown node, and for one whose history the machine
	 * does not allow.
	 */
	node(id: string): CosmoNode | undefined {
		const live = this.#live.get(id);
		if (live) return live;
		const known = this.#known.get(id);
		return known && !known.broken ? this.#spawn(id, known) : undefined;
	}

	#spawn(id: string, known: Known): CosmoNode {
		const actor = openNodeActor(this.#actor, id);
		// The history was accepted when it was recorded, so any evidence replays it.
		known.events.forEach(type => actor.send({ type, evidence: true }));
		const sink: RecordSink = record => {
			this.#sink(record);
			this.#known.set(id, replayed(this.#known.get(id) ?? OPENED, record));
			if (record.to === "landed") this.#live.delete(id);
		};
		const node = new CosmoNode(this.graph, id, sink, actor, known.next);
		if (known.state.phase !== "landed") this.#live.set(id, node);
		return node;
	}
}
