/**
 * Recovery for sloppy edit payloads the model emits as plain assistant text
 * instead of an `edit` tool call. The finalized message is rewritten in place
 * (via the agent's `transformAssistantMessage` hook) before it reaches the
 * context, the UI, or tool dispatch: the payload text is lifted out of the
 * text block and re-materialized as a synthetic `edit` tool call, so the
 * normal tool pipeline — validation, approval tiering, execution, rendering,
 * journaling, provider replay — runs it unchanged.
 */
import type { AssistantMessage } from "@swcstudio/continuum-ai";
import type { AssistantMessageRequest } from "@swcstudio/continuum-agent-core";
import { mintToolCallId } from "@swcstudio/continuum-ai/dialect";
import { refusedTextToolCallArguments } from "@swcstudio/continuum-ai/utils/stream-markup-healing";
import { restoreToolMarkup } from "@swcstudio/continuum-ai/utils/tool-markup-defuse";
import { extractInlineSloppyRegions } from "@swcstudio/continuum-natives";
import { type Returned, each, first, returning } from "@swcstudio/continuum-kernel/unfold";

/** The first payload {@link recoverInlineSloppyEdit} would recover from `message`, which is left as it is. */
export function findInlineSloppyEdit(message: AssistantMessage): string | undefined {
	if (!canRecover(message)) return undefined;
	{
		const walked = first(message.content, (block): Returned<string | undefined> | undefined => {
			if (block.type !== "text") return;
			const [region] = extractInlineSloppyRegions(block.text);
			if (region) return returning(region.payload);
		});
		if (walked) return walked.value;
	}
	return undefined;
}

/** Only a clean `stop` turn without tool calls is recovered from. */
function canRecover(message: AssistantMessage): boolean {
	return message.stopReason === "stop" && !message.content.some(block => block.type === "toolCall");
}

/**
 * Convert stray sloppy payloads in `message`'s text blocks into one synthetic
 * `edit` tool call. Mutates the message in place; returns the number of
 * payload regions recovered (0 = message untouched).
 *
 * Fires only on a clean `stop` turn with no tool calls: a `length`-truncated
 * payload must never execute half an edit, and a turn that already carries
 * tool calls handled its own edits (any quoted payload there is commentary).
 * An edit header the model copies from a file or message reached it defused, so
 * the copy is no payload; what it copied into a payload stays defused in the call, where
 * the edit parser reads a defused header as text.
 *
 * With `run` false the call is reported as failed instead: the model has to write the edit again, which
 * tells one it meant from one it was quoting.
 */
export function recoverInlineSloppyEdit(
	message: AssistantMessage,
	request: AssistantMessageRequest,
	run = true,
): number {
	if (!canRecover(message)) return 0;
	const payloads: string[] = [];
	each(message.content, block => {
		if (block.type !== "text") return;
		const regions = extractInlineSloppyRegions(block.text);
		if (regions.length === 0) return;
		let remaining = "";
		let cursor = 0;
		each(regions, region => {
			remaining += block.text.slice(cursor, region.start);
			cursor = region.end;
			payloads.push(region.payload);
		});
		remaining += block.text.slice(cursor);
		block.text = remaining;
	});
	if (payloads.length === 0) return 0;
	message.content = message.content.filter(block => !(block.type === "text" && block.text.trim() === ""));
	const input = restoreToolMarkup(payloads.join("\n"), request.model, request.dialect, true);
	message.content.push({
		type: "toolCall",
		id: mintToolCallId(),
		name: "edit",
		arguments: run ? { input } : refusedTextToolCallArguments(input),
		rawBlock: input,
	});
	return payloads.length;
}
