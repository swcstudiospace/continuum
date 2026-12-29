/**
 * Pictures of side answers in a terminal. Image protocols need whole rows, and a side answer sits behind a rail or
 * in a box: its text holds a ` ▣ <name>` note (`continuum.btw.figure`), and the pictures follow below it on full rows.
 */
import type { UiNode } from "@swcstudio/continuum-tui";
import { defineRolePainter, EMPTY_BLOCK, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { type Picture, pictureRows } from "@swcstudio/continuum-tui/term/painters/image";
import type { EmbedTerm } from "../../transcript/figures/embed";
import { paintEmbed } from "../figures/figure";
import { propsOf, roleOf, termOf } from "./common";
import { BREAK, each, first } from "@swcstudio/continuum-kernel/unfold";

/** The picture `node` holds once loaded: an image, or a page's captured still. */
function pictureOf(node: UiNode): Picture | undefined {
	const picture = termOf<EmbedTerm>(node).still ?? propsOf<Picture>(node);
	return picture.blob && picture.w && picture.h ? picture : undefined;
}

defineRolePainter("col", "continuum.btw.figure", (node, cx) => {
	const [figure] = node.children();
	if (!figure) return EMPTY_BLOCK;
	if (!cx.images || !pictureOf(figure)) return cx.paint(figure, cx.width);
	if (roleOf(figure) !== "continuum.embed") return { rows: [` ${cx.theme.fg("dim", "▣ SVG figure")}`] };
	return paintEmbed(figure, Object.create(cx, { images: { value: undefined } }) as PaintContext);
});

function collectPictures(node: UiNode, out: UiNode[]): void {
	each(node.children(), child => {
		const role = roleOf(child);
		if (role === "continuum.user.images" || role === "continuum.btw.figure") out.push(...child.children());
		else if (child.kind === "col") collectPictures(child, out);
	});
}

/** Appends the pictures under `node` to its painted `rows`, sharing the height left; false when it has none. */
export function appendPictures(node: UiNode, cx: PaintContext, rows: string[]): boolean {
	if (!cx.images) return false;
	const nodes: UiNode[] = [];
	collectPictures(node, nodes);
	const pictures = nodes.filter(image => pictureOf(image) !== undefined);
	first(pictures.entries(), ([index, image]) => {
		const room = cx.height === undefined ? undefined : cx.height - rows.length;
		if (room !== undefined && room < 2) return BREAK;
		const share = room === undefined ? undefined : Math.max(1, Math.floor(room / (pictures.length - index)) - 1);
		const cap = termOf<EmbedTerm>(image).maxRows;
		const height = share === undefined ? cap : Math.min(share, cap ?? share);
		const area: PaintContext = height === undefined ? cx : Object.create(cx, { height: { value: height } });
		const preview = pictureRows(pictureOf(image)!, area, { label: "" });
		if (preview && preview.state !== "fallback") rows.push("", ...preview.rows);
	});
	return pictures.length > 0;
}
