/** The bordered loader: ruled top and bottom around the spinner, the muted message and key hints. */
import { type Block, defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { wrap } from "@swcstudio/continuum-tui/text/width";
import type { TspTextProps } from "@swcstudio/continuum-wire";
import { terminalPaddingX } from "../terminal-padding";
import { activityFrame, hintText, plainText, propsOf, roleOf, rule } from "./common";
import { findNode } from "../../node-tree";
import { each } from "@swcstudio/continuum-kernel/unfold";

defineRolePainter("card", "continuum.hook.loader", (node, cx): Block => {
	const theme = cx.theme;
	const message = findNode(node, child => child.kind === "text" && child.key() === "message");
	const text = message ? plainText(propsOf<TspTextProps>(message).spans) : "";
	const hints = findNode(node, child => roleOf(child) === "continuum.overlay.hints");
	const paddingX = terminalPaddingX();
	const pad = " ".repeat(paddingX);
	const inner = Math.max(1, cx.width - 2 * paddingX);
	const head = `${theme.fg("accent", activityFrame(cx))} ${theme.fg("muted", text)}`;
	const rows = [rule(theme, "border", cx.width), ""];
	each(wrap(head, inner), row => {
		rows.push(pad + row);
	});
	if (hints) {
		rows.push("");
		each(wrap(theme.fg("muted", hintText(hints)), inner), row => {
			rows.push(pad + row);
		});
	}
	rows.push("", rule(theme, "border", cx.width));
	return { rows };
});
