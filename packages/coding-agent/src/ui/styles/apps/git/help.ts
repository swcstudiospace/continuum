/** `continuum.app.git.help`: the git app's shortcuts sheet, grouped key/description rows cut to the width. */
import { defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { padTo, truncate, visibleWidth } from "@swcstudio/continuum-tui/text/width";
import type { GitShortcutGroup } from "../../../apps/git/help";
import { keyLabel } from "../../../keys/hints";
import { termOf } from "../../panels/common";
import { each } from "@swcstudio/continuum-kernel/unfold";

defineRolePainter("col", "continuum.app.git.help", (node, cx) => {
	const theme = cx.theme;
	const source = termOf<{ groups: readonly GitShortcutGroup[] }>(node).groups ?? [];
	const groups = source.map(group => ({
		head: group.title,
		rows: group.rows.map(row => ({ keys: row.keys.map(key => keyLabel(theme, key)).join(" "), does: row.label })),
	}));
	const keyWidth = Math.max(0, ...groups.flatMap(group => group.rows.map(row => visibleWidth(row.keys)))) + 2;
	const limit = Math.max(1, cx.width - 1);
	const fit = (text: string): string => ` ${truncate(text, limit, theme.symbols.ellipsis)}`;
	const rows = [fit(theme.style("strong", "Keyboard shortcuts"))];
	each(groups, group => {
		rows.push("");
		rows.push(fit(theme.fg("muted", group.head)));
		each(group.rows, row => {
			const keys = theme.fg("accent", row.keys);
			rows.push(fit(`  ${padTo(keys, keyWidth)}${row.does}`));
		});
	});
	rows.push("", fit(theme.fg("dim", `${keyLabel(theme, "escape")} close`)));
	return { rows };
});
