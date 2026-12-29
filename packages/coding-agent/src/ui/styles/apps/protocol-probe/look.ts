/** `continuum.app.probe`: the protocol probe, ruled text rows plus a styling sample showing what TSP spans cannot carry. */
import type { UiNode } from "@swcstudio/continuum-tui";
import { type Block, defineRolePainter, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { hyperlink } from "@swcstudio/continuum-tui/text/osc";
import { padTo, replaceTabs, wrap } from "@swcstudio/continuum-tui/text/width";
import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import { hsvToRgb } from "@swcstudio/continuum-utils";
import type { TspSpan, TspTextProps } from "@swcstudio/continuum-wire";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const SWEEP_CELLS = 32;
/** The styling sample shows the bare SGR attributes behind these span tokens. */
const SAMPLE_TOKENS: Readonly<Record<string, string>> = { del: "strike", mark: "inverse" };
const SWEEP_GAP = `: ${" ".repeat(SWEEP_CELLS)}`;

/** A hue sweep of background-painted cells. */
function sweep(cells: number): string {
	let out = "";
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < cells)) return BREAK;
			const { r, g, b } = hsvToRgb({ h: (i / cells) * 360, s: 0.85, v: 1 });
			out += `\x1b[48;2;${r};${g};${b}m `;

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return `${out}\x1b[0m`;
}

/** Spans styled by the theme, links as OSC 8. */
function spanText(theme: Theme, spans: readonly TspSpan[], sample: boolean): string {
	let out = "";
	each(spans, span => {
		let text = span.t;
		if (sample) {
			text = text
				.replace(SWEEP_GAP, `: ${sweep(SWEEP_CELLS)}`)
				.replace(/\bunderline\b/, word => theme.style("underline", word));
		}
		if (span.s) text = theme.style((sample && SAMPLE_TOKENS[span.s]) || span.s, text);
		out += span.href ? hyperlink(text, span.href) : text;
	});
	return out;
}

function textRows(node: UiNode, cx: PaintContext): string[] {
	const props = node.props() as TspTextProps & { term?: { sample?: boolean } };
	const spans = props.spans ?? (props.text ? [{ t: props.text }] : []);
	const styled = replaceTabs(spanText(cx.theme, spans, props.term?.sample === true));
	const inner = Math.max(1, cx.width - 2);
	return wrap(styled, inner).map(row => ` ${padTo(row, inner)} `);
}

function paintProbe(node: UiNode, cx: PaintContext): Block {
	const rule = cx.theme.fg("border", cx.theme.symbols.box.horizontal.repeat(cx.width));
	const rows: string[] = [];
	each(node.children(), child => {
		const props = child.props() as { hidden?: boolean; text?: string };
		if (child.kind === "col" && props.hidden) rows.push(rule);
		else if (child.kind === "text") rows.push(...textRows(child, cx));
		else if (child.kind === "ansi") rows.push(...(props.text ?? "").split("\n"));
		else rows.push(...cx.paint(child, cx.width).rows);
	});
	return { rows };
}

/** The terminal role of the other debug tools' transcript output, laid out like the probe. */
export const DEBUG_BLOCK_ROLE = "continuum.debug.block";

defineRolePainter("col", "continuum.app.probe", paintProbe);
defineRolePainter("col", DEBUG_BLOCK_ROLE, paintProbe);
