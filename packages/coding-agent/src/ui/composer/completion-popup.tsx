/** @jsxImportSource @swcstudio/continuum-tui */
/**
 * The completion popup's list (`continuum.autocomplete`): the composer's `/command`
 * and path rows, and the `@` paths of dialog fields (ask answers and notes).
 */
import type { JSXNode } from "@swcstudio/continuum-tui";
import { stripControl } from "@swcstudio/continuum-tui/text/sanitize";
import { joinText } from "@swcstudio/continuum-tui/text/spans";
import { flattenLine } from "@swcstudio/continuum-utils";
import type { TspSpan } from "@swcstudio/continuum-wire";
import type { PopupItemTerm, PopupTerm } from "../styles/composer/popup";
import "../styles/composer/popup";
import type { AutocompleteItem } from "./autocomplete";

/** `text` as one plain line: control sequences dropped, whitespace runs collapsed. */
export function plainLine(text: string): string {
	return flattenLine(stripControl(text));
}

export interface CompletionPopupProps {
	readonly items: readonly AutocompleteItem[];
	readonly selected: number;
	/** The typed part a label starts with, lowercased: marked on the rows. */
	readonly mark: string;
	/** Keypath of the field the popup hangs under, from the popup's parent. */
	readonly caret: string;
	readonly maxLines: number;
	readonly term: PopupTerm;
	/** A click on a row: complete it, as Tab does. */
	onPick(index: number): void;
	/**
	 * A row activated (a double click; Tern's phone strip sends it for a tap): Enter on that row,
	 * which runs a command. Without it activating picks.
	 */
	onRun?(index: number): void;
}

export function CompletionPopup(props: CompletionPopupProps): JSXNode {
	const { items, mark } = props;
	const pick = (value: string) => {
		const index = items.findIndex(item => item.value === value);
		if (index !== -1) props.onPick(index);
	};
	const run = (value: string) => {
		const index = items.findIndex(item => item.value === value);
		if (index !== -1) (props.onRun ?? props.onPick)(index);
	};
	return (
		<overlay key="complete" role="continuum.autocomplete" anchor={{ caret: props.caret }} term={props.term}>
			<col role="continuum.select">
				<list
					key="list"
					empty="No items"
					max={{ lines: props.maxLines }}
					selected={items[props.selected]?.value}
					onSelect={pick}
					onActivate={run}
				>
					{items.map(item => {
						const rowLabel = item.label ?? item.value;
						const label = plainLine(rowLabel);
						const glyph = item.icon && plainLine(item.icon);
						// The terminal look keeps the row as listed; Tern gets a live `Label: state`
						// description split into the static detail and the state as the item's value.
						const term: PopupItemTerm = {
							...(glyph ? { glyph } : {}),
							label: rowLabel,
							detail: item.description ?? "",
						};
						const marked = mark !== "" && label.toLowerCase().startsWith(mark) ? mark.length : 0;
						const spans: TspSpan[] = marked === 0 ? [{ t: label }] : [{ s: "mark", t: label.slice(0, marked) }];
						if (marked > 0 && marked < label.length) spans.push({ t: label.slice(marked) });
						if (glyph && !item.iconName) spans.unshift({ s: "muted", t: `${glyph} ` });
						const detail = plainLine(item.nativeDetail ?? item.description ?? "");
						const state = typeof item.state === "string" ? plainLine(item.state) : item.state;
						return (
							<item
								key={item.value}
								icon={item.iconName || undefined}
								label={spans}
								term={term}
								detail={detail ? [{ s: "muted", t: detail }] : undefined}
								value={state ? joinText([state], "", "muted") : undefined}
							/>
						);
					})}
				</list>
			</col>
		</overlay>
	);
}
