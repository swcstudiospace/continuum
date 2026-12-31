/** One `text/event-stream` event: its `event` name and joined `data` lines. */
export interface ServerSentEvent {
    event: string;
    data: string;
}
/**
 * Parse a `text/event-stream` body into events. Comment lines (`: keepalive`)
 * and `id`/`retry` fields are skipped; an event is dispatched at each blank
 * line when it carried data. Returning early cancels the body.
 */
export declare function parseEventStream(body: ReadableStream<Uint8Array>): AsyncIterableIterator<ServerSentEvent, void, undefined>;
