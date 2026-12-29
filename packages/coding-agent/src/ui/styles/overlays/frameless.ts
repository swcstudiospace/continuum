/** Children layout the frameless overlays (`continuum.app.screen`, `continuum.sheet.bare`) share. */
import type { UiNode } from "@swcstudio/continuum-tui";
import type { Block, Hit, PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { padTo } from "@swcstudio/continuum-tui/text/width";
import { each } from "@swcstudio/continuum-kernel/unfold";

/** Painted children stacked top to bottom, hits and cursor in the stack's coordinates. */
export interface StackedChildren {
	readonly rows: string[];
	readonly hits: Hit[];
	readonly cursor: Block["cursor"];
}

/**
 * Paint `node`'s children at the full width, top to bottom: a single child gets the whole height, several share
 * it at natural height. `padRows` pads each row to the width so cells a child leaves are blank.
 */
export function stackChildren(node: UiNode, cx: PaintContext, padRows: boolean): StackedChildren {
	const rows: string[] = [];
	const hits: Hit[] = [];
	let cursor: Block["cursor"];
	const children = node.children();
	each(children, child => {
		const block = cx.paint(child, cx.width, children.length === 1 ? cx.height : undefined);
		const at = rows.length;
		if (block.cursor) cursor = { row: block.cursor.row + at, col: block.cursor.col };
		each(block.hits ?? [], hit => {
			hits.push({ ...hit, row: hit.row + at });
		});
		if (padRows)
			each(block.rows, row => {
				rows.push(padTo(row, cx.width));
			});
		else rows.push(...block.rows);
	});
	return { rows, hits, cursor };
}
