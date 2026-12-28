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
