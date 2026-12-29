/** `continuum.viewer.frame`: a debug viewer's rounded box of header rows, a scrollable body window and footer rows. */
import type { UiKind, UiNode } from "@swcstudio/continuum-tui";
import type { MouseEvent } from "@swcstudio/continuum-tui/driver/contract";
import { type Block, defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { boxBottom, boxRow, boxRule, boxTop, scrollbar } from "@swcstudio/continuum-tui/term/painters/picker";
import { padTo, truncate } from "@swcstudio/continuum-tui/text/width";
import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import { defineRoleWidget } from "@swcstudio/continuum-tui/term/widgets";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** The terminal role of a viewer frame's `canvas`. */
export const FRAME_ROLE = "continuum.viewer.frame";

/** One resolved frame: content rows and the body window. */
export interface ViewerFrameLayout {
	readonly title: string;
	readonly header: readonly string[];
	readonly body: readonly string[];
	/** First body row shown. */
	readonly top: number;
	readonly bodyHeight: number;
	readonly footer: readonly string[];
}

/** The frame's rows at `width`. */
export function paintViewerFrame(theme: Theme, layout: ViewerFrameLayout, width: number): string[] {
	const inner = Math.max(0, width - 4);
	const ellipsis = theme.symbols.ellipsis;
	const line = (text: string): string => boxRow(theme, width, truncate(text, inner, ellipsis));
	const rows = [boxTop(theme, width, layout.title)];
	each(layout.header, header => {
		rows.push(line(header));
	});
	rows.push(boxRule(theme, width));
	const total = layout.body.length;
	const overflow = total > layout.bodyHeight;
	const bar = overflow ? scrollbar(theme, total, layout.top, layout.bodyHeight) : undefined;
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < layout.bodyHeight)) return BREAK;
			const text = layout.body[layout.top + i] ?? "";
			if (!bar) rows.push(line(text));
			else rows.push(boxRow(theme, width, `${padTo(truncate(text, inner - 1, ellipsis), inner - 1)}${bar[i]}`));

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	rows.push(boxRule(theme, width));
	each(layout.footer, footer => {
		rows.push(line(footer));
	});
	rows.push(boxBottom(theme, width));
	return rows;
}

defineRolePainter("canvas", FRAME_ROLE, (node: UiNode, cx) => {
	const frame = (node.props() as { term?: { frame?: { layout(width: number): ViewerFrameLayout } } }).term?.frame;
	return { rows: frame ? paintViewerFrame(cx.theme, frame.layout(cx.width), cx.width) : [] };
});

/** A debug viewer model carried as `term.viewer`: its frame and pointer handling. */
interface ViewerModel {
	readonly frame: { layout(width: number): ViewerFrameLayout };
	mouse(row: number, mouse: MouseEvent): boolean;
}

/** Draws `term.viewer`'s frame for `kind` nodes of `role`; pointer events anywhere on it go to the viewer. */
export function defineViewerRole(kind: UiKind, role: string): void {
	const viewerOf = (node: UiNode) => (node.props() as { term?: { viewer?: ViewerModel } }).term?.viewer;
	defineRolePainter(kind, role, (node, cx): Block => {
		const viewer = viewerOf(node);
		if (!viewer) return { rows: [] };
		const rows = paintViewerFrame(cx.theme, viewer.frame.layout(cx.width), cx.width);
		return { rows, hits: [{ row: 0, col: 0, width: cx.width, height: rows.length, node }] };
	});
	defineRoleWidget(kind, role, { mouse: (node, mouse, at) => viewerOf(node)?.mouse(at.row, mouse) ?? false });
}
