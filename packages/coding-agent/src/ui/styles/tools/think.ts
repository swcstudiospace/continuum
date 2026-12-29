/** `think`: the reasoning as Markdown in the thinking face, one cell in; nothing while empty. */
import type { UiNode } from "@swcstudio/continuum-tui";
import { type Block, EMPTY_BLOCK, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { renderMarkdown } from "@swcstudio/continuum-tui/text/markdown/index";
import { defineToolLook } from "./look";

function paintThink(node: UiNode, cx: PaintContext): Block {
	const md = node.children().find(child => child.kind === "md");
	const text = (md?.props() as { text?: string } | undefined)?.text ?? "";
	if (!text.trim()) return EMPTY_BLOCK;
	return {
		rows: renderMarkdown(text, cx.width, {
			theme: cx.theme,
			paddingX: 1,
			textStyle: "muted em",
		}),
	};
}

defineToolLook("think", { paint: paintThink, margin: true });
