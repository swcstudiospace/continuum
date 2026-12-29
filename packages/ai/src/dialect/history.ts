import type {
	Api,
	AssistantMessage,
	Context,
	ImageContent,
	Message,
	Model,
	TextContent,
	ToolCall,
	ToolResultMessage,
} from "../types";
import { breakRenderedEncoderTokens, defuseInbandMessages } from "../utils/tool-markup-defuse";
import { getDialectDefinition } from "./factory";
import type { Dialect, DialectDefinition, DialectToolResult, InbandTool } from "./types";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export function encodeInbandToolHistory(
	messages: Context["messages"],
	dialect: Dialect,
	tools: readonly InbandTool[] = [],
	/** The request's model: a grammar its host also heals is defused here too. */
	model?: Model<Api>,
): Context["messages"] {
	const definition = getDialectDefinition(dialect);
	const out: Message[] = [];
	// This rewrite is the request's wire form: defuse the dialect's syntax in what
	// the model was shown before real calls are spelled out in it.
	const shown = defuseInbandMessages(messages, dialect, model, tools);
	{
		let i = 0;
		const spin2 = (budget: number): Break | undefined => {
			if (!(i < shown.length)) return BREAK;
			const message = shown[i]!;
			if (message.role === "assistant") {
				out.push(encodeAssistantMessage(message, definition, tools));
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (message.role === "toolResult") {
				const run: ToolResultMessage[] = [];
				let j = i;
				{
					const spin = (budget2: number): Break | undefined => {
						if (!(j < shown.length && shown[j]!.role === "toolResult")) return BREAK;
						run.push(shown[j] as ToolResultMessage);
						j++;

						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
				out.push(encodeToolResults(run, definition));
				i = j - 1;
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			out.push(message);

			i++;
			return budget === 0 ? undefined : spin2(budget - 1);
		};
		unfold(() => spin2(64));
	}
	return breakRenderedEncoderTokens(out, model);
}

function encodeAssistantMessage(
	message: AssistantMessage,
	definition: DialectDefinition,
	tools: readonly InbandTool[],
): AssistantMessage {
	const toolCalls = message.content.filter((block): block is ToolCall => block.type === "toolCall");
	if (toolCalls.length === 0) return message;
	const prose = message.content
		.filter((block): block is TextContent => block.type === "text")
		.map(block => block.text)
		.join("\n");
	const rendered = definition.renderAssistantToolCalls(toolCalls, { tools });
	const text = prose.trim().length > 0 ? `${prose.trimEnd()}\n${rendered}` : rendered;
	return { ...message, content: [{ type: "text", text }] };
}

function encodeToolResults(results: readonly ToolResultMessage[], definition: DialectDefinition): Message {
	const dialectResults: DialectToolResult[] = [];
	const images: ImageContent[] = [];
	{
		let cursor = 0;
		const spin3 = (index: number, budget3: number): Break | undefined => {
			if (!(index < results.length)) return BREAK;
			const result = results[index]!;
			let text = "";
			each(result.content, block => {
				if (block.type === "text") text += block.text;
				else if (block.type === "image") images.push(block);
			});
			dialectResults.push({
				id: result.toolCallId,
				name: result.toolName,
				index,
				text,
				isError: result.isError,
			});

			if (budget3 === 0) {
				cursor = index + 1;
				return;
			}
			return spin3(index + 1, budget3 - 1);
		};
		unfold(() => spin3(cursor, 64));
	}
	const content: (TextContent | ImageContent)[] = [
		{ type: "text", text: definition.renderToolResults(dialectResults) },
		...images,
	];
	return { role: "user", content, timestamp: results[0]?.timestamp ?? Date.now() };
}
