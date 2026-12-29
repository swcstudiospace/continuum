/** The move dialog: a `Move to directory` box with the path field, the suggestions and the key hints. */
import { type Block, defineRolePainter, EMPTY_BLOCK } from "@swcstudio/continuum-tui/term/paint";
import { styledText } from "@swcstudio/continuum-tui/term/painters/layout";
import { inputLine } from "@swcstudio/continuum-tui/term/painters/prefs";
import { truncate } from "@swcstudio/continuum-tui/text/width";
import type { TspCardProps, TspInputProps, TspItemProps, TspListProps } from "@swcstudio/continuum-wire";
import { keyLabel } from "../../keys/hints";
import { bindingGlyph, boxRows, plainText, propsOf, selectNavGlyphs } from "./common";
import { findNode } from "../../node-tree";
import { each } from "@swcstudio/continuum-kernel/unfold";

defineRolePainter("card", "continuum.dialog.move", (node, cx): Block => {
	const theme = cx.theme;
	if (cx.width < 6) return EMPTY_BLOCK;
	const inner = cx.width - 4;
	const input = findNode(node, child => child.kind === "input");
	const field = input ? propsOf<TspInputProps>(input) : {};
	const text = field.text ?? "";
	const prompt = theme.fg("dim", "Path: ");
	const content = [
		`${prompt}${inputLine(text, field.cursor ?? text.length, Math.max(1, inner - 6), "").trimEnd()}`,
		"",
	];
	const list = findNode(node, child => child.kind === "list");
	const listProps = list ? propsOf<TspListProps>(list) : {};
	const items = list?.children() ?? [];
	if (items.length === 0) {
		if (listProps.empty) content.push(truncate(styledText(theme, listProps.empty), inner, "…"));
	}
	each(items, item => {
		const label = plainText(propsOf<TspItemProps>(item).label);
		content.push(
			item.key() === listProps.selected
				? `${theme.fg("accent", "▶ ")}${theme.fg("accent", truncate(label, inner - 2, "…"))}`
				: `  ${theme.fg("text", truncate(label, inner - 2, "…"))}`,
		);
	});
	content.push(
		"",
		truncate(
			theme.fg(
				"dim",
				`Type to filter · ${selectNavGlyphs(theme)} navigate · ${keyLabel(theme, "tab")} accept · ${bindingGlyph("tui.select.confirm", "enter", theme)} confirm · ${bindingGlyph("tui.select.cancel", "escape", theme)} cancel`,
			),
			inner,
			"…",
		),
	);
	return { rows: boxRows(theme, plainText(propsOf<TspCardProps>(node).head), content, cx.width) };
});
