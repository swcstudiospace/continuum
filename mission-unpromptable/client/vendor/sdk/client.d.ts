import type { ConversationView, Cursor, EntryRecord, Page } from '@earendil-works/pi-durable';
import { type EventSourceTransport } from './event-source.ts';
import type { AgentReply, AnswerOptions, DeliveredMessageInput, DispatchReceipt, DispatchRequest, EntriesRequest, RequestOptions } from './types.ts';
/** Static headers or a function that resolves headers for each request. */
export type RequestHeaders = Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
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
    dispatch(request: DeliveredMessageInput | DispatchRequest, options?: RequestOptions): Promise<DispatchReceipt>;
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
    abortSubmission(target: DispatchReceipt | number, options?: RequestOptions): Promise<'aborted' | 'already_placed' | 'settled'>;
    /**
     * Answer a tool call the instance holds (`pi.live`'s `pending`): `true`
     * approves and `false` refuses an approval; a string answers a question.
     * Resolves once the answer is durably delivered. Rejects with `not_waiting`
     * (409) when the call does not wait for that kind of answer, and
     * `node_not_found` (404) when the instance has no such call.
     */
    answer(nodeId: string, response: boolean | string, options?: AnswerOptions): Promise<void>;
    /** Abort the running work and queued deliveries; `aborted` is `false` when there was none. */
    abort(options?: RequestOptions): Promise<{
        aborted: boolean;
    }>;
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
export declare class SiApiError extends Error {
    readonly status: number;
    /** The parsed response body, or its text when it was not JSON. */
    readonly body: unknown;
    /** The envelope's machine-readable error type (`agent_instance_not_found`, ...). */
    readonly type: string | undefined;
    /** Server-side log correlation ref, when the runtime logged the failure. */
    readonly ref: string | undefined;
    constructor(status: number, body: unknown, headerRef?: string);
}
/**
 * Version of the instance HTTP surface, sent and checked as the
 * `si-protocol` header. It changes only with a breaking wire change.
 */
export declare const SI_PROTOCOL_VERSION = 1;
/**
 * A response from a server speaking a different version of the HTTP
 * protocol than this client. Upgrade `@superintelligence-ai/sdk` and the server's Superintelligence
 * together.
 */
export declare class SiProtocolError extends Error {
    /** The protocol version this client speaks. */
    readonly expected: number;
    /** The response's `si-protocol` header. */
    readonly received: string;
    constructor(received: string);
}
export declare function createSiClient(options: CreateSiClientOptions): SiClient;
