/**
 * Terminal look of the phase panel (`col` `continuum.hud.phases`): a blank row,
 * a bold accent `CONTINUUM` with the count of each phase, then one row per
 * listed call hung on tree branches: the phase glyph in its color, the tool,
 * the phase, a dim reason and, on the call being asked about, a warning
 * `← answer below`. Rows are cut to the width, never wrapped. A compact board
 * draws the header only, unless a call is being asked about.
 */
import type { UiNode } from "@swcstudio/continuum-tui";
import { type Block, defineRolePainter, EMPTY_BLOCK, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { replaceTabs, truncate } from "@swcstudio/continuum-tui/text/width";
import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import type { ContinuumBoard, PhaseRow, PhaseWindow } from "../../../continuum/board";
import { ASKING_NOTE, countedPhases, PHASE_LOOK, rowReason, rowTool } from "../../dock/phases";
import { termOf } from "../messages/fill";
import { terminalPaddingX } from "../terminal-padding";

function headerRow(theme: Theme, view: PhaseWindow): string {
	const title = theme.style("strong", theme.fg("accent", "CONTINUUM"));
	const counts = countedPhases(view.counts).map(phase => {
		const look = PHASE_LOOK[phase];
		return theme.fg(look.color, `${theme.symbols.symbol(look.symbol)} ${view.counts[phase]} ${phase}`);
	});
	return `${title}  ${counts.join(theme.fg("dim", " · "))}`;
}

function callRow(theme: Theme, row: PhaseRow, last: boolean): string {
	const look = PHASE_LOOK[row.node.phase];
	const branch = theme.symbols.symbol(last ? "tree.last" : "tree.branch");
	const lead = `${"   ".repeat(row.depth)}${theme.fg("dim", branch)} `;
	const glyph = theme.fg(look.color, theme.symbols.symbol(look.symbol));
	const reason = rowReason(row);
	const why = reason ? theme.fg("dim", ` — ${replaceTabs(reason)}`) : "";
	const asked = row.asking ? ` ${theme.style("strong", theme.fg("warning", `← ${ASKING_NOTE}`))}` : "";
	// The note goes before the reason, so a narrow row cuts the reason and keeps the note.
	return `${lead}${glyph} ${replaceTabs(rowTool(row))} ${theme.fg(look.color, row.node.phase)}${asked}${why}`;
}

/** The panel's rows at `width` (see the module docs). */
export function phaseHudRows(theme: Theme, view: PhaseWindow, width: number, compact: boolean): string[] {
	const paddingX = terminalPaddingX();
	const pad = " ".repeat(paddingX);
	const room = Math.max(1, width - 2 * paddingX);
	const listed = compact ? view.rows.filter(row => row.asking) : view.rows;
	const rows = ["", `${pad}${truncate(headerRow(theme, view), room)}`];
	listed.forEach((row, index) => {
		const last = index === listed.length - 1 && (compact || view.more === 0);
		rows.push(`${pad}${truncate(callRow(theme, row, last), room)}`);
	});
	if (!compact && view.more > 0) {
		const more = `${theme.fg("dim", theme.symbols.symbol("tree.last"))} ${theme.fg("muted", `… ${view.more} more open`)}`;
		rows.push(`${pad}${truncate(more, room)}`);
	}
	return rows;
}

function paintPhaseHud(node: UiNode, cx: PaintContext): Block {
	const board = termOf<{ board: ContinuumBoard }>(node).board;
	const view = board?.window();
	if (!board || !view) return EMPTY_BLOCK;
	return { rows: phaseHudRows(cx.theme, view, cx.width, board.compact()) };
}

defineRolePainter("col", "continuum.hud.phases", paintPhaseHud);
