import { describe, expect, it } from "bun:test";
import { DataPlaneError } from "../src/data-plane";
import {
	ContinuumEngine,
	PROPOSE_EVENT,
	transitionSubject,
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

/**
 * An in-memory ledger with the real ledger's semantics: transitions are
 * append-only, idempotent on (node, seq) for identical rows, and a
 * conflicting row at the same seq is a `seq_conflict`. Receipts resolve
 * only once seeded.
 */
class FakeLedger implements EngineLedger {
	readonly graphs = new Map<string, readonly string[]>();
	readonly transitions = new Map<string, LedgerRow[]>();
	readonly receipts = new Set<string>();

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
		const rows = this.transitions.get(nodeId) ?? [];
		const existing = rows.find(row => row[2] === seq);
		if (existing !== undefined) {
			const same =
				existing[1] === graphId &&
				existing[3] === record.from &&
				existing[4] === record.to &&
				existing[5] === record.event &&
				existing[7] === evidenceRef;
			if (same) return;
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
		return [...(this.transitions.get(nodeId) ?? [])].sort((a, b) => Number(a[2]) - Number(b[2]));
	}

	async transitionCount(nodeId: string): Promise<number> {
		return (await this.readTransitions(nodeId)).length;
	}

	async seedReceipt(receiptId: string): Promise<void> {
		this.receipts.add(receiptId);
	}

	async lookupReceipt(receiptId: string): Promise<boolean> {
		return this.receipts.has(receiptId);
	}
}

/** A flow that records each notice and whether its transition was already committed when published. */
class FakeFlow implements EngineFlow {
	readonly notices: TransitionNotice[] = [];
	readonly committedAtPublish: boolean[] = [];

	constructor(private readonly ledger: FakeLedger) {}

	async publish(_subject: string, payload: unknown): Promise<number> {
		const notice = payload as TransitionNotice;
		this.notices.push(notice);
		this.committedAtPublish.push((await this.ledger.transitionCount(notice.nodeId)) >= notice.seq);
		return this.notices.length;
	}
}

const AT = "2026-12-30T00:00:00.000Z";
const later = (n: number) => `2026-12-30T00:00:${String(n).padStart(2, "0")}.000Z`;

function fixture() {
	const ledger = new FakeLedger();
	const flow = new FakeFlow(ledger);
	const engine = new ContinuumEngine(ledger, flow);
	return { ledger, flow, engine };
}

describe("continuum engine", () => {
	it("opens a graph and proposes a node at seq 1", async () => {
		const { engine, ledger } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		expect(ledger.graphs.get("g1")).toEqual(["Graph One", "cosmo"]);
		const proposed = await engine.propose("g1", "n1", AT);
		expect(proposed).toEqual({
			ok: true,
			node: { nodeId: "n1", graphId: "g1", state: { phase: "proposed" }, seq: 1 },
		});
		expect(await engine.propose("g1", "n1", AT)).toEqual({ ok: false, reason: "node n1 already exists" });
		expect(await engine.state("ghost")).toBeUndefined();
		expect(await engine.dispatch("ghost", "ACTIVATE", { at: AT })).toEqual({
			ok: false,
			reason: "unknown node ghost",
		});
	});

	it("drives the full transition set: gate, hold, resume, repropose", async () => {
		const { engine } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		const drive = async (event: Parameters<ContinuumEngine["dispatch"]>[1], at: string) =>
			engine.dispatch("n1", event, { at });
		expect((await drive("ACTIVATE", later(1))).ok).toBe(true);
		expect((await drive("GATE", later(2))).ok).toBe(true);
		expect((await engine.state("n1"))?.state).toEqual({ phase: "gated" });
		expect((await drive("GATE_APPROVE", later(3))).ok).toBe(true);
		expect((await drive("HOLD", later(4))).ok).toBe(true);
		expect((await engine.state("n1"))?.state).toEqual({ phase: "held", origin: "active" });
		expect((await drive("RESUME", later(5))).ok).toBe(true);
		expect((await engine.state("n1"))?.state).toEqual({ phase: "active" });
		// Gate again, get rejected into held-from-gated, resume back to the gate.
		await drive("GATE", later(6));
		expect((await drive("GATE_REJECT", later(7))).ok).toBe(true);
		expect((await engine.state("n1"))?.state).toEqual({ phase: "held", origin: "gated" });
		expect((await drive("RESUME", later(8))).ok).toBe(true);
		expect((await engine.state("n1"))?.state).toEqual({ phase: "gated" });
		// Repropose is the only way back: held → proposed, then activate again.
		await drive("HOLD", later(9));
		expect((await drive("REPROPOSE", later(10))).ok).toBe(true);
		expect((await engine.state("n1"))?.state).toEqual({ phase: "proposed" });
		expect((await drive("ACTIVATE", later(11))).ok).toBe(true);
		expect((await engine.state("n1"))?.seq).toBe(12);
	});

	it("refuses events the machine refuses, and appends nothing for a refusal", async () => {
		const { engine, ledger } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		expect(await engine.dispatch("n1", "RESUME", { at: later(1) })).toEqual({
			ok: false,
			reason: "RESUME is not allowed from proposed",
		});
		expect(await engine.dispatch("n1", "LAND", { at: later(2), evidenceRef: "r1" })).toEqual({
			ok: false,
			reason: "LAND is not allowed from proposed",
		});
		expect(await ledger.transitionCount("n1")).toBe(1);
	});

	it("refuses LAND without evidence, and with evidence that does not resolve in the ledger", async () => {
		const { engine, ledger } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		await engine.dispatch("n1", "ACTIVATE", { at: later(1) });
		expect(await engine.dispatch("n1", "LAND", { at: later(2) })).toEqual({
			ok: false,
			reason: "LAND needs evidence",
		});
		expect(await engine.dispatch("n1", "LAND", { at: later(2), evidenceRef: "" })).toEqual({
			ok: false,
			reason: "LAND needs evidence",
		});
		expect(await engine.dispatch("n1", "LAND", { at: later(2), evidenceRef: "never-seeded" })).toEqual({
			ok: false,
			reason: "LAND evidence does not resolve in the ledger: never-seeded",
		});
		expect(await ledger.transitionCount("n1")).toBe(2);
		expect((await engine.state("n1"))?.state).toEqual({ phase: "active" });
	});

	it("lands on seeded evidence, records the reference, and landed is terminal", async () => {
		const { engine, ledger } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		await engine.dispatch("n1", "ACTIVATE", { at: later(1) });
		await engine.recordEvidence("receipt-1", "qua_gates_run", "pass", "gates green", later(2));
		const landed = await engine.dispatch("n1", "LAND", { at: later(3), evidenceRef: "receipt-1" });
		expect(landed).toEqual({
			ok: true,
			node: { nodeId: "n1", graphId: "g1", state: { phase: "landed" }, seq: 3 },
		});
		const rows = await ledger.readTransitions("n1");
		expect(rows.map(row => row[5])).toEqual([PROPOSE_EVENT, "ACTIVATE", "LAND"]);
		expect(rows[2]?.[7]).toBe("receipt-1");
		expect(await engine.dispatch("n1", "ACTIVATE", { at: later(4) })).toEqual({
			ok: false,
			reason: "ACTIVATE is not allowed from landed",
		});
	});

	it("publishes every committed transition after its commit, deduped on (node, seq)", async () => {
		const { engine, flow } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		await engine.dispatch("n1", "ACTIVATE", { at: later(1) });
		await engine.dispatch("n1", "RESUME", { at: later(2) }); // refused: nothing published
		expect(flow.notices.map(notice => notice.event)).toEqual([PROPOSE_EVENT, "ACTIVATE"]);
		expect(flow.committedAtPublish).toEqual([true, true]);
		expect(transitionSubject("g1")).toBe("harness.continuum.transitions.g1");
		expect(transitionSubject("graph/with.dots")).toBe("harness.continuum.transitions.graph-with-dots");
	});

	it("rebuilds state by folding the ledger, and names a ledger that disagrees with the machine", async () => {
		const { engine, ledger } = fixture();
		await engine.openGraph("g1", "Graph One", "cosmo", AT);
		await engine.propose("g1", "n1", AT);
		await engine.dispatch("n1", "ACTIVATE", { at: later(1) });
		await engine.dispatch("n1", "HOLD", { at: later(2) });
		const rebuilt = await new ContinuumEngine(ledger).state("n1");
		expect(rebuilt).toEqual({ nodeId: "n1", graphId: "g1", state: { phase: "held", origin: "active" }, seq: 3 });
		// A forged row the machine refuses (RESUME is legal from held, LAND is not).
		await ledger.appendTransition(
			"n1",
			"g1",
			4,
			{ from: "held", to: "landed", event: "LAND", origin: null, at: later(3) },
			"forged",
		);
		await expect(engine.state("n1")).rejects.toThrow("ledger_replay_mismatch");
	});
});
