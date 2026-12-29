/**
 * The history search's terminal look (`term.look = "continuum.history"`): a framed
 * sheet with the query field, the prompts (whole prompt on one row, query
 * words marked, age flush right; the selected row bold on the selection
 * band) and the key hints, set apart by blank rows. The list keeps the
 * tallest height it has had since the sheet opened, so a query that narrows
 * the results never moves the screen around the sheet.
 */
import type { UiNode } from "@swcstudio/continuum-tui";
import type { Block, Hit, PaintContext } from "@swcstudio/continuum-tui/term/paint";
import {
	boxedSheet,
	definePickerLook,
	type PickerTerm,
	pickerEntries,
	pickerPage,
	pointer,
	scrollbar,
	scrollWindow,
} from "@swcstudio/continuum-tui/term/painters/picker";
import { nodeState } from "@swcstudio/continuum-tui/term/widgets";
import { padTo, truncate, visibleWidth } from "@swcstudio/continuum-tui/text/width";
import type { TspPickerProps } from "@swcstudio/continuum-wire";
import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import { keyLabel } from "../../keys/hints";
import { bindingGlyph, selectNavGlyphs } from "../panels/common";
import { caretField, highlightRanges, keyHintRows, tokenHits } from "./common";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

/** The look's term facts. */
export type HistoryLookTerm = PickerTerm & {
	readonly look: "continuum.history";
	readonly title: string;
	readonly field: { readonly text: string; readonly cursor: number };
	/** Each result's whole prompt on one line, by item id. */
	readonly prompts: Readonly<Record<string, string>>;
	/** The words the results were searched for. */
	readonly tokens: readonly string[];
	/** Whether the results answer a query (the empty copy says so). */
	readonly searched: boolean;
};

/** Node state: the most list rows the sheet has drawn. */
const TALLEST = "tallest";

/** The key hints, in the user's bindings. */
function hints(theme: Theme): (readonly [string, string])[] {
	return [
		[selectNavGlyphs(theme), "navigate"],
		[bindingGlyph("tui.select.confirm", "enter", theme), "select"],
		[keyLabel(theme, "delete"), "delete at end"],
		[bindingGlyph("tui.select.cancel", "escape", theme), "cancel"],
	];
}

function paintHistory(node: UiNode, cx: PaintContext): Block {
	const width = cx.width;
	const theme = cx.theme;
	const props = node.props() as TspPickerProps & { term: HistoryLookTerm };
	const term = props.term;
	const inner = Math.max(0, width - 4);
	const body: string[] = ["", caretField(theme, "> ", term.field.text, term.field.cursor, inner), ""];
	const hits: Hit[] = [];
	const entries = pickerEntries(props);
	const listTop = body.length;
	const visible = pickerPage(node);
	if (entries.length === 0) {
		const message = term.searched ? "No matching history" : "No history yet";
		body.push(theme.style("muted", `  ${theme.symbols.symbol("status.info")} ${message}`));
	} else {
		const selectedIndex = entries.findIndex(entry => entry.kind === "item" && entry.item.id === props.selected);
		const { start, end } = scrollWindow(entries.length, selectedIndex, visible);
		const overflow = entries.length > visible;
		const rowWidth = overflow ? inner - 1 : inner;
		const bar = overflow ? scrollbar(theme, entries.length, start, end - start) : undefined;
		const gutter = 2;
		{
			let cursor2 = start;
			const spin = (i: number, budget2: number): Break | undefined => {
				if (!(i < end)) return BREAK;
				const entry = entries[i]!;
				if (entry.kind !== "item") {
					if (budget2 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin(i + 1, budget2 - 1);
				}
				const item = entry.item;
				const selected = item.id === props.selected;
				const time = String(item.facts?.when ?? "");
				const timeWidth = visibleWidth(time);
				const showTime = rowWidth >= gutter + 12 + timeWidth;
				const budget = Math.max(4, rowWidth - gutter - (showTime ? timeWidth + 1 : 0));
				const prompt = truncate(term.prompts[item.id] ?? "", budget, theme.symbols.ellipsis);
				const marked = highlightRanges(theme, prompt, tokenHits(prompt, term.tokens));
				const lead = selected ? theme.style("accent", pointer(theme, true)) : pointer(theme, false);
				let line = lead + (selected ? theme.style("strong", marked) : marked);
				if (showTime) {
					line = `${truncate(line, rowWidth - timeWidth - 1, theme.symbols.ellipsis, true)} ${theme.style("dim", time)}`;
				}
				line = selected ? theme.style("selectedBg", truncate(line, rowWidth, "", true)) : truncate(line, rowWidth);
				hits.push({ row: body.length + 1, col: 2, width: inner, height: 1, node, item: item.id });
				body.push(bar ? `${padTo(line, rowWidth)}${bar[i - start]}` : line);

				if (budget2 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin(i + 1, budget2 - 1);
			};
			unfold(() => spin(cursor2, 64));
		}
	}
	const tallest = nodeState(node, TALLEST, () => 0);
	const drawn = body.length - listTop;
	if (drawn > tallest.peek()) tallest.set(drawn);
	{
		let cursor3 = drawn;
		const spin2 = (row: number, budget3: number): Break | undefined => {
			if (!(row < tallest.peek())) return BREAK;
			body.push("");
			if (budget3 === 0) {
				cursor3 = row + 1;
				return;
			}
			return spin2(row + 1, budget3 - 1);
		};
		unfold(() => spin2(cursor3, 64));
	}
	body.push("", ...keyHintRows(theme, hints(theme), inner), "");
	return boxedSheet(node, theme, width, term.title, body, hits);
}

definePickerLook("continuum.history", paintHistory);
