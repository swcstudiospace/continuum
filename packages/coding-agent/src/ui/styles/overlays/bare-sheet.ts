/** `continuum.sheet.bare`: a frameless sheet whose children draw their own look, centered vertically on the whole screen. */
import { type Block, defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { stackChildren } from "./frameless";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

defineRolePainter("overlay", "continuum.sheet.bare", (node, cx): Block => {
	// The sheet owns its whole width: cells a row leaves are blank, not what lies under it.
	const { rows, hits, cursor } = stackChildren(node, cx, true);
	if (cx.height === undefined) return cursor ? { rows, hits, cursor } : { rows, hits };
	rows.length = Math.min(rows.length, cx.height);
	const lead = Math.floor((cx.height - rows.length) / 2);
	rows.unshift(...Array.from({ length: lead }, () => ""));
	{
		const spin = (budget: number): Break | undefined => {
			if (!(rows.length < cx.height!)) return BREAK;
			rows.push("");
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	const placed = hits.map(hit => ({ ...hit, row: hit.row + lead }));
	return cursor ? { rows, hits: placed, cursor: { row: cursor.row + lead, col: cursor.col } } : { rows, hits: placed };
});
