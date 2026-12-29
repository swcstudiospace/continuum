import { createSyntheticToolResultMessage, type AgentMessage } from "@swcstudio/continuum-agent-core";
import type { AssistantMessage, ToolResultMessage } from "@swcstudio/continuum-ai";
import { type AsyncJobManagerApi, formatAsyncJobLabel } from "../async/job-manager";
import { EVAL_STATE_CONTEXT_TYPE, isEvalStateContext } from "../eval/state";
import type { SessionEntry } from "./session-entries";
import type { SessionManager } from "./session-manager";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export const TOOL_EXECUTION_START_CUSTOM_TYPE = "tool_execution_start";
export const SESSION_EXIT_CUSTOM_TYPE = "session_exit";
/** Persisted boundary between activations of a top-level session. */
export const SESSION_ACTIVATION_CUSTOM_TYPE = "session_activation";

/** Record a persisted root session becoming active before it starts new work. */
export function recordSessionActivation(manager: SessionManager): void {
	if (manager.getSessionFile()) manager.appendCustomEntry(SESSION_ACTIVATION_CUSTOM_TYPE);
}

/**
 * Compact projection of tool-call arguments persisted with the start marker.
 * The assistant message already carries the full arguments; this exists only
 * so `appendArgumentSummary` can name the command/path in resume warnings
 * without duplicating whole argument payloads into the session JSONL.
 */
export interface ToolArgumentSummary {
	command?: string;
	path?: string;
}

/** Persisted marker written before a tool implementation starts running. */
export interface ToolExecutionStartData {
	toolCallId: string;
	toolName: string;
	args?: ToolArgumentSummary;
	intent?: string;
	startedAt: string;
}

/** Tool call left without a matching toolResult at the end of a branch. */
export interface PendingToolCallDiagnostic {
	toolCallId?: string;
	toolName: string;
	args?: unknown;
	intent?: string;
	assistantTimestamp?: number;
	startedAt?: string;
}

/** Session shutdown marker written during normal and fatal process teardown. */
export interface SessionExitData {
	reason: string;
	kind: "normal" | "signal" | "fatal" | "process_exit";
	recordedAt: string;
	pendingToolCalls?: PendingToolCallDiagnostic[];
}

interface PendingToolCallRecord extends PendingToolCallDiagnostic {
	key: string;
}

interface ToolCallContent {
	type: "toolCall";
	id?: string;
	name?: string;
	arguments?: unknown;
}

export interface AssistantModelMetadata {
	api: AssistantMessage["api"];
	provider: string;
	model: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object") return false;
	return value !== null;
}
function isPendingToolCallDiagnostic(value: unknown): value is PendingToolCallDiagnostic {
	if (!isObject(value) || typeof value.toolName !== "string") return false;
	if ("toolCallId" in value && typeof value.toolCallId !== "string") return false;
	if ("intent" in value && typeof value.intent !== "string") return false;
	if ("assistantTimestamp" in value && typeof value.assistantTimestamp !== "number") return false;
	if ("startedAt" in value && typeof value.startedAt !== "string") return false;
	return true;
}

function readPendingToolCalls(value: unknown): PendingToolCallDiagnostic[] | undefined {
	if (!Array.isArray(value) || !value.every(isPendingToolCallDiagnostic)) return undefined;
	return value;
}

function readSessionExit(entry: SessionEntry): SessionExitData | undefined {
	if (entry.type !== "custom" || entry.customType !== SESSION_EXIT_CUSTOM_TYPE || !isObject(entry.data)) {
		return undefined;
	}
	const { reason, kind, recordedAt } = entry.data;
	if (
		typeof reason !== "string" ||
		(kind !== "normal" && kind !== "signal" && kind !== "fatal" && kind !== "process_exit") ||
		typeof recordedAt !== "string"
	) {
		return undefined;
	}
	return {
		reason,
		kind,
		recordedAt,
		pendingToolCalls: readPendingToolCalls(entry.data.pendingToolCalls),
	};
}

/**
 * Subagents `continuum --restore` goes on with as background jobs, keyed by the id of the
 * parent's `task` call that spawned them. A restored turn whose cut-off batch holds
 * such a call must not replay it: the replay would spawn them a second time.
 */
export type ContinuingSubagents = Readonly<Record<string, readonly string[]>>;

/**
 * The `continuing` subagents spawned by a call of the branch's last tool batch since
 * its last user prompt: the batch a restored turn would otherwise replay.
 */
export function continuingFromLastBatch(entries: readonly SessionEntry[], continuing: ContinuingSubagents): string[] {
	return lastToolBatch(entries)?.callIds.flatMap(id => continuing[id] ?? []) ?? [];
}

/**
 * Whether a call of the branch's last tool batch since its last user prompt started
 * running (a `tool_execution_start` marker follows the batch). Its effects may have
 * landed even when its result did not, so a restored turn must not replay the batch.
 */
export function lastBatchStarted(entries: readonly SessionEntry[]): boolean {
	const batch = lastToolBatch(entries);
	if (!batch) return false;
	const callIds = new Set(batch.callIds);
	{
		let cursor = batch.index + 1;
		const spin = (index: number, budget: number): Returned<boolean> | Break | undefined => {
			if (!(index < entries.length)) return BREAK;
			const marker = readToolExecutionStart(entries[index]!);
			if (marker && callIds.has(marker.toolCallId)) return returning(true);

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return false;
}

/** The branch's last tool batch since its last user prompt: its assistant entry's index and call ids. */
function lastToolBatch(entries: readonly SessionEntry[]): { index: number; callIds: string[] } | undefined {
	{
		let cursor2 = entries.length - 1;
		const spin2 = (
			index: number,
			budget2: number,
		): Returned<{ index: number; callIds: string[] } | undefined> | Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const entry = entries[index]!;
			if (entry.type === "reset_boundary") return BREAK;
			if (entry.type !== "message") {
				if (budget2 === 0) {
					cursor2 = index - 1;
					return;
				}
				return spin2(index - 1, budget2 - 1);
			}
			const message = entry.message;
			if (message.role === "user") return returning(undefined);
			if (message.role !== "assistant" || !message.content.some(isToolCallContent)) {
				if (budget2 === 0) {
					cursor2 = index - 1;
					return;
				}
				return spin2(index - 1, budget2 - 1);
			}
			const callIds: string[] = [];
			each(message.content, part => {
				if (part.type === "toolCall") callIds.push(part.id);
			});
			return returning({ index, callIds });
		};
		{
			const walked1 = unfold(() => spin2(cursor2, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return undefined;
}

/** Why an interrupted-turn abort record ends a turn its process never finished. */
export const INTERRUPTED_TURN_ERROR = "Previous Continuum process exited before completing the turn.";

/** How exit recovery reads a branch whose last process may have died without recording its exit. */
export interface InterruptedTurnOptions {
	/**
	 * The branch's writer is gone even without a `session_exit` after its tail (a
	 * crash, SIGKILL or power loss records none): `continuum --restore` says so.
	 */
	assumeExit?: boolean;
}

/** A turn its process left unfinished: the branch's last message and when the process ended. */
interface UnfinishedTurn {
	tail: AgentMessage;
	previousAssistant: AssistantMessage | undefined;
	recordedAt: string;
}

/**
 * Index of the branch's tail: its last `message` entry, or -1. An eval runtime snapshot
 * that follows a completed answer (an assistant `stop`) is not the tail when nothing
 * that could start a turn came after that answer: an idle context rebuild (compaction,
 * pruning) persists one after a finished turn without starting another, so the answer
 * is the tail. Any other snapshot stays the tail, so a request that overflow recovery
 * was retrying (after Esc and `/retry`) still counts as unfinished, and so does a custom
 * message prompt (an extension's `triggerTurn`, which is a `custom_message` entry, not a
 * `message`) before or after the snapshot. A custom message after an answer with no
 * snapshot is not the tail, as before. A command the user ran (`!`, `$`) is never the
 * tail: it neither starts nor ends a turn, so a turn that had finished before it stays
 * finished (`!continuum update` then `/restart` reruns nothing). A `/clear` boundary ends the
 * scan like such a finished answer: earlier entries never form the tail.
 */
function findTailIndex(entries: readonly SessionEntry[]): number {
	let snapshotIndex = -1;
	let customPrompt = false;
	{
		let cursor3 = entries.length - 1;
		const spin3 = (index: number, budget3: number): Returned<number> | Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const entry = entries[index]!;
			if (entry.type === "reset_boundary") return returning(customPrompt ? snapshotIndex : -1);
			if (entry.type === "custom_message") {
				if (entry.customType !== EVAL_STATE_CONTEXT_TYPE && !entry.excludeFromContext) customPrompt = true;
				{
					if (budget3 === 0) {
						cursor3 = index - 1;
						return;
					}
					return spin3(index - 1, budget3 - 1);
				}
			}
			if (entry.type !== "message") {
				if (budget3 === 0) {
					cursor3 = index - 1;
					return;
				}
				return spin3(index - 1, budget3 - 1);
			}
			if (entry.message.role === "bashExecution" || entry.message.role === "pythonExecution") {
				if (budget3 === 0) {
					cursor3 = index - 1;
					return;
				}
				return spin3(index - 1, budget3 - 1);
			}
			if (isEvalStateContext(entry.message)) {
				if (snapshotIndex < 0) snapshotIndex = index;
				{
					if (budget3 === 0) {
						cursor3 = index - 1;
						return;
					}
					return spin3(index - 1, budget3 - 1);
				}
			}
			const finished = entry.message.role === "assistant" && entry.message.stopReason === "stop";
			return returning(snapshotIndex >= 0 && (customPrompt || !finished) ? snapshotIndex : index);
		};
		{
			const walked2 = unfold(() => spin3(cursor3, 64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return snapshotIndex;
}

/**
 * The turn a branch's last process left unfinished: a non-terminal message tail
 * ({@link findTailIndex}: a prompt or tool results the model never answered, tool calls
 * without results) followed by a process exit, recorded or (with `assumeExit`) assumed.
 * A recorded normal exit with nothing pending, a terminal assistant tail, and tool
 * results that close an aborted or failed turn leave nothing unfinished.
 */
function findUnfinishedTurn(
	entries: readonly SessionEntry[],
	options?: InterruptedTurnOptions,
): UnfinishedTurn | undefined {
	let exitIndex = -1;
	let exit: SessionExitData | undefined;
	{
		let cursor4 = entries.length - 1;
		const spin4 = (index: number, budget4: number): Break | undefined => {
			if (!(index >= 0)) return BREAK;
			if (entries[index]!.type === "reset_boundary") return BREAK;
			const candidate = readSessionExit(entries[index]!);
			if (!candidate) {
				if (budget4 === 0) {
					cursor4 = index - 1;
					return;
				}
				return spin4(index - 1, budget4 - 1);
			}
			exitIndex = index;
			exit = candidate;
			return BREAK;
		};
		unfold(() => spin4(cursor4, 64));
	}

	const tailIndex = findTailIndex(entries);
	const tailEntry = tailIndex >= 0 ? entries[tailIndex] : undefined;
	const tail: AgentMessage | undefined = tailEntry?.type === "message" ? tailEntry.message : undefined;
	if (!tail) return undefined;
	if (!exit || tailIndex > exitIndex) {
		if (!options?.assumeExit) return undefined;
		exit = { reason: "restore", kind: "process_exit", recordedAt: new Date().toISOString() };
	} else if (exit.kind === "normal" && !exit.pendingToolCalls?.length) {
		return undefined;
	}
	if (tail.role === "assistant" && !tail.content.some(isToolCallContent)) return undefined;

	let previousAssistant: AssistantMessage | undefined;
	{
		let cursor5 = tailIndex;
		const spin5 = (index: number, budget5: number): Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const entry = entries[index]!;
			if (entry.type === "reset_boundary") return BREAK;
			if (entry.type !== "message" || entry.message.role !== "assistant") {
				if (budget5 === 0) {
					cursor5 = index - 1;
					return;
				}
				return spin5(index - 1, budget5 - 1);
			}
			previousAssistant = entry.message;
			return BREAK;
		};
		unfold(() => spin5(cursor5, 64));
	}
	if (
		tail.role === "toolResult" &&
		(previousAssistant?.stopReason === "error" || previousAssistant?.stopReason === "aborted")
	) {
		return undefined;
	}
	return { tail, previousAssistant, recordedAt: exit.recordedAt };
}

/** Error text of records persisted by upstream Oh My Pi, which shares the session store. */
const UPSTREAM_INTERRUPTED_TURN_ERROR = "Previous CONTINUUM process exited before completing the turn.";

/** Whether `message` is the record exit recovery closed an unfinished turn with. */
export function isInterruptedTurnAbort(message: AgentMessage): boolean {
	return (
		message.role === "assistant" &&
		message.stopReason === "aborted" &&
		(message.errorMessage === INTERRUPTED_TURN_ERROR || message.errorMessage === UPSTREAM_INTERRUPTED_TURN_ERROR)
	);
}

/** Whether `entry` is a persisted eval runtime snapshot, in either entry form. */
function isEvalSnapshotEntry(entry: SessionEntry): boolean {
	if (entry.type === "message") return isEvalStateContext(entry.message);
	return entry.type === "custom_message" && entry.customType === EVAL_STATE_CONTEXT_TYPE;
}

/**
 * Whether the interrupted-turn abort at `abortIndex` is a false one: written by exit
 * recovery in releases that read a trailing idle eval snapshot as an unfinished tail.
 * Exit recovery writes its aborts without `completedAt`, which every live assistant
 * message gets, so an abort a live shutdown wrote is always genuine. A recovery abort
 * is false only when the record it follows is an eval snapshot (exits and other
 * bookkeeping between them aside) and the branch up to that snapshot, read as
 * {@link findUnfinishedTurn} reads it, had no turn to go on with.
 */
function isFalseAbortAfterSnapshot(entries: readonly SessionEntry[], abortIndex: number): boolean {
	const abort = entries[abortIndex]!;
	if (abort.type !== "message" || abort.message.role !== "assistant" || abort.message.completedAt !== undefined) {
		return false;
	}
	{
		let cursor6 = abortIndex - 1;
		const spin6 = (index: number, budget6: number): Returned<boolean> | Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const entry = entries[index]!;
			if (entry.type === "reset_boundary") return BREAK;
			if (entry.type !== "message" && entry.type !== "custom_message") {
				if (budget6 === 0) {
					cursor6 = index - 1;
					return;
				}
				return spin6(index - 1, budget6 - 1);
			}
			if (!isEvalSnapshotEntry(entry)) return returning(false);
			return returning(!hasRestorableTurn(entries.slice(0, index + 1)));
		};
		{
			const walked3 = unfold(() => spin6(cursor6, 64));
			if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
		}
	}
	return false;
}

/**
 * Whether `continuum --restore` has a turn to go on with on this branch: one its last
 * process left unfinished ({@link findUnfinishedTurn}, the exit assumed), or one exit
 * recovery already closed that nothing followed, not even a normal exit, unless that
 * abort only closed an idle eval snapshot ({@link isFalseAbortAfterSnapshot}).
 */
export function hasRestorableTurn(entries: readonly SessionEntry[]): boolean {
	const tailIndex = findTailIndex(entries);
	if (tailIndex < 0) return false;
	{
		let cursor7 = entries.length - 1;
		const spin7 = (index: number, budget7: number): Returned<boolean> | Break | undefined => {
			if (!(index > tailIndex)) return BREAK;
			if (readSessionExit(entries[index]!)?.kind === "normal") return returning(false);

			if (budget7 === 0) {
				cursor7 = index - 1;
				return;
			}
			return spin7(index - 1, budget7 - 1);
		};
		{
			const walked4 = unfold(() => spin7(cursor7, 64));
			if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
		}
	}
	const tail = entries[tailIndex]!;
	if (tail.type === "message" && isInterruptedTurnAbort(tail.message)) {
		return !isFalseAbortAfterSnapshot(entries, tailIndex);
	}
	return findUnfinishedTurn(entries, { assumeExit: true }) !== undefined;
}

/**
 * createInterruptedTurnAbortMessage returns a terminal assistant record when
 * the latest persisted process exit follows a non-terminal conversation tail
 * ({@link findUnfinishedTurn}; with `assumeExit`, also when no exit was recorded).
 */
export function createInterruptedTurnAbortMessage(
	entries: readonly SessionEntry[],
	fallbackModel?: AssistantModelMetadata,
	options?: InterruptedTurnOptions,
): AssistantMessage | undefined {
	const turn = findUnfinishedTurn(entries, options);
	if (!turn) return undefined;
	const model = turn.previousAssistant ?? fallbackModel;
	if (!model) return undefined;

	const recordedAt = Date.parse(turn.recordedAt);
	return {
		role: "assistant",
		content: [],
		api: model.api,
		provider: model.provider,
		model: model.model,
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "aborted",
		errorMessage: INTERRUPTED_TURN_ERROR,
		timestamp: Number.isFinite(recordedAt) ? recordedAt : Date.now(),
	};
}

/**
 * Whether a persisted process exit follows the branch's last message: the
 * branch's writer is gone, so resume recovery owns its interrupted tail.
 */
export function sessionExitFollowsLastMessage(entries: readonly SessionEntry[]): boolean {
	{
		let cursor8 = entries.length - 1;
		const spin8 = (index: number, budget8: number): Returned<boolean> | Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const entry = entries[index]!;
			if (entry.type === "message" || entry.type === "reset_boundary") return returning(false);
			if (readSessionExit(entry)) return returning(true);

			if (budget8 === 0) {
				cursor8 = index - 1;
				return;
			}
			return spin8(index - 1, budget8 - 1);
		};
		{
			const walked5 = unfold(() => spin8(cursor8, 64));
			if (walked5 !== undefined && walked5 !== BREAK) return walked5.value;
		}
	}
	return false;
}

/** Pairs unresolved calls at the end of an interrupted turn with result messages. */
export function createInterruptedToolResults(
	entries: readonly SessionEntry[],
	context: "process-exit" | "fork" = "process-exit",
): ToolResultMessage[] {
	let tail: AgentMessage | undefined;
	let assistant: AssistantMessage | undefined;
	{
		let cursor9 = entries.length - 1;
		const spin9 = (index: number, budget9: number): Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const entry = entries[index];
			if (entry?.type === "reset_boundary") return BREAK;
			if (entry?.type !== "message") {
				if (budget9 === 0) {
					cursor9 = index - 1;
					return;
				}
				return spin9(index - 1, budget9 - 1);
			}
			tail ??= entry.message;
			if (entry.message.role === "assistant") {
				assistant = entry.message;
				return BREAK;
			}

			if (budget9 === 0) {
				cursor9 = index - 1;
				return;
			}
			return spin9(index - 1, budget9 - 1);
		};
		unfold(() => spin9(cursor9, 64));
	}
	if (!assistant || (context !== "fork" && tail?.role !== "assistant" && tail?.role !== "toolResult")) return [];
	const pendingById = new Map<string, PendingToolCallDiagnostic>();
	each(collectPendingToolCalls(entries), call => {
		if (call.toolCallId) pendingById.set(call.toolCallId, call);
	});
	const results: ToolResultMessage[] = [];
	each(assistant.content, call => {
		if (call.type !== "toolCall" || !pendingById.has(call.id)) return;
		const diagnostic = pendingById.get(call.id);
		if (context === "fork" && assistant!.stopReason === "length" && diagnostic?.startedAt === undefined) {
			// A length stop retains its never-executed guard only without
			// persisted evidence that the parent entered tool execution.
			results.push(createSyntheticToolResultMessage(call, "length"));
			return;
		}
		results.push({
			role: "toolResult",
			toolCallId: call.id,
			toolName: call.name,
			content: [
				{
					type: "text",
					text:
						context === "fork"
							? "Owned by the parent session, which may still be running this tool; its outcome is unknown."
							: "Previous Continuum process exited before this tool returned; its outcome is unknown.",
				},
			],
			isError: true,
			timestamp: Date.now(),
		});
	});
	return results;
}

function isToolCallContent(value: unknown): value is ToolCallContent {
	if (!isObject(value)) return false;
	return value.type === "toolCall" && (typeof value.name === "string" || typeof value.id === "string");
}

/** Character cap for each summarized argument field. */
const ARGUMENT_SUMMARY_MAX_CHARS = 200;

function truncateSummaryField(value: string): string {
	return value.length > ARGUMENT_SUMMARY_MAX_CHARS ? `${value.slice(0, ARGUMENT_SUMMARY_MAX_CHARS)}…` : value;
}

/**
 * Project full tool-call arguments down to the fields the pending-tool-call
 * resume warning actually renders (`command`/`path`), truncated. Returns
 * `undefined` when the arguments carry neither, so callers can omit `args`
 * entirely instead of persisting an empty object.
 */
export function summarizeToolArguments(args: unknown): ToolArgumentSummary | undefined {
	if (!isObject(args)) return undefined;
	const summary: ToolArgumentSummary = {};
	if (typeof args.command === "string" && args.command.length > 0) {
		summary.command = truncateSummaryField(args.command);
	}
	if (typeof args.path === "string" && args.path.length > 0) {
		summary.path = truncateSummaryField(args.path);
	}
	return summary.command !== undefined || summary.path !== undefined ? summary : undefined;
}

/**
 * When each tool call among `entries` began running (wall-clock ms), by call id, from its
 * `tool_execution_start` marker: a transcript rebuild times the replayed call's run from it.
 */
export function toolExecutionStartTimes(entries: readonly SessionEntry[]): Map<string, number> {
	const starts = new Map<string, number>();
	each(entries, entry => {
		const start = readToolExecutionStart(entry);
		if (!start) return;
		const at = Date.parse(start.startedAt);
		if (Number.isFinite(at)) starts.set(start.toolCallId, at);
	});
	return starts;
}

function readToolExecutionStart(entry: SessionEntry): ToolExecutionStartData | undefined {
	if (entry.type !== "custom" || entry.customType !== TOOL_EXECUTION_START_CUSTOM_TYPE) return undefined;
	const data = entry.data;
	if (!isObject(data)) return undefined;
	if (typeof data.toolCallId !== "string" || typeof data.toolName !== "string") return undefined;
	const startedAt = typeof data.startedAt === "string" ? data.startedAt : entry.timestamp;
	const result: ToolExecutionStartData = {
		toolCallId: data.toolCallId,
		toolName: data.toolName,
		startedAt,
	};
	// Legacy sessions persisted full argument objects; project them down.
	if ("args" in data) {
		const args = summarizeToolArguments(data.args);
		if (args) result.args = args;
	}
	if (typeof data.intent === "string") result.intent = data.intent;
	return result;
}

function appendAssistantToolCalls(pending: Map<string, PendingToolCallRecord>, message: AgentMessage): void {
	if (message.role !== "assistant") return;
	const content = Array.isArray(message.content) ? message.content : [];
	const toolCalls: PendingToolCallRecord[] = [];
	{
		let cursor10 = 0;
		const spin10 = (index: number, budget10: number): Break | undefined => {
			if (!(index < content.length)) return BREAK;
			const part = content[index];
			if (!isToolCallContent(part)) {
				if (budget10 === 0) {
					cursor10 = index + 1;
					return;
				}
				return spin10(index + 1, budget10 - 1);
			}
			const toolName = part.name ?? "unknown";
			const key = part.id ?? `assistant:${message.timestamp ?? "unknown"}:${index}:${toolName}`;
			const record: PendingToolCallRecord = {
				key,
				toolName,
			};
			if (typeof message.timestamp === "number") record.assistantTimestamp = message.timestamp;
			if (part.id) record.toolCallId = part.id;
			if ("arguments" in part) record.args = part.arguments;
			toolCalls.push(record);

			if (budget10 === 0) {
				cursor10 = index + 1;
				return;
			}
			return spin10(index + 1, budget10 - 1);
		};
		unfold(() => spin10(cursor10, 64));
	}
	pending.clear();
	each(toolCalls, toolCall => {
		pending.set(toolCall.key, toolCall);
	});
}

function applyToolExecutionStart(pending: Map<string, PendingToolCallRecord>, marker: ToolExecutionStartData): void {
	const existing = pending.get(marker.toolCallId);
	if (existing) {
		existing.startedAt = marker.startedAt;
		// The assistant message carries the full arguments; the marker only has
		// the command/path projection. Keep the richer copy when present.
		existing.args ??= marker.args;
		if (marker.intent) existing.intent = marker.intent;
		return;
	}
	const record: PendingToolCallRecord = {
		key: marker.toolCallId,
		toolCallId: marker.toolCallId,
		toolName: marker.toolName,
		args: marker.args,
		startedAt: marker.startedAt,
	};
	if (marker.intent) record.intent = marker.intent;
	pending.set(marker.toolCallId, record);
}

function applyMessageEntry(pending: Map<string, PendingToolCallRecord>, message: AgentMessage): void {
	if (message.role === "toolResult") {
		const toolCallId = typeof message.toolCallId === "string" ? message.toolCallId : undefined;
		if (toolCallId) pending.delete(toolCallId);
		return;
	}
	appendAssistantToolCalls(pending, message);
}

/** Finds tool calls left pending at the end of a session branch. */
export function collectPendingToolCalls(entries: readonly SessionEntry[]): PendingToolCallDiagnostic[] {
	const pending = new Map<string, PendingToolCallRecord>();
	// Every assistant message replaces the pending set, so the scan starts at the last one
	// (or after the last /clear boundary): reading an earlier message's content would load
	// stowed history back from the cold store.
	let start = entries.length - 1;
	{
		const spin11 = (budget11: number): Break | undefined => {
			if (!(start >= 0)) return BREAK;
			const entry = entries[start]!;
			if (entry.type === "reset_boundary") {
				start++;
				return BREAK;
			}
			if (entry.type === "message" && entry.message.role === "assistant") {
				return BREAK;
			}
			start--;

			return budget11 === 0 ? undefined : spin11(budget11 - 1);
		};
		unfold(() => spin11(64));
	}
	{
		let cursor11 = Math.max(start, 0);
		const spin12 = (index: number, budget12: number): Break | undefined => {
			if (!(index < entries.length)) return BREAK;
			const entry = entries[index];
			if (entry.type === "message") {
				applyMessageEntry(pending, entry.message);
				{
					if (budget12 === 0) {
						cursor11 = index + 1;
						return;
					}
					return spin12(index + 1, budget12 - 1);
				}
			}
			const marker = readToolExecutionStart(entry);
			if (marker) applyToolExecutionStart(pending, marker);

			if (budget12 === 0) {
				cursor11 = index + 1;
				return;
			}
			return spin12(index + 1, budget12 - 1);
		};
		unfold(() => spin12(cursor11, 64));
	}
	return [...pending.values()].map(({ key: _key, ...toolCall }) => toolCall);
}

function appendArgumentSummary(parts: string[], args: unknown): void {
	if (!isObject(args)) return;
	const command = args.command;
	if (typeof command === "string" && command.length > 0) {
		parts.push(`command \`${command}\``);
		return;
	}
	const path = args.path;
	if (typeof path === "string" && path.length > 0) parts.push(`path \`${path}\``);
}

function formatPendingToolCall(call: PendingToolCallDiagnostic): string {
	const parts = [call.toolName];
	if (call.toolCallId) parts.push(call.toolCallId);
	appendArgumentSummary(parts, call.args);
	return parts.join(" ");
}

/** Builds the resume warning shown when a prior branch ended mid-tool-call. */
export function describePendingToolCalls(entries: readonly SessionEntry[]): string | undefined {
	const pending = collectPendingToolCalls(entries);
	if (pending.length === 0) return undefined;
	const formatted = pending.map(formatPendingToolCall).join(", ");
	const noun = pending.length === 1 ? "tool call" : "tool calls";
	return `Previous session ended while ${pending.length} ${noun} remained pending: ${formatted}. The prior Continuum process exited before recording tool result(s).`;
}

function isSettledJobStatus(status: unknown): boolean {
	return status === "completed" || status === "failed" || status === "cancelled";
}

function forgetSettledJob(value: unknown, running: Map<string, string>, delivered = false): void {
	if (!isObject(value)) return;
	const id = typeof value.id === "string" ? value.id : typeof value.jobId === "string" ? value.jobId : undefined;
	if (id && (delivered || isSettledJobStatus(value.status))) running.delete(id);
}

/** Remove jobs whose persisted delivery/snapshot already established a terminal outcome. */
function forgetSettledJobDetails(details: unknown, running: Map<string, string>, delivered = false): void {
	if (!isObject(details)) return;
	if (Array.isArray(details.jobs)) {
		each(details.jobs, job => {
			forgetSettledJob(job, running, delivered);
		});
	}
	if (delivered) forgetSettledJob(details, running, true);
	if (!isObject(details.proc)) return;
	if (Array.isArray(details.proc.jobs)) {
		each(details.proc.jobs, job => {
			forgetSettledJob(job, running);
		});
	}
	forgetSettledJob(details.proc.job, running);
}

/**
 * Recreate terminal rows for background bash jobs the previous process left
 * without a persisted outcome. Leaving these ids absent makes a replayed `wait`
 * and `proc://` falsely report that the jobs never existed, while the previous
 * process may have exited abruptly (e.g. SIGKILL) before stopping external
 * subprocesses, so the job's outcome is reported as unknown rather than
 * guaranteed terminated. Ordinary async-result, wait/cancel and proc snapshots
 * settle their rows and prevent a false process-exit failure.
 */
export function restoreTerminatedBashJobs(
	entries: readonly SessionEntry[],
	manager: AsyncJobManagerApi,
	ownerId: string | undefined,
): void {
	const commands = new Map<string, string>();
	const running = new Map<string, string>();
	const start = entries.findLastIndex(entry => entry.type === "reset_boundary") + 1;
	{
		let cursor12 = start;
		const spin13 = (index: number, budget13: number): Break | undefined => {
			if (!(index < entries.length)) return BREAK;
			const entry = entries[index]!;
			if (entry.type === "custom_message") {
				if (entry.customType === "async-result") forgetSettledJobDetails(entry.details, running, true);
				{
					if (budget13 === 0) {
						cursor12 = index + 1;
						return;
					}
					return spin13(index + 1, budget13 - 1);
				}
			}
			if (entry.type !== "message") {
				if (budget13 === 0) {
					cursor12 = index + 1;
					return;
				}
				return spin13(index + 1, budget13 - 1);
			}
			const message = entry.message;
			if (message.role === "assistant") {
				const content = Array.isArray(message.content) ? message.content : [];
				each(content, call => {
					if (call.type !== "toolCall" || call.name !== "bash" || !isObject(call.arguments)) return;
					if (typeof call.arguments.command === "string") {
						const label = formatAsyncJobLabel(call.arguments.command);
						if (label.length > 0) commands.set(call.id, label);
					}
				});
				{
					if (budget13 === 0) {
						cursor12 = index + 1;
						return;
					}
					return spin13(index + 1, budget13 - 1);
				}
			}
			if (message.role === "toolResult") {
				const details = message.details;
				if ((message.toolName === "bash" || message.toolName === "eval") && isObject(details)) {
					if (Array.isArray(details.backgroundJobs)) {
						each(details.backgroundJobs, job => {
							if (isObject(job) && typeof job.id === "string") {
								running.set(job.id, typeof job.label === "string" && job.label ? job.label : job.id);
							}
						});
					}
					const async = details.async;
					if (
						message.toolName === "bash" &&
						isObject(async) &&
						async.type === "bash" &&
						typeof async.jobId === "string"
					) {
						if (async.state === "running") {
							running.set(async.jobId, commands.get(message.toolCallId) ?? async.jobId);
						} else if (isSettledJobStatus(async.state)) {
							running.delete(async.jobId);
						}
					}
				}
				forgetSettledJobDetails(details, running);
				{
					if (budget13 === 0) {
						cursor12 = index + 1;
						return;
					}
					return spin13(index + 1, budget13 - 1);
				}
			}
			if (message.role === "custom" && message.customType === "async-result") {
				forgetSettledJobDetails(message.details, running, true);
			}

			if (budget13 === 0) {
				cursor12 = index + 1;
				return;
			}
			return spin13(index + 1, budget13 - 1);
		};
		unfold(() => spin13(cursor12, 64));
	}

	each(running, ([id, label]) => {
		if (manager.getJob(id)) return;
		manager.publishFailed(
			"bash",
			label,
			`Previous Continuum process exited before background job ${id} delivered its final result; its outcome is unknown. Its subprocess may still be running or may have partially completed — verify before rerunning.`,
			{ id, ownerId },
		);
	});
}
