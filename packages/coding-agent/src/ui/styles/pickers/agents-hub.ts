/**
 * The agents hub in the terminal: the fullscreen hub frame (`hub-frame.ts`)
 * with the scope sidebar, a status row over the body (the agent list with
 * the selected agent's summary pinned under it, the model browser, or the
 * create flow) and the footer (key hints, a chip strip or the pattern
 * input). Drawn the same whether the hub is natively a picker (look
 * `continuum.agents`) or a card (role `continuum.hub.agents`).
 *
 * Row hits name list rows (`row:<id>`), sidebar entries (`scope:<id>`) and
 * footer chips (`chip:<index>`); the hub's widget turns pointer input into
 * the events the hub handles natively.
 */
import type { UiNode } from "@swcstudio/continuum-tui";
import { type Block, defineRolePainter, type Hit, type PaintContext } from "@swcstudio/continuum-tui/term/paint";
import { definePickerLook, PICKER_HOVER, type PickerTerm } from "@swcstudio/continuum-tui/term/painters/picker";
import { defineRoleWidget, nodeState, type Widget } from "@swcstudio/continuum-tui/term/widgets";
import { replaceTabs, truncate, visibleWidth, wrap } from "@swcstudio/continuum-tui/text/width";
import type { Theme } from "@swcstudio/continuum-tui/theme/contract";
import type { TspSpan } from "@swcstudio/continuum-wire";
import type { GeneratedAgentSpec } from "../../overlays/pickers/agents-hub";
import type { ModelBrowserState } from "../../overlays/pickers/model-browser-state";
import { keyGlyph } from "../panels/common";
import { hubChipRow, hubFrameRows, hubGeometry, type HubSidebarEntry, hubSidebarRows } from "./hub-frame";
import { modelBrowserRows } from "./model-browser";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** A sidebar entry: the all-agents scope, a source, a separator or the New agent action. */
export interface AgentsSidebarEntry extends HubSidebarEntry {
	readonly kind: "all" | "source" | "separator" | "new";
}

/** One list row: an agent, or the trailing New agent row (`id` "new" alone). */
export interface AgentsListRow {
	readonly id: string;
	readonly name?: string;
	readonly disabled?: boolean;
	/** Lowercase source tag. */
	readonly source?: string;
	readonly override?: string;
	readonly prewalk?: string;
	readonly advisor?: string;
}

/** What the body shows. */
export type AgentsHubBody =
	| {
			readonly kind: "list";
			readonly search: { readonly text: string; readonly cursor: number };
			readonly rows: readonly AgentsListRow[];
			readonly selected: number;
			readonly scroll: number;
			/** The list holds the keyboard (its cursor shows). */
			readonly focused: boolean;
			/** The selected agent's summary. */
			readonly detail?: {
				readonly description: string;
				/** Effective model patterns, comma-joined ("" for the session model). */
				readonly patterns: string;
				readonly resolved?: string;
				readonly prewalk?: string;
				readonly advisor?: string;
				readonly path?: string;
			};
	  }
	| { readonly kind: "browser"; readonly browser: ModelBrowserState }
	| {
			readonly kind: "create";
			readonly spec?: GeneratedAgentSpec;
			readonly scope: string;
			/** The description field while it is edited. */
			readonly input?: { readonly text: string; readonly cursor: number };
			readonly generating: boolean;
			readonly streamed: string;
			readonly error?: string;
	  };

/** What the footer shows. */
export type AgentsHubFooter =
	| { readonly kind: "hints"; readonly hints: readonly { readonly keys: readonly string[]; readonly label: string }[] }
	| {
			readonly kind: "chips";
			readonly prefix: readonly TspSpan[];
			readonly chips: readonly (readonly TspSpan[])[];
			readonly index: number;
	  }
	| { readonly kind: "pattern"; readonly label: string; readonly text: string; readonly cursor: number };

/** The hub's term facts. */
export type AgentsHubTerm = PickerTerm & {
	readonly look: "continuum.agents";
	readonly role: "continuum.agents";
	/** Terminal rows (at least 16). */
	readonly height: number;
	readonly sidebar: readonly AgentsSidebarEntry[];
	readonly activeEntryId: string;
	readonly sidebarFocused: boolean;
	readonly status: readonly TspSpan[];
	readonly body: AgentsHubBody;
	readonly footer: AgentsHubFooter;
	/** A strip, the browser or the create flow covers the list: the pointer only reaches footer chips. */
	readonly inert: boolean;
};

/** Sidebar width bounds. */
const SIDEBAR_BOUNDS = { min: 16, max: 24 };
/** Summary rows pinned under the list (rule and three lines). */
const DETAIL_ROWS = 4;
/** Body rows before the list: the search row and a blank. */
const LIST_TOP = 2;

function styled(theme: Theme, spans: readonly TspSpan[]): string {
	let out = "";
	each(spans, span => {
		out += theme.style(span.s, span.t);
	});
	return out;
}

/** A field's text with its caret cell in reverse video. */
function caretText(text: string, cursor: number): string {
	const at = text.slice(cursor, cursor + 1) || " ";
	return `${text.slice(0, cursor)}\x1b[7m${at}\x1b[27m${text.slice(cursor + 1)}`;
}

function termOf(node: UiNode): AgentsHubTerm | undefined {
	return (node.props() as { term?: AgentsHubTerm }).term;
}

function hovered(node: UiNode) {
	return nodeState<string | null>(node, PICKER_HOVER, () => null);
}

function listRows(
	theme: Theme,
	body: Extract<AgentsHubBody, { kind: "list" }>,
	hover: string | null,
	width: number,
	rows: number,
): string[] {
	const lines: string[] = [];
	const query = body.search.text;
	const searchText = query
		? theme.style("accent", caretText(query, body.search.cursor))
		: theme.style("dim", "type to filter");
	lines.push(truncate(` ${theme.style("muted", "search:")} ${searchText}`, width), "");
	const visible = Math.max(3, rows - LIST_TOP - DETAIL_ROWS);
	const scroll = Math.max(0, Math.min(body.scroll, Math.max(0, body.rows.length - visible)));
	let nameWidth = 0;
	each(body.rows, row => {
		if (row.name !== undefined) nameWidth = Math.max(nameWidth, visibleWidth(row.name));
	});
	const cursorGlyph = theme.style("accent", theme.symbols.symbol("nav.cursor"));
	{
		let cursor2 = scroll;
		const spin = (i: number, budget2: number): Break | undefined => {
			if (!(i < Math.min(body.rows.length, scroll + visible))) return BREAK;
			const row = body.rows[i]!;
			const selected = i === body.selected;
			const cursor = selected && body.focused ? cursorGlyph : " ";
			if (row.name === undefined) {
				let line = ` ${cursor} ${theme.style(selected ? "accent" : "dim", "+ New agent…")}`;
				if (row.id === hover) line = theme.bg("selectedBg", line);
				lines.push(truncate(line, width));
				{
					if (budget2 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin(i + 1, budget2 - 1);
				}
			}
			const dot = row.disabled
				? theme.style("dim", theme.symbols.symbol("status.disabled"))
				: theme.style("success", theme.symbols.symbol("status.enabled"));
			const name = replaceTabs(row.name).padEnd(nameWidth);
			const label = row.disabled ? theme.style("dim", name) : selected ? theme.style("strong accent", name) : name;
			const badges: string[] = [];
			if (row.override) badges.push(theme.style("warning", row.override));
			if (row.prewalk) badges.push(theme.style("dim", `pre:${row.prewalk}`));
			if (row.advisor) badges.push(theme.style("dim", `adv:${row.advisor}`));
			let line = ` ${cursor} ${dot} ${label}  ${theme.style("dim", row.source ?? "")}`;
			const right = badges.join("  ");
			const rightWidth = visibleWidth(right);
			const lineWidth = visibleWidth(line);
			if (rightWidth > 0 && lineWidth + rightWidth + 2 <= width)
				line = `${line}${" ".repeat(width - lineWidth - rightWidth - 1)}${right}`;
			line = truncate(line, width);
			if (row.id === hover)
				line = theme.bg("selectedBg", line + " ".repeat(Math.max(0, width - visibleWidth(line))));
			lines.push(line);

			if (budget2 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin(i + 1, budget2 - 1);
		};
		unfold(() => spin(cursor2, 64));
	}
	{
		const spin2 = (budget3: number): Break | undefined => {
			if (!(lines.length < rows - DETAIL_ROWS)) return BREAK;
			lines.push("");
			return budget3 === 0 ? undefined : spin2(budget3 - 1);
		};
		unfold(() => spin2(64));
	}
	lines.push(theme.style("border", "─".repeat(Math.max(1, width))));
	const detail = body.detail;
	if (!detail) lines.push(theme.style("dim", " Select an agent to inspect"), "", "");
	else {
		lines.push(truncate(` ${theme.style("dim", replaceTabs(detail.description))}`, width));
		const model = detail.patterns ? replaceTabs(detail.patterns) : theme.style("dim", "(session model)");
		const resolved = detail.resolved ? ` ${theme.style("dim", "→")} ${theme.style("success", detail.resolved)}` : "";
		lines.push(truncate(` ${theme.style("muted", "model:")} ${model}${resolved}`, width));
		const flag = (label: string, value: string | undefined): string =>
			`${theme.style("muted", `${label}:`)} ${value ? theme.style("success", value) : theme.style("dim", "off")}`;
		const flags = [flag("prewalk", detail.prewalk), flag("advisor", detail.advisor)];
		if (detail.path) flags.push(theme.style("dim", detail.path));
		lines.push(truncate(` ${flags.join("   ")}`, width));
	}
	return lines.slice(0, rows);
}

/** The description field as the old editor drew it: `> ` gutter, two-space continuation, a `▏` caret. */
function editorRows(theme: Theme, text: string, cursor: number, width: number): string[] {
	const withCaret = `${text.slice(0, cursor)}▏${text.slice(cursor)}`;
	const out: string[] = [];
	withCaret.split("\n").forEach((line, index) => {
		const parts = line === "" ? [""] : wrap(replaceTabs(line), Math.max(1, width - 2));
		parts.forEach((part, at) => {
			const row = `${index === 0 && at === 0 ? "> " : "  "}${theme.fgResolved("text", part)}`;
			// The field fills its width.
			out.push(row + " ".repeat(Math.max(0, width - visibleWidth(row))));
		});
	});
	return out;
}

function createRows(
	theme: Theme,
	body: Extract<AgentsHubBody, { kind: "create" }>,
	width: number,
	rows: number,
): string[] {
	const lines = [""];
	const spec = body.spec;
	if (spec) {
		lines.push(truncate(theme.style("strong accent", " Review generated agent"), width), "");
		lines.push(truncate(theme.style("muted", ` Identifier: ${spec.identifier}`), width));
		lines.push(truncate(theme.style("muted", ` Scope: ${body.scope}`), width), "");
		lines.push(theme.style("muted", " whenToUse:"));
		each(wrap(replaceTabs(spec.whenToUse), Math.max(20, width - 2)).slice(0, 6), line => {
			lines.push(truncate(` ${line}`, width));
		});
		lines.push("", theme.style("muted", " systemPrompt preview:"));
		const wrapped: string[] = [];
		each(spec.systemPrompt.split("\n"), raw => {
			wrapped.push(...wrap(replaceTabs(raw), Math.max(20, width - 4)));
		});
		const budget = Math.max(3, rows - lines.length - 3);
		each(wrapped.slice(0, budget), line => {
			lines.push(truncate(`   ${theme.style("dim", line)}`, width));
		});
		if (wrapped.length > budget) lines.push(theme.style("dim", `   … ${wrapped.length - budget} more lines`));
	} else {
		lines.push(truncate(theme.style("strong accent", " Create new agent"), width), "");
		lines.push(
			truncate(
				theme.style("muted", " Describe what the agent should do; scope: ") + theme.style("accent", body.scope),
				width,
			),
			"",
		);
		if (body.input)
			each(editorRows(theme, body.input.text, body.input.cursor, Math.max(20, width - 2)), line => {
				lines.push(truncate(line, width));
			});
		if (body.generating) {
			lines.push(theme.style("muted", " Generating…"), "");
			const wrapped: string[] = [];
			each(body.streamed.split("\n"), raw => {
				wrapped.push(...wrap(replaceTabs(raw), Math.max(20, width - 4)));
			});
			const budget = Math.max(3, rows - lines.length - 2);
			each(wrapped.slice(-budget), line => {
				lines.push(truncate(`  ${theme.style("dim", line)}`, width));
			});
		}
	}
	if (body.error) lines.push("", truncate(theme.style("error", ` ${replaceTabs(body.error)}`), width));
	{
		const spin3 = (budget4: number): Break | undefined => {
			if (!(lines.length < rows)) return BREAK;
			lines.push("");
			return budget4 === 0 ? undefined : spin3(budget4 - 1);
		};
		unfold(() => spin3(64));
	}
	return lines.slice(0, rows);
}

function footerRow(theme: Theme, footer: AgentsHubFooter, width: number): { row: string; chips: Hit[] } {
	if (footer.kind === "hints") {
		const text = footer.hints
			.map(hint => (hint.keys.length > 0 ? `${hint.keys.map(keyGlyph).join("/")} ${hint.label}` : hint.label))
			.join(" · ");
		return { row: truncate(theme.style("dim", text), width), chips: [] };
	}
	if (footer.kind === "pattern") {
		const label = theme.style("accent", footer.label);
		const fieldWidth = Math.max(8, Math.min(40, width - visibleWidth(footer.label) - 4));
		const field = truncate(`> ${caretText(footer.text, footer.cursor)}`, fieldWidth);
		return { row: truncate(`${label} ${field}`, width), chips: [] };
	}
	const chips = hubChipRow(
		theme,
		width,
		`${styled(theme, footer.prefix)} `,
		footer.chips.map(chip => styled(theme, chip)),
		footer.index,
		0,
	);
	return {
		row: chips.row,
		chips: chips.ranges.map(
			range =>
				({
					row: 0,
					col: range.start,
					width: range.end - range.start,
					height: 1,
					item: `chip:${range.index}`,
				}) as Hit,
		),
	};
}

function paintAgentsHub(node: UiNode, cx: PaintContext): Block {
	const term = termOf(node);
	const width = cx.width;
	if (!term || width < 8) return { rows: [] };
	const theme = cx.theme;
	const contentRows = Math.max(10, term.height - 4);
	const geometry = hubGeometry(width, term.sidebar, SIDEBAR_BOUNDS, 0);
	const active = Math.max(
		0,
		term.sidebar.findIndex(entry => entry.id === term.activeEntryId),
	);
	const scroll = active >= contentRows ? active - contentRows + 1 : 0;
	const sidebar = hubSidebarRows(
		theme,
		term.sidebar,
		geometry.sidebar,
		contentRows,
		{ activeId: term.activeEntryId, focused: term.sidebarFocused, scroll },
		entry => ({
			icon: theme.style(
				entry.kind === "new" ? "dim" : "accent",
				entry.kind === "all"
					? theme.symbols.symbol("icon.model")
					: entry.kind === "new"
						? "+"
						: theme.symbols.symbol("status.enabled"),
			),
			annotation: theme.style("dim", entry.annotation ?? ""),
		}),
	);
	const bodyWidth = geometry.body;
	const status = term.status.map((span, index) => (index === 0 ? { ...span, t: ` ${span.t}` } : span));
	const body = [truncate(styled(theme, status), bodyWidth)];
	const bodyRows = contentRows - 1;
	const hover = hovered(node)();
	const hits: Hit[] = [];
	const bodyCol = 2 + geometry.sidebar + 3;
	const view = term.body;
	if (view.kind === "list") {
		body.push(...listRows(theme, view, hover, bodyWidth, bodyRows));
		const visible = Math.max(3, bodyRows - LIST_TOP - DETAIL_ROWS);
		const scrollTop = Math.max(0, Math.min(view.scroll, Math.max(0, view.rows.length - visible)));
		{
			let cursor3 = scrollTop;
			const spin4 = (i: number, budget5: number): Break | undefined => {
				if (!(i < Math.min(view.rows.length, scrollTop + visible))) return BREAK;
				hits.push({
					row: 2 + LIST_TOP + i - scrollTop,
					col: bodyCol,
					width: bodyWidth,
					height: 1,
					node,
					item: `row:${view.rows[i]!.id}`,
				});
				if (budget5 === 0) {
					cursor3 = i + 1;
					return;
				}
				return spin4(i + 1, budget5 - 1);
			};
			unfold(() => spin4(cursor3, 64));
		}
	} else if (view.kind === "browser") {
		body.push(
			...modelBrowserRows(
				theme,
				view.browser.view(key => theme.symbols.symbol(key)),
				bodyWidth,
			),
		);
	} else body.push(...createRows(theme, view, bodyWidth, bodyRows));
	{
		const spin5 = (budget6: number): Break | undefined => {
			if (!(body.length < contentRows)) return BREAK;
			body.push("");
			return budget6 === 0 ? undefined : spin5(budget6 - 1);
		};
		unfold(() => spin5(64));
	}
	term.sidebar.forEach((entry, index) => {
		const row = index - scroll;
		if (entry.kind !== "separator" && row >= 0 && row < contentRows)
			hits.push({ row: 1 + row, col: 2, width: geometry.sidebar, height: 1, node, item: `scope:${entry.id}` });
	});
	const footer = footerRow(theme, term.footer, width - 4);
	each(footer.chips, chip => {
		hits.push({ ...chip, row: contentRows + 2, node });
	});
	const rows = hubFrameRows(theme, width, "Agents", sidebar, body.slice(0, contentRows), footer.row, geometry.sidebar);
	return { rows, hits: [{ row: 0, col: 0, width, height: rows.length, node }, ...hits] };
}

/**
 * The pointer: motion hovers a list row, the wheel over the list moves the
 * selection, a click on a row selects it (on the selected one, opens it), a
 * click on a scope switches to it, a click on a footer chip runs it. While
 * a strip, the browser or the create flow covers the list only chips act.
 */
const widget: Widget = {
	mouse(node, mouse, _at, cx, hit) {
		const term = termOf(node);
		if (!term) return false;
		const item = hit.item ?? "";
		if (mouse.action === "press" && mouse.button === "left" && item.startsWith("chip:")) {
			cx.emit({ type: "activate", key: "footer/strip", item: item.slice(5) });
			return true;
		}
		if (term.inert) return true;
		const list = term.body.kind === "list" ? term.body : undefined;
		if (mouse.action === "move") {
			hovered(node).set(item.startsWith("row:") ? item.slice(4) : null);
			return true;
		}
		if (mouse.action !== "press") return true;
		if (mouse.button === "wheel-up" || mouse.button === "wheel-down") {
			// The wheel over the body moves the selection; the sidebar shows every scope.
			if (!list || item.startsWith("scope:")) return true;
			const next =
				list.rows[
					Math.max(0, Math.min(list.rows.length - 1, list.selected + (mouse.button === "wheel-up" ? -1 : 1)))
				];
			if (next) cx.emit({ type: "select", key: "split/body/agents", item: next.id });
			return true;
		}
		if (mouse.button !== "left") return true;
		if (item.startsWith("scope:")) cx.emit({ type: "select", key: "split/scopes", item: item.slice(6) });
		else if (item.startsWith("row:") && list) {
			const id = item.slice(4);
			const selected = list.rows[list.selected]?.id === id;
			cx.emit({ type: selected ? "activate" : "select", key: "split/body/agents", item: id });
		}
		return true;
	},
};

definePickerLook("continuum.agents", paintAgentsHub);
defineRolePainter("card", "continuum.hub.agents", paintAgentsHub);
defineRoleWidget("picker", "continuum.agents", widget);
defineRoleWidget("card", "continuum.hub.agents", widget);
