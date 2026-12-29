import { describe, expect, it } from "bun:test";
import { Cosmo, isTransitionRecord, projectGraph, type TransitionRecord } from "../src/cosmo";

function graph(prior?: readonly TransitionRecord[]) {
	const records: TransitionRecord[] = [];
	return { records, cosmo: new Cosmo("g", record => records.push(record), prior) };
}

describe("Cosmo", () => {
	it("records deterministic ids that survive serialization", () => {
		const { records, cosmo } = graph();
		const node = cosmo.open("call:a");
		node.advance("ACTIVATE", { tool: "bash" });
		node.advance("GATE");
		node.advance("GATE_REJECT", { reason: "denied by user" });
		expect(records.map(record => record.id)).toEqual([
			"g/call:a/ACTIVATE/0",
			"g/call:a/GATE/1",
			"g/call:a/GATE_REJECT/2",
		]);
		expect(JSON.parse(JSON.stringify(records)).every(isTransitionRecord)).toBe(true);
	});

	it("rejects stored values with missing or unknown fields", () => {
		const { records, cosmo } = graph();
		cosmo.open("call:a").advance("ACTIVATE", { tool: "bash" });
		const valid = records[0]!;
		const invalid = [
			{ ...valid, from: undefined },
			{ ...valid, at: undefined },
			{ ...valid, event: "FINISH" },
			{ ...valid, to: "toString" },
			{ ...valid, data: null },
			{ ...valid, data: { decision: "maybe" } },
			{ ...valid, data: { receipt: { decision: "allow" } } },
		];
		expect(invalid.filter(isTransitionRecord)).toEqual([]);
	});

	it("refuses to land without evidence and records nothing for it", () => {
		const { records, cosmo } = graph();
		const node = cosmo.open("call:a");
		node.advance("ACTIVATE");
		expect(() => node.advance("LAND")).toThrow("LAND needs evidence");
		expect(records).toHaveLength(1);
		expect(node.phase).toBe("active");
	});

	it("never reuses a node id, also across a resume", () => {
		const first = graph();
		first.cosmo.open("call:a").advance("ACTIVATE");
		const resumed = graph(first.records);
		expect(resumed.cosmo.open("call:a").id).toBe("call:a~2");
		expect(resumed.cosmo.open("call:a").id).toBe("call:a~3");
	});

	it("leaves the node unchanged when the record cannot be written", () => {
		let full = false;
		const records: TransitionRecord[] = [];
		const cosmo = new Cosmo("g", record => {
			if (full) throw new Error("disk full");
			records.push(record);
		});
		const node = cosmo.open("call:a");
		node.advance("ACTIVATE");
		full = true;
		expect(() => node.advance("LAND", undefined, "done")).toThrow("disk full");
		expect(node.phase).toBe("active");
		full = false;
		node.advance("LAND", undefined, "done");
		expect(records.map(record => record.id)).toEqual(["g/call:a/ACTIVATE/0", "g/call:a/LAND/1"]);
	});

	it("rebuilds a held node from its history and resumes it where it waited", () => {
		const first = graph();
		const waiting = first.cosmo.open("call:a");
		waiting.advance("ACTIVATE");
		waiting.advance("GATE");
		waiting.advance("HOLD");

		const resumed = graph(first.records);
		const node = resumed.cosmo.node("call:a")!;
		expect(node.phase).toBe("held");
		expect(resumed.cosmo.node("call:a")).toBe(node);
		node.advance("RESUME");
		expect(node.phase).toBe("gated");
		expect(resumed.records.map(record => record.id)).toEqual(["g/call:a/RESUME/3"]);
	});

	it("keeps a landed node terminal and knows only its own graph's nodes", () => {
		const { records, cosmo } = graph();
		const node = cosmo.open("call:a");
		node.advance("ACTIVATE");
		node.advance("LAND", undefined, "done");
		expect(cosmo.node("call:a")!.phase).toBe("landed");
		expect(() => cosmo.node("call:a")!.advance("ACTIVATE")).toThrow("ACTIVATE is not allowed from landed");
		expect(cosmo.node("call:b")).toBeUndefined();
		expect(records).toHaveLength(2);
		expect(graph(records).cosmo.node("call:a")!.phase).toBe("landed");
	});

	it("does not rebuild a node from a history the machine does not allow", () => {
		const { records, cosmo } = graph();
		const node = cosmo.open("call:a");
		node.advance("ACTIVATE");
		node.advance("GATE");
		const [activated, gated] = records as [TransitionRecord, TransitionRecord];
		const forged: TransitionRecord[] = [
			// Jumps a gated node back to active without an approval.
			{ ...gated, id: "g/call:a/HOLD/2", event: "HOLD", from: "active", to: "active" },
			// Claims a transition from a phase the node was not in.
			{ ...gated, id: "g/call:a/LAND/2", event: "LAND", from: "active", to: "landed" },
		];
		const rebuilt = forged.map(record => graph([activated, gated, record]).cosmo);
		expect(rebuilt.map(each => each.node("call:a"))).toEqual([undefined, undefined]);
		expect(rebuilt.map(each => each.open("call:a").id)).toEqual(["call:a~2", "call:a~2"]);
	});

	it("projects the latest phase and merged data per node, applying each record once", () => {
		const { records, cosmo } = graph();
		const parent = cosmo.open("call:bash");
		parent.advance("ACTIVATE", { tool: "bash" });
		const child = cosmo.open("call:read");
		child.advance("ACTIVATE", { tool: "read", parent: parent.id });
		child.advance("BLOCK", { reason: "rule", decision: "deny" });
		parent.advance("LAND", { effect: "execute" }, "done");

		expect(projectGraph([...records, records[0]!])).toEqual([
			{ id: "call:bash", graph: "g", tool: "bash", effect: "execute", phase: "landed" },
			{
				id: "call:read",
				graph: "g",
				tool: "read",
				parent: "call:bash",
				reason: "rule",
				decision: "deny",
				phase: "held",
			},
		]);
	});
});
