/**
 * The session's Cosmo graph as the interface reads it: the current phase of
 * every tool call, updated as transitions are recorded.
 */
import { type Accessor, computed, type Signal, signal } from "@swcstudio/continuum-tui";
import { type GraphNode, projectGraph } from "@swcstudio/continuum-kernel/cosmo/projection";
import type { TransitionRecord } from "@swcstudio/continuum-kernel/cosmo/records";
import type { Phase } from "@swcstudio/continuum-kernel/machine";
import { sanitizeText } from "@swcstudio/continuum-utils";
import type { SessionGraph, SessionPhase } from "./phase-look";

/** Calls the panel lists; older finished ones are only counted. */
export const PANEL_ROWS = 6;

export type PhaseCounts = Readonly<Record<Phase, number>>;

export interface PhaseRow {
	readonly node: GraphNode;
	/** Steps below the call that dispatched it, among the listed rows. */
	readonly depth: number;
	/** Its approval prompt is the one on screen. */
	readonly asking: boolean;
}

export interface PhaseWindow {
	readonly counts: PhaseCounts;
	readonly rows: readonly PhaseRow[];
	/** Calls still open that did not fit. */
	readonly more: number;
}

/** Recorded text comes from providers, tools and session files: no control sequence or bidi override reaches the terminal. */
export function oneLine(text: string): string {
	return sanitizeText(text)
		.replace(/\p{Bidi_Control}/gu, "")
		.replace(/\s+/g, " ");
}

/** `call:<id>`, or `call:<id>~<n>` when an id was used again. */
function callId(nodeId: string): string {
	return nodeId.replace(/^call:/, "").replace(/~\d+$/, "");
}

/**
 * What the panel lists: every open call that fits, filled up with the latest
 * finished ones, in the order they were made. A gated call is never dropped for
 * a finished one, and the one being asked about is last, against its prompt.
 */
export function phaseWindow(nodes: readonly GraphNode[], asking: string | undefined, limit = PANEL_ROWS): PhaseWindow {
	const counts: Record<Phase, number> = { proposed: 0, active: 0, gated: 0, held: 0, landed: 0 };
	nodes.forEach(node => {
		counts[node.phase]++;
	});
	const asked = asking === undefined ? undefined : nodes.findLast(node => callId(node.id) === asking);
	// Rank: the asked call, then calls waiting or running, then held, then finished.
	const rank = (node: GraphNode): number =>
		node === asked ? 0 : node.phase === "landed" ? 3 : node.phase === "held" ? 2 : 1;
	const kept = new Set(
		nodes
			.map((node, order) => ({ node, order }))
			.sort((a, b) => rank(a.node) - rank(b.node) || b.order - a.order)
			.slice(0, limit)
			.map(entry => entry.node),
	);
	const listed = nodes.filter(node => kept.has(node) && node !== asked);
	if (asked && kept.has(asked)) listed.push(asked);
	const depths = new Map<string, number>();
	const rows = listed.map((node): PhaseRow => {
		const above = node.parent === undefined ? undefined : depths.get(node.parent);
		const depth = above === undefined ? 0 : above + 1;
		depths.set(node.id, depth);
		return { node, depth, asking: node === asked };
	});
	const more = nodes.filter(node => node.phase !== "landed" && !kept.has(node)).length;
	return { counts, rows, more };
}

/**
 * Where the session stands, the call that needs the user first: waiting on a
 * prompt, running, proposed, or held (the call that finished last, whenever it
 * was made). Anything else is ready.
 */
export function sessionPhase(
	nodes: readonly GraphNode[],
	asking: string | undefined,
	settled: Phase | undefined,
): SessionPhase {
	const count = (phase: Phase): number => nodes.filter(node => node.phase === phase).length;
	const gated = count("gated");
	if (asking !== undefined || gated > 0) return { phase: "gated", count: Math.max(1, gated) };
	const active = count("active");
	if (active > 0) return { phase: "active", count: active };
	const proposed = count("proposed");
	if (proposed > 0) return { phase: "proposed", count: proposed };
	return settled === "held" ? { phase: "held", count: 1 } : { phase: undefined, count: 0 };
}

export class ContinuumBoard {
	/** The graph, keyed as {@link projectGraph} keys it, in the order calls first appeared. */
	readonly #nodes = new Map<string, GraphNode>();
	readonly #applied = new Set<string>();
	/** How the call that finished last ended; parallel calls finish out of the order they were made. */
	#settled: Phase | undefined;
	/** One signal per call id, so a transition repaints only its own card. */
	readonly #phases = new Map<string, Signal<Phase | undefined>>();
	readonly #version = signal(0);
	/** The `continuum.interface` setting. */
	readonly enabled = signal(false);
	/** The terminal is short: the panel is its header only. */
	readonly compact = signal(false);
	/** Tool call id whose approval prompt is on screen. */
	readonly asking = signal<string | undefined>(undefined);

	/** What the panel shows; undefined while off or before the first call. */
	readonly window: Accessor<PhaseWindow | undefined> = computed(() => {
		this.#version();
		if (!this.enabled() || this.#nodes.size === 0) return undefined;
		return phaseWindow([...this.#nodes.values()], this.asking());
	});

	/** Where the session stands (reactive); undefined while off. */
	readonly session: Accessor<SessionPhase | undefined> = computed(
		() => {
			this.#version();
			if (!this.enabled()) return undefined;
			return sessionPhase([...this.#nodes.values()], this.asking(), this.#settled);
		},
		{ equals: (a, b) => a?.phase === b?.phase && a?.count === b?.count },
	);

	/** Counts of the current nodes by phase (reactive); undefined while off. */
	readonly graph: Accessor<SessionGraph | undefined> = computed(() => {
		this.#version();
		if (!this.enabled()) return undefined;
		const counts: Record<Phase, number> = { proposed: 0, active: 0, gated: 0, held: 0, landed: 0 };
		this.#nodes.forEach(node => {
			counts[node.phase] += 1;
		});
		return { counts, total: this.#nodes.size };
	});

	/** The phase of the latest node of call `id` (reactive); undefined while off or unrecorded. */
	phaseOf(id: string): Phase | undefined {
		return this.enabled() ? this.#phase(id)() : undefined;
	}

	/** Replaces the graph with a recorded history. */
	load(records: readonly TransitionRecord[]): void {
		const previous = [...this.#nodes.values()];
		this.#nodes.clear();
		this.#applied.clear();
		this.#settled = undefined;
		records.forEach(record => {
			this.#applied.add(record.id);
			this.#settle(record.to);
		});
		projectGraph(records).forEach(node => this.#nodes.set(`${node.graph}/${node.id}`, node));
		previous.forEach(node => this.#phase(callId(node.id)).set(undefined));
		this.#nodes.forEach(node => this.#phase(callId(node.id)).set(node.phase));
		this.#version.set(this.#version.peek() + 1);
	}

	/** Takes one transition as it is recorded. */
	apply(record: TransitionRecord): void {
		if (this.#applied.has(record.id)) return;
		this.#applied.add(record.id);
		this.#settle(record.to);
		const key = `${record.graph}/${record.node}`;
		this.#nodes.set(key, {
			...this.#nodes.get(key),
			...record.data,
			id: record.node,
			graph: record.graph,
			phase: record.to,
		});
		this.#phase(callId(record.node)).set(record.to);
		this.#version.set(this.#version.peek() + 1);
	}

	#settle(phase: Phase): void {
		if (phase === "held" || phase === "landed") this.#settled = phase;
	}

	#phase(id: string): Signal<Phase | undefined> {
		let phase = this.#phases.get(id);
		if (!phase) {
			phase = signal<Phase | undefined>(undefined);
			this.#phases.set(id, phase);
		}
		return phase;
	}
}

/** The board the transcript's tool cards read their phase from; set while the interface is on. */
export const toolPhases = signal<ContinuumBoard | undefined>(undefined);
