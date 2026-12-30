/**
 * Claude Session Provider (`claude-session` / api `claude-session-agent`).
 *
 * Continuum phase 14 (PR-2): a Harness provider whose model calls are worked
 * by a Muse session seated on the other side of the Muse Session
 * Provider bridge (the kanbanos-bridge apparatus). The Harness task's session
 * IS a Muse session: starting a task through this provider runs the staged
 * start transaction at the head of the stream function —
 *
 *   PROVISION        POST the turn's dispatch to the bridge (kanbanos face).
 *   CREATE_SPACE_TASK the claiming seat creates the task's Agent Tasks Space
 *                    Task seat-side (where the artifact surface lives) and
 *                    reports it back on the dispatch as a `session.event`
 *                    whose payload kind is `space.task` (the bridge's seat
 *                    event vocabulary: session.event / tool_call / job.stage
 *                    / session.heartbeat).
 *   BIND             the host sink writes the binding (Space Task id +
 *                    dispatch identity) into the Harness session record —
 *                    wired by the host to `SessionManager.appendCustomEntry`.
 *   CONFIRM          the sink resolved with the record entry's id.
 *
 * The transaction runs once per Harness task identity (the per-api options
 * bag carries it, contract §8a); later turns of the same task provision fresh
 * dispatches against the established binding. Any stage failure fails the
 * stream with a named outcome — a task that cannot bind is visibly FAILED,
 * never silently unbound. No new transport is built here: the provider speaks
 * the bridge's existing host face over loopback HTTP, and no public surface
 * is added.
 *
 * Binding reuse across turns rides on the host's `providerSessionState` map
 * (the session layer supplies it, as for every provider); a host that omits
 * the map gets the full transaction per stream — through the same binding
 * sink, so the re-bind is on the record, never silent.
 *
 * Registration posture (contract §4): the provider's auth rules carry
 * `disabled "<reason>"`, so it is registered but turned off for general
 * selection; a host starts it by direct reference after opting the id back in
 * (`setUnpausedProviders`). Enablement is the PR-3 flip.
 *
 * Timeout ownership: the waits are seat-speed (a Muse session claims and
 * works the dispatch), so the provider handles its own timeouts — the stage
 * deadlines plus the caller's abort — and registers with
 * PROVIDER_HANDLED_STREAM_TIMEOUTS so the shared stream watchdogs do not
 * race it (hello-world attempts 1–2, W2 record: the shared first-event
 * watchdog does not count a `start` event as progress, and a seat round
 * trip legitimately takes minutes).
 *
 * Session stream (phase 14, W5 / SI-42): the completion wait follows the
 * dispatch's own event stream instead of polling status alone. The bridge
 * persists the dispatch's events in seq order and serves them by cursor
 * (`GET /dispatch/:id/events?after=<seq>`); the follower consumes them
 * under watermark discipline — events at or below the watermark are
 * deduped away, the watermark only ever advances, and it is checkpointed
 * through the host's stream-cursor sink (and held in the provider session
 * state) at follow start, on interruption, and when the dispatch reaches
 * a terminal state. A follow interrupted by an external blocker — a host
 * restart, a dropped stream, a stage deadline — therefore resumes from
 * its recorded cursor instead of replaying the dispatch from seq 0, and a
 * cursor sealed at a terminal state is retained as the follow's record.
 * The follower is read-only against the bridge (event + status reads; the
 * only write remains the established caller-abort cancel).
 *
 * A seat emits partial output as a `session.event` whose payload kind is
 * `output` and whose `text` is the next chunk of work product; the
 * follower forwards each chunk to the consumer as it arrives. Partials
 * are presentation, never evidence: the dispatch's completed summary
 * remains the record of truth, and when it differs from the accumulated
 * partials it supersedes them — the final message carries the summary,
 * and the sealed cursor records that a supersession happened. The
 * event-carried channel is also the long-form path around the bridge's
 * 1,000-char completion-summary cap (bridge proof battery Finding 1): a
 * seat can stream its full product as output events while the summary
 * stays a summary.
 */

import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { first, unfoldAsync } from "@swcstudio/continuum-kernel/unfold";
import type { FetchImpl } from "@swcstudio/continuum-utils";
import * as AIError from "../error";
import type { AssistantMessage, Context, Model, ProviderSessionState, StreamOptions } from "../types";
import { AssistantMessageEventStream } from "../utils/event-stream";
import { createInitialAssistantMessage, failStream, finishStream } from "./assistant-stream";

/**
 * The binding written into the Harness session record at the BIND stage
 * (contract §8b): which Space Task the Harness task owns, and the dispatch
 * identity that created it. `entryId` is filled in by the CONFIRM stage with
 * the id the sink returned for the record entry.
 */
export interface ClaudeSessionBinding {
	taskId: string;
	spaceTaskId: string;
	followId?: string;
	dispatchId: string;
	correlationId: string;
	provider: string;
	api: string;
	boundAt: string;
	entryId?: string;
}

/** The binding record's custom-entry type in the Harness session record. */
export const CLAUDE_SESSION_BINDING_ENTRY_TYPE = "claude-session-binding";

/**
 * The seat-side creation report: a `session.event` dispatch event whose
 * payload `kind` is `space.task`, carrying `space_task_id` (and `follow_id`
 * when the Space issued one). A bare `space.task` event class is also
 * accepted — the live bridge refuses it, but a future vocabulary revision
 * may not.
 */
export const CLAUDE_SESSION_SPACE_TASK_KIND = "space.task";

/**
 * The partial-output report: a `session.event` dispatch event whose
 * payload `kind` is `output` and whose `text` is the next chunk of the
 * seat's work product. The follower forwards each chunk to the consumer
 * stream as it arrives (see the module header's session-stream note).
 */
export const CLAUDE_SESSION_OUTPUT_KIND = "output";

/** The stream-cursor record's custom-entry type in the Harness session record. */
export const CLAUDE_SESSION_STREAM_CURSOR_ENTRY_TYPE = "claude-session-stream-cursor";

/**
 * One dispatch follow's resume cursor: how far the consumer has seen of
 * the dispatch's persisted event stream. `afterSeq` is the watermark —
 * every event with `seq <= afterSeq` has been consumed (and is deduped
 * away if the bridge serves it again). `sealed` is set once the dispatch
 * reaches a terminal state; a sealed cursor is retained indefinitely as
 * the follow's record, while an unsealed cursor is an open invitation to
 * resume the follow from `afterSeq`.
 */
export interface ClaudeSessionStreamCursor {
	taskId: string;
	dispatchId: string;
	correlationId: string;
	afterSeq: number;
	eventsSeen: number;
	outputChars: number;
	sealed: boolean;
	terminalStatus?: string;
	/** The completed summary contradicted the streamed partials and superseded them. */
	supersededPartials?: boolean;
	updatedAt: string;
	entryId?: string;
}

const DEFAULT_BRIDGE_URL = "http://127.0.0.1:18743";
const DEFAULT_TIER = "ember";
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const DEFAULT_SPACE_TASK_TIMEOUT_MS = 15 * 60_000;
const DEFAULT_COMPLETION_TIMEOUT_MS = 60 * 60_000;
/**
 * Per-request bridge timeout (bridge proof battery Finding 2: a stalled
 * bridge response once hung a turn past every stage deadline, because the
 * deadlines only start once PROVISION returns). 30 s sits just above the
 * bridge's own ~25 s internal timeout, so a genuinely wedged request
 * fails named while a slow-but-alive bridge still answers.
 */
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
/** Consecutive bridge read failures tolerated while polling before the stage fails. */
const MAX_CONSECUTIVE_READ_FAILURES = 5;

export interface ClaudeSessionOptions extends StreamOptions {
	/**
	 * Harness task identity (contract §8a): the binding key. One Space Task is
	 * created per identity. Falls back to `sessionId`; with neither, each
	 * stream is its own task.
	 */
	taskId?: string;
	/** Bridge base URL. Defaults to an http(s) model baseUrl, then the loopback default. */
	bridgeUrl?: string;
	/**
	 * Bearer token for the bridge's host face. Resolution order:
	 * this option, then `bridgeTokenFile`, then the
	 * `CLAUDE_SESSION_BRIDGE_TOKEN` environment variable. The value is an
	 * operator secret: it is never logged or recorded.
	 */
	bridgeToken?: string;
	/**
	 * Path to a file whose trimmed contents are the bridge bearer (the
	 * continuum host face's token file). The path is configuration; the
	 * value stays in the file: it is read at runtime on the Harness host
	 * and never logged or recorded. Falls back to the
	 * `CLAUDE_SESSION_BRIDGE_TOKEN_FILE` environment variable.
	 */
	bridgeTokenFile?: string;
	/** Dispatch tier on the bridge roster (default `ember`; `wonder` needs `tierReason`). */
	tier?: string;
	/** Escalation reason, required by the bridge when `tier` is `wonder`. */
	tierReason?: string;
	/** Dispatch title; defaults to the task identity. */
	title?: string;
	/**
	 * Host sink for the BIND stage: persists the binding into the Harness
	 * session record and resolves with the record entry's id (the host wires
	 * this to `SessionManager.appendCustomEntry`). Absent sink = the BIND
	 * stage fails named (`binding_sink_missing`): this provider never runs a
	 * task it cannot bind.
	 */
	recordBinding?: (binding: ClaudeSessionBinding) => string | Promise<string>;
	/**
	 * Host sink for stream-cursor checkpoints: persists the follow's
	 * resume cursor into the Harness session record (custom-entry type
	 * `claude-session-stream-cursor`) and resolves with the record entry's
	 * id. Called at follow start, on interruption, and when the dispatch
	 * seals at a terminal state. Absent sink = cursors live only in the
	 * provider session state: resumable within the host process, not
	 * across a host restart. A sink failure fails the follow named
	 * (`stream_cursor_failed`) — resume state is never silently lost.
	 */
	recordStreamCursor?: (cursor: ClaudeSessionStreamCursor) => string | Promise<string>;
	/**
	 * Resume seed for a follow whose cursor the host persisted through
	 * `recordStreamCursor` in an earlier host lifetime: when the turn's
	 * (idempotency-deduped) dispatch id matches, consumption resumes at
	 * `afterSeq` instead of replaying from seq 0. A non-matching dispatch
	 * id is ignored — the seed belongs to a different dispatch.
	 */
	resumeStreamCursor?: { dispatchId: string; afterSeq: number };
	/** Per-request bridge timeout (Finding 2). Defaults to 30 s. */
	requestTimeoutMs?: number;
	/** Poll cadence for bridge reads (tests and the proof harness shrink this). */
	pollIntervalMs?: number;
	/** CREATE_SPACE_TASK stage deadline. */
	spaceTaskTimeoutMs?: number;
	/** Per-turn completion deadline. */
	completionTimeoutMs?: number;
}

/** A stage of the start transaction (or the completion wait) failed, named. */
export class ClaudeSessionStageError extends Error {
	readonly stage: string;
	readonly outcome: string;
	/** HTTP status of the bridge response, when the failure came from one. */
	readonly httpStatus?: number;
	constructor(stage: string, outcome: string, detail: string, httpStatus?: number) {
		super(`claude-session ${stage} failed (${outcome}): ${detail}`);
		this.name = "ClaudeSessionStageError";
		this.stage = stage;
		this.outcome = outcome;
		this.httpStatus = httpStatus;
	}
}

interface ClaudeSessionProviderSessionState extends ProviderSessionState {
	binding?: ClaudeSessionBinding;
	turnCount: number;
	/** Per-dispatch follow cursors, keyed by dispatch id. Sealed cursors are retained. */
	streamCursors: Map<string, ClaudeSessionStreamCursor>;
}

function createClaudeSessionProviderSessionState(): ClaudeSessionProviderSessionState {
	return {
		turnCount: 0,
		streamCursors: new Map(),
		close(): void {
			// Nothing held open: bridge calls are per-request HTTP.
		},
	};
}

function getClaudeSessionProviderSessionState(
	providerSessionState: Map<string, ProviderSessionState> | undefined,
	taskId: string,
): ClaudeSessionProviderSessionState {
	if (!providerSessionState) return createClaudeSessionProviderSessionState();
	const key = `claude-session:${taskId}`;
	const existing = providerSessionState.get(key) as ClaudeSessionProviderSessionState | undefined;
	if (existing) return existing;
	const created = createClaudeSessionProviderSessionState();
	providerSessionState.set(key, created);
	return created;
}

interface BridgeDispatch {
	dispatch_id: string;
	status: string;
	correlation_id?: string;
	summary?: string;
	claimed_by?: string;
}

interface BridgeEvent {
	seq: number;
	class: string;
	author: string;
	payload: Record<string, unknown>;
	ts: string;
}

class BridgeClient {
	readonly #baseUrl: string;
	readonly #token: string;
	readonly #fetch: FetchImpl;
	readonly #signal: AbortSignal | undefined;
	readonly #requestTimeoutMs: number;

	constructor(
		baseUrl: string,
		token: string,
		fetchImpl: FetchImpl | undefined,
		signal?: AbortSignal,
		requestTimeoutMs?: number,
	) {
		this.#baseUrl = baseUrl.replace(/\/+$/, "");
		this.#token = token;
		this.#fetch = fetchImpl ?? fetch;
		this.#signal = signal;
		this.#requestTimeoutMs = requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
	}

	async #call<T>(method: string, path: string, stage: string, body?: unknown): Promise<T> {
		// Every request is bounded (Finding 2): an internal controller
		// carries both the caller's abort and the per-request timeout, so
		// a stalled bridge response fails named instead of hanging the
		// turn past its stage deadlines. The bound covers the body read.
		const controller = new AbortController();
		const onCallerAbort = () => controller.abort(this.#signal?.reason);
		if (this.#signal?.aborted) controller.abort(this.#signal.reason);
		else this.#signal?.addEventListener("abort", onCallerAbort, { once: true });
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			controller.abort(new Error(`bridge request timed out after ${this.#requestTimeoutMs} ms`));
		}, this.#requestTimeoutMs);
		let response: Response;
		let text: string;
		try {
			response = await this.#fetch(`${this.#baseUrl}${path}`, {
				method,
				headers: {
					Authorization: `Bearer ${this.#token}`,
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				},
				...(body !== undefined ? { body: JSON.stringify(body) } : {}),
				signal: controller.signal,
			});
			text = await response.text();
		} catch (error) {
			if (timedOut) {
				throw new ClaudeSessionStageError(
					stage,
					"bridge_request_timeout",
					`${method} ${path}: no response within ${this.#requestTimeoutMs} ms`,
				);
			}
			if (this.#signal?.aborted) throw abortError(this.#signal);
			throw new ClaudeSessionStageError(
				stage,
				"bridge_unreachable",
				`${method} ${path}: ${error instanceof Error ? error.message : String(error)}`,
			);
		} finally {
			clearTimeout(timer);
			this.#signal?.removeEventListener("abort", onCallerAbort);
		}
		let parsed: Record<string, unknown> = {};
		try {
			parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
		} catch {
			parsed = { raw: text };
		}
		if (!response.ok) {
			const code = typeof parsed.error_code === "string" ? parsed.error_code : `http_${response.status}`;
			const detail =
				typeof parsed.detail === "string"
					? parsed.detail
					: typeof parsed.message === "string"
						? parsed.message
						: text.slice(0, 300);
			throw new ClaudeSessionStageError(stage, "bridge_refused", `${code}: ${detail}`, response.status);
		}
		return parsed as T;
	}

	createDispatch(body: Record<string, unknown>): Promise<BridgeDispatch> {
		return this.#call<BridgeDispatch>("POST", "/dispatch", "provision", body);
	}

	getDispatch(dispatchId: string): Promise<BridgeDispatch> {
		return this.#call<BridgeDispatch>("GET", `/dispatch/${encodeURIComponent(dispatchId)}`, "poll");
	}

	async listEvents(dispatchId: string, after: number): Promise<BridgeEvent[]> {
		const page = await this.#call<{ events: BridgeEvent[] }>(
			"GET",
			`/dispatch/${encodeURIComponent(dispatchId)}/events?after=${after}&limit=500`,
			"poll",
		);
		return page.events ?? [];
	}

	async cancelDispatch(dispatchId: string, reason: string): Promise<void> {
		await this.#call("POST", `/dispatch/${encodeURIComponent(dispatchId)}/cancel`, "cancel", { reason });
	}
}

const TERMINAL_DISPATCH_STATUSES = new Set(["COMPLETED", "FAILED", "CANCELLED"]);

function abortError(signal: AbortSignal | undefined): Error {
	return signal?.reason instanceof Error ? signal.reason : new Error("claude-session stream aborted by caller");
}

async function sleepUnlessAborted(ms: number, signal: AbortSignal | undefined): Promise<void> {
	if (signal?.aborted) throw abortError(signal);
	if (ms <= 0) return;
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			reject(abortError(signal));
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

/** The turn's prompt: the last user message's text (string or text blocks). */
function lastUserText(context: Context): string {
	const found = first([...context.messages].reverse(), message => {
		if (message.role !== "user") return undefined;
		if (typeof message.content === "string") return message.content;
		return message.content
			.filter(block => block.type === "text")
			.map(block => (block.type === "text" ? block.text : ""))
			.join("\n");
	});
	return found ?? "";
}

function correlationIdFor(taskId: string): string {
	return `corr-cs-${createHash("sha256").update(taskId).digest("hex").slice(0, 16)}`;
}

interface PollTolerances {
	failures: number;
}

/** Poll-tolerant bridge read: brief bridge unavailability is not a stage failure. */
async function readWithTolerance<T>(read: () => Promise<T>, tolerances: PollTolerances): Promise<T | undefined> {
	try {
		const value = await read();
		tolerances.failures = 0;
		return value;
	} catch (error) {
		// Transient bridge faults — unreachable, or a 5xx refusal (the bridge
		// answers UPSTREAM_ERROR "timed out" under load) — are tolerated within
		// the consecutive-failure budget; a 4xx refusal is a real answer.
		const transient =
			error instanceof ClaudeSessionStageError &&
			(error.outcome === "bridge_unreachable" ||
				error.outcome === "bridge_request_timeout" ||
				(error.httpStatus !== undefined && error.httpStatus >= 500));
		if (transient) {
			tolerances.failures++;
			if (tolerances.failures <= MAX_CONSECUTIVE_READ_FAILURES) return undefined;
		}
		throw error;
	}
}

/**
 * CREATE_SPACE_TASK stage: wait for the claiming seat's seat-side creation
 * report (a `session.event` with payload kind `space.task`) on the task's
 * first dispatch.
 */
async function awaitSpaceTask(
	bridge: BridgeClient,
	dispatchId: string,
	options: ClaudeSessionOptions,
): Promise<{ spaceTaskId: string; followId?: string }> {
	const deadline = Date.now() + (options.spaceTaskTimeoutMs ?? DEFAULT_SPACE_TASK_TIMEOUT_MS);
	const pollMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
	const tolerances: PollTolerances = { failures: 0 };
	let after = 0;
	const scanEvents = async (): Promise<{ spaceTaskId: string; followId?: string } | undefined> => {
		const events = await readWithTolerance(() => bridge.listEvents(dispatchId, after), tolerances);
		if (!events) return undefined;
		return first(events, event => {
			after = Math.max(after, event.seq);
			const isReport =
				event.class === CLAUDE_SESSION_SPACE_TASK_KIND ||
				(event.class === "session.event" && event.payload.kind === CLAUDE_SESSION_SPACE_TASK_KIND);
			if (!isReport) return undefined;
			// Finding 3: a seat that reports its Space Task id as a JSON
			// number did the work — the id is an identifier, so a safe
			// integer coerces losslessly to its string form instead of
			// failing the turn after the fact.
			const rawSpaceTaskId = event.payload.space_task_id;
			const spaceTaskId =
				typeof rawSpaceTaskId === "string"
					? rawSpaceTaskId
					: typeof rawSpaceTaskId === "number" && Number.isSafeInteger(rawSpaceTaskId)
						? String(rawSpaceTaskId)
						: "";
			if (spaceTaskId.length === 0) return undefined;
			const followId = event.payload.follow_id;
			return {
				spaceTaskId,
				...(typeof followId === "string" && followId.length > 0 ? { followId } : {}),
			};
		});
	};
	return unfoldAsync(async () => {
		if (options.signal?.aborted) {
			await bridge.cancelDispatch(dispatchId, "caller aborted").catch(() => undefined);
			throw abortError(options.signal);
		}
		const reported = await scanEvents();
		if (reported) return reported;
		const dispatch = await readWithTolerance(() => bridge.getDispatch(dispatchId), tolerances);
		if (dispatch && TERMINAL_DISPATCH_STATUSES.has(dispatch.status)) {
			if (dispatch.status === "FAILED") {
				throw new ClaudeSessionStageError(
					"create_space_task",
					"dispatch_failed",
					dispatch.summary || "the dispatch failed before its seat created the Space Task",
				);
			}
			if (dispatch.status === "CANCELLED") {
				throw new ClaudeSessionStageError(
					"create_space_task",
					"dispatch_cancelled",
					dispatch.summary || "the dispatch was cancelled before its seat created the Space Task",
				);
			}
			// A fast seat can post its creation report and complete the dispatch
			// between this stage's two reads; scan the event list once more before
			// declaring the report missing.
			const lateReport = await scanEvents();
			if (lateReport) return lateReport;
			throw new ClaudeSessionStageError(
				"create_space_task",
				"space_task_missing",
				"the dispatch completed without a seat-side Space Task creation report",
			);
		}
		if (Date.now() >= deadline) {
			await bridge.cancelDispatch(dispatchId, "space task creation timed out").catch(() => undefined);
			throw new ClaudeSessionStageError(
				"create_space_task",
				"space_task_timeout",
				`no seat reported a Space Task for dispatch ${dispatchId} within the stage deadline`,
			);
		}
		await sleepUnlessAborted(pollMs, options.signal);
		return undefined;
	});
}

/** A partial-output event: a `session.event` carrying an `output` chunk. */
function outputTextOf(event: BridgeEvent): string | undefined {
	if (event.class !== "session.event" || event.payload.kind !== CLAUDE_SESSION_OUTPUT_KIND) return undefined;
	const text = event.payload.text;
	return typeof text === "string" && text.length > 0 ? text : undefined;
}

interface DispatchStreamHooks {
	/** A partial-output chunk arrived; `accumulated` is the partial text so far. */
	onOutputDelta(delta: string, accumulated: string): void;
}

/**
 * Completion wait as a stream follow: poll the dispatch's persisted event
 * stream (watermark discipline — dedupe at or below the cursor, advance
 * only forward) alongside its status, forwarding partial-output chunks to
 * the consumer as they arrive, until the dispatch reaches a terminal
 * state and its event tail is drained. The cursor is checkpointed at
 * follow start, on interruption (deadline), and sealed at the terminal
 * state, so an interrupted follow resumes where it stopped — in this
 * host from the session state, across a host restart from the host's
 * persisted cursor via `resumeStreamCursor`. Returns the completed
 * summary: the record of truth, superseding any partials it contradicts.
 */
async function followDispatchStream(
	bridge: BridgeClient,
	dispatchId: string,
	args: {
		taskId: string;
		correlationId: string;
		options: ClaudeSessionOptions;
		state: ClaudeSessionProviderSessionState;
		hooks: DispatchStreamHooks;
	},
): Promise<{ summary: string; cursor: ClaudeSessionStreamCursor }> {
	const { taskId, correlationId, options, state, hooks } = args;
	const deadline = Date.now() + (options.completionTimeoutMs ?? DEFAULT_COMPLETION_TIMEOUT_MS);
	const pollMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
	const tolerances: PollTolerances = { failures: 0 };

	// Resume position: this host's own cursor for the dispatch wins, then
	// the host's persisted seed (applied only to its own dispatch), then 0.
	const prior = state.streamCursors.get(dispatchId);
	const seed =
		!prior && options.resumeStreamCursor?.dispatchId === dispatchId ? options.resumeStreamCursor.afterSeq : 0;
	const cursor: ClaudeSessionStreamCursor = prior
		? { ...prior }
		: {
				taskId,
				dispatchId,
				correlationId,
				afterSeq: Math.max(0, seed),
				eventsSeen: 0,
				outputChars: 0,
				sealed: false,
				updatedAt: new Date().toISOString(),
			};
	let partialText = "";
	const checkpoint = async (): Promise<void> => {
		cursor.updatedAt = new Date().toISOString();
		state.streamCursors.set(dispatchId, { ...cursor });
		if (!options.recordStreamCursor) return;
		let entryId: string;
		try {
			entryId = await options.recordStreamCursor({ ...cursor });
		} catch (error) {
			throw new ClaudeSessionStageError(
				"stream",
				"stream_cursor_failed",
				error instanceof Error ? error.message : String(error),
			);
		}
		if (!entryId) {
			throw new ClaudeSessionStageError(
				"stream",
				"stream_cursor_failed",
				"the stream-cursor sink resolved without a session-record entry id",
			);
		}
		cursor.entryId = entryId;
		state.streamCursors.set(dispatchId, { ...cursor });
	};
	/** Consume one event page under the watermark: dedupe, advance, forward output. */
	const consumePage = (page: BridgeEvent[]): void => {
		page.forEach(event => {
			// Dedupe: anything at or below the watermark was already
			// consumed — by an earlier page, an overlapping replay, or a
			// previous follow of this dispatch.
			if (event.seq <= cursor.afterSeq) return;
			cursor.afterSeq = event.seq;
			cursor.eventsSeen++;
			const text = outputTextOf(event);
			if (text) {
				partialText += text;
				cursor.outputChars += text.length;
				hooks.onOutputDelta(text, partialText);
			}
		});
	};
	const drainEvents = async (): Promise<void> => {
		const page = await readWithTolerance(() => bridge.listEvents(dispatchId, cursor.afterSeq), tolerances);
		if (page) consumePage(page);
	};

	await checkpoint();
	const summary = await unfoldAsync(async () => {
		if (options.signal?.aborted) {
			await bridge.cancelDispatch(dispatchId, "caller aborted").catch(() => undefined);
			cursor.sealed = true;
			cursor.terminalStatus = "CANCELLED";
			await checkpoint().catch(() => undefined);
			throw abortError(options.signal);
		}
		await drainEvents();
		const dispatch = await readWithTolerance(() => bridge.getDispatch(dispatchId), tolerances);
		if (dispatch && TERMINAL_DISPATCH_STATUSES.has(dispatch.status)) {
			// Drain the tail once more: events the seat posted alongside
			// its terminal transition belong to this follow.
			await drainEvents();
			cursor.sealed = true;
			cursor.terminalStatus = dispatch.status;
			if (dispatch.status === "COMPLETED") {
				const text =
					dispatch.summary && dispatch.summary.length > 0
						? dispatch.summary
						: "(the Muse session completed without a summary)";
				if (partialText.length > 0 && partialText !== text) cursor.supersededPartials = true;
				await checkpoint();
				return text;
			}
			await checkpoint();
			if (dispatch.status === "FAILED") {
				throw new ClaudeSessionStageError(
					"completion",
					"dispatch_failed",
					dispatch.summary || "the Muse session reported failure",
				);
			}
			throw new ClaudeSessionStageError(
				"completion",
				"dispatch_cancelled",
				dispatch.summary || "the dispatch was cancelled",
			);
		}
		if (Date.now() >= deadline) {
			// Interruption: the unsealed cursor is the resume record.
			await checkpoint();
			throw new ClaudeSessionStageError(
				"completion",
				"dispatch_timeout",
				`dispatch ${dispatchId} did not reach a terminal state within the completion deadline`,
			);
		}
		await sleepUnlessAborted(pollMs, options.signal);
		return undefined;
	});
	return { summary, cursor };
}

/**
 * Resolve the bridge bearer: an explicit token wins, then a token file
 * (the `bridgeTokenFile` option or `CLAUDE_SESSION_BRIDGE_TOKEN_FILE`)
 * read at runtime — the file's path is configuration, its value an
 * operator secret that is never logged or recorded — then the
 * `CLAUDE_SESSION_BRIDGE_TOKEN` environment variable. A named but
 * unreadable or empty file fails PROVISION named
 * (`bridge_token_file_unreadable`) instead of falling through to a
 * different credential.
 */
function resolveBridgeToken(opts: ClaudeSessionOptions): string {
	if (opts.bridgeToken) return opts.bridgeToken;
	const tokenFile = opts.bridgeTokenFile ?? process.env.CLAUDE_SESSION_BRIDGE_TOKEN_FILE;
	if (tokenFile) {
		let raw: string;
		try {
			raw = readFileSync(tokenFile, "utf8");
		} catch (error) {
			throw new ClaudeSessionStageError(
				"provision",
				"bridge_token_file_unreadable",
				`cannot read bridge token file ${tokenFile}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		const token = raw.trim();
		if (!token) {
			throw new ClaudeSessionStageError(
				"provision",
				"bridge_token_file_unreadable",
				`bridge token file ${tokenFile} is empty`,
			);
		}
		return token;
	}
	const envToken = process.env.CLAUDE_SESSION_BRIDGE_TOKEN;
	if (envToken) return envToken;
	throw new ClaudeSessionStageError(
		"provision",
		"bridge_token_missing",
		"no bridge token: pass bridgeToken or bridgeTokenFile, or set CLAUDE_SESSION_BRIDGE_TOKEN_FILE / CLAUDE_SESSION_BRIDGE_TOKEN on the Harness host",
	);
}

/**
 * The bridge token is a host credential: it is only ever sent to a loopback
 * bridge or over https (review F-6). Anything else is refused before any
 * request is made.
 */
function assertBridgeUrlAllowed(bridgeUrl: string): void {
	let parsed: URL;
	try {
		parsed = new URL(bridgeUrl);
	} catch {
		throw new ClaudeSessionStageError("provision", "bridge_url_refused", `unparseable bridge URL: ${bridgeUrl}`);
	}
	const loopback = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]";
	if (parsed.protocol === "https:" || (parsed.protocol === "http:" && loopback)) return;
	throw new ClaudeSessionStageError(
		"provision",
		"bridge_url_refused",
		`bridge URL must be loopback http or https, got ${parsed.protocol}//${parsed.host}`,
	);
}

/**
 * CREATE_SPACE_TASK → BIND → CONFIRM for a task's first dispatch: wait for
 * the seat's seat-side creation report, then persist the binding through the
 * host sink and keep it in the provider session state.
 */
async function runStartTransaction(
	bridge: BridgeClient,
	dispatchId: string,
	args: {
		taskId: string;
		correlationId: string;
		provider: string;
		api: string;
		options: ClaudeSessionOptions;
		state: ClaudeSessionProviderSessionState;
	},
): Promise<void> {
	const { taskId, correlationId, provider, api, options, state } = args;
	// CREATE_SPACE_TASK — seat-side, reported back as a dispatch event.
	const spaceTask = await awaitSpaceTask(bridge, dispatchId, options);
	// BIND + CONFIRM — the host sink persists the binding into the
	// Harness session record and resolves with the entry's id.
	if (!options.recordBinding) {
		throw new ClaudeSessionStageError(
			"bind",
			"binding_sink_missing",
			"no recordBinding sink: the host must wire the binding to the Harness session record",
		);
	}
	const binding: ClaudeSessionBinding = {
		taskId,
		spaceTaskId: spaceTask.spaceTaskId,
		...(spaceTask.followId ? { followId: spaceTask.followId } : {}),
		dispatchId,
		correlationId,
		provider,
		api,
		boundAt: new Date().toISOString(),
	};
	let entryId: string;
	try {
		entryId = await options.recordBinding(binding);
	} catch (error) {
		throw new ClaudeSessionStageError(
			"bind",
			"binding_failed",
			error instanceof Error ? error.message : String(error),
		);
	}
	if (!entryId) {
		throw new ClaudeSessionStageError(
			"bind",
			"binding_failed",
			"the binding sink resolved without a session-record entry id",
		);
	}
	state.binding = { ...binding, entryId };
}

export const streamClaudeSession = (
	model: Model<"claude-session-agent">,
	context: Context,
	options?: ClaudeSessionOptions,
): AssistantMessageEventStream => {
	const stream = new AssistantMessageEventStream();
	const startTime = performance.now();
	const output: AssistantMessage = createInitialAssistantMessage(model.api, model.provider, model.id);
	void (async () => {
		try {
			stream.push({ type: "start", partial: output });
			const opts: ClaudeSessionOptions = options ?? {};
			const taskId = opts.taskId ?? opts.sessionId ?? `cst-${randomUUID()}`;
			const state = getClaudeSessionProviderSessionState(opts.providerSessionState, taskId);
			// The turn number (and with it the idempotency key) is committed only
			// once PROVISION succeeds: a failed attempt is retried under the same
			// key, so the bridge suppresses a duplicate instead of double-starting
			// the turn (review F-1).
			const turnNumber = state.turnCount + 1;

			const token = resolveBridgeToken(opts);
			const bridgeUrl =
				opts.bridgeUrl ?? (model.baseUrl?.startsWith("http") ? model.baseUrl : undefined) ?? DEFAULT_BRIDGE_URL;
			assertBridgeUrlAllowed(bridgeUrl);
			const bridge = new BridgeClient(bridgeUrl, token, opts.fetch, opts.signal, opts.requestTimeoutMs);

			const prompt = lastUserText(context);
			if (!prompt.trim()) {
				throw new ClaudeSessionStageError("provision", "empty_prompt", "the turn carries no user text to dispatch");
			}
			const correlationId = correlationIdFor(taskId);

			// PROVISION — one dispatch per turn; the idempotency key makes a
			// retried turn return its original dispatch instead of duplicating it.
			const dispatch = await bridge.createDispatch({
				contract_version: "1.0.0",
				plugin_id: "muse-session-provider",
				correlation_id: correlationId,
				idempotency_key: `claude-session:${taskId}:turn-${turnNumber}`,
				caller: { harness: "continuum" },
				tool: "session.dispatch",
				arguments: {
					prompt,
					tier: opts.tier ?? DEFAULT_TIER,
					...(opts.tierReason ? { reason: opts.tierReason } : {}),
					title: opts.title ?? `Continuum task ${taskId}`,
					board_ref: `continuum:${taskId}`,
				},
			});
			state.turnCount = turnNumber;
			const dispatchId = dispatch.dispatch_id;

			if (!state.binding) {
				try {
					await runStartTransaction(bridge, dispatchId, {
						taskId,
						correlationId,
						provider: model.provider,
						api: model.api,
						options: opts,
						state,
					});
				} catch (error) {
					// A task that cannot bind must not be worked: cancel the dispatch
					// so its seat stands down (review F-4). Best-effort — a dispatch
					// that already reached a terminal state refuses the cancel.
					await bridge.cancelDispatch(dispatchId, "start transaction failed").catch(() => undefined);
					throw error;
				}
			}

			// Follow the dispatch's stream: partial output reaches the
			// consumer as the seat emits it; the completed summary closes
			// the message as the record of truth.
			let textStarted = false;
			const { summary } = await followDispatchStream(bridge, dispatchId, {
				taskId,
				correlationId,
				options: opts,
				state,
				hooks: {
					onOutputDelta: (delta, accumulated) => {
						output.content = [{ type: "text", text: accumulated }];
						if (!textStarted) {
							stream.push({ type: "text_start", contentIndex: 0, partial: output });
							textStarted = true;
						}
						stream.push({ type: "text_delta", contentIndex: 0, delta, partial: output });
					},
				},
			});
			output.content = [{ type: "text", text: summary }];
			if (!textStarted) {
				stream.push({ type: "text_start", contentIndex: 0, partial: output });
				stream.push({ type: "text_delta", contentIndex: 0, delta: summary, partial: output });
			}
			stream.push({ type: "text_end", contentIndex: 0, content: summary, partial: output });
			finishStream(stream, output, "stop", startTime, undefined);
		} catch (error) {
			const result = await AIError.finalize(error, { api: model.api, signal: options?.signal });
			failStream(stream, output, result, startTime, undefined);
		}
	})();
	return stream;
};
