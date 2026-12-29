/**
 * Relative prose links handed to a native terminal resolved: it renders the
 * Markdown source itself and would resolve `./a.ts` against its own idea of
 * the working directory.
 */
import { isDirective, lexMarkdown, type Token } from "@swcstudio/continuum-tui/text/markdown/lexer";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/**
 * `text` with the destination of every inline link and link definition
 * replaced by `resolve(href)` (when it names another target); everything
 * else stays byte for byte. Links inside code, images and autolinks are left
 * alone, as is a link whose source cannot be located exactly.
 */
export function rewriteLinkDestinations(text: string, resolve: (href: string) => string | undefined): string {
	if (!text.includes("]")) return text;
	const edits: { start: number; end: number; target: string }[] = [];
	let cursor = 0;
	const visit = (tokens: readonly Token[] | undefined): void => {
		each(tokens ?? [], token => {
			const at = token.raw ? text.indexOf(token.raw, cursor) : -1;
			if (token.type === "link" || token.type === "def") {
				if (at < 0) return;
				cursor = at + token.raw.length;
				const href = "href" in token && typeof token.href === "string" ? token.href : "";
				const target = href ? resolve(href) : undefined;
				if (!target || target === href) return;
				// The destination follows the label: `](dest` for links, `]: dest` for definitions.
				const opener = token.type === "link" ? "](" : "]:";
				const labelEnd = token.raw.indexOf(opener);
				if (labelEnd < 0) return;
				let start = labelEnd + opener.length;
				{
					const spin = (budget: number): Break | undefined => {
						if (!(token.raw[start] === " " || token.raw[start] === "\t")) return BREAK;
						start++;
						return budget === 0 ? undefined : spin(budget - 1);
					};
					unfold(() => spin(64));
				}
				const raw = token.raw.slice(start);
				const bracketed = raw.startsWith("<") && raw.indexOf(">") > 0;
				const dest = bracketed ? raw.slice(1, raw.indexOf(">")) : (/^[^\s)]+/.exec(raw)?.[0] ?? "");
				if (dest !== href) return;
				const offset = at + start + (bracketed ? 1 : 0);
				edits.push({ start: offset, end: offset + dest.length, target });
				return;
			}
			const nested = "tokens" in token && Array.isArray(token.tokens) ? token.tokens : undefined;
			const items = token.type === "list" && "items" in token ? (token.items as readonly Token[]) : undefined;
			if (token.type === "image" || token.type === "code" || token.type === "codespan" || (!nested && !items)) {
				if (at >= 0) cursor = at + token.raw.length;
				return;
			}
			// A rich block's title sits on its opener line, before its body.
			if (isDirective(token)) visit(token.titleTokens);
			visit(nested);
			visit(items);
		});
	};
	visit(lexMarkdown(text));
	let out = text;
	each(edits.reverse(), edit => {
		out = out.slice(0, edit.start) + edit.target + out.slice(edit.end);
	});
	return out;
}
