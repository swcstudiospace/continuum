// Origin: flue:packages/sdk/src/client.ts
import { applyImmutable, type Op } from '@earendil-works/chord/delta';
import type { ConversationView, Cursor, EntryRecord, Page } from '@earendil-works/pi-durable';
import { type EventSourceTransport, transportEvents } from './event-source.ts';
import { AGAIN, DONE, pullIterator, until } from './iterate.ts';
import { parseEventStream, type ServerSentEvent } from './sse.ts';
import type {
	AgentReply,
	AnswerOptions,
	DeliveredMessageInput,
	DispatchReceipt,
	DispatchRequest,
	EntriesRequest,
	RequestOptions,
} from './types.ts';

/** Static headers or a function that resolves headers for each request. */
export type RequestHeaders =
	Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);

export interface CreateSiClientOptions {
	/**
	 * URL of one agent instance: wherever the application mounts the agent's
	 * routes plus the instance id (`https://host/agents/triage/123`). A
	 * relative URL resolves against the browser origin.
	 */
	url: string;
	/** Custom HTTP implementation; defaults to the global `fetch`. */
	fetch?: typeof fetch;
	/**
	 * Carries the view stream of `watch()` instead of a streaming `fetch`, for
	 * hosts whose responses have no readable body. Every other request
	 * still uses `fetch`. The transport receives the request headers; whether
	 * they reach the server is up to it, see {@link EventSourceTransport}.
	 */
	eventSource?: EventSourceTransport;
	/** Headers merged into each request. */
	headers?: RequestHeaders;
	/** Bearer token sent as `Authorization`. */
	token?: string;
}

/** A client for one agent instance. */
export interface SiClient {
	/**
	 * The resolved instance URL, without a trailing slash. On an `init()`
	 * client, an opaque `si-internal://<Agent>/<id>` identifier instead,
	 * never fetched.
	 */
	readonly url: string;
	/** The instance id: the URL's last path segment. */
	readonly id: string;
	/**
	 * Deliver a message; resolves once the instance admitted it, without
	 * waiting for the reply. Takes the message alone, or the dispatch request
	 * carrying it with `initialData` and a `requestId`. Aborting `signal`
	 * cancels the request.
	 */
	dispatch(
		request: DeliveredMessageInput | DispatchRequest,
		options?: RequestOptions,
	): Promise<DispatchReceipt>;
	/**
	 * The submission's reply, waiting for it to settle whatever its `status`.
	 * Takes a dispatch receipt or the bare (numeric) submission id. Settlement is
	 * durable: a submission that settled long ago resolves at once.
	 * Aborting `signal` stops only this read; the submission keeps running.
	 */
	read(target: DispatchReceipt | number, options?: RequestOptions): Promise<AgentReply>;
	/**
	 * Pi's `abortSubmission`: withdraw one submission that is still queued. It
	 * does not stop a running response; `abort()` does.
	 */
	abortSubmission(
		target: DispatchReceipt | number,
		options?: RequestOptions,
	): Promise<'aborted' | 'already_placed' | 'settled'>;
	/**
	 * Answer a tool call the instance holds (`pi.live`'s `pending`): `true`
	 * approves and `false` refuses an approval; a string answers a question.
	 * Resolves once the answer is durably delivered. Rejects with `not_waiting`
	 * (409) when the call does not wait for that kind of answer, and
	 * `node_not_found` (404) when the instance has no such call.
	 */
	answer(nodeId: string, response: boolean | string, options?: AnswerOptions): Promise<void>;
	/** Abort the running work and queued deliveries; `aborted` is `false` when there was none. */
	abort(options?: RequestOptions): Promise<{ aborted: boolean }>;
	/** The conversation's current Pi `ConversationView`. */
	view(options?: RequestOptions): Promise<ConversationView>;
	/**
	 * Pi's `Conversation.watch()` over HTTP: the conversation's view, then the
	 * view after each commit, re-attaching when the connection drops.
	 * Iteration ends when `signal` aborts.
	 */
	watch(options?: RequestOptions): AsyncIterable<ConversationView>;
	/**
	 * Pi's `Conversation.entries()` over HTTP: one page of the conversation's
	 * entries. Pass a page's `next` back as `cursor` to continue.
	 */
	entries(request?: EntriesRequest, options?: RequestOptions): Promise<Page<EntryRecord, Cursor>>;
}

/** A failed request: the response status and the runtime's error envelope. */
export class SiApiError extends Error {
	readonly status: number;
	/** The parsed response body, or its text when it was not JSON. */
	readonly body: unknown;
	/** The envelope's machine-readable error type (`agent_instance_not_found`, ...). */
	readonly type: string | undefined;
	/** Server-side log correlation ref, when the runtime logged the failure. */
	readonly ref: string | undefined;

	constructor(status: number, body: unknown, headerRef?: string) {
		const envelope = envelopeOf(body);
		const ref = envelope?.ref ?? headerRef;
		super(
			envelope?.message
				? `${envelope.message}${ref ? ` (ref ${ref})` : ''}`
				: `Request failed with status ${status}`,
		);
		this.name = 'SiApiError';
		this.status = status;
		this.body = body;
		this.type = envelope?.type;
		this.ref = ref;
	}
}

/**
 * Version of the instance HTTP surface, sent and checked as the
 * `si-protocol` header. It changes only with a breaking wire change.
 */
export const SI_PROTOCOL_VERSION = 1;

/**
 * A response from a server speaking a different version of the HTTP
 * protocol than this client. Upgrade `@superintelligence-ai/sdk` and the server's Superintelligence
 * together.
 */
export class SiProtocolError extends Error {
	/** The protocol version this client speaks. */
	readonly expected: number;
	/** The response's `si-protocol` header. */
	readonly received: string;

	constructor(received: string) {
		super(
			`The server speaks Superintelligence protocol version ${received}, but this client speaks version ${SI_PROTOCOL_VERSION}. Upgrade @superintelligence-ai/sdk and the server together.`,
		);
		this.name = 'SiProtocolError';
		this.expected = SI_PROTOCOL_VERSION;
		this.received = received;
	}
}

const WAIT_SECONDS = 30;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;
/** Connections an event source may lose before its first view, on a server that answers `fetch`. */
const EVENT_SOURCE_ATTEMPTS = 3;

export function createSiClient(options: CreateSiClientOptions): SiClient {
	const url = resolveUrl(options.url).replace(/\/+$/, '');
	// The global fetch must be called with `globalThis` as its receiver.
	const fetchImpl = options.fetch ?? fetch.bind(globalThis);

	async function requestHeaders(accept: string): Promise<Record<string, string>> {
		const headers: Record<string, string> = {
			accept,
			...(typeof options.headers === 'function' ? await options.headers() : options.headers),
			'si-protocol': String(SI_PROTOCOL_VERSION),
		};
		if (options.token) headers.authorization = `Bearer ${options.token}`;
		return headers;
	}

	async function request(
		path: string,
		init: { method?: string; body?: unknown; accept?: string; signal?: AbortSignal },
	): Promise<Response> {
		const headers = await requestHeaders(init.accept ?? 'application/json');
		if (init.body !== undefined) headers['content-type'] = 'application/json';
		const response = await fetchImpl(`${url}${path}`, {
			method: init.method ?? 'GET',
			headers,
			body: init.body === undefined ? undefined : JSON.stringify(init.body),
			signal: init.signal,
		});
		// Responses the application answers before the agent router (auth
		// middleware, a proxy) carry no version and pass through.
		const version = response.headers.get('si-protocol');
		if (version !== null && version !== String(SI_PROTOCOL_VERSION)) {
			await response.body?.cancel().catch(() => {});
			throw new SiProtocolError(version);
		}
		return response;
	}

	async function json<T>(
		path: string,
		init: { method?: string; body?: unknown; signal?: AbortSignal },
	): Promise<T> {
		const response = await request(path, init);
		if (!response.ok) throw await apiError(response);
		return (await response.json()) as T;
	}

	/** `watch()`: a dropped connection re-attaches with backoff. */
	function watchViews(signal: AbortSignal | undefined): AsyncIterable<ConversationView> {
		let frames: AsyncIterableIterator<ServerSentEvent, void, undefined> | undefined;
		let view: ConversationView | undefined;
		let delay = RECONNECT_MIN_MS;
		/** Event-source connections in a row that brought no view from a reachable server. */
		let failures = 0;

		const backoff = async (): Promise<void> => {
			await sleep(delay, signal);
			delay = Math.min(delay * 2, RECONNECT_MAX_MS);
		};
		const release = async (): Promise<void> => {
			const open = frames;
			frames = undefined;
			await open?.return?.();
		};
		/**
		 * An event source reports no status: ask over `fetch` why it closed, so
		 * that a missing instance or a refusal throws as it does on the stream path.
		 * Answers whether the server served the request.
		 */
		const probe = async (): Promise<boolean> => {
			let response: Response;
			try {
				response = await request('', { signal });
			} catch (error) {
				// Native `fetch`es reject network failures with various errors.
				if (error instanceof SiProtocolError) throw error;
				return false;
			}
			if (!response.ok && !isUnavailable(response.status)) throw await apiError(response);
			await response.body?.cancel().catch(() => {});
			return response.ok;
		};
		const attach = async (): Promise<typeof AGAIN | typeof DONE> => {
			const transport = options.eventSource;
			let opening:
				| { transport: EventSourceTransport; headers: Record<string, string> }
				| { response: Response };
			try {
				opening = transport
					? { transport, headers: await requestHeaders('text/event-stream') }
					: { response: await request('', { accept: 'text/event-stream', signal }) };
			} catch (error) {
				// An abort ends iteration, a network failure re-attaches; anything else is the caller's.
				if (signal?.aborted) return DONE;
				if (!isNetworkError(error)) throw error;
				await backoff();
				return AGAIN;
			}
			// Opened outside the `try`: a transport that throws is broken, not offline.
			if ('transport' in opening) {
				if (signal?.aborted) return DONE;
				view = undefined;
				frames = transportEvents(opening.transport, url, opening.headers, signal);
				return AGAIN;
			}
			const { response } = opening;
			if (isUnavailable(response.status)) {
				// A restarting server or its proxy: re-attach like a network failure.
				await response.body?.cancel().catch(() => {});
				await backoff();
				return AGAIN;
			}
			if (!response.ok) throw await apiError(response);
			if (!response.body || typeof TextDecoder !== 'function') {
				throw new Error(
					'[si] reading the event stream needs a readable response body and TextDecoder; provide both or pass createSiClient({ eventSource })',
				);
			}
			view = undefined;
			frames = parseEventStream(response.body);
			return AGAIN;
		};
		const follow = async (
			source: AsyncIterator<ServerSentEvent, void>,
		): Promise<ConversationView | typeof AGAIN | typeof DONE> => {
			try {
				const { value: frame, done } = await source.next();
				if (!done) {
					if (frame.event === 'view') {
						delay = RECONNECT_MIN_MS;
						failures = 0;
						view = JSON.parse(frame.data) as ConversationView;
						return view;
					}
					if (frame.event === 'ops' && view !== undefined) {
						view = applyImmutable(view, JSON.parse(frame.data) as Op[]);
						return view;
					}
					return AGAIN;
				}
			} catch (error) {
				if (signal?.aborted) return DONE;
				if (!isNetworkError(error)) throw error;
			}
			// The stream ended or dropped: re-attach for the current view.
			await release();
			if (signal?.aborted) return DONE;
			const reachable = options.eventSource !== undefined && (await probe());
			if (signal?.aborted) return DONE;
			if (reachable && view === undefined && ++failures === EVENT_SOURCE_ATTEMPTS) {
				throw new Error(
					`[si] the event source failed ${failures} times without delivering a view while fetch reaches the server; check that it receives the request headers it needs, see createSiClient({ eventSource })`,
				);
			}
			await sleep(delay, signal);
			if (signal?.aborted) return DONE;
			delay = Math.min(delay * 2, RECONNECT_MAX_MS);
			return AGAIN;
		};

		return pullIterator(
			() => until<ConversationView | typeof DONE>(() => (frames ? follow(frames) : attach())),
			release,
		);
	}

	return {
		url,
		id: instanceId(url),
		dispatch(input, requestOptions = {}) {
			return json<DispatchReceipt>('', {
				method: 'POST',
				body: dispatchRequest(input),
				signal: requestOptions.signal,
			});
		},
		async read(target, requestOptions = {}) {
			const path = `/submissions/${submissionIdOf(target, 'read')}?wait=${WAIT_SECONDS}`;
			// The server holds one request for at most `WAIT_SECONDS`; a pending
			// reply (202) is waited for again.
			return until<AgentReply>(async () => {
				const response = await request(path, { signal: requestOptions.signal });
				if (!response.ok) throw await apiError(response);
				if (response.status !== 202) return (await response.json()) as AgentReply;
				await response.body?.cancel().catch(() => {});
				return AGAIN;
			});
		},
		async abortSubmission(target, requestOptions = {}) {
			const { result } = await json<{ result: 'aborted' | 'already_placed' | 'settled' }>(
				`/submissions/${submissionIdOf(target, 'abortSubmission')}/abort`,
				{ method: 'POST', signal: requestOptions.signal },
			);
			return result;
		},
		async answer(nodeId, response, { note, signal } = {}) {
			const body =
				typeof response === 'boolean'
					? { nodeId, approved: response, note }
					: { nodeId, answer: response, note };
			const result = await request('/answer', { method: 'POST', body, signal });
			if (!result.ok) throw await apiError(result);
			await result.body?.cancel().catch(() => {});
		},
		abort(requestOptions = {}) {
			return json<{ aborted: boolean }>('/abort', {
				method: 'POST',
				signal: requestOptions.signal,
			});
		},
		view(requestOptions = {}) {
			return json<ConversationView>('', { signal: requestOptions.signal });
		},
		entries(entriesRequest = {}, requestOptions = {}) {
			// Built by hand: not every host has a complete `URLSearchParams`.
			const { cursor, ...bounds } = entriesRequest;
			const search = Object.entries({
				...bounds,
				cursor: cursor === undefined ? undefined : JSON.stringify(cursor),
			})
				.flatMap(([name, value]) =>
					value === undefined ? [] : [`${name}=${encodeURIComponent(value)}`],
				)
				.join('&');
			return json<Page<EntryRecord, Cursor>>(search === '' ? '/entries' : `/entries?${search}`, {
				signal: requestOptions.signal,
			});
		},
		watch(requestOptions = {}) {
			return watchViews(requestOptions.signal);
		},
	};
}

/** A dispatch request carries its message under `message`; a message alone does not. */
function dispatchRequest(input: DeliveredMessageInput | DispatchRequest): DispatchRequest {
	return typeof input === 'object' && input !== null && 'message' in input
		? input
		: { message: input };
}

function submissionIdOf(target: DispatchReceipt | number, method: string): number {
	const submissionId = typeof target === 'number' ? target : target?.submissionId;
	if (typeof submissionId !== 'number' || !Number.isSafeInteger(submissionId) || submissionId < 1) {
		throw new Error(
			`[si] ${method}() takes a dispatch receipt or a positive integer submission id.`,
		);
	}
	return submissionId;
}

function instanceId(url: string): string {
	// The path's last segment, read without `URL`: not every host has a complete one.
	const path = url.replace(/[?#].*$/, '').replace(/^[a-z][a-z\d+.-]*:(\/\/[^/]*)?/i, '');
	const segment = path.split('/').pop() ?? '';
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

function resolveUrl(url: string): string {
	// An absolute URL is used as written: not every host has a complete `URL`.
	if (/^[a-z][a-z\d+.-]*:/i.test(url)) return url;
	const base = globalThis.location?.href;
	if (base === undefined) {
		throw new Error(`[si] createSiClient needs an absolute url outside a browser: ${url}`);
	}
	return new URL(url, base).href;
}

async function apiError(response: Response): Promise<SiApiError> {
	const text = await response.text();
	let body: unknown = text;
	try {
		body = JSON.parse(text);
	} catch {
		// Not JSON; keep the text.
	}
	return new SiApiError(response.status, body, response.headers.get('si-error-ref') ?? undefined);
}

function envelopeOf(body: unknown): { type?: string; message?: string; ref?: string } | undefined {
	if (!body || typeof body !== 'object' || !('error' in body)) return undefined;
	const error = (body as { error?: unknown }).error;
	if (!error || typeof error !== 'object') return undefined;
	const { type, message, ref } = error as Record<string, unknown>;
	return {
		...(typeof type === 'string' ? { type } : {}),
		...(typeof message === 'string' ? { message } : {}),
		...(typeof ref === 'string' ? { ref } : {}),
	};
}

/** A gateway or unavailable status: the server is restarting or overloaded, not refusing. */
function isUnavailable(status: number): boolean {
	return status === 502 || status === 503 || status === 504;
}

/** `fetch` and body reads report network failures as `TypeError`s. */
function isNetworkError(error: unknown): boolean {
	return error instanceof TypeError;
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
	return new Promise((resolve) => {
		if (signal?.aborted) return resolve();
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		function onAbort() {
			clearTimeout(timer);
			resolve();
		}
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}
