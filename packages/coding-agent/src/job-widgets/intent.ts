import type { AgentMessage } from "@swcstudio/continuum-agent-core";
import { shortenEmbeddedPaths } from "../utils/render-utils";
import { sanitizeText } from "@swcstudio/continuum-utils";
import { type Break, type Returned, BREAK, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** How many trailing messages {@link resolveToolCallIntent} looks through. */
const INTENT_LOOKBACK = 16;

/**
 * The `i` intent the model wrote on a tool call, found on the call's block in
 * the session's recent assistant messages (the running call's message is the
 * newest assistant message while its tools execute), as one line of plain
 * text with home paths shortened: every surface shows it as a single row or title.
 */
export function resolveToolCallIntent(messages: readonly AgentMessage[], toolCallId: string): string | undefined {
	const stop = Math.max(0, messages.length - INTENT_LOOKBACK);
	{
		let cursor = messages.length - 1;
		const spin = (index: number, budget: number): Returned<string | undefined> | Break | undefined => {
			if (!(index >= stop)) return BREAK;
			const message = messages[index];
			if (message.role !== "assistant") {
				if (budget === 0) {
					cursor = index - 1;
					return;
				}
				return spin(index - 1, budget - 1);
			}
			{
				const walked = first(message.content, (block): Returned<string | undefined> | undefined => {
					if (block.type !== "toolCall" || block.id !== toolCallId) return;
					const intent =
						block.intent && shortenEmbeddedPaths(sanitizeText(block.intent).replace(/\s+/g, " ").trim());
					return returning(intent ? intent : undefined);
				});
				if (walked) return walked;
			}

			if (budget === 0) {
				cursor = index - 1;
				return;
			}
			return spin(index - 1, budget - 1);
		};
		{
			const walked1 = unfold(() => spin(cursor, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return undefined;
}
