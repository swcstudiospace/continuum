import {
	type Agent,
	type AgentMessage,
	type Tokenizer,
	tokenizerEncodingForModel,
} from "@swcstudio/continuum-agent-core";
import {
	calculatePromptTokens,
	findTranscriptUsageAnchor,
	isTranscriptUsageAnchor,
	type SessionMessageEntry,
	usageTailStart,
} from "@swcstudio/continuum-agent-core/compaction";
import type { AssistantMessage, Model, ProviderResponseMetadata, Usage } from "@swcstudio/continuum-ai";
import { type } from "@swcstudio/continuum-schema";
import type { ModelRegistry } from "../config/model-registry";
import type { Settings } from "../config/settings";

import type { ContextUsage } from "../extensibility/extensions/types";
import { RemoteUsage } from "../thread/services/auth-remote";
import {
	computeNonMessageBreakdown,
	computeNonMessageTokens,
	computeSessionToolSchemaTokens,
	type NonMessageTokenSource,
} from "./context-usage";
import type { ContextUsageBreakdown, SessionStats } from "./agent-session-types";
import { getLatestCompactionEntry } from "./session-context";
import type { SessionEntry } from "./session-entries";
import type { SessionManager } from "./session-manager";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Non-message accounting recorded with a provider prompt. */
interface NonMessageSnapshot {
	nonMessageTokens: number;
	/** Schema tokens inside `nonMessageTokens`; absent on snapshots that predate the field. */
	toolSchemaTokens?: number;
}

interface PendingContextSnapshot {
	promptTokens: number;
	nonMessageTokens: number;
	toolSchemaTokens: number;
	cutoffCount: number;
	/** The reply whose billed usage `promptTokens` was derived from; absent for a local count. */
	anchor?: AssistantMessage;
	/**
	 * Compaction epoch at rebase time. Distinguishes a genuinely fresh in-turn
	 * anchor (same epoch) from a post-cutoff anchor that predates a mid-run
	 * compaction (older epoch) so the latter never out-ranks this snapshot.
	 */
	epoch: number;
}

/** Capabilities the stats tracker borrows from its owning session. */
export interface SessionStatsTrackerHost {
	session: NonMessageTokenSource & { readonly settings?: Settings };
	agent: Agent;
	sessionManager: SessionManager;
	modelRegistry: ModelRegistry;
	model(): Model | undefined;
}

export interface AuthoritativeServerOccupancy {
	/** Server occupancy plus post-anchor additions, without local pruning deductions. */
	readonly tokens: number;
	readonly anchorMessage: AssistantMessage;
}

/** Whether this assistant has current server occupancy rather than billing or a local estimate. */
export function isAuthoritativeServerAnchor(
	message: AgentMessage | undefined,
	model: Pick<Model, "provider" | "id">,
): message is AssistantMessage & { usage: Usage & { contextTokens: number } } {
	if (message?.role !== "assistant" || message.stopReason === "error" || message.stopReason === "aborted") {
		return false;
	}
	if (message.provider !== model.provider || message.model !== model.id) return false;
	const tokens = message.usage?.contextTokens;
	return (
		typeof tokens === "number" &&
		Number.isFinite(tokens) &&
		tokens > 0 &&
		message.usage.contextTokensSource !== "estimate"
	);
}

/** Count only messages the server has not already included in the anchor's usage. */
export function countServerOccupancyTail(
	tokenizer: Tokenizer,
	messages: readonly AgentMessage[],
	anchorIndex: number,
): number {
	let tokens = 0;
	{
		let cursor = usageTailStart(messages, anchorIndex);
		const spin = (index: number, budget: number): Break | undefined => {
			if (!(index < messages.length)) return BREAK;
			tokens += tokenizer.countMessage(messages[index]);

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return tokens;
}

function correctedPromptTokens(assistant: AssistantMessage): number {
	const providerPromptTokens = assistant.contextSnapshot?.promptTokens ?? calculatePromptTokens(assistant.usage);
	return Math.max(0, providerPromptTokens - (assistant.contextSnapshot?.historyRewriteTokensRemoved ?? 0));
}

function isUsageWindowBoundary(entry: SessionEntry): boolean {
	return (
		entry.type === "message" ||
		entry.type === "custom_message" ||
		entry.type === "branch_summary" ||
		entry.type === "compaction" ||
		entry.type === "reset_boundary"
	);
}

/** Model calls belonging to the same active transcript window as `agent.state.messages`. */
function forEachActiveModelUsage(branch: readonly SessionEntry[], visit: (usage: Usage) => void): void {
	const latestCompaction = getLatestCompactionEntry(branch);
	const compactionIndex = latestCompaction ? branch.lastIndexOf(latestCompaction) : -1;
	let resetIndex = -1;
	{
		let cursor2 = branch.length - 1;
		const spin2 = (index: number, budget2: number): Break | undefined => {
			if (!(index > compactionIndex)) return BREAK;
			if (branch[index].type === "reset_boundary") {
				resetIndex = index;
				return BREAK;
			}

			if (budget2 === 0) {
				cursor2 = index - 1;
				return;
			}
			return spin2(index - 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
	let startIndex = 0;
	if (resetIndex > compactionIndex) {
		startIndex = resetIndex + 1;
	} else if (latestCompaction) {
		const firstKeptIndex = branch.findIndex(entry => entry.id === latestCompaction.firstKeptEntryId);
		startIndex = firstKeptIndex >= 0 ? firstKeptIndex : compactionIndex + 1;
		{
			const spin3 = (budget3: number): Break | undefined => {
				if (!(startIndex > 0 && !isUsageWindowBoundary(branch[startIndex - 1]))) return BREAK;
				startIndex--;
				return budget3 === 0 ? undefined : spin3(budget3 - 1);
			};
			unfold(() => spin3(64));
		}
	}
	{
		let cursor3 = startIndex;
		const spin4 = (index: number, budget4: number): Break | undefined => {
			if (!(index < branch.length)) return BREAK;
			const entry = branch[index];
			if (entry.type === "model_usage") visit(entry.usage);

			if (budget4 === 0) {
				cursor3 = index + 1;
				return;
			}
			return spin4(index + 1, budget4 - 1);
		};
		unfold(() => spin4(cursor3, 64));
	}
}

/** Computes session totals and tracks the in-flight context estimate. */
export class SessionStatsTracker {
	readonly #host: SessionStatsTrackerHost;
	#pendingContextSnapshot: PendingContextSnapshot | undefined;
	#contextUsageRevision = 0;
	#compactionEpoch = 0;

	constructor(host: SessionStatsTrackerHost) {
		this.#host = host;
	}

	get #tokenizer() {
		return this.#host.agent.tokenizer;
	}

	/** Tool-schema tokens the active model carries in its prompt. */
	#currentToolSchemaTokens(tokenizer = this.#tokenizer): number {
		const session = this.#host.session;
		return computeSessionToolSchemaTokens(session, tokenizer, session.settings?.revision);
	}

	/**
	 * Whether `assistant`'s provider-reported prompt tokens are in `tokenizer`'s
	 * units. A turn billed under another encoding (o200k before a switch to a
	 * Claude model) measures the same history in different tokens, often 1.5×
	 * apart on code, so usage counts locally until the new model reports its own.
	 * An unresolvable billing model keeps the anchor: unknown is not different.
	 */
	#sharesEncoding(assistant: AssistantMessage, tokenizer: Tokenizer): boolean {
		const active = this.#host.agent.state.model;
		if (assistant.provider === active?.provider && assistant.model === active.id) return true;
		const billed = this.#host.modelRegistry.find(assistant.provider, assistant.model);
		return billed === undefined || tokenizerEncodingForModel(billed) === tokenizer.encoding;
	}

	/**
	 * Anchored used-token arithmetic shared by every anchored branch: provider
	 * base + non-message change since the anchor + local tail + pending.
	 *
	 * Non-schema overhead only ever adds growth. Schema tokens move both ways:
	 * the provider base already contains every schema it was sent, so a roster
	 * shrink or a switch to a model that defers schemas must leave the base.
	 */
	#anchoredUsedTokens(
		base: number,
		anchor: NonMessageSnapshot,
		current: Required<NonMessageSnapshot>,
		tailFromIndex: number,
		activeMessages: readonly AgentMessage[],
		pendingTokens: number,
		tokenizer: Tokenizer,
	): number {
		const nonMessageDelta =
			anchor.toolSchemaTokens === undefined
				? Math.max(0, current.nonMessageTokens - anchor.nonMessageTokens)
				: Math.max(
						0,
						current.nonMessageTokens -
							current.toolSchemaTokens -
							(anchor.nonMessageTokens - anchor.toolSchemaTokens),
					) +
					current.toolSchemaTokens -
					anchor.toolSchemaTokens;
		return (
			Math.max(0, base + nonMessageDelta) +
			tokenizer.countMessages(activeMessages.slice(tailFromIndex)) +
			pendingTokens
		);
	}

	/**
	 * Token totals of {@link getSessionStats} without the message counts or the
	 * context breakdown — for per-turn accounting (goal budgets) that only
	 * needs the counters.
	 */
	getTokenTotals(): SessionStats["tokens"] {
		const tokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
		const addUsage = (usage: Usage): void => {
			tokens.input += usage.input;
			tokens.output += usage.output;
			tokens.reasoning += usage.reasoningTokens ?? 0;
			tokens.cacheRead += usage.cacheRead;
			tokens.cacheWrite += usage.cacheWrite;
			tokens.total += usage.totalTokens;
		};
		each(this.#host.agent.state.messages, message => {
			if (message.role === "assistant") {
				if (message.usage) addUsage(message.usage);
			} else if (message.role === "toolResult" && message.toolName === "task") {
				const usage = taskToolUsage(message.details);
				if (usage) addUsage(usage);
			}
		});
		forEachActiveModelUsage(this.#host.sessionManager.getBranchView(), addUsage);
		return tokens;
	}

	/** Returns aggregate message, token, and cost statistics for the session. */
	getSessionStats(): SessionStats {
		const state = this.#host.agent.state;
		let userMessages = 0;
		let assistantMessages = 0;
		let toolResults = 0;
		let toolCalls = 0;
		let totalInput = 0;
		let totalOutput = 0;
		let totalCacheRead = 0;
		let totalReasoning = 0;
		let totalCacheWrite = 0;
		let totalTokens = 0;
		let totalCost = 0;
		let totalPremiumRequests = 0;
		let creditCost = 0;
		let committedCreditCost = 0;
		let committedAcuCost = 0;
		let hasCredits = false;
		let tokensMissingCalls = 0;
		const routedModels: Record<string, number> = {};
		const editRejections: Record<string, number> = {};
		const addUsage = (usage: Usage): void => {
			totalInput += usage.input;
			totalOutput += usage.output;
			totalReasoning += usage.reasoningTokens ?? 0;
			totalCacheRead += usage.cacheRead;
			totalCacheWrite += usage.cacheWrite;
			totalTokens += usage.totalTokens;
			totalPremiumRequests += usage.premiumRequests ?? 0;
			totalCost += usage.cost.total;
			if (usage.tokensMissing) tokensMissingCalls++;
			const credits = usage.credits;
			if (credits !== undefined) {
				hasCredits = true;
				creditCost += credits.cost ?? 0;
				committedCreditCost += credits.committedCost ?? 0;
				committedAcuCost += credits.acuCost ?? 0;
			}
		};
		each(state.messages, message => {
			if (message.role === "user") {
				userMessages++;
			} else if (message.role === "toolResult") {
				toolResults++;
				if (message.toolName === "task") {
					const usage = taskToolUsage(message.details);
					if (usage) addUsage(usage);
				} else if (message.toolName === "edit" && message.isError) {
					const { details } = message;
					if (details && typeof details === "object" && "errorKind" in details) {
						const kind = details.errorKind;
						if (typeof kind === "string") editRejections[kind] = (editRejections[kind] ?? 0) + 1;
					}
				}
			} else if (message.role === "assistant") {
				assistantMessages++;
				each(message.content, content => {
					if (content.type === "toolCall") toolCalls++;
				});
				// Persisted and imported transcripts can predate usage metadata despite the current message type.
				const usage = message.usage;
				if (!usage) return;
				addUsage(usage);
				if (message.upstreamModel !== undefined) {
					routedModels[message.upstreamModel] = (routedModels[message.upstreamModel] ?? 0) + 1;
				}
			}
		});
		forEachActiveModelUsage(this.#host.sessionManager.getBranchView(), addUsage);
		return {
			sessionFile: this.#host.sessionManager.getSessionFile(),
			sessionId: this.#host.sessionManager.getSessionId(),
			userMessages,
			assistantMessages,
			toolCalls,
			toolResults,
			totalMessages: state.messages.length,
			tokens: {
				input: totalInput,
				output: totalOutput,
				reasoning: totalReasoning,
				cacheRead: totalCacheRead,
				cacheWrite: totalCacheWrite,
				total: totalTokens,
			},
			cost: totalCost,
			premiumRequests: totalPremiumRequests,
			...(tokensMissingCalls > 0 ? { tokensMissingCalls } : undefined),
			...(hasCredits
				? {
						credits: {
							cost: creditCost,
							committedCost: committedCreditCost,
							acuCost: committedAcuCost,
						},
					}
				: undefined),
			...(Object.keys(routedModels).length > 0 ? { routedModels } : undefined),
			...(Object.keys(editRejections).length > 0 ? { editRejections } : undefined),
			contextUsage: this.getContextUsage(),
		};
	}

	/** Resolves active context token count against provider anchors, pending snapshots, and live tail. */
	#computeUsedTokens(
		tokenizer: Tokenizer,
		current: Required<NonMessageSnapshot>,
		pendingMessages?: AgentMessage[],
	): { usedTokens: number; anchored: boolean; anchor?: AssistantMessage } {
		const branchEntries = this.#host.sessionManager.getBranchView();
		const latestCompaction = getLatestCompactionEntry(branchEntries);
		const compactionIndex = latestCompaction ? branchEntries.lastIndexOf(latestCompaction) : -1;
		let usedTokens = 0;
		let anchored = false;
		let anchor: AssistantMessage | undefined;
		const pendingTokens =
			pendingMessages && pendingMessages.length > 0 ? tokenizer.countMessages(pendingMessages) : 0;
		const pending = this.#pendingContextSnapshot;

		let anchorEntry: SessionMessageEntry | undefined;
		{
			let cursor4 = branchEntries.length - 1;
			const spin5 = (index: number, budget5: number): Break | undefined => {
				if (!(index > compactionIndex)) return BREAK;
				const entry = branchEntries[index];
				if (entry.type !== "message" || !isTranscriptUsageAnchor(entry.message)) {
					if (budget5 === 0) {
						cursor4 = index - 1;
						return;
					}
					return spin5(index - 1, budget5 - 1);
				}
				anchorEntry = entry;
				return BREAK;
			};
			unfold(() => spin5(cursor4, 64));
		}

		const activeMessages = this.#host.agent.state.messages;
		let anchorIndex = -1;
		let anchorAssistant: AssistantMessage | undefined;
		if (anchorEntry?.message.role === "assistant") {
			const assistant = anchorEntry.message;
			anchorIndex = activeMessages.indexOf(assistant);
			if (anchorIndex === -1) {
				anchorIndex = activeMessages.findIndex(
					message => message.role === "assistant" && message.timestamp === assistant.timestamp,
				);
			}
			// A branch-local shake may have credited this anchor without altering the journal row.
			const projected = activeMessages[anchorIndex];
			if (projected?.role === "assistant") anchorAssistant = projected;
		}

		const anchorEpoch = anchorAssistant?.contextSnapshot?.compactionEpoch ?? 0;
		const useAnchor =
			anchorAssistant !== undefined &&
			anchorIndex !== -1 &&
			(!pending || (anchorIndex >= pending.cutoffCount && anchorEpoch >= pending.epoch)) &&
			this.#sharesEncoding(anchorAssistant, tokenizer);
		if (useAnchor && anchorAssistant) {
			anchored = true;
			anchor = anchorAssistant;
			usedTokens = this.#anchoredUsedTokens(
				correctedPromptTokens(anchorAssistant),
				anchorAssistant.contextSnapshot ?? current,
				current,
				usageTailStart(activeMessages, anchorIndex),
				activeMessages,
				pendingTokens,
				tokenizer,
			);
		} else if (pending) {
			anchored = true;
			anchor = pending.anchor;
			usedTokens = this.#anchoredUsedTokens(
				pending.promptTokens,
				pending,
				current,
				pending.cutoffCount,
				activeMessages,
				pendingTokens,
				tokenizer,
			);
		}

		if (!anchored && !pending && branchEntries.length === 0) {
			const liveAnchor = findTranscriptUsageAnchor(activeMessages);
			if (liveAnchor && this.#sharesEncoding(liveAnchor.message, tokenizer)) {
				usedTokens = this.#anchoredUsedTokens(
					correctedPromptTokens(liveAnchor.message),
					liveAnchor.message.contextSnapshot ?? current,
					current,
					usageTailStart(activeMessages, liveAnchor.index),
					activeMessages,
					pendingTokens,
					tokenizer,
				);
				anchored = true;
				anchor = liveAnchor.message;
			}
		}
		if (!anchored) {
			usedTokens = current.nonMessageTokens + tokenizer.countMessages(activeMessages) + pendingTokens;
		}
		return { usedTokens, anchored, anchor };
	}

	/**
	 * Resolve the newest persisted server report after the last compaction or reset, never a pending snapshot.
	 * Aborted and failed turns carry no report, so they count as additions after the previous one. A newer
	 * estimate, another model's turn, or a rejection demanding a shorter history voids it instead.
	 */
	getServerManagedOccupancy(
		model: Pick<Model, "provider" | "id">,
		pendingMessages?: readonly AgentMessage[],
	): AuthoritativeServerOccupancy | undefined {
		const branch = this.#host.sessionManager.getBranchView();
		{
			let cursor5 = branch.length - 1;
			const spin6 = (
				index: number,
				budget6: number,
			): Returned<AuthoritativeServerOccupancy | undefined> | Break | undefined => {
				if (!(index >= 0)) return BREAK;
				const entry = branch[index];
				if (entry.type === "compaction" || entry.type === "reset_boundary") return BREAK;
				if (entry.type !== "message" || entry.message.role !== "assistant") {
					if (budget6 === 0) {
						cursor5 = index - 1;
						return;
					}
					return spin6(index - 1, budget6 - 1);
				}
				const anchorMessage = entry.message;
				if (
					anchorMessage.stopReason === "aborted" ||
					(anchorMessage.stopReason === "error" && anchorMessage.errorRequiresCompaction !== true)
				) {
					{
						if (budget6 === 0) {
							cursor5 = index - 1;
							return;
						}
						return spin6(index - 1, budget6 - 1);
					}
				}
				if (!isAuthoritativeServerAnchor(anchorMessage, model)) return returning(undefined);
				const snapshot = anchorMessage.contextSnapshot;
				// A reopened session's process-local epoch restarts at zero.
				if (!((snapshot?.compactionEpoch ?? 0) >= this.#compactionEpoch)) return returning(undefined);

				const messages = this.#host.agent.state.messages;
				let anchorIndex = messages.lastIndexOf(anchorMessage);
				if (anchorIndex < 0) {
					anchorIndex = messages.findLastIndex(
						message =>
							message.role === "assistant" &&
							message.timestamp === anchorMessage.timestamp &&
							message.model === anchorMessage.model &&
							message.provider === anchorMessage.provider,
					);
				}
				if (anchorIndex < 0) return returning(undefined);

				const tokenizer = this.#tokenizer;
				let nonMessageGrowth = 0;
				if (snapshot) {
					const current = this.#currentNonMessageSnapshot(tokenizer);
					if (snapshot.toolSchemaTokens === undefined) {
						nonMessageGrowth = Math.max(0, current.nonMessageTokens - snapshot.nonMessageTokens);
					} else {
						const schemaDelta = current.toolSchemaTokens - snapshot.toolSchemaTokens;
						nonMessageGrowth =
							Math.max(0, schemaDelta) +
							Math.max(0, current.nonMessageTokens - snapshot.nonMessageTokens - schemaDelta);
					}
				}
				return returning({
					anchorMessage,
					tokens:
						anchorMessage.usage.contextTokens +
						nonMessageGrowth +
						countServerOccupancyTail(tokenizer, messages, anchorIndex) +
						(pendingMessages ? tokenizer.countMessages(pendingMessages) : 0),
				});
			};
			{
				const walked = unfold(() => spin6(cursor5, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		return undefined;
	}

	/** Returns the current provider-context token breakdown. */
	getContextBreakdown(options?: {
		contextWindow?: number;
		pendingMessages?: AgentMessage[];
	}): ContextUsageBreakdown | undefined {
		const rawContextWindow = options?.contextWindow ?? this.#host.model()?.contextWindow ?? 0;
		const contextWindow = Number.isFinite(rawContextWindow) && rawContextWindow > 0 ? rawContextWindow : 0;
		const tokenizer = this.#tokenizer;
		const revision = this.#host.session.settings?.revision;
		const { skillsTokens, instructionFilesTokens, toolsTokens, systemContextTokens, systemPromptTokens } =
			computeNonMessageBreakdown(this.#host.session, tokenizer, revision);
		const categoryNonMessageTokens =
			skillsTokens + instructionFilesTokens + toolsTokens + systemContextTokens + systemPromptTokens;
		const current = {
			nonMessageTokens: computeNonMessageTokens(this.#host.session, tokenizer, revision),
			toolSchemaTokens: toolsTokens,
		};
		const { usedTokens, anchored, anchor } = this.#computeUsedTokens(tokenizer, current, options?.pendingMessages);
		return {
			contextWindow,
			anchored,
			anchor,
			usedTokens,
			systemPromptTokens,
			systemToolsTokens: toolsTokens,
			systemContextTokens,
			instructionFilesTokens,
			skillsTokens,
			messagesTokens: Math.max(0, usedTokens - categoryNonMessageTokens),
		};
	}

	/** Returns current context tokens, capacity, and percentage. */
	getContextUsage(options?: { contextWindow?: number }): ContextUsage | undefined {
		const rawContextWindow = options?.contextWindow ?? this.#host.model()?.contextWindow ?? 0;
		const contextWindow = Number.isFinite(rawContextWindow) && rawContextWindow > 0 ? rawContextWindow : 0;
		const tokenizer = this.#tokenizer;
		const current = this.#currentNonMessageSnapshot(tokenizer);
		const { usedTokens } = this.#computeUsedTokens(tokenizer, current);
		return {
			tokens: usedTokens,
			contextWindow,
			percent: contextWindow > 0 ? (usedTokens / contextWindow) * 100 : 0,
		};
	}

	/** Monotonic revision for in-flight context snapshot changes. */
	get revision(): number {
		return this.#contextUsageRevision;
	}

	/**
	 * Monotonic compaction epoch, bumped whenever history is compacted. Stamped
	 * onto each assistant snapshot at record time so {@link getContextBreakdown}
	 * can reject a post-cutoff anchor whose usage predates the last compaction.
	 */
	get compactionEpoch(): number {
		return this.#compactionEpoch;
	}

	/**
	 * Non-message accounting for a provider response: the values captured for
	 * the in-flight request, or the current values when none is pending.
	 */
	nonMessageSnapshot(): Required<NonMessageSnapshot> {
		const pending = this.#pendingContextSnapshot;
		if (pending) return { nonMessageTokens: pending.nonMessageTokens, toolSchemaTokens: pending.toolSchemaTokens };
		return this.#currentNonMessageSnapshot();
	}

	#currentNonMessageTokens(tokenizer = this.#tokenizer): number {
		const session = this.#host.session;
		return computeNonMessageTokens(session, tokenizer, session.settings?.revision);
	}

	#currentNonMessageSnapshot(tokenizer = this.#tokenizer): Required<NonMessageSnapshot> {
		return {
			nonMessageTokens: this.#currentNonMessageTokens(tokenizer),
			toolSchemaTokens: this.#currentToolSchemaTokens(tokenizer),
		};
	}

	/** A held change may fold after prompt setup. Anchor the reply to the head this request captured. */
	capturePendingHead(): void {
		const pending = this.#pendingContextSnapshot;
		if (!pending) return;
		const tokenizer = this.#tokenizer;
		const nonMessageTokens = this.#currentNonMessageTokens(tokenizer);
		const toolSchemaTokens = this.#currentToolSchemaTokens(tokenizer);
		if (pending.nonMessageTokens === nonMessageTokens && pending.toolSchemaTokens === toolSchemaTokens) return;
		pending.promptTokens = Math.max(0, pending.promptTokens + nonMessageTokens - pending.nonMessageTokens);
		pending.nonMessageTokens = nonMessageTokens;
		pending.toolSchemaTokens = toolSchemaTokens;
		this.#contextUsageRevision++;
	}

	/** Copy the projected anchor snapshot and credit the prefix that the provider previously billed. */
	shakeAnchorSnapshot(
		assistant: AssistantMessage,
		tokensRemoved: number,
	): NonNullable<AssistantMessage["contextSnapshot"]> {
		const snapshot = assistant.contextSnapshot ?? {
			promptTokens: calculatePromptTokens(assistant.usage),
			...this.#currentNonMessageSnapshot(),
			compactionEpoch: this.#compactionEpoch,
		};
		return {
			...snapshot,
			historyRewriteTokensRemoved: (snapshot.historyRewriteTokensRemoved ?? 0) + Math.floor(tokensRemoved),
		};
	}

	/** Sets or clears the in-flight context snapshot. */
	setPendingSnapshot(snapshot: Omit<PendingContextSnapshot, "epoch" | "toolSchemaTokens"> | undefined): void {
		this.#pendingContextSnapshot = snapshot
			? { ...snapshot, toolSchemaTokens: this.#currentToolSchemaTokens(), epoch: this.#compactionEpoch }
			: undefined;
		this.#contextUsageRevision++;
	}

	/** Recomputes an in-flight snapshot after history is compacted or rewritten. */
	rebaseAfterCompaction(): void {
		this.#compactionEpoch++;
		if (!this.#pendingContextSnapshot) return;
		const tokenizer = this.#tokenizer;
		const nonMessageTokens = this.#currentNonMessageTokens(tokenizer);
		const messages = this.#host.agent.state.messages;
		this.setPendingSnapshot({
			promptTokens: nonMessageTokens + tokenizer.countMessages(messages),
			nonMessageTokens,
			cutoffCount: messages.length,
		});
	}

	/** Records provider usage headers against the credential that signed the request. */
	ingestProviderUsageHeaders(response: ProviderResponseMetadata, model?: Model): void {
		const provider = model?.provider;
		if (!provider) return;
		const { usage } = this.#host.modelRegistry.authStorage;
		const options = {
			sessionId: this.#host.agent.sessionId,
			baseUrl: this.#host.modelRegistry.getProviderBaseUrl?.(provider),
			responseStatus: response.status,
			credentialId: response.credentialId,
		};
		if (usage instanceof RemoteUsage) usage.recordHeaders(provider, response.headers, options);
		else usage.ingestHeaders(provider, response.headers, options);
	}
}

function taskToolUsage(details: unknown): Usage | undefined {
	if (!details || typeof details !== "object") return undefined;
	const usage = Reflect.get(details, "usage");
	return isUsage(usage) ? usage : undefined;
}

const UsageShape = type({
	input: "number",
	output: "number",
	cacheRead: "number",
	cacheWrite: "number",
	totalTokens: "number",
	cost: { total: "number" },
});

function isUsage(value: unknown): value is Usage {
	return UsageShape.allows(value);
}
