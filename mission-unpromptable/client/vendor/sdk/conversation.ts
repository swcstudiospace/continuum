// Origin: flue:packages/sdk/src/conversation.ts
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
	ConversationTranscript,
	type ConversationView,
	type EntryRecord,
	type InboxState,
	type LiveState,
	type SubmissionId,
	type TranscriptItem,
	type TranscriptView,
} from '@earendil-works/pi-durable';
import { SiApiError, type SiClient } from './client.ts';
import { AGAIN, until } from './iterate.ts';
import { type ConversationMessage, conversationMessages } from './messages.ts';
import type {
	DeliveredMessage,
	DeliveredMessageInput,
	DispatchReceipt,
	DispatchRequest,
	PendingCall,
} from './types.ts';

export type ConversationStatus = 'connecting' | 'idle' | 'sending' | 'running' | 'error';

/**
 * A message sent from this client that the transcript does not hold yet:
 * its request is in flight (`sending`), the instance admitted it but has
 * not placed it (`queued`), or the request was rejected (`failed`).
 */
export interface LocalUserMessage {
	type: 'local';
	id: string;
	message: DeliveredMessage;
	status: 'sending' | 'queued' | 'failed';
	submissionId?: SubmissionId;
	error?: Error;
}

/** A transcript message, or one of this client's sends the transcript does not hold yet. */
export type ConversationSnapshotMessage = ConversationMessage | LocalUserMessage;

export interface ConversationSnapshot {
	/**
	 * Pi's view of the conversation: a window over its newest entries and its `pi.live`,
	 * `pi.inbox`, `pi.agent`, and `pi.usage` documents. Absent while
	 * connecting, and while the instance does not exist yet.
	 */
	view: ConversationView | undefined;
	/**
	 * The display messages ({@link conversationMessages}) of every entry this
	 * store holds: the view's window, and the entries before it that it kept
	 * as the window moved or loaded with `loadEarlier()`. This client's sends
	 * the transcript does not hold yet follow them; a rejected send stays
	 * here with status `failed`.
	 */
	messages: ConversationSnapshotMessage[];
	/** The tool calls held until `answer()`: the view's `pi.live` `pending`. */
	pending: PendingCall[];
	/** Whether the conversation has entries before the oldest one held, which `loadEarlier()` loads. */
	hasEarlier: boolean;
	status: ConversationStatus;
	/** Why the view stream ended; cleared by the next send that reconnects. */
	error: Error | undefined;
}

/**
 * A live view of one agent instance's conversation: Pi's conversation view
 * as it changes, plus this client's own sends. It follows the view stream
 * while it has at least one subscriber. Methods are bound, so they can be
 * passed around on their own.
 */
export interface ConversationStore {
	/** Call `listener` after every change; returns the unsubscribe function. */
	subscribe(listener: () => void): () => void;
	/** The current state; the same object until the next change. */
	getSnapshot(): ConversationSnapshot;
	/** {@link SiClient.dispatch}, shown in `messages` at once as a local message. */
	send(request: DeliveredMessageInput | DispatchRequest): Promise<DispatchReceipt>;
	/** {@link SiClient.abort}. */
	abort(): Promise<{ aborted: boolean }>;
	/** {@link SiClient.answer}: the call leaves `pending` when the view shows it moved on. */
	answer: SiClient['answer'];
	/**
	 * Load the page of entries before the oldest one held, through
	 * {@link SiClient.entries}, and put its messages before the others.
	 * Concurrent calls share one load. Resolves at once when there is
	 * nothing earlier or no view yet.
	 */
	loadEarlier(): Promise<void>;
	/** Stop following the view stream and drop every listener. */
	dispose(): void;
}

interface LocalSend extends LocalUserMessage {
	/** The send's request id: the deduplication key its `si.message` entry carries. */
	requestId: string;
	/** Whether a view showed the send waiting in the inbox. */
	seen?: boolean;
}

const nothingPending: PendingCall[] = [];

/** Follow one agent instance's conversation and send messages into it. */
export function createConversation(client: SiClient): ConversationStore {
	return new Store(client);
}

class Store implements ConversationStore {
	readonly #client: SiClient;
	#view: ConversationView | undefined;
	/** Pi's client transcript: the window's entries, and those before it the store kept or loaded. */
	#transcript: ConversationTranscript;
	/** The transcript's items the store projected last, and the entries among them. */
	#items: readonly TranscriptItem[] = [];
	#entries: EntryRecord[] = [];
	#messages: ConversationMessage[] = [];
	/** Whether the instance answered the view stream: with a view, or as not existing yet. */
	#connected = false;
	#local: LocalSend[] = [];
	#error: Error | undefined;
	#attached: AbortController | undefined;
	#disposed = false;
	#nextLocalId = 0;
	#snapshot: ConversationSnapshot | undefined;
	readonly #listeners = new Set<() => void>();

	constructor(client: SiClient) {
		this.#client = client;
		this.#transcript = this.#createTranscript();
	}

	// The stream follows the subscriber count, so a subscribe, unsubscribe,
	// subscribe cycle (React StrictMode) leaves exactly one stream attached.
	subscribe = (listener: () => void): (() => void) => {
		if (this.#disposed) return () => {};
		this.#listeners.add(listener);
		this.#attach();
		return () => {
			this.#listeners.delete(listener);
			if (this.#listeners.size === 0) this.#detach();
		};
	};

	getSnapshot = (): ConversationSnapshot => {
		this.#snapshot ??= this.#compute();
		return this.#snapshot;
	};

	dispose = (): void => {
		this.#disposed = true;
		this.#listeners.clear();
		this.#detach();
	};

	send = async (input: DeliveredMessageInput | DispatchRequest): Promise<DispatchReceipt> => {
		const id = `local:${this.#nextLocalId++}`;
		const request: DispatchRequest =
			typeof input === 'object' && 'message' in input ? input : { message: input };
		const delivered: DeliveredMessage =
			typeof request.message === 'string'
				? { kind: 'user', body: request.message }
				: request.message;
		// Keyed, so the view names the send before its receipt arrives.
		const requestId = request.requestId ?? randomKey();
		this.#local = [
			...this.#local,
			{ type: 'local', id, message: delivered, status: 'sending', requestId },
		];
		this.#changed();
		try {
			const receipt = await this.#client.dispatch({
				...request,
				message: delivered,
				requestId,
			});
			this.#updateLocal(id, { status: 'queued', submissionId: receipt.submissionId });
			// The send created the instance, or recovers a failed stream.
			this.#error = undefined;
			this.#attach();
			this.#reconcile();
			return receipt;
		} catch (error) {
			this.#updateLocal(id, {
				status: 'failed',
				error: error instanceof Error ? error : new Error(String(error)),
			});
			throw error;
		}
	};

	abort = (): Promise<{ aborted: boolean }> => this.#client.abort();

	answer: SiClient['answer'] = (nodeId, response, options) =>
		this.#client.answer(nodeId, response, options);

	loadEarlier = async (): Promise<void> => {
		const transcript = this.#transcript;
		if (this.#view === undefined || this.#disposed) return;
		const loaded = await transcript.loadEarlier(BACKGROUND_CONTEXT);
		// A reconnect or a missing instance replaced the transcript while the page loaded.
		if (transcript !== this.#transcript || this.#disposed) return;
		this.#project(loaded);
		this.#changed();
	};

	#createTranscript(): ConversationTranscript {
		return new ConversationTranscript((query, limit, context) =>
			this.#client.entries({ ...query, limit }, { signal: context.abortSignal }),
		);
	}

	/**
	 * Take one value of the view stream into the transcript. A window that
	 * does not continue the entries held (a reconnect after more entries were
	 * committed than it holds) starts the transcript over from it, so the
	 * messages never skip entries; `loadEarlier()` reaches the rest.
	 */
	#merge(view: ConversationView): void {
		let merged = this.#transcript.merge(view);
		if (merged.items !== this.#items && merged.items.some((item) => item.kind === 'gap')) {
			this.#transcript = this.#createTranscript();
			merged = this.#transcript.merge(view);
		}
		this.#view = view;
		this.#project(merged);
	}

	#project(transcript: TranscriptView): void {
		const view = this.#view;
		if (view === undefined) return;
		if (transcript.items !== this.#items) {
			this.#items = transcript.items;
			this.#entries = transcript.items.flatMap((item) =>
				item.kind === 'entry' ? [item.entry] : [],
			);
		}
		this.#messages = conversationMessages({
			conversation: view.conversation,
			docs: view.docs,
			entries: this.#entries,
		});
	}

	#attach(): void {
		if (this.#attached || this.#disposed || this.#listeners.size === 0) return;
		const controller = new AbortController();
		this.#attached = controller;
		void this.#follow(controller);
	}

	#detach(): void {
		this.#attached?.abort();
		this.#attached = undefined;
	}

	async #follow(controller: AbortController): Promise<void> {
		try {
			const views = this.#client.watch({ signal: controller.signal })[Symbol.asyncIterator]();
			await until<void>(async () => {
				const { value: view, done } = await views.next();
				if (done) return;
				if (controller.signal.aborted) {
					await views.return?.();
					return;
				}
				try {
					this.#merge(view);
					this.#connected = true;
					this.#reconcile();
				} catch (error) {
					await views.return?.().catch(() => undefined);
					throw error;
				}
				return AGAIN;
			});
		} catch (error) {
			if (controller.signal.aborted) return;
			if (error instanceof SiApiError && error.status === 404) {
				// No instance yet: an empty, idle conversation until a send creates it.
				this.#view = undefined;
				this.#transcript = this.#createTranscript();
				this.#items = [];
				this.#entries = [];
				this.#messages = [];
				this.#connected = true;
			} else {
				this.#error = error instanceof Error ? error : new Error(String(error));
			}
			this.#changed();
		} finally {
			if (this.#attached === controller) this.#attached = undefined;
		}
	}

	/**
	 * Drop local sends the transcript now holds, and those that left the
	 * inbox without being placed (a withdrawn or failed submission).
	 */
	#reconcile(): void {
		const view = this.#view;
		if (view !== undefined) {
			const placed = new Set(
				this.#messages.flatMap((message) => (message.type === 'user' ? [message.requestId] : [])),
			);
			const inbox = (view.docs['pi.inbox'] as InboxState | undefined)?.items ?? [];
			const waiting = new Set<string | number>(
				inbox.flatMap((item) => {
					const requestId = (item.entry?.data as { requestId?: unknown } | undefined)?.requestId;
					return typeof requestId === 'string' ? [item.id, requestId] : [item.id];
				}),
			);
			this.#local = this.#local.flatMap((local) => {
				if (placed.has(local.requestId)) return [];
				const inInbox =
					waiting.has(local.requestId) ||
					(local.submissionId !== undefined && waiting.has(local.submissionId));
				if (inInbox) return [local.seen ? local : { ...local, seen: true }];
				return local.seen ? [] : [local];
			});
		}
		this.#changed();
	}

	#updateLocal(id: string, patch: Partial<LocalSend>): void {
		this.#local = this.#local.map((local) => (local.id === id ? { ...local, ...patch } : local));
		this.#changed();
	}

	#changed(): void {
		this.#snapshot = undefined;
		// A throwing subscriber is the UI's bug: report it, and keep the
		// stream, the other subscribers, and any in-flight send unaffected.
		this.#listeners.forEach((listener) => {
			try {
				listener();
			} catch (error) {
				// Node has no `reportError`.
				if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
				else console.error(error);
			}
		});
	}

	#compute(): ConversationSnapshot {
		const view = this.#view;
		const local = this.#local.map(
			({ requestId: _, seen: __, ...message }): LocalUserMessage => message,
		);
		const sending = local.some((message) => message.status !== 'failed');
		// Superintelligence adds `pending` to Pi's `pi.live` in the views it serves.
		const live = view?.docs['pi.live'] as (LiveState & { pending?: PendingCall[] }) | undefined;
		const inbox = view?.docs['pi.inbox'] as InboxState | undefined;
		const status: ConversationStatus = this.#error
			? 'error'
			: !this.#connected
				? 'connecting'
				: live?.run
					? 'running'
					: sending || (inbox?.items.length ?? 0) > 0
						? 'sending'
						: 'idle';
		return {
			view,
			messages: [...this.#messages, ...local],
			pending: live?.pending ?? nothingPending,
			hasEarlier: this.#items[0]?.kind === 'earlier',
			status,
			error: this.#error,
		};
	}
}

/**
 * A random request id; `getRandomValues` works outside secure contexts, unlike
 * `randomUUID`. A host may have no Web Crypto: the id only deduplicates sends,
 * so `Math.random` serves there.
 */
function randomKey(): string {
	const bytes = new Uint8Array(16);
	if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
	else {
		bytes.forEach((_, index) => {
			bytes[index] = Math.floor(Math.random() * 256);
		});
	}
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
