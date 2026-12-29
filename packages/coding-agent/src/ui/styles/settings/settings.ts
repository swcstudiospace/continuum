/** Settings window looks: the status-line preview and editors without a page control. */
import "../forms";
import { type Block, defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { styledText } from "@swcstudio/continuum-tui/term/painters/layout";
import { truncate } from "@swcstudio/continuum-tui/text/width";
import type { TspSpan } from "@swcstudio/continuum-wire";
import { each } from "@swcstudio/continuum-kernel/unfold";

/** Terminal facts of the preview child. */
interface PreviewTerm {
	readonly line?: readonly TspSpan[];
}

defineRolePainter("col", "continuum.prefs.preview.status", (node, cx): Block => {
	const line = (node.props() as { term?: PreviewTerm }).term?.line;
	if (line) return { rows: [truncate(styledText(cx.theme, line), cx.width)] };
	const rows: string[] = [];
	each(node.children(), child => {
		rows.push(...cx.paint(child, cx.width).rows);
	});
	return { rows };
});

defineRolePainter("col", "continuum.prefs.editor", (node, cx): Block => {
	const rows: string[] = [];
	each(node.children(), child => {
		rows.push(...cx.paint(child, cx.width).rows);
	});
	return { rows };
});
