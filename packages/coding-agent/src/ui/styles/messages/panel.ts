/** Transcript containers: `continuum.transcript` blocks set off by blank rows, `continuum.activity` stacked, `continuum.panel` sections. */
import type { UiNode } from "@swcstudio/continuum-tui";
import { type Block, defineRolePainter, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { stack } from "@swcstudio/continuum-tui/term/painters/layout";
import { stripEscapes } from "@swcstudio/continuum-tui/text/ansi";
import { replaceTabs, wrap } from "@swcstudio/continuum-tui/text/width";
import { propsOf, termOf } from "./fill";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** A block's rows; bare `text` and `md` blocks one cell in from both edges. */
export function blockRows(cx: PaintContext, node: UiNode): readonly string[] {
	const bare = (node.kind === "text" || node.kind === "md") && propsOf<{ role: string }>(node).role === undefined;
	if (!bare) return cx.paint(node, cx.width).rows;
	return cx.paint(node, Math.max(1, cx.width - 2)).rows.map(row => ` ${row}`);
}

function blank(row: string): boolean {
	return stripEscapes(row).trim() === "";
}

/** `rows` without leading and trailing blank rows. */
function trimBlankEdges(rows: readonly string[]): readonly string[] {
	let start = 0;
	let end = rows.length;
	{
		const spin = (budget: number): Break | undefined => {
			if (!(start < end && blank(rows[start]!))) return BREAK;
			start++;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	{
		const spin2 = (budget2: number): Break | undefined => {
			if (!(end > start && blank(rows[end - 1]!))) return BREAK;
			end--;
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	return rows.slice(start, end);
}

function paintTranscript(node: UiNode, cx: PaintContext): Block {
	const rows: string[] = [];
	let previousCompact = false;
	each(node.children(), child => {
		const block = trimBlankEdges(blockRows(cx, child));
		if (block.length === 0) return;
		const compact = termOf<{ compact: boolean }>(child).compact === true;
		if (rows.length > 0 && !(compact && previousCompact)) rows.push("");
		rows.push(...block);
		previousCompact = compact;
	});
	return { rows };
}

function paintActivity(node: UiNode, cx: PaintContext): Block {
	return { rows: node.children().flatMap(child => blockRows(cx, child)) };
}

function paintPanel(node: UiNode, cx: PaintContext): Block {
	const rows: string[] = [""];
	each(node.children(), child => {
		if (propsOf<{ role: string }>(child).role === "continuum.panel.footer") {
			const footer = termOf<{ footer: string }>(child).footer ?? "";
			rows.push(...wrap(replaceTabs(footer), cx.width));
			return;
		}
		const section = stack(
			child.children().map(member => ({ rows: blockRows(cx, member) })),
			0,
		);
		if (section.rows.length === 0) return;
		rows.push(...section.rows, "");
	});
	return { rows };
}

defineRolePainter("col", "continuum.transcript", paintTranscript);
defineRolePainter("col", "continuum.activity", paintActivity);
defineRolePainter("col", "continuum.panel", paintPanel);
