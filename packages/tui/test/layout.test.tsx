/** @jsxImportSource @swcstudio/continuum-tui */
import { expect, test } from "bun:test";
import { signal, type UiNode } from "@swcstudio/continuum-tui";
import { staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { renderBlock } from "@swcstudio/continuum-tui/term/render";
import { PLAIN_THEME } from "@swcstudio/continuum-tui/theme/plain";

test("renderBlock reuses its layout until the text changes", () => {
	const text = signal("before");
	const node = (<text>{text}</text>) as UiNode;
	const env = staticEnvironment(PLAIN_THEME);
	const draw = () => renderBlock(node, 20, { env });
	const first = draw();
	expect(draw()).toBe(first);
	text.set("after");
	expect(draw().rows).toEqual(["after"]);
});
