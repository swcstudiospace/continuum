/** @jsxImportSource @swcstudio/continuum-tui */
/** Snapshots of the phase panel and the phase tag on tool cards, under the Continuum theme. */
import { describe, expect, test } from "bun:test";
import { createRoot, type JSXNode, jsx, resolveChildren, type UiNode } from "@swcstudio/continuum-tui";
import { paintNode, staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { renderBlock } from "@swcstudio/continuum-tui/term/render";
import { stripEscapes } from "@swcstudio/continuum-tui/text/ansi";
import { visibleWidth } from "@swcstudio/continuum-tui/text/width";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import { Cosmo } from "@swcstudio/continuum-kernel/cosmo/index";
import { ContinuumBoard, toolPhases } from "../../../src/continuum/board";
import { PhaseHud } from "../../../src/ui/dock";
import "../../../src/ui/tools";
import { ToolBlock, ToolCall } from "../../../src/ui/transcript/tool-block";
import "../../../src/ui/styles/tools";

const env = staticEnvironment(loadThemeSync("continuum"), { now: 1_700_000_000_000 });

function paint(factory: () => JSXNode, width: number): string[] {
	return createRoot(dispose => {
		try {
			const root: UiNode | undefined = resolveChildren(factory())()[0];
			const rows = root ? paintNode(env, root, width).rows : [];
			return rows.map(row => stripEscapes(row).trimEnd());
		} finally {
			dispose();
		}
	});
}

/** A board with a landed read, a running eval with its grep, a held edit and a bash waiting to be asked. */
function board(): ContinuumBoard {
	const phases = new ContinuumBoard();
	phases.enabled.set(true);
	const cosmo = new Cosmo("s", record => phases.apply(record));
	const call = (id: string, tool: string, parent?: string) => {
		const node = cosmo.open(`call:${id}`);
		node.advance("ACTIVATE", { tool, ...(parent && { parent: `call:${parent}` }) });
		return node;
	};
	call("1", "read").advance("LAND", undefined, true);
	call("2", "eval");
	call("3", "grep", "2");
	call("4", "edit").advance("BLOCK", { reason: "plan mode" });
	call("5", "bash").advance("GATE", { reason: "Wanda: ask" });
	return phases;
}

describe("phase panel", () => {
	test("lists every phase with the asked call against the prompt", () => {
		const phases = board();
		phases.asking.set("5");
		expect(paint(() => <PhaseHud board={phases} />, 80)).toMatchSnapshot();
	});

	test("cuts rows to a narrow terminal and keeps the answer note", () => {
		const phases = board();
		phases.asking.set("5");
		const rows = paint(() => <PhaseHud board={phases} />, 34);
		expect(rows.every(row => visibleWidth(row) <= 34)).toBe(true);
		expect(rows.at(-1)).toContain("answer below");
		expect(rows).toMatchSnapshot();
	});

	test("folds to its header on a short terminal, keeping the asked call", () => {
		const phases = board();
		phases.compact.set(true);
		expect(paint(() => <PhaseHud board={phases} />, 80)).toHaveLength(2);
		phases.asking.set("5");
		expect(paint(() => <PhaseHud board={phases} />, 80)).toMatchSnapshot();
	});

	test("draws nothing while off", () => {
		const phases = board();
		phases.enabled.set(false);
		expect(paint(() => <PhaseHud board={phases} />, 80)).toEqual([]);
	});
});

describe("phase tag on tool cards", () => {
	/** The card's rows at `width` while `phases` is the interface's board. */
	function card(phases: ContinuumBoard | undefined, width: number): string[] {
		const call = new ToolCall({
			id: "5",
			name: "read",
			args: { path: "packages/coding-agent/src/continuum/board.ts" },
		});
		call.setArgsComplete();
		call.updateResult({ content: [{ type: "text", text: "output" }] }, false);
		toolPhases.set(phases);
		try {
			return createRoot(dispose => {
				try {
					return resolveChildren(jsx(ToolBlock, { call }))().flatMap(node =>
						renderBlock(node, width, { env }).rows.map(row => stripEscapes(row).trimEnd()),
					);
				} finally {
					dispose();
				}
			});
		} finally {
			toolPhases.set(undefined);
			call.dispose();
		}
	}

	test("ends the first drawn row in the call's phase, within the width", () => {
		for (const width of [100, 40]) {
			const rows = card(board(), width);
			const heading = rows.find(row => row.trim() !== "")!;
			expect(heading).toMatch(/▲ gated( ╮)?$/);
			expect(rows.every(row => visibleWidth(row) <= width)).toBe(true);
		}
	});

	test("changes nothing else, and nothing at all while off", () => {
		const off = card(undefined, 100);
		const phases = board();
		phases.enabled.set(false);
		expect(card(phases, 100)).toEqual(off);
		const on = card(board(), 100);
		const at = off.findIndex(row => row.trim() !== "");
		expect(on.filter((_, index) => index !== at)).toEqual(off.filter((_, index) => index !== at));
		expect(on).toMatchSnapshot();
	});
});
