import { describe, expect, it } from "bun:test";
import { type ContinuumEvent, type NodeState, type Phase, step } from "../src/machine";

const EVENTS: readonly ContinuumEvent[] = [
	"ACTIVATE",
	"GATE",
	"GATE_APPROVE",
	"GATE_REJECT",
	"HOLD",
	"BLOCK",
	"RESUME",
	"REPROPOSE",
	"LAND",
];

const heldActive: NodeState = { phase: "held", origin: "active" };
const heldGated: NodeState = { phase: "held", origin: "gated" };

/** The whole design: every pair not listed here is refused. */
const DESIGN: ReadonlyArray<
	readonly [name: string, node: NodeState, edges: Partial<Record<ContinuumEvent, NodeState>>]
> = [
	["proposed", { phase: "proposed" }, { ACTIVATE: { phase: "active" } }],
	[
		"active",
		{ phase: "active" },
		{ HOLD: heldActive, BLOCK: heldActive, GATE: { phase: "gated" }, LAND: { phase: "landed" } },
	],
	[
		"gated",
		{ phase: "gated" },
		{ GATE_APPROVE: { phase: "active" }, GATE_REJECT: heldGated, HOLD: heldGated, BLOCK: heldGated },
	],
	["held from active", heldActive, { RESUME: { phase: "active" }, REPROPOSE: { phase: "proposed" } }],
	["held from gated", heldGated, { RESUME: { phase: "gated" }, REPROPOSE: { phase: "proposed" } }],
	["landed", { phase: "landed" }, {}],
];

describe("phase statechart", () => {
	it.each(DESIGN.flatMap(([name, node, edges]) => EVENTS.map(event => [name, event, node, edges[event]] as const)))(
		"%s on %s",
		(_name, event, node, expected) => {
			expect(step(node, event, "evidence")).toEqual(
				expected
					? { ok: true, node: expected }
					: { ok: false, reason: `${event} is not allowed from ${node.phase}` },
			);
		},
	);

	it.each([undefined, null, false, ""])("refuses to land on %p as evidence", evidence => {
		expect(step({ phase: "active" }, "LAND", evidence)).toEqual({ ok: false, reason: "LAND needs evidence" });
	});

	it.each([0, true, "log", {}])("lands on %p as evidence", evidence => {
		expect(step({ phase: "active" }, "LAND", evidence)).toEqual({ ok: true, node: { phase: "landed" } });
	});

	it("names the refused phase, not the missing evidence, where LAND has no edge", () => {
		const gated: Phase = "gated";
		expect(step({ phase: gated }, "LAND")).toEqual({ ok: false, reason: "LAND is not allowed from gated" });
	});
});
