/** Covering dock slot (`col` `continuum.dock.covering`): children drawn over the live transcript instead of taking room from it. */
import { defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { stack } from "@swcstudio/continuum-tui/term/painters/layout";

defineRolePainter("col", "continuum.dock.covering", (node, cx) => {
	const block = stack(
		node.children().map(child => cx.paint(child, cx.width, cx.height)),
		0,
	);
	return block.rows.length > 0 ? { ...block, covering: block.rows.length } : block;
});
