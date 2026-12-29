/** `propose`: the status head, then the body's text rows. */
import type { UiNode } from "@swcstudio/continuum-tui";
import type { Block, PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { styledText } from "@swcstudio/continuum-tui/term/painters/layout";
import { wrap } from "@swcstudio/continuum-tui/text/width";
import { nodeText, splitLabel, stillMark } from "./agent-common";
import { defineToolLook, toolProps } from "./look";
import { each } from "@swcstudio/continuum-kernel/unfold";

function paintPropose(node: UiNode, cx: PaintContext): Block {
	const props = toolProps(node);
	const theme = cx.theme;
	const { title, rest } = splitLabel(props.title);
	const subject = rest.length > 0 ? `: ${styledText(theme, rest)}` : "";
	const rows = wrap(`${stillMark(theme, props)} ${theme.fg("accent", title)}${subject}`, cx.width);
	each(node.children(), child => {
		rows.push(...wrap(nodeText(theme, child), cx.width));
	});
	return { rows };
}

defineToolLook("propose", { paint: paintPropose });
