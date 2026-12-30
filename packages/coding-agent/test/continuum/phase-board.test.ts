import { describe, expect, it } from "bun:test";
import { Cosmo } from "@swcstudio/continuum-kernel/cosmo/index";
import type { TransitionRecord } from "@swcstudio/continuum-kernel/cosmo/records";
import { ContinuumBoard, phaseWindow } from "../../src/continuum/board";

/** A graph that records into `records`, as a session journal would. */
function graph(records: TransitionRecord[] = []) {
	return { records, cosmo: new Cosmo("s", record => records.push(record)) };
}

function open(cosmo: Cosmo, id: string, tool: string, parent?: string) {
	const node = cosmo.open(`call:${id}`);
	node.advance("ACTIVATE", { tool, ...(parent && { parent: `call:${parent}` }) });
	return node;
}

describe("ContinuumBoard", () => {
	it("follows transitions as they are recorded", () => {
		const board = new ContinuumBoard();
		board.enabled.set(true);
		const cosmo = new Cosmo("s", record => board.apply(record));
		expect(board.window()).toBeUndefined();

		const bash = open(cosmo, "a", "bash");
		expect(board.phaseOf("a")).toBe("active");
		bash.advance("GATE", { reason: "Wanda: ask" });
		expect(board.phaseOf("a")).toBe("gated");
		bash.advance("GATE_REJECT", { reason: "denied by user" });
		expect(board.phaseOf("a")).toBe("held");
		expect(board.window()?.counts).toEqual({ proposed: 0, active: 0, gated: 0, held: 1, landed: 0 });
	});

	it("says nothing while off", () => {
		const board = new ContinuumBoard();
		const cosmo = new Cosmo("s", record => board.apply(record));
		open(cosmo, "a", "read");
		expect(board.window()).toBeUndefined();
		expect(board.phaseOf("a")).toBeUndefined();
	});

	it("replaces the graph on load, forgetting calls of the branch left behind", () => {
		const first = graph();
		open(first.cosmo, "a", "read");
		const second = graph();
		open(second.cosmo, "b", "edit");
		const board = new ContinuumBoard();
		board.enabled.set(true);
		board.load(first.records);
		expect(board.phaseOf("a")).toBe("active");
		board.load(second.records);
		expect(board.phaseOf("a")).toBeUndefined();
		expect(board.phaseOf("b")).toBe("active");
		// A record already loaded is not applied twice.
		board.apply(second.records[0]!);
		expect(board.window()?.rows).toHaveLength(1);
	});

	it("reads a reused call id from its latest node", () => {
		const board = new ContinuumBoard();
		board.enabled.set(true);
		const cosmo = new Cosmo("s", record => board.apply(record));
		open(cosmo, "a", "read").advance("HOLD");
		open(cosmo, "a", "read");
		expect(board.phaseOf("a")).toBe("active");
	});
});

describe("phaseWindow", () => {
	const nodes = (spec: readonly (readonly [string, "active" | "gated" | "held" | "landed", string?])[]) =>
		spec.map(([id, phase, parent]) => ({
			id: `call:${id}`,
			graph: "s",
			phase,
			tool: id,
			...(parent && { parent: `call:${parent}` }),
		}));

	it("keeps open calls ahead of finished ones and counts what it leaves out", () => {
		const view = phaseWindow(
			nodes([
				["a", "gated"],
				["b", "landed"],
				["c", "landed"],
				["d", "active"],
				["e", "landed"],
			]),
			undefined,
			3,
		);
		expect(view.rows.map(row => row.node.tool)).toEqual(["a", "d", "e"]);
		expect(view.counts.landed).toBe(3);
		expect(view.more).toBe(0);
	});

	it("puts the call being asked about last and marks it", () => {
		const view = phaseWindow(
			nodes([
				["a", "gated"],
				["b", "gated"],
			]),
			"a",
		);
		expect(view.rows.map(row => [row.node.tool, row.asking])).toEqual([
			["b", false],
			["a", true],
		]);
	});

	it("hangs a dispatched call under the call that made it", () => {
		const view = phaseWindow(
			nodes([
				["eval", "active"],
				["grep", "active", "eval"],
				["read", "landed", "grep"],
			]),
			undefined,
		);
		expect(view.rows.map(row => row.depth)).toEqual([0, 1, 2]);
	});

	it("counts open calls that do not fit", () => {
		const view = phaseWindow(
			nodes([
				["a", "active"],
				["b", "active"],
				["c", "active"],
			]),
			undefined,
			2,
		);
		expect(view.rows.map(row => row.node.tool)).toEqual(["b", "c"]);
		expect(view.more).toBe(1);
	});
});

describe("the session's phase", () => {
	it("puts the call that needs the user first, then running, then how the last call ended", () => {
		const board = new ContinuumBoard();
		const cosmo = new Cosmo("s", record => board.apply(record));
		expect(board.session()).toBeUndefined();
		board.enabled.set(true);
		expect(board.session()).toEqual({ phase: undefined, count: 0 });

		const read = open(cosmo, "a", "read");
		const bash = open(cosmo, "b", "bash");
		expect(board.session()).toEqual({ phase: "active", count: 2 });
		bash.advance("GATE", { reason: "Wanda: ask" });
		expect(board.session()).toEqual({ phase: "gated", count: 1 });
		bash.advance("GATE_REJECT", { reason: "denied by user" });
		expect(board.session()).toEqual({ phase: "active", count: 1 });
		read.advance("LAND", undefined, true);
		// The read finished after the refusal and landed.
		expect(board.session()).toEqual({ phase: undefined, count: 0 });
		const edit = open(cosmo, "c", "edit");
		edit.advance("GATE", { reason: "Wanda: ask" });
		edit.advance("GATE_REJECT", { reason: "denied by user" });
		expect(board.session()).toEqual({ phase: "held", count: 1 });
	});

	it("reads held when the call that finished last was held, though a later-made one had landed", () => {
		const { records, cosmo } = graph();
		const first = open(cosmo, "a", "bash");
		open(cosmo, "b", "read").advance("LAND", undefined, true);
		first.advance("GATE", { reason: "Wanda: ask" });
		first.advance("GATE_REJECT", { reason: "denied by user" });
		const board = new ContinuumBoard();
		board.enabled.set(true);
		board.load(records);
		expect(board.session()).toEqual({ phase: "held", count: 1 });
	});

	it("reads an open prompt as gated before its transition arrives", () => {
		const board = new ContinuumBoard();
		board.enabled.set(true);
		board.asking.set("a");
		expect(board.session()).toEqual({ phase: "gated", count: 1 });
	});
});
