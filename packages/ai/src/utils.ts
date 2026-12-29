import { $env } from "@swcstudio/continuum-utils";
import type { ResponseInput, ResponseInputItem } from "./providers/openai-responses-wire";
import { isMalformedToolCallName, redactSensitiveCredentials } from "./providers/transform-messages";
export { normalizeToolCallId } from "./providers/transform-messages";
import type { CacheRetention, OpenAIResponsesHistoryPayload, ProviderPayload, StreamOptions } from "./types";
import { invalidToolCallArguments } from "./utils/tool-call-arguments";
import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

type OpenAIResponsesReplayItem = ResponseInput[number];
const NON_WHITESPACE_RE = /\S/;

export { isRecord } from "@swcstudio/continuum-utils";
/**
 * Read a header value ignoring key casing. HTTP header names are
 * case-insensitive, but `Record<string, string>` header bags are not, so a
 * config-authored `User-Agent` and a caller-authored `user-agent` are the same
 * header to every provider that lowercases before merging.
 */
export function getHeaderCaseInsensitive(
	headers: Record<string, string> | undefined,
	headerName: string,
): string | undefined {
	if (!headers) return undefined;
	const normalizedName = headerName.toLowerCase();
	{
		const walked = first(Object.entries(headers), ([key, value]): Returned<string | undefined> | undefined => {
			if (key.toLowerCase() === normalizedName) return returning(value);
		});
		if (walked) return walked.value;
	}
	return undefined;
}

export function normalizeSystemPrompts(systemPrompt: readonly string[] | string | undefined | null): string[] {
	if (systemPrompt === undefined || systemPrompt === null) return [];
	const prompts = Array.isArray(systemPrompt) ? systemPrompt : typeof systemPrompt === "string" ? [systemPrompt] : [];
	return prompts
		.map(prompt => redactSensitiveCredentials(prompt.toWellFormed()))
		.filter(prompt => prompt.trim().length > 0);
}

/** Leading tags of system prompt segments that vary by session or directory. */
const VOLATILE_SYSTEM_PROMPT_MARKERS = ["<memories>", "<project-context>"];

/**
 * Index of the system prompt segment a prompt-cache head breakpoint closes: the
 * last one before the first segment that varies by session or directory
 * (`<memories>`, `<project-context>`), so sessions anywhere share the cached
 * tools and static prompt. The last segment when the first one already varies
 * or none does; -1 without segments. Anthropic and OpenAI anchor their head here.
 */
export function systemPromptCacheAnchor(segments: readonly (string | { readonly text: string })[]): number {
	const firstVolatile = segments.findIndex(segment => {
		const text = typeof segment === "string" ? segment : segment.text;
		return VOLATILE_SYSTEM_PROMPT_MARKERS.some(marker => text.startsWith(marker));
	});
	return firstVolatile <= 0 ? segments.length - 1 : firstVolatile - 1;
}

type ResponsesToolItemIdPrefix = "fc" | "ctc";

/** Preserve opaque call IDs for Responses replay while normalizing or generating the separate item ID. */
export function normalizeResponsesToolCallId(
	id: string,
	itemPrefix: ResponsesToolItemIdPrefix = "fc",
): { callId: string; itemId: string } {
	const sep = id.search(/[\n|]/);
	if (sep > 0) {
		const callId = id.slice(0, sep);
		const itemId = id.slice(sep + 1);
		return { callId, itemId: normalizeResponsesItemId(itemId, itemPrefix) };
	}
	const hash = Bun.hash(id).toString(36);
	return { callId: id, itemId: `${itemPrefix}_${hash}` };
}

function getExplicitIdPrefix(id: string): string | undefined {
	return id.match(/^([a-zA-Z][a-zA-Z0-9]*)_/)?.[1];
}

function normalizeResponsesItemId(itemId: string, fallbackPrefix: ResponsesToolItemIdPrefix): string {
	const prefix = getExplicitIdPrefix(itemId);
	const isAllowedPrefix = prefix
		? fallbackPrefix === "ctc"
			? prefix === "ctc"
			: prefix === "fc" || prefix === "fcr"
		: false;
	if (!prefix || !isAllowedPrefix) {
		return `${fallbackPrefix}_${Bun.hash(itemId).toString(36)}`;
	}
	return truncateResponseItemId(itemId, prefix);
}

/**
 * Truncate an OpenAI Responses API item ID to 64 characters.
 * IDs exceeding the limit are replaced with a hash-based ID using the given prefix.
 */
export function truncateResponseItemId(id: string, prefix: string): string {
	if (id.length <= 64) return id;
	return `${prefix}_${Bun.hash(id).toString(36)}`;
}

interface OpenAIResponsesReplaySanitizeOptions {
	supportsImageDetailOriginal?: boolean;
	supportsComputerUse?: boolean;
	/** Keep the `status` of replayed messages and tool calls; see {@link stripOpenAIResponsesOutputOnlyStatusesForReplay}. */
	keepItemStatus?: boolean;
}
/**
 * Removes response-only lifecycle status from item types that reject it when replayed as input.
 *
 * `keepItemStatus` keeps it on messages and function/custom tool calls, for the Codex backend: codex-rs
 * replays it there, and GPT-6.2 treats a call replayed without it as an edited prefix, removing every
 * later reasoning item (`input_transformations` reason `prefix_mismatch`).
 *
 * Returns the original array when no item needs sanitization.
 */
export function stripOpenAIResponsesOutputOnlyStatusesForReplay<TItem extends { type?: unknown; status?: unknown }>(
	items: TItem[],
	options: { keepItemStatus?: boolean } = {},
): TItem[] {
	let sanitized: TItem[] | undefined;
	{
		let cursor = 0;
		const spin = (index: number, budget: number): Break | undefined => {
			if (!(index < items.length)) return BREAK;
			const item = items[index]!;
			const rejectsOutputStatus =
				item.type === "compaction" ||
				item.type === "compaction_summary" ||
				(!options.keepItemStatus &&
					(item.type === "message" || item.type === "function_call" || item.type === "custom_tool_call"));
			if (!rejectsOutputStatus || !Object.hasOwn(item, "status")) {
				sanitized?.push(item);
				{
					if (budget === 0) {
						cursor = index + 1;
						return;
					}
					return spin(index + 1, budget - 1);
				}
			}
			if (!sanitized) sanitized = items.slice(0, index);
			const withoutStatus = { ...item };
			delete withoutStatus.status;
			sanitized.push(withoutStatus);

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return sanitized ?? items;
}

function holdsCreatedBy(value: unknown): value is object & { created_by: unknown } {
	return typeof value === "object" && value !== null && Object.hasOwn(value, "created_by");
}

/**
 * Remove what Responses input refuses from a replayed item: Codex's
 * `internal_chat_message_metadata_passthrough`, and `created_by` at any value
 * (`null` too), which the API sets on output items and on each entry of a
 * `shell_call_output` item's `output`. Preserve clean-item identity by default,
 * or copy while keeping/dropping id.
 */
export function stripOpenAIResponsesInternalMetadataForReplay<
	TItem extends {
		id?: unknown;
		type?: unknown;
		output?: unknown;
		created_by?: unknown;
		internal_chat_message_metadata_passthrough?: unknown;
	},
>(item: TItem, mode: "preserve" | "copy" | "drop-id" = "preserve"): TItem {
	const shellOutput: readonly unknown[] | undefined =
		item.type === "shell_call_output" && Array.isArray(item.output) ? item.output : undefined;
	const entriesHoldCreatedBy = shellOutput?.some(holdsCreatedBy) === true;
	if (
		mode === "preserve" &&
		!Object.hasOwn(item, "internal_chat_message_metadata_passthrough") &&
		!Object.hasOwn(item, "created_by") &&
		!entriesHoldCreatedBy
	) {
		return item;
	}
	const sanitized =
		shellOutput && entriesHoldCreatedBy
			? {
					...item,
					output: shellOutput.map(entry => {
						if (!holdsCreatedBy(entry)) return entry;
						const { created_by: _createdBy, ...withoutCreatedBy } = entry;
						return withoutCreatedBy;
					}),
				}
			: { ...item };
	delete sanitized.internal_chat_message_metadata_passthrough;
	delete sanitized.created_by;
	if (mode === "drop-id") delete sanitized.id;
	return sanitized;
}

/**
 * Clamp `detail: "original"` only where Responses input_image parts live —
 * top-level items and `message.content[]`. Avoids a deep tree walk/clone of
 * every history node on providers that reject native-resolution images.
 */
function clampReplayItemImageDetail<TItem extends { type?: unknown; detail?: unknown; content?: unknown }>(
	item: TItem,
	supportsImageDetailOriginal: boolean,
): TItem {
	if (supportsImageDetailOriginal) return item;

	if (item.type === "input_image" && item.detail === "original") {
		return { ...item, detail: "auto" };
	}

	if (item.type !== "message" || !Array.isArray(item.content)) return item;

	let changed = false;
	const content = item.content.map(part => {
		if (!part || typeof part !== "object" || Array.isArray(part)) return part;
		const record = part as Record<string, unknown>;
		if (record.type !== "input_image" || record.detail !== "original") return part;
		changed = true;
		return { ...record, detail: "auto" };
	});
	return changed ? { ...item, content } : item;
}

/** Clamp replayed images without changing item identities or other native replay fields. */
export function clampOpenAIResponsesImageDetailForReplay<
	TItem extends { type?: unknown; detail?: unknown; content?: unknown },
>(items: TItem[], supportsImageDetailOriginal: boolean): TItem[] {
	if (supportsImageDetailOriginal) return items;
	let clamped: TItem[] | undefined;
	{
		let cursor2 = 0;
		const spin2 = (index: number, budget2: number): Break | undefined => {
			if (!(index < items.length)) return BREAK;
			const item = items[index]!;
			const clampedItem = clampReplayItemImageDetail(item, supportsImageDetailOriginal);
			if (clampedItem !== item && !clamped) clamped = items.slice(0, index);
			clamped?.push(clampedItem);

			if (budget2 === 0) {
				cursor2 = index + 1;
				return;
			}
			return spin2(index + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
	return clamped ?? items;
}

function isOpenAIResponsesClientInputBoundary(item: Record<string, unknown>): boolean {
	if (item.type === "message") return item.role !== "assistant";
	if (item.type === undefined && typeof item.role === "string") return item.role !== "assistant";

	switch (item.type) {
		case "input_text":
		case "input_image":
		case "input_file":
		case "input_audio":
		case "function_call_output":
		case "custom_tool_call_output":
		case "computer_call_output":
		case "video_metadata_call_output":
		case "video_read_call_output":
		case "local_shell_call_output":
		case "shell_call_output":
		case "apply_patch_call_output":
		case "mcp_approval_response":
		case "compaction":
		case "compaction_summary":
		case "compaction_trigger":
		case "item_reference":
			return true;
		case "additional_tools":
			return item.role !== "assistant";
		case "tool_search_output":
			return item.execution !== "server";
		default:
			return false;
	}
}

function collectOpenAIResponsesComputerLinkedReasoningItems(
	items: Array<Record<string, unknown>>,
	requireLaterOutput: boolean,
): Set<Record<string, unknown>> {
	let computerCallsWithLaterOutputs: Set<Record<string, unknown>> | undefined;
	if (requireLaterOutput) {
		computerCallsWithLaterOutputs = new Set();
		const laterComputerOutputCallIds = new Set<string>();
		{
			let cursor3 = items.length - 1;
			const spin3 = (index: number, budget3: number): Break | undefined => {
				if (!(index >= 0)) return BREAK;
				const item = items[index]!;
				if (item.type === "computer_call_output" && typeof item.call_id === "string") {
					laterComputerOutputCallIds.add(item.call_id);
				} else if (
					item.type === "computer_call" &&
					typeof item.id === "string" &&
					typeof item.call_id === "string" &&
					laterComputerOutputCallIds.has(item.call_id)
				) {
					computerCallsWithLaterOutputs!.add(item);
				}

				if (budget3 === 0) {
					cursor3 = index - 1;
					return;
				}
				return spin3(index - 1, budget3 - 1);
			};
			unfold(() => spin3(cursor3, 64));
		}
	}

	const computerLinkedReasoningItems = new Set<Record<string, unknown>>();
	const responseReasoningItems: Array<Record<string, unknown>> = [];
	each(items, item => {
		if (isOpenAIResponsesClientInputBoundary(item)) {
			responseReasoningItems.length = 0;
		} else if (item.type === "reasoning") {
			responseReasoningItems.push(item);
		} else if (
			item.type === "computer_call" &&
			typeof item.id === "string" &&
			(!computerCallsWithLaterOutputs || computerCallsWithLaterOutputs.has(item))
		) {
			each(responseReasoningItems, reasoningItem => {
				computerLinkedReasoningItems.add(reasoningItem);
			});
		}
	});
	return computerLinkedReasoningItems;
}

const provisionalOpenAIResponsesComputerReasoningItems = new WeakSet<object>();

export function sanitizeOpenAIResponsesHistoryItemsForReplay(
	items: Array<Record<string, unknown>>,
	options: OpenAIResponsesReplaySanitizeOptions = {},
): ResponseInput {
	const replayItems = dropMalformedOpenAIResponsesToolCalls(items);
	const supportsImageDetailOriginal = options.supportsImageDetailOriginal === true;
	const computerLinkedReasoningItems =
		options.supportsComputerUse === false
			? undefined
			: collectOpenAIResponsesComputerLinkedReasoningItems(replayItems, false);
	const sanitized = replayItems.flatMap(item => {
		const preserveForComputer = computerLinkedReasoningItems?.has(item) === true;
		const sanitizedItem = sanitizeOpenAIResponsesHistoryItemForReplay(
			item,
			supportsImageDetailOriginal,
			preserveForComputer,
		);
		if (preserveForComputer && sanitizedItem?.type === "reasoning") {
			provisionalOpenAIResponsesComputerReasoningItems.add(sanitizedItem);
		}
		return sanitizedItem ? [sanitizedItem] : [];
	});
	return stripOpenAIResponsesOutputOnlyStatusesForReplay(sanitized, options);
}

function collectOpenAIResponsesReasoningItemsWithSurvivingOutputIds(
	items: Array<Record<string, unknown>>,
): Set<Record<string, unknown>> {
	const retainedReasoningItems = new Set<Record<string, unknown>>();
	let responseReasoningItems: Array<Record<string, unknown>> = [];
	let hasSurvivingOutputId = false;
	const finishResponse = (): void => {
		if (hasSurvivingOutputId) {
			each(responseReasoningItems, reasoningItem => {
				retainedReasoningItems.add(reasoningItem);
			});
		}
		responseReasoningItems = [];
		hasSurvivingOutputId = false;
	};

	each(items, item => {
		if (isOpenAIResponsesClientInputBoundary(item)) {
			finishResponse();
		} else if (item.type === "reasoning") {
			responseReasoningItems.push(item);
		} else if (item.type !== "computer_call" && typeof item.id === "string") {
			hasSurvivingOutputId = true;
		}
	});
	finishResponse();
	return retainedReasoningItems;
}

/**
 * Copy-on-write removal of `id` from the reasoning items (with a string `id`) that `shouldStrip`
 * selects; shared by the computer-call reasoning-ID replay passes.
 */
function stripReasoningItemIds(
	items: ResponseInput,
	shouldStrip: (item: ResponseInput[number], record: Record<string, unknown>) => boolean,
): ResponseInput {
	const records = items as unknown as Array<Record<string, unknown>>;
	let sanitized: ResponseInput | undefined;
	{
		let cursor4 = 0;
		const spin4 = (index: number, budget4: number): Break | undefined => {
			if (!(index < items.length)) return BREAK;
			const item = items[index]!;
			const record = records[index]!;
			if (item.type !== "reasoning" || !shouldStrip(item, record)) {
				sanitized?.push(item);
				{
					if (budget4 === 0) {
						cursor4 = index + 1;
						return;
					}
					return spin4(index + 1, budget4 - 1);
				}
			}
			if (!sanitized) sanitized = items.slice(0, index);
			const { id: _id, ...withoutId } = record;
			sanitized.push(withoutId as unknown as ResponseInput[number]);

			if (budget4 === 0) {
				cursor4 = index + 1;
				return;
			}
			return spin4(index + 1, budget4 - 1);
		};
		unfold(() => spin4(cursor4, 64));
	}
	return sanitized ?? items;
}

/** Strip reasoning IDs whose only linked native output is a computer call that will be demoted. */
export function stripOpenAIResponsesComputerLinkedReasoningIdsForReplay(items: ResponseInput): ResponseInput {
	const records = items as unknown as Array<Record<string, unknown>>;
	const linkedReasoningItems = collectOpenAIResponsesComputerLinkedReasoningItems(records, false);
	const retainedReasoningItems = collectOpenAIResponsesReasoningItemsWithSurvivingOutputIds(records);
	return stripReasoningItemIds(
		items,
		(_item, record) =>
			typeof record.id === "string" && linkedReasoningItems.has(record) && !retainedReasoningItems.has(record),
	);
}

/**
 * Finalize provisional native-computer reasoning IDs after the complete
 * Responses input has been rebuilt, model-adapted, and orphan-repaired.
 */
export function stripUnpairedOpenAIResponsesComputerReasoningIdsForReplay(items: ResponseInput): ResponseInput {
	const records = items as unknown as Array<Record<string, unknown>>;
	const linkedReasoningItems = collectOpenAIResponsesComputerLinkedReasoningItems(records, true);
	return stripReasoningItemIds(
		items,
		(item, record) =>
			provisionalOpenAIResponsesComputerReasoningItems.has(item) &&
			typeof record.id === "string" &&
			!linkedReasoningItems.has(record),
	);
}

/**
 * Sanitize assistant-native Responses history for replay.
 *
 * Returns `undefined` for hidden-empty turns that only contain reasoning and an
 * empty assistant message, allowing callers to rebuild visible transcript
 * history instead of replaying stale native state.
 *
 * When the turn does carry replayable output, whitespace-only assistant
 * messages are dropped rather than replayed. gpt-5.6 Codex ends a turn whose
 * text all landed in the `commentary` phase with an empty `final_answer`
 * message; replaying that item verbatim seeds the next turn with an empty slot
 * the model then fills - `""` → `"\n\n"` → stray words → non-Latin residue -
 * and each contaminated item is replayed in turn, so the drift compounds until
 * the visible answer collapses. Codex CLI replays the empty item too
 * (openai/codex#32389); this is the layer where continuum can refuse to.
 */
export function sanitizeOpenAIResponsesAssistantHistoryItemsForReplay(
	items: Array<Record<string, unknown>>,
	options: OpenAIResponsesReplaySanitizeOptions = {},
): ResponseInput | undefined {
	const sanitized = sanitizeOpenAIResponsesHistoryItemsForReplay(items, options);
	let hasReplayableAssistantOutput = false;
	let hasEmptyAssistantMessage = false;

	each(sanitized, item => {
		if (item.type === "reasoning") return;
		if (isEmptyAssistantMessage(item)) {
			hasEmptyAssistantMessage = true;
			return;
		}
		hasReplayableAssistantOutput = true;
	});

	if (!hasReplayableAssistantOutput) return undefined;
	if (!hasEmptyAssistantMessage) return sanitized;
	return dropEmptyAssistantMessagesForReplay(sanitized);
}

function isEmptyAssistantMessage(item: OpenAIResponsesReplayItem): boolean {
	if (item.type !== "message" || item.role !== "assistant") return false;
	if (typeof item.content === "string") return !NON_WHITESPACE_RE.test(item.content);
	{
		const content = item.content;
		const walked1 = first<(typeof content)[number], Returned<boolean>>(content, part => {
			if (part.type === "output_text" && NON_WHITESPACE_RE.test(part.text)) return returning(false);
			if (part.type === "refusal" && NON_WHITESPACE_RE.test(part.refusal)) return returning(false);
		});
		if (walked1) return walked1.value;
	}
	return true;
}

/**
 * Remove whitespace-only assistant messages plus any reasoning item left with
 * no output to introduce: a reasoning item is only meaningful ahead of the
 * output it produced, and a dangling one is rejected by the Responses API when
 * it carries an id.
 */
function dropEmptyAssistantMessagesForReplay(items: ResponseInput): ResponseInput {
	const kept: ResponseInput = [];
	let pendingReasoning: ResponseInput = [];
	let removedAssistantMessage = false;
	const flushReasoning = (): void => {
		kept.push(...pendingReasoning);
		pendingReasoning = [];
	};
	each(items, item => {
		if (isOpenAIResponsesClientInputBoundary(item as unknown as Record<string, unknown>)) {
			pendingReasoning = [];
			removedAssistantMessage = false;
			kept.push(item);
			return;
		}
		if (item.type === "reasoning") {
			if (removedAssistantMessage) pendingReasoning = [];
			removedAssistantMessage = false;
			pendingReasoning.push(item);
			return;
		}
		if (isEmptyAssistantMessage(item)) {
			removedAssistantMessage = true;
			return;
		}
		flushReasoning();
		removedAssistantMessage = false;
		kept.push(item);
	});
	return kept;
}

/**
 * Drop hidden-only fallback assistant replay after a native Responses snapshot is rejected.
 */
export function sanitizeOpenAIResponsesAssistantFallbackItemsForReplay(items: ResponseInput): ResponseInput {
	const sanitized: ResponseInput = [];

	each(items, item => {
		if (item.type === "reasoning") return;
		if (item.type !== "message" || item.role !== "assistant") {
			sanitized.push(item);
			return;
		}

		let hasVisibleText = false;
		if (typeof item.content === "string") {
			hasVisibleText = NON_WHITESPACE_RE.test(item.content);
		} else {
			const content = item.content;
			first<(typeof content)[number], Break>(content, part => {
				if (part.type === "output_text" && NON_WHITESPACE_RE.test(part.text)) {
					hasVisibleText = true;
					return BREAK;
				}
				if (part.type === "refusal" && NON_WHITESPACE_RE.test(part.refusal)) {
					hasVisibleText = true;
					return BREAK;
				}
			});
		}

		if (hasVisibleText) sanitized.push(item);
	});

	return sanitized;
}

/** Native tool call whose name {@link isMalformedToolCallName} rejects. */
function isMalformedOpenAIResponsesToolCall(item: { type?: unknown; name?: unknown }): boolean {
	return (item.type === "function_call" || item.type === "custom_tool_call") && isMalformedToolCallName(item.name);
}

type MalformedResponsesCallKind = "function" | "custom";

function malformedResponsesCallKind(type: unknown): MalformedResponsesCallKind | undefined {
	if (type === "function_call") return "function";
	if (type === "custom_tool_call") return "custom";
	return undefined;
}

function malformedResponsesOutputKind(type: unknown): MalformedResponsesCallKind | undefined {
	if (type === "function_call_output") return "function";
	if (type === "custom_tool_call_output") return "custom";
	return undefined;
}

/** Tool results stay inside the pairing window; other client input starts a new one. */
function isResponsesToolResultItem(type: unknown): boolean {
	return (
		type === "function_call_output" ||
		type === "custom_tool_call_output" ||
		type === "computer_call_output" ||
		type === "video_metadata_call_output" ||
		type === "video_read_call_output" ||
		type === "local_shell_call_output" ||
		type === "shell_call_output" ||
		type === "apply_patch_call_output"
	);
}

/**
 * User/developer messages and other non-result client input end the current
 * call/output window. A malformed call whose output never arrived must not
 * consume a later valid call that reuses the same `call_id`.
 */
function breaksMalformedResponsesPairingWindow(item: { type?: unknown; role?: unknown; execution?: unknown }): boolean {
	if (isResponsesToolResultItem(item.type)) return false;
	return isOpenAIResponsesClientInputBoundary(item as unknown as Record<string, unknown>);
}

/**
 * Drop each native tool call with a malformed name and only the matching
 * `function_call_output` / `custom_tool_call_output` in the same window.
 *
 * `call_id` is not unique across a snapshot. Pair the same way
 * `sanitizeMalformedToolCalls` does for transcript messages: a per-id FIFO of
 * malformed-ness, keyed by function vs custom, cleared at user/developer and
 * other non-result client boundaries so a missing result cannot eat the next
 * window's output. Returns `items` itself when nothing is malformed.
 */
export function dropMalformedOpenAIResponsesToolCalls<
	T extends { type?: unknown; call_id?: unknown; name?: unknown; role?: unknown },
>(items: readonly T[]): T[] {
	let hasMalformed = false;
	first(items, item => {
		if (isMalformedOpenAIResponsesToolCall(item)) {
			hasMalformed = true;
			return BREAK;
		}
	});
	if (!hasMalformed) return items as T[];

	const dropQueues = new Map<string, boolean[]>();
	const kept: T[] = [];
	each(items, item => {
		const callKind = malformedResponsesCallKind(item.type);
		if (callKind) {
			const malformed = isMalformedOpenAIResponsesToolCall(item);
			const callId = typeof item.call_id === "string" ? item.call_id : undefined;
			if (callId !== undefined) {
				const key = `${callKind}\0${callId}`;
				const queue = dropQueues.get(key);
				if (queue) queue.push(malformed);
				else dropQueues.set(key, [malformed]);
			}
			if (malformed) return;
			kept.push(item);
			return;
		}

		const outputKind = malformedResponsesOutputKind(item.type);
		if (outputKind) {
			const callId = typeof item.call_id === "string" ? item.call_id : undefined;
			if (callId !== undefined) {
				const key = `${outputKind}\0${callId}`;
				const queue = dropQueues.get(key);
				if (queue && queue.length > 0) {
					const drop = queue.shift() === true;
					if (queue.length === 0) dropQueues.delete(key);
					if (drop) return;
				}
			}
			kept.push(item);
			return;
		}

		if (breaksMalformedResponsesPairingWindow(item)) dropQueues.clear();
		kept.push(item);
	});
	return kept;
}

/**
 * Replay history is immutable and re-sanitized on every request, so each item
 * remembers the replay `arguments` derived from its stored value instead of
 * re-parsing every historical call (large write/edit payloads) per request.
 * Frozen/sealed caller-owned items are never mutated; they re-parse instead.
 */
const kReplayArguments = Symbol("openaiResponses.replayArguments");

interface FunctionCallReplayItem extends Record<string, unknown> {
	[kReplayArguments]?: { raw: unknown; replay: string };
}

/**
 * `arguments` to replay for a native `function_call`: the stored string when it
 * parses, `{}` when absent/blank, else the bounded `{__parseError, __rawJson}`
 * diagnostic the transcript (and the cold replay path) already carries.
 *
 * Unparsable text (stream cut off mid-JSON) 400s the whole request, but dropping
 * the call orphans its recorded tool result into an assistant note that can end
 * the request and 400 it again (#15568).
 */
function replayFunctionCallArguments(item: FunctionCallReplayItem): string {
	const raw = item.arguments;
	const cached = item[kReplayArguments];
	if (cached && cached.raw === raw) return cached.replay;
	let replay = "{}";
	if (typeof raw === "string" && raw.trim().length > 0) {
		try {
			JSON.parse(raw);
			replay = raw;
		} catch (error) {
			replay = JSON.stringify(invalidToolCallArguments(raw, error));
		}
	}
	// Non-enumerable: the sanitizer's object rest copy must not carry the cache onto wire items.
	if (Object.isExtensible(item)) {
		Object.defineProperty(item, kReplayArguments, { value: { raw, replay }, writable: true });
	}
	return replay;
}

function sanitizeOpenAIResponsesHistoryItemForReplay(
	item: Record<string, unknown>,
	supportsImageDetailOriginal: boolean,
	preserveReasoningItemIds: boolean,
): OpenAIResponsesReplayItem | undefined {
	// Pair filtering already removed malformed calls and the outputs that answer
	// them. This remains so a malformed name cannot be replayed if it reaches
	// per-item sanitization without that pass.
	if (isMalformedOpenAIResponsesToolCall(item)) {
		return undefined;
	}
	if (item.type === "item_reference") return undefined;
	if (item.type === "image_generation_call") return sanitizeOpenAIResponsesImageGenerationCallForReplay(item);
	if (item.type === "reasoning") {
		return sanitizeOpenAIResponsesReasoningItemForReplay(item, preserveReasoningItemIds);
	}
	const preserveItemId =
		(item.type === "computer_call" || item.type === "video_metadata_call" || item.type === "video_read_call") &&
		typeof item.id === "string";
	const sanitizedItem = stripOpenAIResponsesInternalMetadataForReplay(item, preserveItemId ? "copy" : "drop-id");
	if (item.type === "function_call") sanitizedItem.arguments = replayFunctionCallArguments(item);
	// Responses may omit `execution` on a client `video_read_call`, while replay requires it.
	if (
		(item.type === "video_read_call" || item.type === "video_metadata_call") &&
		sanitizedItem.execution !== "client" &&
		sanitizedItem.execution !== "server"
	) {
		sanitizedItem.execution = typeof sanitizedItem.file_id === "string" ? "server" : "client";
	}

	return clampReplayItemImageDetail(
		sanitizedItem,
		supportsImageDetailOriginal,
	) as unknown as OpenAIResponsesReplayItem;
}

/**
 * Keep the replay-relevant fields of a reasoning item. Item ids are dropped
 * (stateless servers reject ids they no longer hold) unless a computer call
 * needs them, or the item carries OpenRouter's `format` tag: OpenRouter only
 * hands the upstream reasoning back to the model from an item's `id`, `format`
 * and `signature`. A Gemini thought signature arrives as an encrypted item whose
 * `id` is its function call's `call_id`; stripped of either field, OpenRouter
 * silently drops the blob and Gemini stops thinking a few steps into a tool loop.
 */
function sanitizeOpenAIResponsesReasoningItemForReplay(
	item: Record<string, unknown>,
	preserveItemId: boolean,
): OpenAIResponsesReplayItem {
	const sanitizedItem: Record<string, unknown> = { type: "reasoning" };
	const openRouterFormat = typeof item.format === "string" ? item.format : undefined;
	if ((preserveItemId || openRouterFormat) && typeof item.id === "string") sanitizedItem.id = item.id;
	if (Array.isArray(item.summary)) sanitizedItem.summary = item.summary;
	if (Array.isArray(item.content)) sanitizedItem.content = item.content;
	if (typeof item.encrypted_content === "string" || item.encrypted_content === null) {
		sanitizedItem.encrypted_content = item.encrypted_content;
	}
	if (openRouterFormat) {
		sanitizedItem.format = openRouterFormat;
		if (typeof item.signature === "string") sanitizedItem.signature = item.signature;
	}
	return sanitizedItem as unknown as OpenAIResponsesReplayItem;
}

function sanitizeOpenAIResponsesImageGenerationCallForReplay(
	item: Record<string, unknown>,
): ResponseInputItem.ImageGenerationCall | undefined {
	if (typeof item.id !== "string" || typeof item.result !== "string" || item.result.length === 0) {
		return undefined;
	}
	return {
		id: truncateResponseItemId(item.id, "ig"),
		type: "image_generation_call",
		status: "completed",
		result: item.result,
	};
}

export function createOpenAIResponsesHistoryPayload(
	provider: string,
	items: Array<Record<string, unknown>>,
	incremental = true,
): OpenAIResponsesHistoryPayload {
	return {
		type: "openaiResponsesHistory",
		provider,
		...(incremental ? { dt: true } : {}),
		items,
	};
}

export function getOpenAIResponsesHistoryPayload(
	providerPayload: ProviderPayload | undefined,
	currentProvider: string,
	fallbackProvider?: string,
): OpenAIResponsesHistoryPayload | undefined {
	if (providerPayload?.type !== "openaiResponsesHistory" || !Array.isArray(providerPayload.items)) {
		return undefined;
	}
	const payloadProvider = providerPayload.provider ?? fallbackProvider ?? currentProvider;
	if (payloadProvider !== currentProvider) return undefined;
	return { ...providerPayload, provider: payloadProvider };
}

export function getOpenAIResponsesHistoryItems(
	providerPayload: ProviderPayload | undefined,
	currentProvider: string,
	fallbackProvider?: string,
): Array<Record<string, unknown>> | undefined {
	return getOpenAIResponsesHistoryPayload(providerPayload, currentProvider, fallbackProvider)?.items;
}

/**
 * Apply extension-rewritten assistant text to a native Responses history
 * payload. Same-model replay sends the payload's items verbatim, so without
 * this sync a documented `assistant_message` rewrite silently never reaches
 * the wire (#18312). Text blocks pair positionally with the payload `message`
 * items' `output_text` entries — the same flatten the capture produced; on any
 * shape mismatch the payload is left alone rather than half-updated.
 *
 * Returns a new payload when at least one entry changed, else `undefined`.
 */
export function syncOpenAIResponsesHistoryTexts(
	providerPayload: ProviderPayload | undefined,
	texts: readonly string[],
): OpenAIResponsesHistoryPayload | undefined {
	if (providerPayload?.type !== "openaiResponsesHistory" || !Array.isArray(providerPayload.items)) {
		return undefined;
	}
	let targetCount = 0;
	{
		const walked3 = first(
			providerPayload.items,
			(item): Returned<OpenAIResponsesHistoryPayload | undefined> | undefined => {
				if ((item as { type?: unknown }).type !== "message") return;
				const content = (item as { content?: unknown }).content;
				if (!Array.isArray(content)) return returning(undefined);
				{
					const walked2 = first(
						content,
						(part): Returned<OpenAIResponsesHistoryPayload | undefined> | undefined => {
							const outputText = part as { type?: unknown; text?: unknown };
							if (outputText.type !== "output_text" || typeof outputText.text !== "string")
								return returning(undefined);
							targetCount += 1;
						},
					);
					if (walked2) return walked2;
				}
			},
		);
		if (walked3) return walked3.value;
	}
	if (targetCount !== texts.length) return undefined;
	let changed = false;
	let index = 0;
	const items = providerPayload.items.map(item => {
		if ((item as { type?: unknown }).type !== "message") return item;
		const content = (item as { content?: unknown }).content as Array<Record<string, unknown>>;
		const nextContent = content.map(part => {
			const text = texts[index++];
			if (text === part.text) return part;
			changed = true;
			return { ...part, text };
		});
		return { ...(item as Record<string, unknown>), content: nextContent };
	});
	if (!changed) return undefined;
	return { ...providerPayload, items };
}

/**
 * Resolve cache retention preference: explicit request option first, then the
 * `CONTINUUM_CACHE_RETENTION` env override (`long` | `short` | `none`), then the
 * provider-supplied fallback.
 */
export function resolveCacheRetention(
	cacheRetention?: CacheRetention,
	fallback: CacheRetention = "short",
): CacheRetention {
	if (cacheRetention) return cacheRetention;
	const env = $env.CONTINUUM_CACHE_RETENTION;
	if (env === "long" || env === "short" || env === "none") return env;
	return fallback;
}

/**
 * Session whose prompt cache a fork or side request routes to. With caching
 * disabled the request keeps its own route.
 */
export function resolveCacheAffinitySessionId(
	options: Pick<StreamOptions, "cacheAffinitySessionId" | "parentSessionId" | "cacheRetention"> | undefined,
): string | undefined {
	const route = options?.cacheAffinitySessionId ?? options?.parentSessionId;
	if (!route || resolveCacheRetention(options?.cacheRetention) === "none") return undefined;
	return route;
}
