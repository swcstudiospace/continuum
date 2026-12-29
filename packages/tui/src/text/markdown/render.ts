/**
 * Markdown → terminal rows at a width under a theme.
 *
 * Blocks are separated by one blank row (none inside list items); paragraphs
 * keep the source's line breaks; code fences keep their fence lines; lists
 * hang wrapped rows under the item text; quotes draw a border and the quote
 * style; tables are fitted grids; display math is typeset in rows. Rich
 * blocks are emulated: callouts draw a toned bar, folds stay open, tab groups
 * flatten into labelled panels, columns sit side by side when they fit. With
 * `textSizing`, a top-level H1 that fits draws at double size (OSC 66) over
 * its row and the blank row reserved below it.
 */
import { LRUCache } from "@swcstudio/continuum-utils/lru";
import { listMayContinueAt } from "@swcstudio/continuum-utils/marked-list";
import type { TspSpan } from "@swcstudio/continuum-wire";
import { type Theme, themeCacheId } from "../../theme/contract";
import { highlightCode, supportsLanguage } from "../highlight";
import { type LatexOptions, latexToUnicode } from "../latex";
import { latexToBlock } from "../latex-block";
import { textSized } from "../osc";
import { stripControl } from "../sanitize";
import { tokens as ansiTokens } from "../ansi";
import { padTo, pieces, spaces, truncate, visibleWidth, widthEpoch, wrap } from "../width";
import { FORMATTING_TAGS, type InlineContext, type InlineEnvironment, PLAIN_CONTEXT, renderInline } from "./inline";
import {
	DIRECTIVES,
	type DirectiveName,
	type DirectiveToken,
	isDirective,
	lexInline,
	lexMarkdown,
	lexWithPriorDefinitions,
	type MathToken,
	type RichTone,
	type RuleToken,
	type Token,
	type Tokens,
	type TokensList,
} from "./lexer";
import { type DiffLine, diffSections, isDiffLanguage } from "./diff-fence";
import { EXTENSION_LINK_ID, extensionLinkTest } from "./links";
import { mermaidRows } from "./mermaid";
import { markdownLook } from "./look";
import { type MarkdownStyles, markdownStyles, stylePrefix } from "./styles";
import { growingTableCell, repairOrphanClosingFence, speculativeStreamingSource } from "./stream";
import { renderTable } from "./table";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

/** How a document is drawn. */
export interface MarkdownOptions {
	readonly theme: Theme;
	/** Blank columns left and right of the text (default 0). */
	readonly paddingX?: number;
	/** Blank rows above and below the text (default 0). */
	readonly paddingY?: number;
	/** Palette hues for headings, emphasis, inline code and table headers (default: the host's {@link markdownLook}). */
	readonly colorful?: boolean;
	/** Wrap links in OSC 8 hyperlinks (default false). */
	readonly hyperlinks?: boolean;
	/**
	 * Draw ` (href)` after a link label that is not the href itself (default:
	 * the host's {@link markdownLook}). Only honored with `hyperlinks`: an
	 * unlinked label alone would lose the destination.
	 */
	readonly linkUrls?: boolean;
	/**
	 * Draw top-level H1 headings at double size with OSC 66 text sizing, over
	 * their row and one reserved blank row (default false: the terminal must
	 * draw OSC 66).
	 */
	readonly textSizing?: boolean;
	/** Draw ```mermaid fences as diagrams (default: the host's {@link markdownLook}). */
	readonly mermaid?: boolean;
	/** TSP span tokens every prose run is drawn with (`"muted em"` for thinking traces). */
	readonly textStyle?: string;
	/** The hyperlink target of an href; the href itself when undefined. */
	readonly linkTarget?: (href: string) => string | undefined;
	/**
	 * Link schemes the host routes itself (lowercase, without `:`): such a
	 * link draws its label alone, underlined in `mdExtensionLink`, inside an
	 * extension link marker (`./links`) the host takes out of the rows.
	 */
	readonly linkSchemes?: readonly string[];
	/**
	 * Runs of the source drawn as these spans in prose: each over its `from`/`to` range, else wherever its
	 * literal text occurs. Their punctuation is not Markdown; runs the caller styles itself go through
	 * {@link shieldLiteral}.
	 */
	readonly marks?: readonly TspSpan[];
	/**
	 * The source is a prefix of a document still arriving: an open link or
	 * math span in the last block renders closed, and the row being written
	 * at the end of a table keeps the table's layout and height.
	 */
	readonly stream?: boolean;
	/**
	 * Columns code fence bodies are indented by (default 2). 0 draws them and
	 * their ``` fence rows literally: at the row's column 0 whatever quote,
	 * list or padding holds them, wrapped by cells, so copying the rows yields
	 * the code and copying the whole block yields its markdown (with
	 * {@link codeFrame} on, the copied fence rows are hairlines instead).
	 */
	readonly codeIndent?: number;
	/**
	 * Draw code blocks, fenced and indented, as a dashed hairline carrying the
	 * language above the code and a bare one below, in place of the literal ```
	 * rows (default: the host's {@link markdownLook}). The frame adds no
	 * characters to the body rows, so copying them yields the same text;
	 * copying the whole block yields the hairlines, not the fence markdown.
	 */
	readonly codeFrame?: boolean;
}

/** A code row drawn at column 0 of the full width, outside every container. */
interface LiteralRow {
	readonly literal: string;
}

/** A content row: styled text placed by its containers, or a literal code row. */
type Row = string | LiteralRow;

/** `rows` with `first` before the first text row and `rest` before the others; literal rows pass through. */
function prefixRows(rows: readonly Row[], first: string, rest: string): Row[] {
	return rows.map((row, i) => (typeof row === "string" ? (i === 0 ? first : rest) + row : row));
}

/** Widest a horizontal rule draws. */
const MAX_RULE = 80;
/** Cells a nested list is indented by under its item. */
const NESTED_LIST_INDENT = 2;
/** Cells a fold's body is indented by under its summary. */
const FOLD_INDENT = 2;
/** Blank cells between columns drawn side by side. */
const COLUMN_GUTTER = 2;
/** Narrowest a column draws side by side; narrower columns stack. */
const MIN_COLUMN_WIDTH = 30;
/** Narrowest a card's box draws, however little it holds. */
const MIN_CARD_WIDTH = 20;
/** Ends every style a column's row left open, so none paints the gutter or the next column. */
const SGR_RESET = "\x1b[0m";

interface Renderer {
	readonly options: MarkdownOptions;
	readonly styles: MarkdownStyles;
	readonly inline: InlineEnvironment;
	/** Context of top-level prose. */
	readonly prose: InlineContext;
	/** Context of table header cells: the prose style without its color when headers take a hue. */
	readonly header: InlineContext;
	/** The table whose last row is still being written, and its open cell. */
	readonly growing?: { readonly table: Tokens.Table; readonly cell: number };
	/**
	 * The fenced code block a streaming part consists of, and how many of its rows are final once
	 * drawn ({@link streamingFence}): `renderCode` records the count as it draws them.
	 */
	readonly fence?: { readonly token: Tokens.Code; head: number };
	/** The full row width literal code rows wrap at. */
	readonly fullWidth: number;
}

const ATTRIBUTE_TOKENS: Readonly<Record<string, true>> = {
	strong: true,
	em: true,
	underline: true,
	strike: true,
	faint: true,
	inverse: true,
};

function proseContext(theme: Theme, tokens: string | undefined): InlineContext {
	if (!tokens) return PLAIN_CONTEXT;
	const text = (value: string): string => theme.style(tokens, value);
	return { text, restore: stylePrefix(text) };
}

/** Tokens that draw nothing and take no separator. */
function isBlank(token: Token): boolean {
	if (token.type === "space" || token.type === "checkbox") return true;
	if (token.type === "html") return /^\s*(?:<!--[\s\S]*?-->\s*)+$/.test((token as Tokens.HTML).raw);
	return false;
}

/** Rows of a block list: blocks separated by a blank row, or stacked when `tight`. */
function renderBlocks(r: Renderer, tokens: readonly Token[], width: number, ctx: InlineContext, tight: boolean): Row[] {
	const out: Row[] = [];
	let previous: Token | undefined;
	each(tokens, token => {
		if (isBlank(token)) {
			previous = token;
			return;
		}
		// A reference definition draws nothing but still ends the block before it with a blank row.
		const rows = token.type === "def" ? [] : renderBlock(r, token, width, ctx);
		if (rows.length === 0 && token.type !== "def") return;
		// A list that interrupts a paragraph (no blank source line between them) follows it directly.
		const interrupts = previous?.type === "paragraph" && token.type === "list";
		if (!tight && out.length > 0 && !interrupts) out.push("");
		out.push(...rows);
		previous = token;
	});
	return out;
}

function renderBlock(r: Renderer, token: Token, width: number, ctx: InlineContext): Row[] {
	switch (token.type) {
		case "paragraph":
			return wrap(renderInline(r.inline, (token as Tokens.Paragraph).tokens, ctx), width);
		case "text": {
			const text = token as Tokens.Text;
			const inline = text.tokens ? renderInline(r.inline, text.tokens, ctx) : ctx.text(text.text);
			return wrap(inline, width);
		}
		case "heading":
			return wrap(renderHeading(r, token as Tokens.Heading, ctx), width);
		case "code":
			return renderCode(r, token as Tokens.Code, width);
		case "blockquote":
			return renderQuote(r, token as Tokens.Blockquote, width);
		case "list":
			return renderList(r, token as Tokens.List, width, ctx);
		case "table":
			return renderTable(
				{
					cellText: (cell, header) =>
						renderInline(r.inline, cell.tokens, header ? (ctx === r.prose ? r.header : ctx) : ctx),
					tableHeader: r.styles.tableHeader,
					box: r.options.theme.symbols.sharp,
				},
				token as Tokens.Table,
				width,
				r.growing?.table === token ? r.growing.cell : -1,
			);
		case "hr":
			return [renderRule(r, (token as unknown as RuleToken).char, width)];
		case "html":
			return renderHtmlBlock(r, (token as Tokens.HTML).raw.replace(/\n+$/, ""), width, ctx);
		case "math":
			return renderDisplayMath(r, (token as unknown as MathToken).text, width, ctx);
		case "directive":
			return renderDirective(r, token as unknown as DirectiveToken, width, ctx);
		default:
			return token.raw.trim() ? wrap(ctx.text(token.raw.replace(/\n+$/, "")), width) : [];
	}
}

const HTML_TAG = /<\/?([a-z][a-z0-9]*)\b[^>]*>/gi;

/**
 * An HTML block: built only from formatting tags (lists, paragraphs, breaks,
 * code, rules, quotes) it is drawn as that structure; anything else shows as
 * written.
 */
function renderHtmlBlock(r: Renderer, raw: string, width: number, ctx: InlineContext): Row[] {
	// The lexer can run an HTML block on past a blank line; what follows it is Markdown again.
	const blank = /\n[ \t]*\n/.exec(raw);
	if (blank) {
		const head = renderHtmlBlock(r, raw.slice(0, blank.index), width, ctx);
		const rest = renderBlocks(r, lexMarkdown(raw.slice(blank.index + blank[0].length)), width, ctx, false);
		return head.length > 0 && rest.length > 0 ? [...head, "", ...rest] : [...head, ...rest];
	}
	{
		const walked = firstKernel(raw.matchAll(HTML_TAG), (match): Returned<Row[]> | undefined => {
			if (!FORMATTING_TAGS[match[1]!.toLowerCase()]) return returning(wrap(ctx.text(raw), width));
		});
		if (walked) return walked.value;
	}
	const trimmed = raw.trim();
	if (/^<hr\s*\/?>$/i.test(trimmed)) return [renderRule(r, undefined, width)];
	const quote = /^<blockquote\b[^>]*>([\s\S]*)<\/blockquote>$/i.exec(trimmed);
	if (quote) {
		const { styles, options } = r;
		const border = styles.quoteBorder(`${options.theme.symbols.symbol("md.quoteBorder") || "▏"} `);
		const inner = renderInline(r.inline, lexInline(quote[1]!.trim()), {
			text: text => text,
			restore: stylePrefix(styles.quote),
		});
		return wrap(inner, Math.max(1, width - visibleWidth(border))).map(row => border + styles.quote(row));
	}
	return wrap(renderInline(r.inline, lexInline(trimmed), ctx), width);
}

function renderHeading(r: Renderer, token: Tokens.Heading, ctx: InlineContext): string {
	const { styles } = r;
	const color = (text: string): string => styles.heading(token.depth, text);
	const inner = renderInline(r.inline, token.tokens, ctx);
	switch (token.depth) {
		case 1:
			return color(styles.bold(styles.underline(inner)));
		case 2:
			return color(styles.bold(inner));
		case 3:
			return color(styles.bold(styles.italic(inner)));
		case 4:
			return color(styles.italic(inner));
		case 5:
			return styles.faint(color(styles.bold(inner)));
		default:
			return styles.faint(color(styles.italic(inner)));
	}
}

/** Inline content drawn in `style`, which re-opens after a nested styled run closed. */
function styledInline(r: Renderer, tokens: readonly Token[], style: (text: string) => string): string {
	return style(renderInline(r.inline, tokens, { text: text => text, restore: stylePrefix(style) }));
}

function renderDirective(r: Renderer, token: DirectiveToken, width: number, ctx: InlineContext): Row[] {
	switch (DIRECTIVES[token.name].kind) {
		case "callout":
			return renderCallout(r, token, width, ctx);
		case "fold":
			return renderFold(r, token, width, ctx);
		case "tabs":
			return renderTabs(r, token, "tab", width, ctx);
		case "columns":
			return renderColumns(r, token, "column", width, ctx);
		// A `tab` or `column` outside a group body is lexed into an implicit group; inside one, its group draws it.
		case "tab":
			return renderTabs(r, token, undefined, width, ctx);
		case "column":
			return renderColumns(r, token, undefined, width, ctx);
		case "cards":
			return renderCards(r, token, "card", width, ctx);
		case "card":
			return renderCards(r, token, undefined, width, ctx);
		case "steps":
		case "stats":
		case "tree":
			return renderListBlock(r, token, width, ctx);
	}
}

/** A toned bar on every row; the first row the kind's icon and its title (or label) in bold, the body after it. */
function renderCallout(r: Renderer, token: DirectiveToken, width: number, ctx: InlineContext): Row[] {
	const { styles, options } = r;
	const spec = DIRECTIVES[token.name];
	const tone = (text: string): string => styles.tone(spec.tone, text);
	const headStyle = (text: string): string => tone(styles.bold(text));
	const bar = tone(`${options.theme.symbols.symbol("md.calloutBar") || "┃"} `);
	const inner = Math.max(1, width - visibleWidth(bar));
	const icon = options.theme.symbols.symbol(`md.${token.name}`);
	const label = token.title ? styledInline(r, token.titleTokens, headStyle) : headStyle(spec.label);
	const rows: Row[] = wrap(icon ? `${headStyle(icon)} ${label}` : label, inner);
	each(renderBlocks(r, token.tokens, inner, ctx, false), row => {
		rows.push(row);
	});
	return rows.map(row => (typeof row === "string" ? bar + row : row));
}

/** Always open: `▾ Summary` in bold, then the body indented under it. */
function renderFold(r: Renderer, token: DirectiveToken, width: number, ctx: InlineContext): Row[] {
	const { styles, options } = r;
	const chevron = options.theme.symbols.symbol("md.fold") || "▾";
	const summary = token.title
		? styledInline(r, token.titleTokens, styles.bold)
		: styles.bold(DIRECTIVES.details.label);
	const rows: Row[] = wrap(`${styles.bold(chevron)} ${summary}`, width);
	const body = renderBlocks(r, token.tokens, Math.max(1, width - FOLD_INDENT), ctx, false);
	const pad = spaces(FOLD_INDENT);
	each(prefixRows(body, pad, pad), row => {
		rows.push(row);
	});
	return rows;
}

/** One tab or column of a group: the member block and the blocks of the group's body that join it. */
interface Panel {
	readonly member: DirectiveToken;
	readonly blocks: Token[];
}

/**
 * The panels of a group: each `member` child with the blocks after it (blocks
 * before the first join the first). A lone member (`member` undefined) is a
 * group of one. Undefined when the body holds no member.
 */
function groupPanels(token: DirectiveToken, member: DirectiveName | undefined): Panel[] | undefined {
	if (member === undefined) return [{ member: token, blocks: token.tokens }];
	const panels: Panel[] = [];
	const leading: Token[] = [];
	each(token.tokens, child => {
		if (isDirective(child) && child.name === member) panels.push({ member: child, blocks: child.tokens.slice() });
		else if (panels.length > 0) panels[panels.length - 1]!.blocks.push(child);
		else leading.push(child);
	});
	if (panels.length === 0) return undefined;
	if (leading.length > 0) panels[0]!.blocks.unshift(...leading);
	return panels;
}

/** A panel's head row: its label as a chip; undefined for an untitled column. */
function panelHead(r: Renderer, panel: Panel, index: number): string | undefined {
	const { chip } = r.styles;
	if (panel.member.title) {
		return chip(
			` ${renderInline(r.inline, panel.member.titleTokens, { text: text => text, restore: stylePrefix(chip) })} `,
		);
	}
	return panel.member.name === "tab" ? chip(` Tab ${index + 1} `) : undefined;
}

/** Flattened: every panel in source order under its label. */
function renderTabs(
	r: Renderer,
	token: DirectiveToken,
	member: DirectiveName | undefined,
	width: number,
	ctx: InlineContext,
): Row[] {
	const panels = groupPanels(token, member);
	if (!panels) return renderBlocks(r, token.tokens, width, ctx, false);
	const out: Row[] = [];
	panels.forEach((panel, index) => {
		if (index > 0) out.push("");
		const head = panelHead(r, panel, index);
		if (head !== undefined) out.push(...wrap(head, width));
		out.push(...renderBlocks(r, panel.blocks, width, ctx, false));
	});
	return out;
}

/**
 * Side by side when every column gets {@link MIN_COLUMN_WIDTH} cells beside
 * {@link COLUMN_GUTTER}-cell gutters, rows padded by visible width; otherwise
 * stacked like flattened tabs.
 */
function renderColumns(
	r: Renderer,
	token: DirectiveToken,
	member: DirectiveName | undefined,
	width: number,
	ctx: InlineContext,
): Row[] {
	const panels = groupPanels(token, member);
	if (!panels) return renderBlocks(r, token.tokens, width, ctx, false);
	const count = panels.length;
	const columnWidth = Math.floor((width - COLUMN_GUTTER * (count - 1)) / count);
	if (count === 1 || columnWidth < MIN_COLUMN_WIDTH) return renderTabs(r, token, member, width, ctx);
	const inColumn = boxedRenderer(r);
	const titled = panels.some(panel => panel.member.title !== "");
	const cells = panels.map((panel, index) => {
		const rows: string[] = [];
		if (titled) rows.push(...wrap(panelHead(r, panel, index) ?? "", columnWidth));
		each(renderBlocks(inColumn, panel.blocks, columnWidth, ctx, false), row => {
			rows.push(rowText(row));
		});
		return rows;
	});
	return sideBySide(cells, columnWidth);
}

/** The renderer of blocks drawn beside others or inside a box: literal code rows (column 0 of the full row) take their indented form. */
function boxedRenderer(r: Renderer): Renderer {
	return r.options.codeIndent === 0 ? { ...r, options: { ...r.options, codeIndent: 2 } } : r;
}

/** A row's text (a literal row's, for blocks a {@link boxedRenderer} drew, has none). */
function rowText(row: Row): string {
	return typeof row === "string" ? row : row.literal;
}

/** Rows of `cells` side by side, each but the last padded to `cellWidth` and its styles ended, {@link COLUMN_GUTTER} apart. */
function sideBySide(cells: readonly (readonly string[])[], cellWidth: number): string[] {
	let height = 0;
	each(cells, rows => {
		height = Math.max(height, rows.length);
	});
	const gutter = spaces(COLUMN_GUTTER);
	const out: string[] = [];
	{
		let cursor = 0;
		const spin = (line: number, budget: number): Break | undefined => {
			if (!(line < height)) return BREAK;
			let row = "";
			cells.forEach((rows, index) => {
				const text = rows[line] ?? "";
				if (index === cells.length - 1) {
					row += text;
					return;
				}
				const fitted = padTo(text, cellWidth);
				row += (fitted.includes("\x1b") ? fitted + SGR_RESET : fitted) + gutter;
			});
			out.push(row);

			if (budget === 0) {
				cursor = line + 1;
				return;
			}
			return spin(line + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return out;
}

/**
 * Cards in rounded boxes, the title in the top border: two per row when each
 * box gets {@link MIN_COLUMN_WIDTH} cells beside a {@link COLUMN_GUTTER}-cell
 * gutter, otherwise stacked. Every box of a group is as wide as the group's
 * widest content needs (at least {@link MIN_CARD_WIDTH}), up to what the
 * layout leaves it: short cards stay compact instead of stretching across the row.
 */
function renderCards(
	r: Renderer,
	token: DirectiveToken,
	member: DirectiveName | undefined,
	width: number,
	ctx: InlineContext,
): Row[] {
	const panels = groupPanels(token, member);
	if (!panels) return renderBlocks(r, token.tokens, width, ctx, false);
	const { styles } = r;
	const pairWidth = Math.floor((width - COLUMN_GUTTER) / 2);
	const perRow = panels.length > 1 && pairWidth >= MIN_COLUMN_WIDTH ? 2 : 1;
	const limit = perRow === 2 ? pairWidth : width;
	const inColumn = boxedRenderer(r);
	const titleStyle = (text: string): string => styles.tone("accent", styles.bold(text));
	let natural = MIN_CARD_WIDTH;
	const cards = panels.map(panel => {
		const body = renderBlocks(inColumn, panel.blocks, Math.max(1, limit - 4), ctx, false).map(rowText);
		const title = panel.member.title ? styledInline(r, panel.member.titleTokens, titleStyle) : "";
		each(body, row => {
			natural = Math.max(natural, visibleWidth(row) + 4);
		});
		if (title) natural = Math.max(natural, visibleWidth(title) + 6);
		return { title, body };
	});
	const boxWidth = Math.min(limit, natural);
	const boxes = cards.map(card => cardBox(r, card.title, card.body, boxWidth));
	const out: Row[] = [];
	{
		let index = 0;
		const spin3 = (budget2: number): Break | undefined => {
			if (!(index < boxes.length)) return BREAK;
			if (index > 0) out.push("");
			const row = boxes.slice(index, index + perRow);
			let height = 0;
			each(row, box => {
				height = Math.max(height, box.body.length);
			});
			const cells = row.map(box => {
				const rows = [box.top, ...box.body];
				{
					const spin2 = (budget3: number): Break | undefined => {
						if (!(rows.length <= height)) return BREAK;
						rows.push(box.blank);
						return budget3 === 0 ? undefined : spin2(budget3 - 1);
					};
					unfold(() => spin2(64));
				}
				rows.push(box.bottom);
				return rows;
			});
			out.push(...sideBySide(cells, boxWidth));

			index += perRow;
			return budget2 === 0 ? undefined : spin3(budget2 - 1);
		};
		unfold(() => spin3(64));
	}
	return out;
}

/** A card's box `width` cells wide: its top border (with the styled `title`), body rows, an empty body row, and bottom border. */
function cardBox(
	r: Renderer,
	title: string,
	rows: readonly string[],
	width: number,
): { top: string; body: string[]; blank: string; bottom: string } {
	const { styles, options } = r;
	const box = options.theme.symbols.box;
	const span = Math.max(0, width - 2);
	const inner = Math.max(1, width - 4);
	const side = styles.dim(box.vertical);
	const line = (text: string): string => {
		const fitted = padTo(text, inner);
		return `${side} ${fitted.includes("\x1b") ? fitted + SGR_RESET : fitted} ${side}`;
	};
	let top = styles.dim(`${box.topLeft}${box.horizontal.repeat(span)}${box.topRight}`);
	if (title && width >= 7) {
		// `╭─ Title ─╮`: at least one rule cell after the title.
		const fitted = truncate(title, width - 6, "…");
		const rest = width - 5 - visibleWidth(fitted);
		top = `${styles.dim(`${box.topLeft}${box.horizontal}`)} ${fitted}${SGR_RESET} ${styles.dim(`${box.horizontal.repeat(rest)}${box.topRight}`)}`;
	}
	return {
		top,
		body: rows.map(line),
		blank: line(""),
		bottom: styles.dim(`${box.bottomLeft}${box.horizontal.repeat(span)}${box.bottomRight}`),
	};
}

/**
 * `steps`, `stats` and `tree`: each list directly in the body drawn as the
 * block's steps, tiles or nodes; other blocks as usual, in source order.
 */
function renderListBlock(r: Renderer, token: DirectiveToken, width: number, ctx: InlineContext): Row[] {
	const out: Row[] = [];
	// Steps are numbered through the whole block.
	let total = 0;
	if (token.name === "steps") {
		each(token.tokens, child => {
			if (child.type === "list") total += (child as Tokens.List).items.length;
		});
	}
	let number = 0;
	each(token.tokens, child => {
		if (isBlank(child)) return;
		let rows: Row[];
		if (child.type !== "list") rows = renderBlock(r, child, width, ctx);
		else if (token.name === "steps") {
			const items = (child as Tokens.List).items;
			rows = renderSteps(r, items, number, total, width, ctx);
			number += items.length;
		} else if (token.name === "stats") rows = renderStats(r, child as Tokens.List, width);
		else rows = renderTree(r, child as Tokens.List, "", width, ctx);
		if (rows.length === 0) return;
		if (out.length > 0) out.push("");
		out.push(...rows);
	});
	return out;
}

type StepStatus = "done" | "failed" | "pending";

const STEP_MARKER = /^(✓|✔|\[[xX]\]|✗|✘|\[!\]|○|\[ \])\s+/;
const STEP_STATUS: Readonly<Record<string, StepStatus>> = {
	"✓": "done",
	"✔": "done",
	"[x]": "done",
	"[X]": "done",
	"✗": "failed",
	"✘": "failed",
	"[!]": "failed",
	"○": "pending",
	"[ ]": "pending",
};

/** A step's status and its blocks without the status marker (a GFM task box counts as one). */
function stepOf(item: Tokens.ListItem): { status: StepStatus; blocks: Token[] } {
	if (item.task) return { status: item.checked ? "done" : "pending", blocks: item.tokens };
	const index = item.tokens.findIndex(child => !isBlank(child));
	const first = item.tokens[index] as Tokens.Text | Tokens.Paragraph | undefined;
	const lead = first?.tokens?.[0];
	const marker = lead?.type === "text" ? STEP_MARKER.exec((lead as Tokens.Text).text) : null;
	if (!first || !lead || !marker) return { status: "pending", blocks: item.tokens };
	const text = lead as Tokens.Text;
	const length = marker[0].length;
	const stripped: Tokens.Text = {
		...text,
		text: text.text.slice(length),
		raw: text.raw.startsWith(marker[0]) ? text.raw.slice(length) : text.raw,
	};
	const blocks = item.tokens.slice();
	blocks[index] = { ...first, tokens: [stripped, ...first.tokens!.slice(1)] } as Token;
	return { status: STEP_STATUS[marker[1]!]!, blocks };
}

const STEP_LOOK: Readonly<
	Record<StepStatus, { readonly symbol: string; readonly fallback: string; readonly tone: RichTone | "muted" }>
> = {
	done: { symbol: "md.stepDone", fallback: "✓", tone: "success" },
	failed: { symbol: "md.stepFailed", fallback: "✗", tone: "error" },
	pending: { symbol: "md.stepPending", fallback: "○", tone: "muted" },
};

/**
 * Steps numbered from `start + 1`: the status glyph and number in the status's
 * tone, then the content; continuation rows hang under it, a dim connector in
 * the gutter leading to the next step.
 */
function renderSteps(
	r: Renderer,
	items: readonly Tokens.ListItem[],
	start: number,
	total: number,
	width: number,
	ctx: InlineContext,
): Row[] {
	const { styles, options } = r;
	const digits = String(total).length;
	const connector = styles.dim(options.theme.symbols.symbol("md.vertical") || "│");
	const out: Row[] = [];
	items.forEach((item, index) => {
		const number = start + index + 1;
		const { status, blocks } = stepOf(item);
		const look = STEP_LOOK[status];
		const tone = (text: string): string =>
			look.tone === "muted" ? styles.muted(text) : styles.tone(look.tone, text);
		const glyph = options.theme.symbols.symbol(look.symbol) || look.fallback;
		const head = `${tone(`${glyph} ${String(number).padStart(digits)}.`)} `;
		const gutter = visibleWidth(head);
		const rows = renderBlocks(r, blocks, Math.max(1, width - gutter), ctx, true);
		const hang = (number < total ? connector : " ") + spaces(gutter - 1);
		out.push(...(rows.length > 0 ? prefixRows(rows, head, hang) : [head]));
	});
	return out;
}

/** Plain text of inline tokens (what a stat's numbers and a tree node's `/` are read from). */
function inlinePlain(tokens: readonly Token[]): string {
	let text = "";
	each(tokens, token => {
		const nested = (token as Tokens.Generic).tokens;
		if (Array.isArray(nested) && token.type !== "text") text += inlinePlain(nested);
		else text += typeof (token as Tokens.Generic).text === "string" ? (token as Tokens.Generic).text : token.raw;
	});
	return text;
}

/** A stat's value as a number and its units (the trimmed rest). */
const STAT_NUMBER = /^([-+]?\d+(?:\.\d+)?)(.*)$/s;

/**
 * The change from `before` to `after` in percent, rounded: only when both
 * start with a number, their units match and `before` is not 0; undefined
 * when it rounds to 0.
 */
function statDelta(before: string, after: string): number | undefined {
	const from = STAT_NUMBER.exec(before.trim());
	const to = STAT_NUMBER.exec(after.trim());
	if (!from || !to || from[2]!.trim() !== to[2]!.trim()) return undefined;
	const base = Number(from[1]);
	if (base === 0) return undefined;
	const pct = Math.round(((Number(to[1]) - base) / base) * 100);
	return pct === 0 ? undefined : pct;
}

/** One tile: `before → **after** (delta) label`, the value alone without an arrow. */
function statTile(r: Renderer, item: Tokens.ListItem): string {
	const { styles, options } = r;
	const source = item.text.replace(/\s*\n\s*/g, " ").trim();
	const cut = source.lastIndexOf(" · ");
	const value = cut < 0 ? source : source.slice(0, cut);
	const label = cut < 0 ? "" : source.slice(cut + 3);
	const arrow = /\s(?:→|->)\s/.exec(value);
	const draw = (text: string, style: (text: string) => string): string => styledInline(r, lexInline(text), style);
	const parts: string[] = [];
	if (arrow) {
		const before = lexInline(value.slice(0, arrow.index));
		const after = lexInline(value.slice(arrow.index + arrow[0].length));
		parts.push(styledInline(r, before, styles.dim));
		parts.push(styles.dim(options.theme.symbols.symbol("md.arrow") || "→"));
		parts.push(styledInline(r, after, styles.bold));
		const delta = statDelta(inlinePlain(before), inlinePlain(after));
		if (delta !== undefined) {
			const minus = options.theme.symbols.symbol("md.minus") || "−";
			parts.push(styles.dim(`(${delta < 0 ? minus : "+"}${Math.abs(delta)}%)`));
		}
	} else parts.push(draw(value, styles.bold));
	if (label) parts.push(draw(label, styles.muted));
	return parts.join(" ");
}

/** Stat tiles in rows `width` wide, separated by a dim ` │ `, wrapping by whole tiles. */
function renderStats(r: Renderer, list: Tokens.List, width: number): string[] {
	const { styles, options } = r;
	const separator = styles.dim(` ${options.theme.symbols.symbol("md.vertical") || "│"} `);
	const separatorWidth = visibleWidth(separator);
	const out: string[] = [];
	let row = "";
	let rowWidth = 0;
	each(list.items, item => {
		const tile = statTile(r, item);
		const tileWidth = visibleWidth(tile);
		if (row !== "" && rowWidth + separatorWidth + tileWidth <= width) {
			row += separator + tile;
			rowWidth += separatorWidth + tileWidth;
			return;
		}
		if (row !== "") out.push(row);
		row = "";
		rowWidth = 0;
		if (tileWidth > width) out.push(...wrap(tile, width));
		else {
			row = tile;
			rowWidth = tileWidth;
		}
	});
	if (row !== "") out.push(row);
	return out;
}

/**
 * Tree nodes under `prefix`: `├── ` before each node and `└── ` before the
 * last, `│   ` (blank under the last) before what hangs under a node: its
 * label's wrapped rows, its other blocks and its children. A directory (a
 * label ending in `/`, or a node with children) is bold in the accent tone.
 */
function renderTree(r: Renderer, list: Tokens.List, prefix: string, width: number, ctx: InlineContext): Row[] {
	const { styles, options } = r;
	const { symbols } = options.theme;
	const vertical = symbols.symbol("md.vertical") || "│";
	const prefixWidth = visibleWidth(prefix);
	const inner = Math.max(1, width - prefixWidth - 4);
	const out: Row[] = [];
	list.items.forEach((item, index) => {
		const last = index === list.items.length - 1;
		const branch = styles.dim(`${symbols.symbol(last ? "md.treeLast" : "md.treeBranch") || (last ? "└──" : "├──")} `);
		const under = prefix + (last ? spaces(4) : `${styles.dim(vertical)}${spaces(3)}`);
		const children: Tokens.List[] = [];
		const others: Token[] = [];
		let label: readonly Token[] | undefined;
		each(item.tokens, child => {
			if (isBlank(child)) return;
			if (child.type === "list") children.push(child as Tokens.List);
			else if (label === undefined && (child.type === "text" || child.type === "paragraph"))
				label = (child as Tokens.Text).tokens ?? [];
			else others.push(child);
		});
		const directory = children.length > 0 || (label !== undefined && inlinePlain(label).trimEnd().endsWith("/"));
		const drawn = label
			? directory
				? styledInline(r, label, text => styles.tone("accent", styles.bold(text)))
				: renderInline(r.inline, label, ctx)
			: "";
		out.push(...prefixRows(wrap(drawn, inner), prefix + branch, under));
		if (others.length > 0) out.push(...prefixRows(renderBlocks(r, others, inner, ctx, true), under, under));
		each(children, child => {
			out.push(...renderTree(r, child, under, width, ctx));
		});
	});
	return out;
}

/** Scale of a sized H1: rows tall, and cells per cell of its text. */
const HEADING_SCALE = 2;
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;

/**
 * A top-level H1 as one OSC 66 row (its text plain, styled as the heading),
 * or undefined when it draws normally: sizing is off, the heading is empty,
 * too wide at scale, or holds an extension link (sized text is plain, so the
 * link's marker would be lost). Links draw their label alone, still linked
 * when hyperlinks are on. ASCII runs share one span; every other grapheme
 * gets its own with an explicit cell count, so the terminal places it in the
 * cells this width accounting gives it.
 */
function sizedHeading(r: Renderer, token: Tokens.Heading, width: number): string | undefined {
	if (token.depth !== 1 || !r.options.textSizing) return undefined;
	const drawn = renderInline({ ...r.inline, linkUrls: false }, token.tokens, PLAIN_CONTEXT);
	if (drawn.includes(EXTENSION_LINK_ID)) return undefined;
	const drawnWidth = visibleWidth(drawn);
	if (drawnWidth === 0 || drawnWidth * HEADING_SCALE > width) return undefined;
	let sized = "";
	let ascii = "";
	const flush = (): void => {
		if (ascii !== "") sized += textSized(ascii, { scale: HEADING_SCALE });
		ascii = "";
	};
	each(ansiTokens(drawn), part => {
		if (part.escape) {
			// Hyperlinks stay around the spans of their label; styles give way to the heading's.
			if (part.text.startsWith("\x1b]8;")) {
				flush();
				sized += part.text;
			}
			return;
		}
		each(pieces(part.text), piece => {
			if (PRINTABLE_ASCII.test(piece.text)) {
				ascii += piece.text;
				return;
			}
			flush();
			sized += textSized(piece.text, { scale: HEADING_SCALE, widthCells: piece.width });
		});
	});
	flush();
	const { styles } = r;
	return styles.heading(1, styles.bold(styles.underline(sized)));
}

/** Padded rows of top-level `token`: a sized H1 over its reserved rows, or the block as `renderBlock` draws it. */
function renderTopBlock(r: Renderer, token: Token, contentWidth: number, width: number, paddingX: number): string[] {
	const sized = token.type === "heading" ? sizedHeading(r, token as Tokens.Heading, contentWidth) : undefined;
	if (sized === undefined) return padRows(renderBlock(r, token, contentWidth, r.prose), width, paddingX);
	const rows = [sized];
	{
		let cursor2 = 1;
		const spin4 = (i: number, budget4: number): Break | undefined => {
			if (!(i < HEADING_SCALE)) return BREAK;
			rows.push("");
			if (budget4 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin4(i + 1, budget4 - 1);
		};
		unfold(() => spin4(cursor2, 64));
	}
	return padRows(rows, width, paddingX);
}

function ruleChar(theme: Theme, source: string | undefined): string {
	const ascii = theme.symbols.preset === "ascii";
	switch (source) {
		case "=":
			return "=";
		case "═":
			return ascii ? "=" : "═";
		case "━":
		case "─":
		case "–":
		case "—":
			return ascii ? "-" : source;
		default:
			return theme.symbols.symbol("md.hrChar") || "─";
	}
}

function renderRule(r: Renderer, source: string | undefined, width: number): string {
	return r.styles.rule(ruleChar(r.options.theme, source).repeat(Math.max(1, Math.min(width, MAX_RULE))));
}

function fenceLanguage(token: Tokens.Code): string | undefined {
	const lang = token.lang?.trim().split(/\s+/)[0];
	return lang ? lang : undefined;
}

/**
 * A code frame's dashed hairline, `width` cells wide: with a `lang` it carries
 * the language (`╌╌ lang ╌╌╌╌`), cut to fit; without one it is bare. The label is
 * display text only: escapes and controls in an info string are dropped, since
 * JS width and native truncation disagree on spans such as an out-of-range OSC 66 scale.
 */
function frameBar(theme: Theme, width: number, lang?: string): string {
	const dash = theme.symbols.preset === "ascii" ? "-" : "╌";
	// `fenceLanguage()` already drops whitespace; only controls and escapes remain to strip.
	const text = lang === undefined ? "" : stripControl(lang);
	// Two dashes and a space before the label, a space and at least one dash after it.
	const room = width - 5;
	if (!text || room < 1) return dash.repeat(width);
	const label = truncate(text, room, "…");
	return `${dash.repeat(2)} ${label} ${dash.repeat(width - 4 - visibleWidth(label))}`;
}

function renderCode(r: Renderer, token: Tokens.Code, width: number): Row[] {
	const { styles, options } = r;
	const lang = fenceLanguage(token);
	if (lang === "mermaid" && options.mermaid !== false) {
		const art = mermaidRows(token.text, width, options.theme);
		if (art) return art.map(row => (visibleWidth(row) > width ? truncate(row, width, "") : row));
	}
	const code = token.text;
	const diff = isDiffLanguage(lang) ? diffSections(code, token.lang) : undefined;
	let lines: string[];
	/** Line index → the path of the file section that starts there (sections after the first). */
	let sectionStarts: Map<number, string> | undefined;
	if (diff) {
		lines = [];
		each(diff.entries(), ([index, section]) => {
			if (index > 0) (sectionStarts ??= new Map()).set(lines.length, section.path ?? "diff");
			each(section.lines, line => {
				lines.push(diffLine(r.styles, line));
			});
		});
	} else {
		lines =
			lang !== undefined && supportsLanguage(lang) ? highlightCode(code, lang, options.theme) : code.split("\n");
	}
	// A diff's frame names the file it changes.
	const label = diff ? (diff[0]?.path ?? "diff") : lang;
	const indent = options.codeIndent ?? 2;
	// A literal body takes its fence rows to column 0 with it, so the block stays aligned.
	const border = (text: string): Row[] =>
		indent > 0
			? wrap(styles.codeBorder(text), width)
			: wrap(styles.codeBorder(text), r.fullWidth).map(literal => ({ literal }));
	// A frame's hairlines span what the fence rows would (the container's width, or the full row for a literal body),
	// capped like a thematic break so wide terminals do not get a full-width row that reflows in history on resize.
	const barWidth = Math.min(indent > 0 ? width : r.fullWidth, MAX_RULE);
	const framed = options.codeFrame === true;
	const named = diff?.[0]?.path;
	const out: Row[] = border(
		framed ? frameBar(options.theme, barWidth, label) : `\`\`\`${lang ?? ""}${named ? ` ${named}` : ""}`,
	);
	const fence = r.fence?.token === token ? r.fence : undefined;
	const mayHaveUrl = options.hyperlinks === true && code.includes("://");
	{
		let cursor3 = 0;
		const spin5 = (i: number, budget5: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const section = sectionStarts?.get(i);
			if (section !== undefined && framed) out.push(...border(frameBar(options.theme, barWidth, section)));
			// Every line another line follows is final; the last one can still grow or become the closing fence.
			if (fence && i === lines.length - 1) fence.head = out.length;
			const line = mayHaveUrl ? linkUrls(lines[i]!) : lines[i]!;
			if (indent > 0) out.push(...wrap(spaces(indent) + line, width));
			else if (line === "") out.push({ literal: "" });
			else
				each(wrap(line, r.fullWidth), literal => {
					out.push({ literal });
				});

			if (budget5 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin5(i + 1, budget5 - 1);
		};
		unfold(() => spin5(cursor3, 64));
	}
	out.push(...border(framed ? frameBar(options.theme, barWidth) : "```"));
	return out;
}

/** A diff fence's line in its class's tone. */
function diffLine(styles: MarkdownStyles, line: DiffLine): string {
	switch (line.kind) {
		case "header":
			return styles.diffHeader(line.text);
		case "hunk":
			return styles.tone("accent", line.text);
		case "add":
			return styles.tone("success", line.text);
		case "del":
			return styles.tone("error", line.text);
		case "note":
			return styles.dim(line.text);
		case "context":
			return line.text;
	}
}

/**
 * A fence with an info string whose opening line has ended: later text can
 * neither turn its opener back into prose nor drop it as an orphan closing
 * fence ({@link repairOrphanClosingFence} only drops bare fences).
 */
function opensFence(token: Token | undefined): token is Tokens.Code {
	return (
		token?.type === "code" &&
		(token as Tokens.Code).codeBlockStyle !== "indented" &&
		fenceLanguage(token as Tokens.Code) !== undefined &&
		token.raw.includes("\n")
	);
}

/**
 * The fenced code block that makes up a streaming part on its own, when its
 * finished rows are final: the opening fence and every code line another
 * line already follows. The highlighter reads each line in the state the
 * lines before it leave, and each line wraps on its own. Fences whose
 * finished form draws differently stay out: ```` ```mermaid ```` drawn as a
 * diagram, and ```` ```svg ```` (figure Markdown draws a closed one as a
 * picture).
 */
function streamingFence(tokens: readonly Token[], options: MarkdownOptions): Renderer["fence"] {
	let fence: Token | undefined;
	{
		const walked1 = firstKernel(tokens, (token): Returned<Renderer["fence"]> | undefined => {
			if (isBlank(token)) return;
			if (fence) return returning(undefined);
			fence = token;
		});
		if (walked1) return walked1.value;
	}
	if (!opensFence(fence)) return undefined;
	const lang = fenceLanguage(fence);
	// A diff's frame label and line classes depend on lines still to come (its `+++ ` header, a `+++ ` after `--- `).
	if (lang === "svg" || isDiffLanguage(lang) || (lang === "mermaid" && options.mermaid !== false)) return undefined;
	return { token: fence, head: 0 };
}

const CODE_URL = /\b(?:https?|ftp):\/\/[^\s<>"'`]+/g;
const CLOSERS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };

/** `url` without trailing punctuation and closing brackets it did not open. */
function trimUrl(url: string): string {
	let end = url.length;
	{
		const spin6 = (budget6: number): Break | undefined => {
			const last = url[end - 1]!;
			if (/[.,;:!?'"]/.test(last)) {
				end--;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			}
			const opener = CLOSERS[last];
			if (opener === undefined) return BREAK;
			const body = url.slice(0, end);
			if (body.split(opener).length >= body.split(last).length) return BREAK;
			end--;

			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		unfold(() => spin6(64));
	}
	return url.slice(0, end);
}

/** A styled code line with every URL in it wrapped in an OSC 8 hyperlink, across its style changes. */
function linkUrls(line: string): string {
	if (!line.includes(":")) return line;
	const parts = pieces(line);
	let visible = "";
	const offsets: number[] = [];
	parts.forEach((part, index) => {
		if (part.escape) return;
		{
			let cursor4 = 0;
			const spin7 = (i: number, budget7: number): Break | undefined => {
				if (!(i < part.text.length)) return BREAK;
				offsets.push(index);
				if (budget7 === 0) {
					cursor4 = i + 1;
					return;
				}
				return spin7(i + 1, budget7 - 1);
			};
			unfold(() => spin7(cursor4, 64));
		}
		visible += part.text;
	});
	const opens = new Map<number, string>();
	const closes = new Set<number>();
	each(visible.matchAll(CODE_URL), match => {
		const url = trimUrl(match[0]);
		if (!url.includes("://") || url.endsWith("://")) return;
		opens.set(offsets[match.index]!, url);
		closes.add(offsets[match.index + url.length - 1]!);
	});
	if (opens.size === 0) return line;
	let out = "";
	parts.forEach((part, index) => {
		const url = opens.get(index);
		if (url !== undefined) out += `\x1b]8;;${url}\x07`;
		out += part.text;
		if (closes.has(index)) out += "\x1b]8;;\x07";
	});
	return out;
}

function renderQuote(r: Renderer, token: Tokens.Blockquote, width: number): Row[] {
	const { styles, options } = r;
	const border = styles.quoteBorder(`${options.theme.symbols.symbol("md.quoteBorder") || "▏"} `);
	const borderWidth = visibleWidth(border);
	const ctx: InlineContext = { text: text => text, restore: stylePrefix(styles.quote) };
	const inner = renderBlocks(r, token.tokens, Math.max(1, width - borderWidth), ctx, false);
	return inner.map(row => (typeof row === "string" ? border + styles.quote(row) : row));
}

function renderDisplayMath(r: Renderer, latex: string, width: number, ctx: InlineContext): string[] {
	const rows = latexToBlock(latex, r.inline.latex);
	if (rows.length === 0) return wrap(ctx.text(latexToUnicode(latex, r.inline.latex)), width);
	return rows.flatMap(row => wrap(row, width));
}

function listMarker(token: Tokens.List, index: number): string {
	if (!token.ordered) return "- ";
	const start = token.start === "" ? 1 : token.start;
	return `${start + index}. `;
}

function renderList(r: Renderer, token: Tokens.List, width: number, ctx: InlineContext): Row[] {
	const out: Row[] = [];
	token.items.forEach((item, index) => {
		out.push(...renderListItem(r, item, listMarker(token, index), width, ctx));
	});
	return out;
}

function renderListItem(r: Renderer, item: Tokens.ListItem, marker: string, width: number, ctx: InlineContext): Row[] {
	let markerWidth = visibleWidth(marker);
	const out: Row[] = [];
	let lead = r.styles.bullet(marker);
	if (markerWidth >= width) {
		// The marker alone fills the row: it gets a row of its own and the content goes under it.
		out.push(truncate(lead, width, ""));
		lead = "";
		markerWidth = 0;
	}
	const indent = spaces(markerWidth);
	const checkbox = item.task ? `[${item.checked ? "x" : " "}] ` : "";
	let first = true;
	each(item.tokens, child => {
		if (isBlank(child)) return;
		let rows: Row[];
		if (child.type === "list") {
			const nested = renderList(r, child as Tokens.List, Math.max(1, width - NESTED_LIST_INDENT), ctx);
			const pad = spaces(NESTED_LIST_INDENT);
			rows = prefixRows(nested, first ? lead + spaces(Math.max(0, NESTED_LIST_INDENT - markerWidth)) : pad, pad);
		} else if (first && checkbox && (child.type === "text" || child.type === "paragraph")) {
			const hang = markerWidth + checkbox.length;
			rows = prefixRows(renderBlock(r, child, Math.max(1, width - hang), ctx), lead + checkbox, spaces(hang));
		} else {
			const content = renderBlock(r, child, Math.max(1, width - markerWidth), ctx);
			rows = prefixRows(content, first ? lead : indent, indent);
		}
		if (rows.length === 0) return;
		out.push(...rows);
		first = false;
	});
	if (first) out.push(lead + checkbox);
	return out;
}

/** The innermost last block of a document (the last item's last block, a quote's last block). */
function lastLeaf(tokens: readonly Token[]): Token | undefined {
	{
		let cursor5 = tokens.length - 1;
		const spin8 = (i: number, budget8: number): Returned<Token | undefined> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const token = tokens[i]!;
			if (isBlank(token)) {
				if (budget8 === 0) {
					cursor5 = i - 1;
					return;
				}
				return spin8(i - 1, budget8 - 1);
			}
			if (token.type === "list") {
				const item = (token as Tokens.List).items.at(-1);
				return returning(item ? (lastLeaf(item.tokens) ?? token) : token);
			}
			if (token.type === "blockquote") return returning(lastLeaf((token as Tokens.Blockquote).tokens) ?? token);
			if (isDirective(token)) return returning(lastLeaf(token.tokens) ?? token);
			return returning(token);
		};
		{
			const walked2 = unfold(() => spin8(cursor5, 64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return undefined;
}

/** The renderer of top-level `tokens` (a whole document, or a part of one) under `options`. */
function createRenderer(tokens: readonly Token[], fullWidth: number, options: MarkdownOptions): Renderer {
	const colorful = options.colorful ?? true;
	const styles = markdownStyles(options.theme, colorful);
	const prose = proseContext(options.theme, options.textStyle);
	const latex: LatexOptions = { trueColor: options.theme.depth === "truecolor", italics: options.theme.italics };
	return {
		options,
		styles,
		inline: {
			styles,
			hyperlinks: options.hyperlinks ?? false,
			linkUrls: drawsLinkUrls(options),
			linkTarget: options.linkTarget,
			extensionLink: extensionLinkTest(options.linkSchemes ?? []),
			marks: options.marks,
			latex,
		},
		prose,
		header:
			colorful && options.textStyle
				? proseContext(
						options.theme,
						options.textStyle
							.split(" ")
							.filter(token => ATTRIBUTE_TOKENS[token])
							.join(" "),
					)
				: prose,
		growing: options.stream ? growingTable(tokens) : undefined,
		fence: options.stream ? streamingFence(tokens, options) : undefined,
		fullWidth,
	};
}

/**
 * Padded rows of top-level blocks of a streaming document, by the block's
 * source under a {@link blockKey}: a block renders the same wherever it sits
 * (the table still being written aside), so each frame of a growing answer
 * only renders the blocks that changed. Bounded by count and total size.
 */
const blockRows = new LRUCache<string, readonly string[]>({
	max: 2048,
	maxSize: 8 * 1024 * 1024,
	sizeCalculation: (rows, key) => {
		let size = key.length;
		each(rows, row => {
			size += row.length;
		});
		return Math.max(1, size);
	},
});

/**
 * Rows of top-level `tokens` (a whole document, or the settled head or the
 * tail after it), padded to the full width: `renderBlocks` + `padRows`.
 * With a `key` each block's rows come through {@link blockRows}, except the
 * last one when the part is `open` (the block being written changes every
 * frame: caching it would only evict blocks that recur).
 */
function renderPart(
	tokens: readonly Token[],
	inner: number,
	width: number,
	options: MarkdownOptions,
	key: string | undefined | readonly (string | undefined)[],
	open: boolean,
	stable?: { rows: number },
): string[] {
	const r = createRenderer(tokens, width, options);
	const paddingX = options.paddingX ?? 0;
	const contentWidth = Math.max(1, inner);
	// The table still being written is part of the last block: its rows are not the source's alone.
	let uncachedAt = r.growing || open ? tokens.length - 1 : -1;
	{
		const spin9 = (budget9: number): Break | undefined => {
			if (!(uncachedAt >= 0 && isBlank(tokens[uncachedAt]!))) return BREAK;
			uncachedAt--;
			return budget9 === 0 ? undefined : spin9(budget9 - 1);
		};
		unfold(() => spin9(64));
	}
	const out: string[] = [];
	let blank: string | undefined;
	let previous: Token | undefined;
	each(tokens, (token, i) => {
		if (isBlank(token)) {
			previous = token;
			return;
		}
		// A reference definition draws nothing but still ends the block before it with a blank row.
		let rows: readonly string[];
		if (token.type === "def") rows = [];
		else if ((typeof key === "object" ? key[i] : key) === undefined || i === uncachedAt) {
			rows = renderTopBlock(r, token, contentWidth, width, paddingX);
		} else {
			const blockKey = `${typeof key === "object" ? key[i] : key}\0${token.raw}`;
			let cached = blockRows.get(blockKey);
			if (!cached) {
				cached = renderTopBlock(r, token, contentWidth, width, paddingX);
				blockRows.set(blockKey, cached);
			}
			rows = cached;
		}
		if (rows.length === 0 && token.type !== "def") {
			return;
		}
		// A list that interrupts a paragraph (no blank source line between them) follows it directly.
		const interrupts = previous?.type === "paragraph" && token.type === "list";
		if (out.length > 0 && !interrupts) out.push((blank ??= padRows([""], width, paddingX)[0]!));
		rows.forEach(row => {
			out.push(row);
		});
		previous = token;
	});
	if (stable) stable.rows = r.fence?.head ?? 0;
	return out;
}

function growingTable(tokens: readonly Token[]): Renderer["growing"] {
	const leaf = lastLeaf(tokens);
	if (leaf?.type !== "table") return undefined;
	const table = leaf as Tokens.Table;
	const cell = growingTableCell(table.raw);
	return cell >= 0 ? { table, cell } : undefined;
}

/** Expand tabs and unify OSC 8 terminators, as the lexer must see the source; close open spans while streaming. */
function normalizeSource(source: string, stream: boolean): string {
	const tabbed = source.includes("\t") ? source.replaceAll("\t", "   ") : source;
	const unified = tabbed.includes("\x1b") ? tabbed.replace(/(\x1b\]8;[^\x07\x1b]*)\x1b\\/g, "$1\x07") : tabbed;
	return stream ? speculativeStreamingSource(unified) : unified;
}

/** Content rows padded to the full width: `paddingX` blank cells on the left (none for literal rows), spaces to the right edge. */
function padRows(rows: readonly Row[], width: number, paddingX: number): string[] {
	const left = spaces(paddingX);
	return rows.map(row => {
		const line = typeof row === "string" ? left + row : row.literal;
		const free = width - visibleWidth(line);
		return free >= 0 ? line + spaces(free) : truncate(line, width, "");
	});
}

/** Rows of a document still arriving, and how many of them later text can no longer change. */
export interface MarkdownFrame {
	readonly rows: readonly string[];
	/** Leading rows that stay as they are however the source grows (append-only output may retire them). */
	readonly stable: number;
}

/** Blocks that end on their own line: what follows them directly cannot pull them into another block. */
const SELF_TERMINATING: Readonly<Record<string, true>> = { heading: true, hr: true, math: true };

/**
 * How many leading top-level tokens are settled: everything before the last
 * block, when a blank line (or a block that ends itself) separates them and
 * no list before it could take a continuation item.
 */
function settledCount(tokens: readonly Token[], source: string): number {
	let last = tokens.length - 1;
	{
		const spin11 = (budget11: number): Break | undefined => {
			if (!(last >= 0 && tokens[last]!.type === "space")) return BREAK;
			last--;
			return budget11 === 0 ? undefined : spin11(budget11 - 1);
		};
		unfold(() => spin11(64));
	}
	if (last <= 0) return 0;
	// The head ends before the block being written, or before a display math opener left open: it pairs
	// with a closer arriving later, across blank lines.
	let cut = last;
	let next = 0;
	tokens.find((token, i) => {
		if (i >= last) return true;
		// A closed rich block bounds its body: a math opener inside pairs with nothing after it.
		const bounded = token.type === "math" || token.type === "code" || (isDirective(token) && token.closed);
		if (!bounded && OPEN_DISPLAY_MATH.test(token.raw)) {
			cut = i;
			return true;
		}
		next += token.raw.length;
		return false;
	});
	{
		const spin15 = (budget13: number): Returned<number> | undefined => {
			let settled = cut;
			{
				const spin13 = (budget14: number): Break | undefined => {
					if (!(settled > 0 && tokens[settled - 1]!.type === "space")) return BREAK;
					settled--;
					return budget14 === 0 ? undefined : spin13(budget14 - 1);
				};
				unfold(() => spin13(64));
			}
			if (settled === 0) return returning(0);
			const before = tokens[settled - 1]!;
			// A fence or directive opener that interrupts a paragraph ends it as surely as a blank line.
			const separated =
				settled < cut ||
				SELF_TERMINATING[before.type] === true ||
				isClosedFence(before) ||
				(isDirective(before) && before.closed) ||
				(before.type === "paragraph" && (opensFence(tokens[settled]) || opensDirective(tokens[settled])));
			if (!separated) return returning(0);
			// What the block after the head (past the blank lines) may still turn into decides: a block it may
			// still join stays out of the head too.
			if (!joinsAt(before, source, next)) return returning(settled);
			{
				let cursor8 = settled - 1;
				const spin14 = (i: number, budget15: number): Break | undefined => {
					if (!(i < cut)) return BREAK;
					next -= tokens[i]!.raw.length;
					if (budget15 === 0) {
						cursor8 = i + 1;
						return;
					}
					return spin14(i + 1, budget15 - 1);
				};
				unfold(() => spin14(cursor8, 64));
			}
			cut = settled - 1;

			return budget13 === 0 ? undefined : spin15(budget13 - 1);
		};
		return unfold(() => spin15(64)).value;
	}
}

/** A `:::` directive whose opener line has ended: later text cannot turn the line back into prose. */
function opensDirective(token: Token | undefined): boolean {
	return isDirective(token) && /^ {0,3}:/.test(token.raw) && token.raw.includes("\n");
}

/**
 * Whether text from `next` on can still join the block `before` it, after
 * blank lines: a same-marker item or an indented line continues a list
 * (`1. a\n\n2`, then `2.`), an indented line continues indented code, and a
 * `:::tab` (`:::column`) opener still being written joins the group of tabs
 * (columns) before it.
 */
function joinsAt(before: Token, source: string, next: number): boolean {
	if (isDirective(before) && before.implicit)
		return !source.includes("\n", next) && /^ {0,3}(?::|$)/.test(source.slice(next));
	if (before.type === "list")
		return !LIST_ENDED.test(source.slice(next, next + 1)) || listMayContinueAt(source, next, before.raw);
	if (before.type === "code" && (before as Tokens.Code).codeBlockStyle === "indented")
		return !INDENT_ENDED.test(source.slice(next, next + 4));
	return false;
}

/** A line whose text starts at column 0: appends can continue a list above it only with a marker. */
const LIST_ENDED = /^\S/;
/** A line whose text starts within three columns: appends cannot make it continue indented code. */
const INDENT_ENDED = /^ {0,3}\S/;
/** A display math opener at the start of a line (after quote or list indentation). */
const OPEN_DISPLAY_MATH = /(?:^|\n)[ \t>]*(?:\$\$|\\\[|\\begin\{)/;

function isClosedFence(token: Token): boolean {
	return token.type === "code" && /\n[ \t]*(?:`{3,}|~{3,})[ \t]*\n?$/.test(token.raw);
}

/** Rows of the settled heads of streaming documents, by prefix (see `renderMarkdownFrame`). */
const settledHeads = new LRUCache<string, readonly string[]>({ max: 64 });

/**
 * A cache key for blocks rendered under `options` at `width` with the
 * document's reference definitions `links`; undefined when options hold
 * callbacks.
 */
function blockKey(width: number, options: MarkdownOptions, links: string): string | undefined {
	if (options.linkTarget || options.marks) return undefined;
	return [
		themeCacheId(options.theme),
		width,
		widthEpoch(),
		options.paddingX ?? 0,
		options.colorful ?? true,
		options.hyperlinks ?? false,
		drawsLinkUrls(options),
		options.textSizing ?? false,
		options.mermaid ?? true,
		options.codeFrame ?? false,
		options.textStyle ?? "",
		options.codeIndent ?? 2,
		options.linkSchemes?.join(",") ?? "",
		links,
	].join("|");
}

/** Whether named links draw their ` (href)` suffix: always without OSC 8, where the label alone loses the target. */
function drawsLinkUrls(options: MarkdownOptions): boolean {
	return options.linkUrls !== false || options.hyperlinks !== true;
}

/** The reference definitions of a lexed document, as a key part ("" when there are none). */
function linksKey(tokens: TokensList): string {
	{
		const walked3 = firstKernel(forInKeys(tokens.links), (_): Returned<string> | undefined => {
			return returning(JSON.stringify(tokens.links));
		});
		if (walked3) return walked3.value;
	}
	return "";
}

/**
 * A streaming document's settled head, lexed once: the leading top-level
 * tokens that text appended to the document can no longer change
 * ({@link settledCount}). A later frame whose source extends this frame's
 * lexes only what follows the head; the result equals lexing it whole, since
 * the head's tokens are final and every block tokenizer reads only the text
 * from its own start. Two things read across that boundary and keep a head
 * from being kept: reference definitions (they resolve links document-wide)
 * and display math or bare environments (an opener in the head pairs with a
 * closer arriving later).
 */
interface StreamHead {
	/** Source of the stream's latest frame; the next frame reuses the head only when it extends it. */
	source: string;
	/** Concatenated raws of `tokens`: a prefix of every later frame's normalized source. */
	prefix: string;
	tokens: readonly Token[];
}

/** Recent stream heads, most recent first (one per document streaming at once). */
const streamHeads: StreamHead[] = [];
const STREAM_HEADS = 8;
/** What makes a head's tokens depend on text after it: display math openers, bare environments. */
const CROSS_BLOCK = /\$\$|\\\[|\\begin\{/;

/** Tokens of a streaming frame, through the head of an earlier frame `source` extends. */
function lexStream(source: string, normalized: string): { tokens: Token[]; links: string; head?: StreamHead } {
	{
		let cursor9 = 0;
		const spin16 = (
			i: number,
			budget16: number,
		): Returned<{ tokens: Token[]; links: string; head?: StreamHead }> | Break | undefined => {
			if (!(i < streamHeads.length)) return BREAK;
			const head = streamHeads[i]!;
			if (!source.startsWith(head.source) || !normalized.startsWith(head.prefix)) {
				if (budget16 === 0) {
					cursor9 = i + 1;
					return;
				}
				return spin16(i + 1, budget16 - 1);
			}
			const tail = lexMarkdown(normalized.slice(head.prefix.length));
			if (linksKey(tail) !== "") {
				// A definition resolves links document-wide from now on: this stream lexes whole.
				streamHeads.splice(i, 1);
				return BREAK;
			}
			if (i > 0) {
				streamHeads.splice(i, 1);
				streamHeads.unshift(head);
			}
			return returning({ tokens: head.tokens.concat(tail), links: "", head });
		};
		{
			const walked4 = unfold(() => spin16(cursor9, 64));
			if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
		}
	}
	const tokens = lexMarkdown(normalized);
	return { tokens, links: linksKey(tokens) };
}

/**
 * Remember the settled head of a streaming frame for the frames after it.
 * {@link settledCount} can call a head settled that the last block, still
 * being written, joins later: a list it asks about where the blank rows
 * before that block start (`1. a\n\n7`, then `7.`), a list or indented code
 * that an indented line continues (`- a\n\n    `, then `    b`). Such a head
 * is not kept; the frames after it lex from the last head kept.
 */
function keepStreamHead(
	source: string,
	tokens: readonly Token[],
	settled: number,
	links: string,
	head: StreamHead | undefined,
): StreamHead | undefined {
	if (links !== "" || source.includes("\r")) return undefined;
	const kept = head?.tokens.length ?? 0;
	if (settled > kept) {
		let added = "";
		{
			let cursor10 = kept;
			const spin17 = (i: number, budget17: number): Break | undefined => {
				if (!(i < settled)) return BREAK;
				added += tokens[i]!.raw;
				if (budget17 === 0) {
					cursor10 = i + 1;
					return;
				}
				return spin17(i + 1, budget17 - 1);
			};
			unfold(() => spin17(cursor10, 64));
		}
		if (!CROSS_BLOCK.test(added)) {
			const prefix = (head?.prefix ?? "") + added;
			if (head) {
				head.prefix = prefix;
				head.tokens = tokens.slice(0, settled);
			} else {
				head = { source, prefix, tokens: tokens.slice(0, settled) };
				streamHeads.unshift(head);
				if (streamHeads.length > STREAM_HEADS) streamHeads.pop();
			}
		}
	}
	if (head) head.source = source;
	return head;
}

/**
 * Rows of a settled head in a document that defines references: each block resolves them against the
 * definitions before it ({@link lexWithPriorDefinitions}), cached per block under those definitions.
 */
function renderPriorDefinitions(
	blocks: readonly Token[],
	from: number,
	inner: number,
	width: number,
	options: MarkdownOptions,
	open: boolean,
	stable?: { rows: number },
): string[] {
	const lexed = lexWithPriorDefinitions(blocks, from);
	const keys = new Map<string, string | undefined>();
	const blockKeys = lexed.keys.map(links => {
		if (!keys.has(links)) keys.set(links, blockKey(width, options, links));
		return keys.get(links);
	});
	return renderPart(lexed.tokens, inner, width, options, blockKeys, open, stable);
}

/** Rows of `source` at `width`, padded to the full width. Empty or blank sources have no rows. */
export function renderMarkdown(source: string, width: number, options: MarkdownOptions): string[] {
	return [...renderMarkdownFrame(source, width, options).rows];
}

/** `options` with the host's look where they leave `colorful`, `mermaid`, `linkUrls` or `codeFrame` unset. */
function withHostLook(options: MarkdownOptions): MarkdownOptions {
	if (
		options.colorful !== undefined &&
		options.mermaid !== undefined &&
		options.linkUrls !== undefined &&
		options.codeFrame !== undefined
	)
		return options;
	const look = markdownLook();
	return {
		...options,
		colorful: options.colorful ?? look.colorful,
		mermaid: options.mermaid ?? look.mermaid,
		linkUrls: options.linkUrls ?? look.linkUrls,
		codeFrame: options.codeFrame ?? look.codeFrame,
	};
}

/**
 * Stand-ins for printable ASCII, U+10FF21 to U+10FF7E: one cell wide, nothing to Markdown, and in the last
 * private-use page, where icon fonts put no glyphs. All share the high surrogate {@link SHIELD}.
 */
const SHIELD = "\udbff";
const SHIELD_LOW = 0xdf00;
const SHIELDED = /\udbff([\udf21-\udf7e])/g;

/** `text` for a Markdown source where it is not Markdown: {@link renderMarkdownFrame} draws it as written. */
export function shieldLiteral(text: string): string {
	return text.replace(/[!-~]/g, char => SHIELD + String.fromCharCode(SHIELD_LOW + char.charCodeAt(0)));
}

function unshield(text: string): string {
	if (!text.includes(SHIELD)) return text;
	return text.replace(SHIELDED, (_, low: string) => String.fromCharCode(low.charCodeAt(0) - SHIELD_LOW));
}

/**
 * `source` with the runs of `marks` shielded, and the marks by their shielded text: a ranged mark then
 * matches its own run, never the same letters elsewhere (`sec` in `seconds`).
 */
function shieldMarks(source: string, marks: readonly TspSpan[]): { source: string; marks: TspSpan[] } {
	const ranged = marks.filter(mark => mark.from !== undefined && mark.to !== undefined);
	ranged.sort((a, b) => a.from! - b.from!);
	const shielded = new Map<string, TspSpan>();
	const add = (mark: TspSpan, run: string): string => {
		const t = shieldLiteral(run);
		if (!shielded.has(t)) shielded.set(t, { ...mark, t });
		return t;
	};
	let text = "";
	let at = 0;
	each(ranged, mark => {
		const run = source.slice(mark.from, mark.to);
		if (run === "") return;
		text += source.slice(at, mark.from) + add(mark, run);
		at = mark.to!;
	});
	text += source.slice(at);
	if (ranged.length < marks.length) {
		// Longest first: a label inside a longer one must not take part of it.
		const unranged = marks.filter(mark => mark.t !== "" && (mark.from === undefined || mark.to === undefined));
		unranged.sort((a, b) => b.t.length - a.t.length);
		each(unranged, mark => {
			if (text.includes(mark.t)) text = text.replaceAll(mark.t, add(mark, mark.t));
		});
	}
	return { source: text, marks: [...shielded.values()] };
}

/**
 * Rows of `source` at `width` and the stable prefix among them: the rows of
 * every block before the last one being written (and the blank row after
 * them), plus the top padding, plus the finished lines when that last block
 * is a fenced code block ({@link streamingFence}). With `stream` off nothing is
 * stable: the caller owns the whole document.
 */
export function renderMarkdownFrame(source: string, width: number, options: MarkdownOptions): MarkdownFrame {
	const shown = options.marks?.length ? shieldMarks(source, options.marks) : undefined;
	const text = shown?.source ?? source;
	const marks = shown?.marks.length ? shown.marks : undefined;
	if (!text.includes(SHIELD)) return renderFrame(text, width, { ...options, marks });
	const { linkTarget } = options;
	const { rows, stable } = renderFrame(text, width, {
		...options,
		marks,
		linkTarget: linkTarget && (href => linkTarget(unshield(href))),
	});
	return { rows: rows.map(unshield), stable };
}

function renderFrame(source: string, width: number, given: MarkdownOptions): MarkdownFrame {
	if (!source.trim()) return { rows: [], stable: 0 };
	const options = withHostLook(given);
	const stream = options.stream ?? false;
	const normalized = normalizeSource(source, stream);
	const inner = Math.max(1, width - 2 * (options.paddingX ?? 0));
	const paddingY = options.paddingY ?? 0;
	if (!stream) {
		const tokens = lexMarkdown(repairOrphanClosingFence(normalized));
		const key = blockKey(width, options, linksKey(tokens));
		const rows = renderPart(tokens, inner, width, options, key, false);
		return { rows: paddingY > 0 ? padVertically(rows, width, paddingY, []) : rows, stable: 0 };
	}
	const lexed = lexStream(source, normalized);
	const tokens = lexed.tokens;
	const settled = settledCount(tokens, normalized);
	const head = keepStreamHead(source, tokens, settled, lexed.links, lexed.head);
	const key = blockKey(width, options, lexed.links);
	// With reference definitions every block resolves them against the ones before it, the open tail
	// too: rows are a function of the source up to them, whatever the settled count is.
	const defined = lexed.links !== "";
	if (settled === 0) {
		const fence = { rows: 0 };
		const rows = defined
			? renderPriorDefinitions(tokens, 0, inner, width, options, true, fence)
			: renderPart(tokens, inner, width, options, key, true, fence);
		return {
			rows: paddingY > 0 ? padVertically(rows, width, paddingY, []) : rows,
			stable: fence.rows > 0 ? paddingY + fence.rows : 0,
		};
	}
	// Rows of a settled head are a function of its source alone (each block resolves reference links
	// against the definitions before it), so they never change as the document grows: the terminal may
	// already hold them in history. Drawn once per prefix, options and width.
	let headRows: readonly string[] | undefined;
	const headKey = blockKey(width, options, "");
	let settledKey: string | undefined;
	if (headKey !== undefined) {
		let prefix = head?.tokens.length === settled ? head.prefix : undefined;
		if (prefix === undefined) {
			prefix = "";
			{
				let cursor11 = 0;
				const spin18 = (i: number, budget18: number): Break | undefined => {
					if (!(i < settled)) return BREAK;
					prefix += tokens[i]!.raw;
					if (budget18 === 0) {
						cursor11 = i + 1;
						return;
					}
					return spin18(i + 1, budget18 - 1);
				};
				unfold(() => spin18(cursor11, 64));
			}
		}
		settledKey = `${headKey}|${Bun.hash(prefix).toString(36)}|${prefix.length}`;
		headRows = settledHeads.get(settledKey);
	}
	if (!headRows) {
		headRows =
			lexed.links === ""
				? renderPart(tokens.slice(0, settled), inner, width, options, key, false)
				: renderPriorDefinitions(tokens.slice(0, settled), 0, inner, width, options, false);
		if (settledKey !== undefined) settledHeads.set(settledKey, headRows);
	}
	const fence = { rows: 0 };
	const tailRows = defined
		? renderPriorDefinitions(tokens, settled, inner, width, options, true, fence)
		: renderPart(tokens.slice(settled), inner, width, options, key, true, fence);
	const separator = headRows.length > 0 && tailRows.length > 0;
	const rows: string[] = [];
	{
		let cursor12 = 0;
		const spin19 = (i: number, budget19: number): Break | undefined => {
			if (!(i < paddingY)) return BREAK;
			rows.push(spaces(width));
			if (budget19 === 0) {
				cursor12 = i + 1;
				return;
			}
			return spin19(i + 1, budget19 - 1);
		};
		unfold(() => spin19(cursor12, 64));
	}
	each(headRows, row => {
		rows.push(row);
	});
	const stable = rows.length + (separator ? 1 : 0) + fence.rows;
	if (separator) rows.push(spaces(width));
	each(tailRows, row => {
		rows.push(row);
	});
	{
		let cursor13 = 0;
		const spin20 = (i: number, budget20: number): Break | undefined => {
			if (!(i < paddingY)) return BREAK;
			rows.push(spaces(width));
			if (budget20 === 0) {
				cursor13 = i + 1;
				return;
			}
			return spin20(i + 1, budget20 - 1);
		};
		unfold(() => spin20(cursor13, 64));
	}
	return { rows, stable };
}

/** `rows` between `count` blank rows above and below. */
function padVertically(rows: readonly string[], width: number, count: number, out: string[]): string[] {
	{
		let cursor14 = 0;
		const spin21 = (i: number, budget21: number): Break | undefined => {
			if (!(i < count)) return BREAK;
			out.push(spaces(width));
			if (budget21 === 0) {
				cursor14 = i + 1;
				return;
			}
			return spin21(i + 1, budget21 - 1);
		};
		unfold(() => spin21(cursor14, 64));
	}
	each(rows, row => {
		out.push(row);
	});
	{
		let cursor15 = 0;
		const spin22 = (i: number, budget22: number): Break | undefined => {
			if (!(i < count)) return BREAK;
			out.push(spaces(width));
			if (budget22 === 0) {
				cursor15 = i + 1;
				return;
			}
			return spin22(i + 1, budget22 - 1);
		};
		unfold(() => spin22(cursor15, 64));
	}
	return out;
}
