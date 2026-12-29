/**
 * The `grep` look: a head line (`🔍 Grep: needle in src 2 matches · 2 files`)
 * and a branch tree of the matched files, each its path and its match rows
 * (`*12│code`, highlighted by the file's language). Collapsed drops context
 * rows and fits the tree to a few rows, ending in `… N more matches`;
 * missing/binary notes follow in the warning color.
 */
import type { UiNode } from "@swcstudio/continuum-tui";
import type { Block, PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { highlightCode, supportsLanguage } from "@swcstudio/continuum-tui/text/highlight";
import { languageFromPath } from "@swcstudio/continuum-tui/text/lang";
import { replaceTabs, wrap } from "@swcstudio/continuum-tui/text/width";
import { type GrepGroup, type GrepTerm, parseGrepOutput } from "../../tools/grep";
import { hangingWrap } from "./frame";
import { groupedLink } from "./grouped-output";
import { defineToolLook, toolProps } from "./look";
import { moreItem, pathText, type SearchHead, searchHeadRows, type TreeItem, treeRows } from "./search";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Rows of output (tree rows, notes, the summary) shown collapsed / expanded. */
const COLLAPSED_ROWS = 6;
const EXPANDED_ROWS = 24;
/** Context rows kept above the first match when an oversized expanded file starts at it. */
const MATCH_LEAD_ROWS = 2;

/** Paint admitted rows. Hidden predecessors in the same source run still set lexer state. */
function groupItem(cx: PaintContext, term: GrepTerm, group: GrepGroup, shown: readonly number[]): string[] {
	const { theme } = cx;
	const { lines } = group;
	const owner = group.path ?? term.links?.scope ?? term.headerlessFile;
	const lang = languageFromPath(group.path ?? term.headerlessFile ?? "");
	const highlight = lang && supportsLanguage(lang);
	const rows = group.path ? [groupedLink(cx, term.links, owner, pathText(theme, group.path))] : [];
	{
		let i = 0;
		const spin5 = (budget2: number): Break | undefined => {
			if (!(i < shown.length)) return BREAK;
			const index = shown[i]!;
			let first = index;
			let last = index;
			let end = i + 1;
			let code: string[] | undefined;
			if (highlight) {
				{
					const spin = (budget3: number): Break | undefined => {
						if (!(first > 0 && lines[first - 1]!.line + 1 === lines[first]!.line)) return BREAK;
						first--;
						return budget3 === 0 ? undefined : spin(budget3 - 1);
					};
					unfold(() => spin(64));
				}
				{
					let cursor = index + 1;
					const spin2 = (j: number, budget4: number): Break | undefined => {
						if (!(end < shown.length && lines[j]!.line === lines[j - 1]!.line + 1)) return BREAK;
						if (j === shown[end]) {
							last = j;
							end++;
						}

						if (budget4 === 0) {
							cursor = j + 1;
							return;
						}
						return spin2(j + 1, budget4 - 1);
					};
					unfold(() => spin2(cursor, 64));
				}
				let source = lines[first]!.text;
				{
					let cursor2 = first + 1;
					const spin3 = (j: number, budget5: number): Break | undefined => {
						if (!(j <= last)) return BREAK;
						source += `\n${lines[j]!.text}`;
						if (budget5 === 0) {
							cursor2 = j + 1;
							return;
						}
						return spin3(j + 1, budget5 - 1);
					};
					unfold(() => spin3(cursor2, 64));
				}
				code = highlightCode(source, lang, theme);
			}
			{
				const spin4 = (budget6: number): Break | undefined => {
					if (!(i < end)) return BREAK;
					const j = shown[i]!;
					const line = lines[j]!;
					const text = code?.[j - first] ?? theme.fg("muted", line.text);
					rows.push(
						groupedLink(cx, term.links, owner, theme.fg("muted", line.prefix) + replaceTabs(text), line.line),
					);

					i++;
					return budget6 === 0 ? undefined : spin4(budget6 - 1);
				};
				unfold(() => spin4(64));
			}

			return budget2 === 0 ? undefined : spin5(budget2 - 1);
		};
		unfold(() => spin5(64));
	}
	return rows;
}

function paintGrep(node: UiNode, cx: PaintContext): Block {
	const props = toolProps(node);
	const term = (props.term ?? { look: "grep" }) as GrepTerm;
	const theme = cx.theme;
	const expanded = props.collapsed === false;
	if (term.empty)
		return {
			rows: wrap(
				`${theme.fg("warning", theme.symbols.symbol("status.warning"))} ${theme.fg("muted", term.empty)}`,
				cx.width,
			),
		};
	const isResult = term.error !== undefined || term.output !== undefined || term.detailed === true;
	const truncated = props.badges?.some(badge => badge.text === "truncated") ?? false;
	const meta: string[] = [];
	const plain = !term.detailed ? term.output?.split("\n").filter(line => line.trim() !== "") : undefined;
	if (term.detailed && term.matchCount === 0) meta.push(theme.fg("warning", "0 matches"));
	else if (plain) meta.push(`${plain.length} items`);
	else if (term.detailed)
		each(props.meta ?? [], fact => {
			if (typeof fact === "string" && !fact.startsWith("in ")) meta.push(fact);
		});
	if (truncated) meta.push(theme.fg("warning", "truncated"));
	const head: SearchHead = {
		glyph:
			term.error !== undefined
				? "error"
				: props.tone === "warning" || truncated
					? "warning"
					: isResult
						? "search"
						: "pending",
		title: props.title,
		target: props.target,
		scope: term.scope,
		...(term.scopeLink ? { scopeLink: term.scopeLink } : {}),
		meta,
	};
	const rows = searchHeadRows(cx, head);
	const heading = rows.length;
	if (term.error !== undefined) {
		rows.push(...hangingWrap("  ", "  ", theme.fg("error", term.error), cx.width));
		return { rows, heading };
	}
	const notes = term.notes ?? [];
	const noteRows = notes.flatMap(note => wrap(theme.fg("warning", note), cx.width));
	if (term.output === undefined) return { rows: [...rows, ...noteRows], heading };
	if (plain) {
		const count = !expanded && plain.length > COLLAPSED_ROWS ? COLLAPSED_ROWS - 1 : plain.length;
		const shown: TreeItem[] = [];
		{
			let cursor3 = 0;
			const spin6 = (i: number, budget7: number): Break | undefined => {
				if (!(i < count)) return BREAK;
				shown.push([theme.fg("muted", replaceTabs(plain[i]!))]);
				if (budget7 === 0) {
					cursor3 = i + 1;
					return;
				}
				return spin6(i + 1, budget7 - 1);
			};
			unfold(() => spin6(cursor3, 64));
		}
		if (count < plain.length) shown.push(moreItem(theme, plain.length - count, "items"));
		return { rows: [...rows, ...treeRows(theme, shown, cx.width)], heading };
	}
	const groups = parseGrepOutput(term.output);
	const marked = groups.some(group => group.lines.some(line => line.match));
	const budget = Math.max(0, (expanded ? EXPANDED_ROWS : COLLAPSED_ROWS) - notes.length);
	const total = term.matchCount ?? 0;
	const items: TreeItem[] = [];
	let used = 0;
	let shownMatches = 0;
	let shownLines = 0;
	let i = 0;
	{
		const spin8 = (budget8: number): Break | undefined => {
			if (!(i < groups.length)) return BREAK;
			const group = groups[i]!;
			const { lines } = group;
			const matches = marked ? lines.reduce((n, line) => n + Number(line.match), 0) : lines.length;
			const compact = !expanded && marked;
			const count = compact ? matches : lines.length;
			const more = i < groups.length - 1 || shownMatches + matches < total;
			const room = budget - used - Number(Boolean(group.path));
			let take = count;
			let start = 0;
			if (count + Number(more) > room) {
				if (!expanded || items.length || room <= 1) return BREAK;
				take = room - 1;
				// Long leading context must not crowd the first match out of the preview.
				const firstMatch = lines.findIndex(line => line.match);
				if (firstMatch >= take) {
					const lead = Math.min(MATCH_LEAD_ROWS, take - 1);
					start = Math.max(0, Math.min(firstMatch - lead, count - take));
				}
			}
			const shown: number[] = [];
			{
				let cursor4 = start;
				const spin7 = (j: number, budget9: number): Break | undefined => {
					if (!(j < lines.length && shown.length < take)) return BREAK;
					if (compact && !lines[j]!.match) {
						if (budget9 === 0) {
							cursor4 = j + 1;
							return;
						}
						return spin7(j + 1, budget9 - 1);
					}
					shown.push(j);
					if (!marked || lines[j]!.match) shownMatches++;

					if (budget9 === 0) {
						cursor4 = j + 1;
						return;
					}
					return spin7(j + 1, budget9 - 1);
				};
				unfold(() => spin7(cursor4, 64));
			}
			shownLines += shown.length;
			const item = groupItem(cx, term, group, shown);
			items.push(item);
			used += item.length;
			if (take < count) return BREAK;

			i++;
			return budget8 === 0 ? undefined : spin8(budget8 - 1);
		};
		unfold(() => spin8(64));
	}
	if (shownMatches < total)
		items.push(moreItem(theme, total - shownMatches, total - shownMatches === 1 ? "match" : "matches"));
	else if (expanded && i < groups.length) {
		// All matches fit, but some context did not; file headers are not source lines.
		const hidden = groups.reduce((n, group) => n + group.lines.length, 0) - shownLines;
		items.push(moreItem(theme, hidden, hidden === 1 ? "line" : "lines"));
	}
	return { rows: [...rows, ...treeRows(theme, items, cx.width), ...noteRows], heading };
}

defineToolLook("grep", { paint: paintGrep, margin: true, inset: true });
