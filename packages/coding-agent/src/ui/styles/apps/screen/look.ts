/** `omp.app.screen`: a fullscreen app's frameless overlay, children stacked and padded to the screen's height. */
import { type Block, defineRolePainter } from "@oh-my-pi/pi-tui/term/paint";
import { stackChildren } from "../../overlays/frameless";
import { type Break, BREAK, unfold } from "@oh-my-pi/pi-continuum/unfold";

defineRolePainter("overlay", "omp.app.screen", (node, cx): Block => {
	const { rows, hits, cursor } = stackChildren(node, cx, false);
	if (cx.height !== undefined) {
		{
			const spin = (budget: number): Break | undefined => {
				if (!(rows.length < cx.height!)) return BREAK;
				rows.push("");
				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		rows.length = cx.height;
	}
	return cursor ? { rows, hits, cursor } : { rows, hits };
});
