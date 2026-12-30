import { describe, expect, it } from "bun:test";
import { DataPlaneError } from "../src/data-plane";
import {
	ContinuumEngine,
	PROPOSE_EVENT,
	type EngineFlow,
	type EngineLedger,
	type TransitionNotice,
} from "../src/engine";
import type { LedgerRow } from "../src/ledger";

type TransitionRecord = {
	readonly from: string | null;
	readonly to: string | null;
	readonly event: string | null;
	readonly origin: string | null;
	readonly at: string;
	readonly note?: string;
};

interface ReadHold {
	/** Resolves when the first ledger read under the hold starts. */
	readonly entered: Promise<void>;
	/** Releases every read waiting on the hold. */
	readonly release: () => void;
}

/**
 * In-memory ledger with the real ledger's append semantics. Reads capture
 * their snapshot and then wait on a hold gate, so concurrent engine calls
 * that both check old state before either writes would see stale rows
 * unless the engine serializes them. Duplicate writes of an existing
 * (node, seq) row are recorded instead of silently hidden.
 */
class GatedLedger implements EngineLedger {
	readonly graphs = new Map<string, readonly string[]>();
	readonly transitions = new Map<string, LedgerRow[]>();
	readonly receipts = new Set<string>();
	readonly duplicateSeqWrites: string[] = [];
	#gate: Promise<void> = Promise.resolve();
	#arrived: (() => void) | undefined;

	holdReads(): ReadHold {
		const arrived = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		this.#gate = gate.promise;
		this.#arrived = () => arrived.resolve();
		return {
			entered: arrived.promise,
			release: () => gate.resolve(),
		};
	}

	async #waitRead(): Promise<void> {
		const arrived = this.#arrived;
		this.#arrived = undefined;
		arrived?.();
		await this.#gate;
	}

	seqs(nodeId: string): number[] {
		return (this.transitions.get(nodeId) ?? []).map(row => Number(row[2])).sort((a, b) => a - b);
	}

	committedSeq(nodeId: string): number {
		return (this.transitions.get(nodeId) ?? []).reduce((max, row) => Math.max(max, Number(row[2])), 0);
	}

	async registerGraph(graphId: string, title: string, owner: string): Promise<void> {
		if (!this.graphs.has(graphId)) this.graphs.set(graphId, [title, owner]);
	}

	async appendTransition(
		nodeId: string,
		graphId: string,
		seq: number,
		record: TransitionRecord,
		evidenceRef: string | null,
	): Promise<void> {
		await this.#gate;
		const rows = this.transitions.get(nodeId) ?? [];
		const existing = rows.find(row => Number(row[2]) === seq);
		if (existing !== undefined) {
			const same =
				existing[1] === graphId &&
				existing[3] === record.from &&
				existing[4] === record.to &&
				existing[5] === record.event &&
				existing[7] === evidenceRef;
			if (same) {
				this.duplicateSeqWrites.push(`${nodeId}:${seq}`);
				return;
			}
			throw new DataPlaneError("seq_conflict", `node ${nodeId} seq ${seq} already holds a different transition`);
		}
		const row: LedgerRow = [
			nodeId,
			graphId,
			seq,
			record.from,
			record.to,
			record.event,
			record.origin,
			evidenceRef,
			record.at,
			record.note ?? "",
		];
		this.transitions.set(nodeId, [...rows, row]);
	}

	async readTransitions(nodeId: string): Promise<LedgerRow[]> {
		const snapshot = [...(this.transitions.get(nodeId) ?? [])].sort((a, b) => Number(a[2]) - Number(b[2]));
		await this.#waitRead();
		return snapshot;
	}

	async transitionCount(nodeId: string): Promise<number> {
		const count = (this.transitions.get(nodeId) ?? []).length;
		await this.#waitRead();
		return count;
	}

	async seedReceipt(receiptId: string): Promise<void> {
		this.receipts.add(receiptId);
	}

	async lookupReceipt(receiptId: string): Promise<boolean> {
		const found = this.receipts.has(receiptId);
		await this.#waitRead();
		return found;
	}
}

/** A flow that records every notice and whether its transition was committed before publishing. */
class RecordingFlow implements EngineFlow {
	readonly notices: TransitionNotice[] = [];
	readonly committedAtPublish: boolean[] = [];
	readonly #ledger: GatedLedger;

	constructor(ledger: GatedLedger) {
		this.#ledger = ledger;
	}

	async publish(_subject: string, payload: unknown): Promise<number> {
		const notice = payload as TransitionNotice;
		this.notices.push(notice);
		this.committedAtPublish.push(this.#ledger.committedSeq(notice.nodeId) >= notice.seq);
		return this.notices.length;
	}
}

const AT = "2026-12-30T00:00:00.000Z";
const later = (n: number) => `2026-12-30T00:00:${String(n).padStart(2, "0")}.000Z`;

function fixture() {
	const ledger = new GatedLedger();
	const flow = new RecordingFlow(ledger);
	const engine = new ContinuumEngine(ledger, flow);
	return { ledger, flow, engine };
}

describe("continuum engine concurrency", () => {
	it("serializes concurrent propose calls so a node is opened once", async () => {
		const { ledger, flow, engine } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		const hold = ledger.holdReads();
		const first = engine.propose("g1", "n1", AT);
		const second = engine.propose("g1", "n1", AT);
		await hold.entered;
		hold.release();
		const results = await Promise.all([first, second]);
		expect(results.filter(result => result.ok)).toHaveLength(1);
		expect(results.filter(result => !result.ok)).toEqual([{ ok: false, reason: "node n1 already exists" }]);
		expect(ledger.seqs("n1")).toEqual([1]);
		expect(ledger.duplicateSeqWrites).toEqual([]);
		expect(flow.notices.map(notice => notice.event)).toEqual([PROPOSE_EVENT]);
	});

	it("serializes concurrent same-event dispatch calls without double-appending", async () => {
		const { ledger, flow, engine } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		const hold = ledger.holdReads();
		const first = engine.dispatch("n1", "ACTIVATE", { at: later(1) });
		const second = engine.dispatch("n1", "ACTIVATE", { at: later(2) });
		await hold.entered;
		hold.release();
		const results = await Promise.all([first, second]);
		expect(results.filter(result => result.ok)).toHaveLength(1);
		expect(results.filter(result => !result.ok)).toEqual([
			{ ok: false, reason: "ACTIVATE is not allowed from active" },
		]);
		expect(ledger.seqs("n1")).toEqual([1, 2]);
		expect(ledger.duplicateSeqWrites).toEqual([]);
		expect((await engine.state("n1"))?.seq).toBe(2);
		expect(flow.notices.map(notice => notice.event)).toEqual([PROPOSE_EVENT, "ACTIVATE"]);
	});

	it("serializes concurrent divergent dispatch calls so one lands and one is refused", async () => {
		const { ledger, flow, engine } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		await engine.dispatch("n1", "ACTIVATE", { at: later(1) });
		await engine.recordEvidence("receipt-1", "qua_gates_run", "pass", "gates green", later(2));
		const hold = ledger.holdReads();
		const holdCall = engine.dispatch("n1", "HOLD", { at: later(3) });
		const landCall = engine.dispatch("n1", "LAND", { at: later(4), evidenceRef: "receipt-1" });
		await hold.entered;
		hold.release();
		const [held, landed] = await Promise.all([holdCall, landCall]);
		expect(held.ok).toBe(true);
		expect(landed).toEqual({ ok: false, reason: "LAND is not allowed from held" });
		expect(ledger.seqs("n1")).toEqual([1, 2, 3]);
		expect(ledger.duplicateSeqWrites).toEqual([]);
		expect(await engine.state("n1")).toEqual({
			nodeId: "n1",
			graphId: "g1",
			state: { phase: "held", origin: "active" },
			seq: 3,
		});
		expect(flow.notices.map(notice => notice.event)).toEqual([PROPOSE_EVENT, "ACTIVATE", "HOLD"]);
	});

	it("orders concurrent propose and dispatch on the same node", async () => {
		const { ledger, engine } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		const hold = ledger.holdReads();
		const proposed = engine.propose("g1", "n2", AT);
		const activated = engine.dispatch("n2", "ACTIVATE", { at: later(1) });
		await hold.entered;
		hold.release();
		const [proposeResult, dispatchResult] = await Promise.all([proposed, activated]);
		expect(proposeResult.ok).toBe(true);
		expect(dispatchResult).toEqual({
			ok: true,
			node: { nodeId: "n2", graphId: "g1", state: { phase: "active" }, seq: 2 },
		});
		expect(ledger.seqs("n2")).toEqual([1, 2]);
		expect(ledger.duplicateSeqWrites).toEqual([]);
	});

	it("keeps sequential propose and dispatch behavior", async () => {
		const { ledger, flow, engine } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		expect(await engine.propose("g1", "n1", AT)).toEqual({
			ok: true,
			node: { nodeId: "n1", graphId: "g1", state: { phase: "proposed" }, seq: 1 },
		});
		expect(await engine.propose("g1", "n1", AT)).toEqual({ ok: false, reason: "node n1 already exists" });
		expect(await engine.dispatch("n1", "ACTIVATE", { at: later(1) })).toEqual({
			ok: true,
			node: { nodeId: "n1", graphId: "g1", state: { phase: "active" }, seq: 2 },
		});
		expect(await engine.dispatch("n1", "HOLD", { at: later(2) })).toEqual({
			ok: true,
			node: { nodeId: "n1", graphId: "g1", state: { phase: "held", origin: "active" }, seq: 3 },
		});
		expect(await engine.state("n1")).toEqual({
			nodeId: "n1",
			graphId: "g1",
			state: { phase: "held", origin: "active" },
			seq: 3,
		});
		expect(ledger.seqs("n1")).toEqual([1, 2, 3]);
		expect(ledger.duplicateSeqWrites).toEqual([]);
		expect(flow.notices.map(notice => notice.event)).toEqual([PROPOSE_EVENT, "ACTIVATE", "HOLD"]);
		expect(flow.committedAtPublish).toEqual([true, true, true]);
	});
});
