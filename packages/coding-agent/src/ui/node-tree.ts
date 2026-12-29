import type { UiNode } from "@swcstudio/continuum-tui";
import { type Returned, first, returning } from "@swcstudio/continuum-kernel/unfold";

/** The first node (depth-first, `node` included) passing `test`. */
export function findNode(node: UiNode, test: (node: UiNode) => boolean): UiNode | undefined {
	if (test(node)) return node;
	{
		const walked = first(node.children(), (child): Returned<UiNode | undefined> | undefined => {
			const hit = findNode(child, test);
			if (hit) return returning(hit);
		});
		if (walked) return walked.value;
	}
	return undefined;
}
