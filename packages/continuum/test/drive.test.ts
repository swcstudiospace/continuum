import { describe, expect, it } from "bun:test";
import { drive } from "@swcstudio/continuum-kernel/drive";
import { type ContinuumEvent, type NodeState, PROPOSED, step } from "@swcstudio/continuum-kernel/machine";

type Count = { readonly phase: "count"; readonly n: number } | { readonly phase: "done"; readonly n: number };

describe("drive", () => {
	it("moves through phases until one lands, observing each transition", async () => {
		const seen: string[] = [];
		const result = await drive<Count, number>(
			{
				count: state => ({
					next: state.n < 3 ? { phase: "count", n: state.n + 1 } : { phase: "done", n: state.n },
				}),
				done: state => ({ land: state.n * 10 }),
			},
			{ phase: "count", n: 0 },
			(from, to) => seen.push(`${from.phase}:${from.n}>${to.phase}`),
		);
		expect(result).toBe(30);
		expect(seen).toEqual(["count:0>count", "count:1>count", "count:2>count", "count:3>done"]);
	});

	it("rejects with a phase's error", async () => {
		await expect(
			drive<{ readonly phase: "go" }, void>(
				{
					go: () => {
						throw new Error("phase failed");
					},
				},
				{ phase: "go" },
			),
		).rejects.toThrow("phase failed");
	});
});

/** Applies events in order; returns the phase trail or the first refusal. */
function walk(events: readonly ContinuumEvent[], evidence?: unknown): string[] {
	let node: NodeState = PROPOSED;
	return events.map(event => {
		const result = step(node, event, evidence);
		if (!result.ok) return result.reason;
		node = result.node;
		return node.phase;
	});
}

describe("step", () => {
	it("gates, rejects, and resumes a held node at its recorded origin", () => {
		expect(walk(["ACTIVATE", "GATE", "GATE_REJECT", "RESUME", "GATE_APPROVE", "LAND"], "ok")).toEqual([
			"active",
			"gated",
			"held",
			"gated",
			"active",
			"landed",
		]);
	});

	it("never leaves landed, and lands only with evidence", () => {
		expect(walk(["ACTIVATE", "LAND"])).toEqual(["active", "LAND needs evidence"]);
		expect(walk(["ACTIVATE", "LAND", "RESUME"], "ok")).toEqual([
			"active",
			"landed",
			"RESUME is not allowed from landed",
		]);
	});
});
