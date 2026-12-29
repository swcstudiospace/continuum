/** Deferred command preview (`col` `continuum.hud.deferred`): the queued panels capped to a row budget, then a dim note. */
import type { UiNode } from "@swcstudio/continuum-tui";
import { type Block, defineRolePainter, EMPTY_BLOCK, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { truncate } from "@swcstudio/continuum-tui/text/width";
import { keyLabel } from "../../keys/hints";
import { type DeferredCommandModel, queuedOutputs } from "../../dock/deferred";
import { termOf } from "../messages/fill";
import { each } from "@swcstudio/continuum-kernel/unfold";

function paintDeferred(node: UiNode, cx: PaintContext): Block {
	const model = termOf<{ deferred: DeferredCommandModel }>(node).deferred;
	const panels = node.children()[0];
	if (!model || !panels) return EMPTY_BLOCK;
	const rows: string[] = [];
	each(panels.children(), child => {
		rows.push(...cx.paint(child, cx.width).rows);
	});
	const queued = queuedOutputs(model.commands());
	const maxRows = model.maxRows();
	const hide = `${keyLabel(cx.theme, model.dismissKey())} to hide`;
	const dim = (text: string): string => truncate(cx.theme.fg("dim", text), cx.width);
	if (rows.length <= maxRows)
		return {
			rows: ["", ...rows, dim(`${queued} — repeated in the transcript when the agent pauses · ${hide}`)],
		};
	const shown = rows.slice(0, Math.max(1, maxRows - 1));
	const hidden = rows.length - shown.length;
	return {
		rows: ["", ...shown, dim(`… ${hidden} more rows — ${queued} shown in full when the agent pauses · ${hide}`)],
	};
}

defineRolePainter("col", "continuum.hud.deferred", paintDeferred);
