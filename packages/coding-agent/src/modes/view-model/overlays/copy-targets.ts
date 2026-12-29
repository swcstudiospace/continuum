import type { AgentMessage } from "@swcstudio/continuum-agent-core";
import type { ToolCall } from "@swcstudio/continuum-ai";
import { isDirective, lexMarkdown } from "@swcstudio/continuum-tui/text/markdown/lexer";
import type { Token, Tokens } from "@swcstudio/continuum-utils/marked";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** A runnable command found in the transcript. */
export interface LastCommand {
	kind: "bash" | "eval";
	code: string;
	/** Highlight language: "bash" for bash, or the resolved eval language ("python"/"javascript"). */
	language: string;
}

function extractEvalCode(args: unknown): { code: string; language: string } | undefined {
	if (!args || typeof args !== "object") return undefined;
	const argsObj = args as { cells?: unknown; code?: unknown };
	const cells = Array.isArray(argsObj.cells)
		? argsObj.cells
		: typeof argsObj.code === "string"
			? [argsObj]
			: undefined;
	if (!cells) return undefined;

	const codeBlocks: string[] = [];
	let language = "python";
	let languageResolved = false;
	each(cells, cell => {
		if (!cell || typeof cell !== "object") return;
		const code = (cell as { code?: unknown }).code;
		if (typeof code !== "string" || code.length === 0) return;
		codeBlocks.push(code);
		if (!languageResolved) {
			const lang = (cell as { language?: unknown }).language;
			language = lang === "js" ? "javascript" : "python";
			languageResolved = true;
		}
	});

	return codeBlocks.length > 0 ? { code: codeBlocks.join("\n\n"), language } : undefined;
}

/** Runnable command carried by a `bash`/`eval` tool call, if any. */
export function commandFromToolCall(tc: ToolCall): LastCommand | undefined {
	if (tc.name === "bash" && typeof tc.arguments.command === "string") {
		return { kind: "bash", code: tc.arguments.command, language: "bash" };
	}
	if (tc.name === "eval") {
		const evalResult = extractEvalCode(tc.arguments);
		if (evalResult) return { kind: "eval", code: evalResult.code, language: evalResult.language };
	}
	return undefined;
}

/** Walk the transcript backwards for the most recent bash command or eval code. */
export function extractLastCommand(messages: readonly AgentMessage[]): LastCommand | undefined {
	{
		let cursor = messages.length - 1;
		const spin2 = (i: number, budget: number): Returned<LastCommand | undefined> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const msg = messages[i];
			if (msg.role !== "assistant") {
				if (budget === 0) {
					cursor = i - 1;
					return;
				}
				return spin2(i - 1, budget - 1);
			}
			const toolCalls = msg.content.filter((c): c is ToolCall => c.type === "toolCall");
			{
				let cursor2 = toolCalls.length - 1;
				const spin = (j: number, budget2: number): Returned<LastCommand | undefined> | Break | undefined => {
					if (!(j >= 0)) return BREAK;
					const command = commandFromToolCall(toolCalls[j]!);
					if (command) return returning(command);

					if (budget2 === 0) {
						cursor2 = j - 1;
						return;
					}
					return spin(j - 1, budget2 - 1);
				};
				{
					const walked = unfold(() => spin(cursor2, 64));
					if (walked !== undefined && walked !== BREAK) return walked;
				}
			}

			if (budget === 0) {
				cursor = i - 1;
				return;
			}
			return spin2(i - 1, budget - 1);
		};
		{
			const walked1 = unfold(() => spin2(cursor, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return undefined;
}

/** Concatenated visible text of an assistant message, verbatim; undefined when blank. */
export function assistantText(msg: AgentMessage): string | undefined {
	if (msg.role !== "assistant") return undefined;
	let text = "";
	each(msg.content, content => {
		if (content.type === "text") text += content.text;
	});
	return text.trim() ? text : undefined;
}

/** A fenced code block extracted from assistant markdown. */
export interface CodeBlock {
	/** Info string after the opening fence (language id), trimmed. */
	lang: string;
	/** Block body with the trailing newline stripped. */
	code: string;
}

/** A hyperlink found in assistant markdown: inline `[text](href)`, `<autolink>`, bare URL, or reference link. */
export interface LinkTarget {
	/** Visible link label flattened to one display row; falls back to `href` when empty. */
	text: string;
	/** Absolute http(s) URL as marked resolved it. */
	href: string;
}

type TokenWithChildren = Token & { tokens?: Token[]; items?: Token[] };

/**
 * Fenced code blocks of assistant markdown in document order (inside list
 * items and rich blocks too, never inside quotes), tokenized as the renderer does.
 */
function extractCodeBlocks(text: string): CodeBlock[] {
	const blocks: CodeBlock[] = [];
	const walk = (tokens: readonly Token[] | undefined): void => {
		each(tokens ?? [], token => {
			if (token.type === "code") {
				const code = token as Tokens.Code;
				if (code.codeBlockStyle !== "indented") blocks.push({ lang: (code.lang ?? "").trim(), code: code.text });
			} else if (token.type === "list") walk((token as Tokens.List).items);
			else if (token.type === "list_item" || isDirective(token)) walk(token.tokens);
		});
	};
	walk(lexMarkdown(text));
	return blocks;
}

/** Walk the transcript backwards for the most recent fenced assistant code block. */
export function extractLastCodeBlock(messages: readonly AgentMessage[]): CodeBlock | undefined {
	{
		let cursor3 = messages.length - 1;
		const spin3 = (i: number, budget3: number): Returned<CodeBlock | undefined> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const text = assistantText(messages[i]!);
			if (!text) {
				if (budget3 === 0) {
					cursor3 = i - 1;
					return;
				}
				return spin3(i - 1, budget3 - 1);
			}
			const blocks = extractCodeBlocks(text);
			if (blocks.length > 0) return returning(blocks[blocks.length - 1]);

			if (budget3 === 0) {
				cursor3 = i - 1;
				return;
			}
			return spin3(i - 1, budget3 - 1);
		};
		{
			const walked2 = unfold(() => spin3(cursor3, 64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return undefined;
}

/**
 * The http(s) links the renderer would draw for `text`, in document order and
 * deduplicated by href (fenced code, code spans and escapes never link). Only
 * http(s) targets qualify: the result feeds the clipboard and the system opener.
 */
function extractLinks(text: string): LinkTarget[] {
	const seen = new Set<string>();
	const links: LinkTarget[] = [];
	const walk = (tokens: readonly Token[] | undefined): void => {
		each(tokens ?? [], token => {
			if (token.type === "link") {
				const link = token as Tokens.Link;
				if (/^https?:\/\//i.test(link.href) && !seen.has(link.href)) {
					seen.add(link.href);
					links.push({
						text: link.text.replace(/\s+/g, " ").trim() || link.href,
						href: link.href,
					});
				}
				return;
			}
			if (token.type === "table") {
				const table = token as Tokens.Table;
				each(table.header, cell => {
					walk(cell.tokens);
				});
				each(table.rows, row => {
					each(row, cell => {
						walk(cell.tokens);
					});
				});
				return;
			}
			if (isDirective(token)) walk(token.titleTokens);
			const node = token as TokenWithChildren;
			walk(node.items);
			walk(node.tokens);
		});
	};
	walk(lexMarkdown(text));
	return links;
}

/** Walk the transcript backwards for the most recent link in an assistant message. */
export function extractLastLink(messages: readonly AgentMessage[]): LinkTarget | undefined {
	{
		let cursor4 = messages.length - 1;
		const spin4 = (i: number, budget4: number): Returned<LinkTarget | undefined> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const text = assistantText(messages[i]!);
			if (!text) {
				if (budget4 === 0) {
					cursor4 = i - 1;
					return;
				}
				return spin4(i - 1, budget4 - 1);
			}
			const links = extractLinks(text);
			if (links.length > 0) return returning(links[links.length - 1]);

			if (budget4 === 0) {
				cursor4 = i - 1;
				return;
			}
			return spin4(i - 1, budget4 - 1);
		};
		{
			const walked3 = unfold(() => spin4(cursor4, 64));
			if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
		}
	}
	return undefined;
}
