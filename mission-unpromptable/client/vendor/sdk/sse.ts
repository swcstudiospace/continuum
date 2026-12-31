// Origin: flue:packages/sdk/src/sse.ts
import { AGAIN, DONE, pullIterator, until } from './iterate.ts';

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
export function parseEventStream(
	body: ReadableStream<Uint8Array>,
): AsyncIterableIterator<ServerSentEvent, void, undefined> {
	let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
	const decoder = new TextDecoder();
	let buffer = '';
	let event = 'message';
	let data: string[] = [];
	let ended = false;
	/** The events of the last chunk that the consumer has not taken yet. */
	const events: ServerSentEvent[] = [];

	const parseLine = (raw: string): void => {
		const line = raw.replace(/\r$/, '');
		if (line === '') {
			if (data.length > 0) events.push({ event, data: data.join('\n') });
			event = 'message';
			data = [];
			return;
		}
		if (line.startsWith(':')) return;
		const colon = line.indexOf(':');
		const field = colon === -1 ? line : line.slice(0, colon);
		const fieldValue = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
		if (field === 'event') event = fieldValue;
		else if (field === 'data') data.push(fieldValue);
	};

	return pullIterator(
		() => {
			reader ??= body.getReader();
			const source = reader;
			return until<ServerSentEvent | typeof DONE>(async () => {
				const next = events.shift();
				if (next) return next;
				if (ended) return DONE;
				const { value, done } = await source.read();
				ended = done;
				const lines = (
					buffer + (done ? decoder.decode() : decoder.decode(value, { stream: true }))
				).split('\n');
				buffer = lines.pop() ?? '';
				lines.forEach(parseLine);
				return AGAIN;
			});
		},
		async () => reader?.cancel().catch(() => undefined),
	);
}
