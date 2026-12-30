/**
 * The continuum engine: the Graph Phase Continuum as the Harness's native
 * execution model, over the W2 data plane.
 *
 * A unit of work is a node of a graph. The engine drives nodes through the
 * phase machine (`machine.ts`): every accepted transition is committed to
 * the ledger (`ledger.ts`) as an append-only row, and only then published
 * to the flow (publish-after-commit). The ledger is the truth — a node's
 * state is its folded transition rows, rebuilt by {@link ContinuumEngine.state}
 * on every read, so no in-memory copy can diverge from the record.
 *
 * `LAND` is evidence-gated twice. The machine's guard requires evidence to
 * be present; the engine additionally requires the evidence reference to
 * *resolve* in the ledger: it must name a receipt seeded by the work it
 * evidences ({@link ContinuumEngine.recordEvidence}). A `LAND` whose
 * reference is absent, empty or unresolvable is refused, and a refused
 * event appends nothing — refusals are never recorded as transitions.
 */
import { DataPlaneError, HARNESS_SUBJECT_PREFIX } from "./data-plane";
import type { LedgerRow } from "./ledger";
import { PROPOSED, step, type ContinuumEvent, type NodeState } from "./machine";

/** The slice of the W2 ledger the engine drives. `Ledger` satisfies it. */
export interface EngineLedger {
	registerGraph(
		graphId: string,
		title: string,
		owner: string,
		kernelVersion: string,
		machineVersion: string,
		at: string,
	): Promise<void>;
	appendTransition(
		nodeId: string,
		graphId: string,
		seq: number,
		record: {
			readonly from: string | null;
			readonly to: string | null;
			readonly event: string | null;
			readonly origin: string | null;
			readonly at: string;
			readonly note?: string;
		},
		evidenceRef: string | null,
	): Promise<void>;
	readTransitions(nodeId: string): Promise<LedgerRow[]>;
	transitionCount(nodeId: string): Promise<number>;
	seedReceipt(
		receiptId: string,
		tool: string,
		outcome: string,
		detail: string,
		correlation: string,
		at: string,
	): Promise<void>;
	lookupReceipt(receiptId: string): Promise<boolean>;
}

/** The slice of the W2 flow the engine publishes to. `Flow` satisfies it. */
export interface EngineFlow {
	publish(subject: string, payload: unknown, msgId?: string): Promise<number>;
}

/** Kernel and machine identities recorded on graphs the engine opens. */
export const ENGINE_KERNEL_VERSION = "continuum-kernel";
export const ENGINE_MACHINE_VERSION = "phase";

/** The ledger event that opens a node. Not a machine event: a node begins at `proposed`. */
export const PROPOSE_EVENT = "PROPOSE";

/** A node as the engine reports it: its folded state and ledger position. */
export interface EngineNode {
	readonly nodeId: string;
	readonly graphId: string;
	readonly state: NodeState;
	/** Seq of the node's last committed transition (its creation is seq 1). */
	readonly seq: number;
}

/** The outcome of an engine operation that can be refused. A refusal changes nothing. */
export type EngineResult =
	| { readonly ok: true; readonly node: EngineNode }
	| { readonly ok: false; readonly reason: string };

/** Caller-supplied dispatch options. `at` is an ISO-8601 timestamp, the ledger's convention. */
export interface DispatchOptions {
	readonly at: string;
	readonly note?: string;
	/** The ledger receipt a `LAND` cites. Ignored by every other event. */
	readonly evidenceRef?: string;
}

/** One committed transition, as published to the flow after its ledger commit. */
export interface TransitionNotice {
	readonly nodeId: string;
	readonly graphId: string;
	readonly seq: number;
	readonly from: string | null;
	readonly to: string | null;
	readonly event: string;
	readonly origin: string | null;
	readonly evidenceRef: string | null;
	readonly at: string;
}

/** The subject a graph's transition notices are published to. */
export function transitionSubject(graphId: string): string {
	return `${HARNESS_SUBJECT_PREFIX}.transitions.${graphId.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}

interface Fold {
	readonly state: NodeState;
	readonly seq: number;
	readonly graphId: string;
}

/** Fold one recorded row into the running state, checking it against the machine. */
function foldRow(fold: Fold | undefined, row: LedgerRow): Fold {
	const [, graphId, seqRaw, , toState, event, , evidenceRef] = row as [
		unknown,
		unknown,
		unknown,
		unknown,
		unknown,
		unknown,
		unknown,
		unknown,
		...unknown[],
	];
	const seq = typeof seqRaw === "number" ? seqRaw : Number(seqRaw);
	if (fold === undefined) {
		if (event !== PROPOSE_EVENT || toState !== "proposed") {
			throw new DataPlaneError("ledger_replay_mismatch", `first row of a node must be its ${PROPOSE_EVENT}`);
		}
		return { state: PROPOSED, seq, graphId: String(graphId) };
	}
	const result = step(fold.state, event as ContinuumEvent, evidenceRef ?? undefined);
	if (!result.ok) {
		throw new DataPlaneError("ledger_replay_mismatch", `recorded ${String(event)} at seq ${seq}: ${result.reason}`);
	}
	if (result.node.phase !== toState) {
		throw new DataPlaneError(
			"ledger_replay_mismatch",
			`recorded ${String(event)} at seq ${seq} lands on ${String(toState)}, the machine says ${result.node.phase}`,
		);
	}
	return { state: result.node, seq, graphId: fold.graphId };
}

export class ContinuumEngine {
	readonly ledger: EngineLedger;
	readonly flow: EngineFlow | undefined;
	readonly #locks = new Map<string, Promise<void>>();

	constructor(ledger: EngineLedger, flow?: EngineFlow) {
		this.ledger = ledger;
		this.flow = flow;
	}

	/** Run `task` after every earlier operation on `nodeId`, so concurrent calls see one another's commits. */
	#serialize<T>(nodeId: string, task: () => Promise<T>): Promise<T> {
		const previous = this.#locks.get(nodeId) ?? Promise.resolve();
		const run = previous.then(task);
		const tail = run.then(
			() => undefined,
			() => undefined,
		);
		this.#locks.set(nodeId, tail);
		tail.then(() => {
			if (this.#locks.get(nodeId) === tail) this.#locks.delete(nodeId);
		});
		return run;
	}

	/** Register a graph in the ledger if absent (idempotent, as the ledger's own registration). */
	async openGraph(graphId: string, title: string, owner: string, at: string): Promise<void> {
		await this.ledger.registerGraph(graphId, title, owner, ENGINE_KERNEL_VERSION, ENGINE_MACHINE_VERSION, at);
	}

	/**
	 * Seed the receipt a later `LAND` cites as its evidence. Evidence is
	 * recorded when the work happens; landing only references it.
	 */
	async recordEvidence(
		receiptId: string,
		tool: string,
		outcome: string,
		detail: string,
		at: string,
		correlation = "",
	): Promise<void> {
		await this.ledger.seedReceipt(receiptId, tool, outcome, detail, correlation, at);
	}

	/** Open a node on `graphId` at `proposed` (its creation is seq 1). Refused if the node exists. */
	async propose(graphId: string, nodeId: string, at: string, note?: string): Promise<EngineResult> {
		return this.#serialize(nodeId, () => this.#proposeLocked(graphId, nodeId, at, note));
	}

	async #proposeLocked(graphId: string, nodeId: string, at: string, note?: string): Promise<EngineResult> {
		if ((await this.ledger.transitionCount(nodeId)) > 0) {
			return { ok: false, reason: `node ${nodeId} already exists` };
		}
		await this.ledger.appendTransition(
			nodeId,
			graphId,
			1,
			{ from: null, to: "proposed", event: PROPOSE_EVENT, origin: null, at, note },
			null,
		);
		const node: EngineNode = { nodeId, graphId, state: PROPOSED, seq: 1 };
		await this.#publish(node, {
			nodeId,
			graphId,
			seq: 1,
			from: null,
			to: "proposed",
			event: PROPOSE_EVENT,
			origin: null,
			evidenceRef: null,
			at,
		});
		return { ok: true, node };
	}

	/**
	 * The node's current state, folded from its ledger rows — or `undefined`
	 * when the ledger holds no such node. Throws `ledger_replay_mismatch`
	 * when a recorded row disagrees with the machine.
	 */
	async state(nodeId: string): Promise<EngineNode | undefined> {
		return this.#readState(nodeId);
	}

	async #readState(nodeId: string): Promise<EngineNode | undefined> {
		const rows = await this.ledger.readTransitions(nodeId);
		const fold = rows.reduce<Fold | undefined>(foldRow, undefined);
		return fold === undefined ? undefined : { nodeId, graphId: fold.graphId, state: fold.state, seq: fold.seq };
	}

	/**
	 * Drive `nodeId` by one machine event. The transition commits to the
	 * ledger before it is published; a refused event (machine refusal, or a
	 * `LAND` without ledger-resolvable evidence) appends nothing.
	 */
	async dispatch(nodeId: string, event: ContinuumEvent, options: DispatchOptions): Promise<EngineResult> {
		return this.#serialize(nodeId, () => this.#dispatchLocked(nodeId, event, options));
	}

	async #dispatchLocked(nodeId: string, event: ContinuumEvent, options: DispatchOptions): Promise<EngineResult> {
		const current = await this.#readState(nodeId);
		if (current === undefined) return { ok: false, reason: `unknown node ${nodeId}` };
		const result = step(current.state, event, event === "LAND" ? options.evidenceRef : undefined);
		if (!result.ok) return { ok: false, reason: result.reason };
		if (event === "LAND") {
			const refusal = await this.#landRefusal(options.evidenceRef);
			if (refusal !== undefined) return { ok: false, reason: refusal };
		}
		const seq = current.seq + 1;
		const evidenceRef = event === "LAND" ? (options.evidenceRef as string) : null;
		await this.ledger.appendTransition(
			nodeId,
			current.graphId,
			seq,
			{
				from: current.state.phase,
				to: result.node.phase,
				event,
				origin: result.node.origin ?? null,
				at: options.at,
				note: options.note,
			},
			evidenceRef,
		);
		const node: EngineNode = { nodeId, graphId: current.graphId, state: result.node, seq };
		await this.#publish(node, {
			nodeId,
			graphId: current.graphId,
			seq,
			from: current.state.phase,
			to: result.node.phase,
			event,
			origin: result.node.origin ?? null,
			evidenceRef,
			at: options.at,
		});
		return { ok: true, node };
	}

	/** Why a `LAND` may not proceed, or `undefined` when its evidence resolves in the ledger. */
	async #landRefusal(evidenceRef: string | undefined): Promise<string | undefined> {
		if (evidenceRef === undefined || evidenceRef === "") return "LAND needs evidence";
		return (await this.ledger.lookupReceipt(evidenceRef))
			? undefined
			: `LAND evidence does not resolve in the ledger: ${evidenceRef}`;
	}

	/** Publish a committed transition (publish-after-commit); the message id dedupes on (node, seq). */
	async #publish(node: EngineNode, notice: TransitionNotice): Promise<void> {
		if (this.flow === undefined) return;
		await this.flow.publish(transitionSubject(node.graphId), notice, `${node.nodeId}:${notice.seq}`);
	}
}
