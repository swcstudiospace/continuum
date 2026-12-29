import type { TurndownNode, TurndownPlugin, TurndownServiceLike } from "./types";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Elements named `name` below `node` in document order, not descending into nested tables. */
function descendantElements(node: TurndownNode, name: string, limit = Number.POSITIVE_INFINITY): TurndownNode[] {
	const matches: TurndownNode[] = [];
	const stack: TurndownNode[] = [];
	const pushChildren = (parent: TurndownNode): void => {
		const children = parent.children;
		{
			let cursor = children.length - 1;
			const spin = (index: number, budget: number): Break | undefined => {
				if (!(index >= 0)) return BREAK;
				stack.push(children[index]!);
				if (budget === 0) {
					cursor = index - 1;
					return;
				}
				return spin(index - 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
	};
	pushChildren(node);
	{
		const spin2 = (budget2: number): Break | undefined => {
			if (!(stack.length > 0 && matches.length < limit)) return BREAK;
			const child = stack.pop()!;
			if (child.nodeName === name) matches.push(child);
			if (child.nodeName !== "TABLE") pushChildren(child);

			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	return matches;
}

function isHeadingTable(node: TurndownNode): boolean {
	if (node.nodeName !== "TABLE") return false;
	const firstRow = descendantElements(node, "TR", 1)[0];
	if (!firstRow) return false;
	const cells = Array.from(firstRow.children);
	return cells.length > 0 && cells.every(cell => cell.nodeName === "TH");
}

function cellAlignment(cell: TurndownNode): "left" | "center" | "right" | undefined {
	const explicit = cell.getAttribute("align")?.toLowerCase();
	if (explicit === "left" || explicit === "center" || explicit === "right") return explicit;
	const style = cell.getAttribute("style") ?? "";
	const styled = /(?:^|;)\s*text-align\s*:\s*(left|center|right)\s*(?:;|$)/i.exec(style)?.[1]?.toLowerCase();
	return styled === "left" || styled === "center" || styled === "right" ? styled : undefined;
}

function alignmentMarker(cell: TurndownNode): string {
	const alignment = cellAlignment(cell);
	if (alignment === "left") return ":--";
	if (alignment === "center") return ":-:";
	if (alignment === "right") return "--:";
	return "---";
}

function renderTable(service: TurndownServiceLike, table: TurndownNode): string {
	const rows = descendantElements(table, "TR");
	const rendered: string[] = [];
	{
		let cursor2 = 0;
		const spin3 = (rowIndex: number, budget3: number): Break | undefined => {
			if (!(rowIndex < rows.length)) return BREAK;
			const row = rows[rowIndex];
			if (!row) {
				if (budget3 === 0) {
					cursor2 = rowIndex + 1;
					return;
				}
				return spin3(rowIndex + 1, budget3 - 1);
			}
			const cells = Array.from(row.children).filter(cell => cell.nodeName === "TH" || cell.nodeName === "TD");
			const values = cells.map(cell => service.convertChildren(cell).trim());
			rendered.push(`| ${values.join(" | ")} |`);
			if (rowIndex === 0) rendered.push(`| ${cells.map(alignmentMarker).join(" | ")} |`);

			if (budget3 === 0) {
				cursor2 = rowIndex + 1;
				return;
			}
			return spin3(rowIndex + 1, budget3 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}
	return `\n\n${rendered.join("\n")}\n\n`;
}

/** Install GitHub fenced code blocks selected by `highlight-source-*` wrappers. */
export const highlightedCodeBlock: TurndownPlugin = service => {
	service.addRule("highlightedCodeBlock", {
		skipContent: true,
		filter(node) {
			return node.nodeName === "DIV" && /(?:^|\s)highlight-source-([^\s]+)/.test(node.getAttribute("class") ?? "");
		},
		replacement(_content, node, options) {
			const language = /(?:^|\s)highlight-source-([^\s]+)/.exec(node.getAttribute("class") ?? "")?.[1] ?? "";
			const text = descendantElements(node, "PRE", 1)[0]?.textContent ?? "";
			return `\n\n${options.fence}${language}\n${text}\n${options.fence}\n\n`;
		},
	});
};

/** Install GFM strikethrough conversion. */
export const strikethrough: TurndownPlugin = service => {
	service.addRule("strikethrough", {
		filter: ["del", "s", "strike"],
		replacement(content) {
			return `~${content}~`;
		},
	});
};

/** Install GFM task-list checkbox conversion. */
export const taskListItems: TurndownPlugin = service => {
	service.addRule("taskListItems", {
		skipContent: true,
		filter(node) {
			return (
				node.nodeName === "INPUT" &&
				node.parentNode?.nodeName === "LI" &&
				(node.getAttribute("type") ?? "").toLowerCase() === "checkbox"
			);
		},
		replacement(_content, node) {
			return node.hasAttribute("checked") ? "[x] " : "[ ] ";
		},
	});
};

/** Install GFM table conversion for tables with a heading row. */
export const tables: TurndownPlugin = service => {
	service.addRule("table", {
		skipContent: true,
		filter: isHeadingTable,
		replacement(_content, node) {
			return renderTable(service, node);
		},
	});
};

/** Install every GFM rule used by the coding agent. */
export const gfm: TurndownPlugin = service => {
	highlightedCodeBlock(service);
	strikethrough(service);
	tables(service);
	taskListItems(service);
};
