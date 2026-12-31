import type { ServerSentEvent } from './sse.ts';
export interface EventSourceInit {
    /**
     * The client's request headers, `authorization` among them. A transport
     * that cannot send headers (the browser's `EventSource`) drops them, so the
     * server must then authenticate the stream another way, such as a cookie.
     */
    headers: Record<string, string>;
    /** The `watch()` signal; the returned close function is also called when it aborts. */
    signal: AbortSignal | undefined;
    /** Call for each `view` and `ops` event of the stream, in order. */
    onEvent(event: ServerSentEvent): void;
    /** Call once when the stream fails or ends; the client closes it and re-attaches. */
    onError(error: unknown): void;
}
/**
 * Opens one `text/event-stream` connection to `url` and returns a function
 * that closes it. It must not reconnect by itself: the client does that.
 */
export type EventSourceTransport = (url: string, init: EventSourceInit) => () => void;
/** The part of an `EventSource` object that {@link fromEventSource} uses. */
export interface EventSourceLike {
    addEventListener(type: string, listener: (event: never) => void): void;
    close(): void;
}
/**
 * Turn an `EventSource` class into an {@link EventSourceTransport}. The
 * headers are passed as the constructor's second argument, `{ headers }`.
 * A web-like `EventSource`, the browser's and `lynx.EventSource` included,
 * ignores it and sends no custom headers; only an implementation that reads
 * that argument does. Call it once, outside any render function.
 */
export declare function fromEventSource(Source: new (url: string, init?: object) => EventSourceLike): EventSourceTransport;
/**
 * The events of one transport connection as an iterator, which ends when the
 * connection fails or `signal` aborts. Aborting or returning early closes the
 * connection. Throws what `transport` throws while opening it.
 */
export declare function transportEvents(transport: EventSourceTransport, url: string, headers: Record<string, string>, signal: AbortSignal | undefined): AsyncIterableIterator<ServerSentEvent, void, undefined>;
