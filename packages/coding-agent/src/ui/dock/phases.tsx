/** @jsxImportSource @swcstudio/continuum-tui */
/**
 * The phase panel (`continuum.interface`): the session's graph docked right
 * against the composer, so the call being asked about sits on its approval
 * prompt.
 *
 * A header counts the calls in each phase. Under it one row per listed call:
 * its phase glyph, tool and phase, why it was gated or held, and which one the
 * open prompt answers. Short terminals keep the header only.
 */
import type { JSXNode } from "@swcstudio/continuum-tui";
import type { Phase } from "@swcstudio/continuum-kernel/machine";
import type { TspSpan, TspTreeNode } from "@swcstudio/continuum-wire";
import { type ContinuumBoard, oneLine, type PhaseCounts, type PhaseRow, type PhaseWindow } from "../../continuum/board";
import "../styles/dock";

/** Glyph and theme color of each phase, shared by the panel and the tool cards. */
export const PHASE_LOOK: Readonly<
	Record<Phase, { readonly symbol: string; readonly color: "dim" | "accent" | "warning" | "error" | "success" }>
> = {
	proposed: { symbol: "status.shadowed", color: "dim" },
	active: { symbol: "status.running", color: "accent" },
	gated: { symbol: "status.warning", color: "warning" },
	held: { symbol: "status.aborted", color: "error" },
	landed: { symbol: "status.success", color: "success" },
};

/** Phases in the order the header counts them. */
export const PHASE_ORDER: readonly Phase[] = ["active", "gated", "held", "proposed", "landed"];

/** Longest reason a row shows. */
const MAX_REASON = 80;

/** What a call waiting on the open prompt says. */
export const ASKING_NOTE = "answer below";

export function countedPhases(counts: PhaseCounts): readonly Phase[] {
	return PHASE_ORDER.filter(phase => counts[phase] > 0);
}

/** The tool of a row, safe to draw. */
export function rowTool(row: PhaseRow): string {
	return oneLine(row.node.tool ?? "?");
}

/** Why a waiting call waits; finished and running calls say nothing. */
export function rowReason(row: PhaseRow): string | undefined {
	const { phase, reason } = row.node;
	if (reason === undefined || (phase !== "gated" && phase !== "held")) return undefined;
	// The cut may split a surrogate pair.
	return oneLine(reason).slice(0, MAX_REASON).toWellFormed();
}

function rowLabel(row: PhaseRow): TspSpan[] {
	const { color } = PHASE_LOOK[row.node.phase];
	const label: TspSpan[] = [{ t: rowTool(row) }, { t: ` ${row.node.phase}`, s: color }];
	const reason = rowReason(row);
	if (reason) label.push({ t: ` — ${reason}`, s: "dim" });
	if (row.asking) label.push({ t: ` ← ${ASKING_NOTE}`, s: "warning strong" });
	return label;
}

/** The listed calls as tree nodes: a call dispatched by another hangs under it. */
export function phaseTreeNodes(view: PhaseWindow): TspTreeNode[] {
	const roots: TspTreeNode[] = [];
	const path: (TspTreeNode & { children?: TspTreeNode[] })[] = [];
	view.rows.forEach(row => {
		const node: TspTreeNode & { children?: TspTreeNode[] } = {
			id: row.node.id,
			label: rowLabel(row),
			icon: row.node.phase === "landed" ? "check" : "circle",
		};
		path.length = row.depth;
		const parent = path.at(-1);
		if (parent) {
			parent.children = [...(parent.children ?? []), node];
			parent.open = true;
		} else {
			roots.push(node);
		}
		path.push(node);
	});
	if (view.more > 0) roots.push({ id: "more", label: [{ t: `… ${view.more} more open`, s: "muted" }] });
	return roots;
}

export function PhaseHud(props: { readonly board: ContinuumBoard }): JSXNode {
	const board = props.board;
	return () => {
		const view = board.window();
		if (!view) return undefined;
		const header: TspSpan[] = [{ t: "CONTINUUM", s: "accent strong" }];
		countedPhases(view.counts).forEach(phase => {
			header.push({ t: `  ${view.counts[phase]} ${phase}`, s: PHASE_LOOK[phase].color });
		});
		return (
			<col key="phases" role="continuum.hud.phases" term={{ board }}>
				<text spans={header} />
				<tree nodes={phaseTreeNodes(view)} />
			</col>
		);
	};
}
