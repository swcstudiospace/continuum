import { describe, expect, it } from "bun:test";
import { dataPlaneConfig } from "../src/data-plane";
import { ContinuumEngine, transitionSubject, type TransitionNotice } from "../src/engine";
import { Flow } from "../src/flow";
import { Ledger } from "../src/ledger";

/**
 * Live-plane proof for W4 (the workflow-proof law: unit tests + green CI
 * are the floor). Runs only when HARNESS_DATA_PLANE_LIVE=1, against the
 * real Texas plane, writing only to the Harness namespace (database
 * `continuum_harness`, stream `CONTINUUM_HARNESS`).
 *
 * One node is driven through the whole transition set — activate, gate,
 * approve, hold, resume, gate-reject, resume, repropose — then landed on
 * evidence seeded in the ledger. Along the way: LAND is refused with no
 * evidence and with an unseeded reference; refused events append nothing;
 * a second engine over the same ledger folds the identical state; and
 * the committed transitions are consumed back from the flow.
 */
const LIVE = process.env.HARNESS_DATA_PLANE_LIVE === "1";
const RUN = `w4-live-${Date.now()}`;
const GRAPH = `harness-${RUN}`;
const NODE = `${RUN}-node`;
const RECEIPT = `${RUN}-receipt`;

describe.skipIf(!LIVE)("continuum engine live proof", () => {
	it("drives a node through the transition set on the real ledger and flow", async () => {
		const config = dataPlaneConfig();
		const ledger = new Ledger(config);
		await ledger.ensureTables();
		const flow = await Flow.connect(config);
		await flow.ensureStream();
		const engine = new ContinuumEngine(ledger, flow);
		const at = (n: number) => new Date(Date.now() + n * 1000).toISOString();

		await engine.openGraph(GRAPH, "W4 live proof", "continuum-harness", at(0));
		const proposed = await engine.propose(GRAPH, NODE, at(1), "w4 live proof");
		expect(proposed.ok).toBe(true);

		const drive = async (event: Parameters<ContinuumEngine["dispatch"]>[1], n: number) => {
			const result = await engine.dispatch(NODE, event, { at: at(n) });
			expect(result.ok).toBe(true);
			return result;
		};
		await drive("ACTIVATE", 2);
		await drive("GATE", 3);
		expect((await engine.state(NODE))?.state).toEqual({ phase: "gated" });
		await drive("GATE_APPROVE", 4);
		await drive("HOLD", 5);
		expect((await engine.state(NODE))?.state).toEqual({ phase: "held", origin: "active" });
		await drive("RESUME", 6);
		await drive("GATE", 7);
		await drive("GATE_REJECT", 8);
		expect((await engine.state(NODE))?.state).toEqual({ phase: "held", origin: "gated" });
		await drive("RESUME", 9);
		expect((await engine.state(NODE))?.state).toEqual({ phase: "gated" });
		await drive("GATE_APPROVE", 10);
		await drive("HOLD", 11);
		await drive("REPROPOSE", 12);
		expect((await engine.state(NODE))?.state).toEqual({ phase: "proposed" });
		await drive("ACTIVATE", 13);

		// LAND is refused with no evidence, and with a reference that does
		// not resolve in the ledger; neither refusal appends a row.
		const countBefore = await ledger.transitionCount(NODE);
		expect(await engine.dispatch(NODE, "LAND", { at: at(14) })).toEqual({ ok: false, reason: "LAND needs evidence" });
		expect(await engine.dispatch(NODE, "LAND", { at: at(14), evidenceRef: `${RUN}-unseeded` })).toEqual({
			ok: false,
			reason: `LAND evidence does not resolve in the ledger: ${RUN}-unseeded`,
		});
		expect(await ledger.transitionCount(NODE)).toBe(countBefore);

		// Evidence seeded by the work resolves; the node lands on it.
		await engine.recordEvidence(RECEIPT, "w4-live-proof", "pass", "transition set driven end to end", at(15));
		const landed = await engine.dispatch(NODE, "LAND", { at: at(16), evidenceRef: RECEIPT });
		expect(landed).toEqual({
			ok: true,
			node: { nodeId: NODE, graphId: GRAPH, state: { phase: "landed" }, seq: countBefore + 1 },
		});
		const rows = await ledger.readTransitions(NODE);
		expect(rows.at(-1)?.[7]).toBe(RECEIPT);

		// A second engine over the same ledger folds the identical state:
		// the ledger is the truth, no in-memory copy is consulted.
		const folded = await new ContinuumEngine(ledger).state(NODE);
		expect(folded).toEqual({ nodeId: NODE, graphId: GRAPH, state: { phase: "landed" }, seq: countBefore + 1 });

		// The committed transitions were published after commit: consume
		// them back from the stream and ack each one.
		const messages = await flow.consume(`${RUN}-consumer`, transitionSubject(GRAPH), 32);
		const notices = messages.map(message => message.data as TransitionNotice);
		expect(notices.map(notice => notice.event)).toEqual([
			"PROPOSE",
			"ACTIVATE",
			"GATE",
			"GATE_APPROVE",
			"HOLD",
			"RESUME",
			"GATE",
			"GATE_REJECT",
			"RESUME",
			"GATE_APPROVE",
			"HOLD",
			"REPROPOSE",
			"ACTIVATE",
			"LAND",
		]);
		expect(notices.at(-1)?.evidenceRef).toBe(RECEIPT);
		await messages.reduce<Promise<void>>((chain, message) => chain.then(() => message.ack()), Promise.resolve());
		await flow.close();
	}, 120_000);
});
