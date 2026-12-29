// Candidate 4 (multi-message split) pure renderer, extracted for direct unit
// testing. Renders an advisor delta as MULTIPLE user messages — one per source
// message — instead of one ever-growing user message, so the provider prompt
// cache can incrementally hit each appended message. Provider caches are
// prefix-based: a single user message whose text keeps growing invalidates the
// whole message on every turn, pinning cache_read at the instructions/tools
// boundary (observed 14491 in production, 11066 in tests). Splitting into
// per-source user messages grows cache_read with the session (verified
// experimentally: 11066 → 11091 → 11112).
//
// Each source message is rendered INDEPENDENTLY via formatSessionHistoryMarkdown
// in chunked mode (shared toolResultIndex + consumedToolCallIds + watchedRoleState
// over the WHOLE delta), so toolCall/toolResult pairings resolve across chunk
// boundaries and consecutive same-role collapsing is byte-identical to the old
// single-block render. Concatenating the chunk texts reproduces the old advisor
// context exactly (equivalence-tested).
//
// The heading stays on the FIRST chunk; the WIP marker stays on the LAST chunk
// (candidate 3) so a wip/final flip never changes the stable prefix.
import type { AgentMessage } from "@swcstudio/continuum-agent-core";
import type { TextContent, ToolResultMessage } from "@swcstudio/continuum-ai";
import { secretToolIOTransform } from "../secrets/tool-io-transform";
import { formatSessionHistoryMarkdown } from "../session/session-history-format";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/**
 * Obfuscation surface the split renderer needs: a text redaction pass, plus
 * the optional prefix probe that keeps one-line previews from scanning text
 * they hide. Narrowed from the full SecretObfuscator class so tests can
 * satisfy the contract with a typed helper instead of an `as any` escape. A
 * SecretObfuscator instance is structurally assignable.
 */
export interface AdvisorObfuscator {
	obfuscate(text: string, sharedRegexSecretValues?: ReadonlySet<string>): string;
	redactionPrefixEnd?(text: string, limit: number, sharedRegexSecretValues?: ReadonlySet<string>): number;
}

/** Render options shared by the advisor single-block and multi-message paths. */
export const ADVISOR_RENDER_OPTIONS = {
	includeToolIntent: true,
	watchedRoles: true,
	expandPrimaryContext: true,
	expandEditDiffs: true,
	expandToolIO: true,
} as const;

export interface RenderAdvisorDeltaChunksOptions {
	wip: boolean;
	includeThinking: boolean;
	obfuscator?: AdvisorObfuscator;
	advisorRegexSecretValues: ReadonlySet<string>;
}

export function renderAdvisorDeltaChunks(
	delta: AgentMessage[],
	opts: RenderAdvisorDeltaChunksOptions,
): AgentMessage[] | null {
	if (delta.length === 0) return null;

	const resultsByCallId = new Map<string, ToolResultMessage>();
	each(delta, msg => {
		if (msg.role === "toolResult") resultsByCallId.set(msg.toolCallId, msg);
	});
	const consumed = new Set<string>();
	const watchedRoleState = { lastLabel: undefined as string | undefined };

	const renderChunk = (chunk: AgentMessage[]): string =>
		formatSessionHistoryMarkdown(chunk, {
			...ADVISOR_RENDER_OPTIONS,
			includeThinking: opts.includeThinking,
			toolResultIndex: resultsByCallId,
			consumedToolCallIds: consumed,
			watchedRoleState,
			transformExpandedToolIO: opts.obfuscator
				? secretToolIOTransform(opts.obfuscator, opts.advisorRegexSecretValues)
				: undefined,
		});

	const heading = "### Session update";
	// Concrete local chunk type: content blocks are minted here, so the WIP
	// marker append below is a plain field access (no double-cast).
	const chunks: { role: "user"; content: TextContent[]; timestamp: number }[] = [];
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < delta.length)) return BREAK;
			const text = renderChunk([delta[i]]);
			if (!text.trim()) {
				if (budget === 0) {
					cursor = i + 1;
					return;
				}
				return spin(i + 1, budget - 1);
			}
			chunks.push({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() });

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	if (chunks.length === 0) return null;
	if (opts.obfuscator) {
		const fullText = chunks.map(chunk => chunk.content[0].text).join("\n");
		const individuallyObfuscated = chunks.map(chunk =>
			opts.obfuscator!.obfuscate(chunk.content[0].text, opts.advisorRegexSecretValues),
		);
		if (opts.obfuscator.obfuscate(fullText, opts.advisorRegexSecretValues) !== individuallyObfuscated.join("\n")) {
			return null;
		}
		{
			let i = 0;
			const spin2 = (budget2: number): Break | undefined => {
				if (!(i < chunks.length)) return BREAK;
				chunks[i].content[0].text = individuallyObfuscated[i];
				i++;
				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			};
			unfold(() => spin2(64));
		}
	}
	chunks[0].content[0].text = `${heading}\n\n${chunks[0].content[0].text}`;
	if (opts.wip) {
		const last = chunks[chunks.length - 1];
		last.content[0].text += `\n\n---\n\n[in progress — more steps follow]`;
	}
	return chunks as AgentMessage[];
}
