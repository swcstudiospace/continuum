import { describe, expect, it } from "bun:test";
import { dataPlaneConfig, HARNESS_DATABASE, HARNESS_STREAM, ICEBERG_ADOPTION } from "../src/data-plane";
import { DataMesh } from "../src/data-mesh";
import { EventCurrents } from "../src/event-currents";
import { Flow } from "../src/flow";
import { Ledger } from "../src/ledger";

/**
 * Live-plane proof for W2 (the workflow-proof law: unit tests + green
 * CI are the floor). Runs only when HARNESS_DATA_PLANE_LIVE=1, against
 * the real Texas plane, writing only to the Harness namespace
 * (database `continuum_harness`, stream `CONTINUUM_HARNESS`).
 * Receipts from a live run are filed in 15-W2-DATA-PLANE.md.
 */
const LIVE = process.env.HARNESS_DATA_PLANE_LIVE === "1";
const RUN = `w2-live-${Date.now()}`;
const NODE = `${RUN}-node`;
const SUBJECT = `harness.continuum.${RUN}`;
const SUBSCRIPTION = `${RUN}-subscription`;

describe.skipIf(!LIVE)("data plane live proof", () => {
	it("ledger append → read-back, flow publish → consume → checkpoint advance, registry round trips", async () => {
		const config = dataPlaneConfig();
		const ledger = new Ledger(config);
		const mesh = new DataMesh(ledger);
		const currents = new EventCurrents(ledger);

		// Namespace creation (idempotent).
		await ledger.ensureTables();
		await mesh.ensureTables();
		await currents.ensureTables();
		const databases = await ledger.query("SHOW DATABASES", "system");
		expect(databases.flat()).toContain(HARNESS_DATABASE);

		// (a) Ledger append → read-back.
		const at = new Date().toISOString();
		await ledger.registerGraph(`harness-${RUN}`, "W2 live proof", "continuum-harness", "w2", "w2", at);
		await ledger.appendTransition(
			NODE,
			`harness-${RUN}`,
			1,
			{ from: "proposed", to: "active", event: "ACTIVATE", origin: null, at, note: "w2 live proof" },
			null,
		);
		const transitions = await ledger.readTransitions(NODE);
		expect(transitions.length).toBe(1);
		expect(transitions[0]?.[4]).toBe("active");
		expect(await ledger.transitionCount(NODE)).toBe(1);
		// Idempotent re-append of the same transition is a no-op.
		await ledger.appendTransition(
			NODE,
			`harness-${RUN}`,
			1,
			{ from: "proposed", to: "active", event: "ACTIVATE", origin: null, at, note: "w2 live proof" },
			null,
		);
		expect(await ledger.transitionCount(NODE)).toBe(1);

		// (c) Data-mesh product + contract registration round trip.
		await mesh.registerProduct(
			{
				productId: `${RUN}-product`,
				owner: "continuum-harness",
				domain: "continuum",
				description: "W2 live proof product",
			},
			at,
		);
		await mesh.declareContract(
			{
				contractId: `${RUN}-contract`,
				productId: `${RUN}-product`,
				dataset: "transitions",
				version: "1",
				artefactPath: "contracts/w2-live.json",
				artefactContent: '{"kind":"w2-live-proof"}',
			},
			at,
		);
		const product = await mesh.getProduct(`${RUN}-product`);
		expect(product?.[0]).toBe(`${RUN}-product`);
		expect(product?.[4]).toBe(`data-mesh/${RUN}-product`);
		const contracts = await mesh.contractsFor(`${RUN}-product`);
		expect(contracts.length).toBe(1);
		expect(String(contracts[0]?.[4])).toContain("sha256:");

		// Iceberg HOST-BOUND binding entry in the data mesh.
		await mesh.registerProduct(
			{
				productId: ICEBERG_ADOPTION.dataMeshProductId,
				owner: "continuum-harness",
				domain: "archive",
				description: ICEBERG_ADOPTION.note,
			},
			at,
		);
		expect((await mesh.getProduct(ICEBERG_ADOPTION.dataMeshProductId))?.[0]).toBe(ICEBERG_ADOPTION.dataMeshProductId);

		// (d) Event-current registry round trip (definition).
		await currents.defineStream(
			{
				streamId: HARNESS_STREAM,
				subjectPattern: "harness.continuum.>",
				retention: "limits",
				owner: "continuum-harness",
				schemaArtefactPath: "schemas/harness-continuum.json",
				schemaContent: '{"subject":"harness.continuum.>"}',
			},
			at,
		);
		const streamRow = await currents.getStream(HARNESS_STREAM);
		expect(streamRow?.[0]).toBe(HARNESS_STREAM);
		expect(streamRow?.[4]).toBe(`event-currents/${HARNESS_STREAM}`);

		// (b) Publish → consume → checkpoint advance.
		const flow = await Flow.connect(config);
		try {
			await flow.ensureStream();
			const info = await flow.streamInfo();
			expect(info.subjects).toEqual(["harness.continuum.>"]);
			const seq = await flow.publish(SUBJECT, { node_id: NODE, seq: 1, event: "ACTIVATE" }, `${RUN}-1`);
			expect(seq).toBeGreaterThan(0);
			const messages = await flow.consume(SUBSCRIPTION, SUBJECT, 1);
			expect(messages.length).toBe(1);
			expect(messages[0]?.seq).toBe(seq);
			const receiptId = `${RUN}-checkpoint-1`;
			await ledger.seedReceipt(
				receiptId,
				"event-currents.checkpoint",
				"recorded",
				`stream_seq=${seq}`,
				RUN,
				new Date().toISOString(),
			);
			expect(await ledger.lookupReceipt(receiptId)).toBe(true);
			await messages[0]?.ack();
			await currents.recordCheckpoint(
				{ subscription: SUBSCRIPTION, streamId: HARNESS_STREAM, streamSeq: seq, consumerSeq: 1, receiptId },
				new Date().toISOString(),
			);
			const checkpoint = await currents.getCheckpoint(SUBSCRIPTION);
			expect(Number(checkpoint?.[2])).toBe(seq);
			expect(Number(checkpoint?.[3])).toBe(1);
			expect(checkpoint?.[5]).toBe(receiptId);
		} finally {
			await flow.close();
		}
	}, 120_000);
});
