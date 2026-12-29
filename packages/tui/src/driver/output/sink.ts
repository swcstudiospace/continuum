import * as fs from "node:fs";
import { STREAM_RESET } from "./ansi";
import type { OutputSink } from "./writer";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** The stream surface a sink writes to (process.stdout satisfies it). */
export interface TtyStream {
	write(data: string): boolean;
	readonly isTTY?: boolean;
	readonly fd?: number;
	readonly writableNeedDrain?: boolean;
	/** Bytes queued and not yet handed to the terminal. */
	readonly writableLength?: number;
	once(event: "drain", listener: () => void): unknown;
}

/** Configuration of {@link streamSink}. */
export interface StreamSinkOptions {
	/**
	 * A Windows pseudoconsole reads the stream: writes larger than
	 * {@link CONPTY_CHUNK_BYTES} go out in line-bounded pieces (one oversized
	 * write makes conhost misplace its viewport).
	 */
	readonly conpty?: () => boolean;
	/** Append every write to this file (debugging; `CONTINUUM_TUI_WRITE_LOG`). OSC 52 clipboard payloads are logged by length only. */
	readonly logPath?: string;
	/** Called when an asynchronous fd write fails fatally (e.g. `EPIPE`/`EIO`/`EBADF`). */
	readonly onError?: (error: unknown) => void;
}

/** An {@link OutputSink} that also reports its backlog. */
export interface StreamSink extends OutputSink {
	/** Bytes written but not yet consumed by the terminal. */
	pending(): number;
	/** Run `callback` once the backlog drained (at once when there is none). */
	onDrain(callback: () => void): void;
	/**
	 * Write synchronously from now on, for teardown that cannot await (a crash, a hard exit).
	 * `"flush"` first writes every queued byte, blocking, and if an async write is still in
	 * flight, closes it with {@link STREAM_RESET} and replays {@link STREAM_RESET} after it
	 * completes without repeating stack-modifying sequences;
	 * `"drop"` discards a stale frame backlog (a tail of at most 8 KiB still goes out) and closes
	 * what it cut off ({@link STREAM_RESET}) before the next write. A write the OS already holds
	 * completes either way; `flush()` awaits it.
	 */
	syncWrites?(queued: QueuedBytes): SyncWritesResult | void;
	/** Queue writes asynchronously again: the session restarted after {@link StreamSink.syncWrites}. */
	asyncWrites?(): void;
	/**
	 * Drop queued bytes without entering synchronous write mode or calling `fs.writeSync`.
	 * Returns `"flushed"` when nothing is in flight and the unsent tail is small enough to keep.
	 */
	dropQueued?(): SyncWritesResult;
}

/** What {@link StreamSink.syncWrites} does with bytes queued but not yet handed to the OS. */
export type QueuedBytes = "flush" | "drop";

/** Outcome of {@link StreamSink.syncWrites}. */
export type SyncWritesResult = "flushed" | "dropped" | "in-flight";

/** Largest single write a ConPTY host gets. */
export const CONPTY_CHUNK_BYTES = 16 * 1024;

const OSC52 = /\x1b\]52;([^;\x07\x1b]*);([^\x07\x1b]*)(\x07|\x1b\\)/g;

/** Whether the ESC at `at` is a real one, not the second of a pair a tmux passthrough doubles. */
function realEsc(code: (i: number) => number, at: number): boolean {
	let run = 0;
	{
		let cursor = at - 1;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i >= 0 && code(i) === 0x1b)) return BREAK;
			run++;
			if (budget === 0) {
				cursor = i - 1;
				return;
			}
			return spin(i - 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return run % 2 === 0;
}

/**
 * Whether a write may end right before `at` of the output `code` reads: past a line terminator
 * (`\n`, or a `\r` not opening `\r\n`), past a string terminator (`ESC \`), or before a CSI. The
 * terminal reads a write's end as nothing special, but another process writing to the same
 * terminal lands its bytes there: inside a row they garble it, inside an escape sequence they
 * corrupt it, and inside a TSP message the terminal rejects the whole message.
 */
function mayEndBefore(code: (i: number) => number, at: number): boolean {
	const prev = code(at - 1);
	if (prev === 0x0a) return true;
	if (prev === 0x0d) return code(at) !== 0x0a;
	if (prev === 0x5c) return code(at - 2) === 0x1b && realEsc(code, at - 2);
	return code(at) === 0x1b && code(at + 1) === 0x5b && realEsc(code, at);
}

/**
 * Split `data` into pieces of at most `max` UTF-8 bytes, each ending where a write may end
 * ({@link mayEndBefore}) so escape sequences and rows stay whole; a window without such a point is
 * cut at a code point boundary.
 */
export function chunkForConPTY(data: string, max: number = CONPTY_CHUNK_BYTES): string[] {
	if (Buffer.byteLength(data, "utf8") <= max) return [data];
	const code = (i: number): number => data.charCodeAt(i);
	const chunks: string[] = [];
	let pos = 0;
	{
		const spin4 = (budget2: number): Break | undefined => {
			if (!(pos < data.length)) return BREAK;
			{
				// Furthest code point boundary `i` whose UTF-8 prefix from `pos` fits `max` (at least one code point).
				let bytes = 0;
				let i = pos;
				{
					const spin2 = (budget3: number): Break | undefined => {
						if (!(i < data.length)) return BREAK;
						const cu = data.charCodeAt(i);
						let unitBytes = 3;
						let units = 1;
						if (cu < 0x80) unitBytes = 1;
						else if (cu < 0x800) unitBytes = 2;
						else if (cu >= 0xd800 && cu < 0xdc00) {
							const next = data.charCodeAt(i + 1);
							if (next >= 0xdc00 && next < 0xe000) {
								unitBytes = 4;
								units = 2;
							}
						}
						if (bytes + unitBytes > max && i > pos) return BREAK;
						bytes += unitBytes;
						i += units;

						return budget3 === 0 ? undefined : spin2(budget3 - 1);
					};
					unfold(() => spin2(64));
				}
				if (i >= data.length) {
					chunks.push(data.slice(pos));
					return BREAK;
				}
				// Latest point a write may end at, searched back from the window's end: it sits near the end
				// for row-structured output. A split surrogate pair never qualifies, so every index is safe to probe.
				let cut = i;
				{
					const spin3 = (budget4: number): Break | undefined => {
						if (!(cut > pos && !mayEndBefore(code, cut))) return BREAK;
						cut--;
						return budget4 === 0 ? undefined : spin3(budget4 - 1);
					};
					unfold(() => spin3(64));
				}
				let end = cut > pos ? cut : i;
				// A hard cut between `\r` and `\n` moves before the `\r`.
				if (end === i && data.charCodeAt(i) === 0x0a && data.charCodeAt(i - 1) === 0x0d && i - 1 > pos) end = i - 1;
				chunks.push(data.slice(pos, end));
				pos = end;
			}
			return budget2 === 0 ? undefined : spin4(budget2 - 1);
		};
		unfold(() => spin4(64));
	}
	return chunks;
}

const ASYNC_WRITE_CHUNK_BYTES = 64 * 1024;

/**
 * Where an asynchronous write of `buf` from `from` ends when it cannot reach past `end`, short of
 * the buffer's end: at the last point a write may end ({@link mayEndBefore}), else at `end`.
 */
function asyncWriteEnd(buf: Uint8Array, from: number, end: number): number {
	const code = (i: number): number => buf[i] ?? -1;
	// A native walk: output without a boundary searches the whole 64 KiB chunk.
	const found = buf.subarray(from, end).findLastIndex((_, i) => mayEndBefore(code, from + i + 1));
	return found < 0 ? end : from + found + 1;
}

const EAGAIN_RETRY_MS = 4;
const SYNC_EAGAIN_SLEEP_MS = 2;
const MAX_SYNC_EAGAIN_MS = 500;
const SMALL_SYNC_TAIL_BYTES = 8 * 1024;
const SYNC_SLEEP_CELL = new Int32Array(new SharedArrayBuffer(4));

function resolveWaiters(waiters: (() => void)[]): void {
	if (waiters.length === 0) return;
	const pending = waiters.splice(0, waiters.length);
	each(pending, cb => {
		cb();
	});
}

function writeSyncAll(fd: number, buf: Buffer): void {
	let offset = 0;
	let eagainSince = -1;
	{
		const spin6 = (budget6: number): Break | undefined => {
			if (!(offset < buf.byteLength)) return BREAK;
			try {
				const written = fs.writeSync(fd, buf, offset, buf.byteLength - offset, null);
				if (written <= 0) {
					throw new Error("fs.writeSync wrote 0 bytes");
				}
				offset += written;
				eagainSince = -1;
			} catch (err) {
				const code = (err as NodeJS.ErrnoException).code;
				if (code === "EINTR") return budget6 === 0 ? undefined : spin6(budget6 - 1);
				if (code === "EAGAIN" || code === "EWOULDBLOCK") {
					const now = performance.now();
					if (eagainSince < 0) eagainSince = now;
					if (now - eagainSince < MAX_SYNC_EAGAIN_MS) {
						Atomics.wait(SYNC_SLEEP_CELL, 0, 0, SYNC_EAGAIN_SLEEP_MS);
						return budget6 === 0 ? undefined : spin6(budget6 - 1);
					}
				}
				throw err;
			}

			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		unfold(() => spin6(64));
	}
}

function appendWriteLog(logPath: string, data: string): void {
	try {
		fs.appendFileSync(
			logPath,
			data.replace(OSC52, (_seq, selection: string, payload: string, end: string) => {
				return `\x1b]52;${selection};<${payload.length} bytes>${end}`;
			}),
		);
	} catch {
		// Logging is best-effort.
	}
}

/**
 * An {@link OutputSink} over a tty stream; `flush` waits for a pending drain. On a TTY (a Windows
 * console included) writes queue and go out as asynchronous fd writes of up to 64 KiB, so a slow or
 * stalled terminal never blocks the event loop; elsewhere they go straight to the stream.
 */
export function streamSink(stream: TtyStream = process.stdout, options: StreamSinkOptions = {}): StreamSink {
	const { conpty, logPath, onError } = options;
	let useAsyncFd = stream.isTTY === true && typeof stream.fd === "number";
	const fd = stream.fd ?? -1;

	const drained = (callback: () => void): void => {
		if (!stream.writableNeedDrain) callback();
		else stream.once("drain", callback);
	};

	if (!useAsyncFd) {
		return {
			write(data) {
				if (data.length > CONPTY_CHUNK_BYTES / 4 && conpty?.()) {
					each(chunkForConPTY(data), chunk => {
						stream.write(chunk);
					});
				} else {
					stream.write(data);
				}
				if (logPath) appendWriteLog(logPath, data);
			},
			flush() {
				const { promise, resolve } = Promise.withResolvers<void>();
				drained(resolve);
				return promise;
			},
			pending: () => stream.writableLength ?? 0,
			onDrain: drained,
		};
	}

	const queue: Buffer[] = [];
	let headOffset = 0;
	let queuedBytes = 0;
	/** Bytes of `queue[0]` from `headOffset` the OS is writing now; 0 when no write is in flight. */
	let inFlightBytes = 0;
	let syncMode = false;
	let needsSyncReset = false;
	let queueGen = 0;
	let completedAsyncWrite = false;
	let writeError: unknown;
	let retryTimer: Timer | undefined;
	let syncReplayTail = "";
	const drainWaiters: (() => void)[] = [];
	const flushWaiters: (() => void)[] = [];

	/** Queued bytes not yet handed to the OS, in order. */
	const unsent = (): Buffer[] => {
		const parts: Buffer[] = [];
		{
			let cursor3 = 0;
			const spin7 = (i: number, budget7: number): Break | undefined => {
				if (!(i < queue.length)) return BREAK;
				const from = i === 0 ? headOffset + inFlightBytes : 0;
				if (from < queue[i]!.byteLength) parts.push(from === 0 ? queue[i]! : queue[i]!.subarray(from));

				if (budget7 === 0) {
					cursor3 = i + 1;
					return;
				}
				return spin7(i + 1, budget7 - 1);
			};
			unfold(() => spin7(cursor3, 64));
		}
		return parts;
	};

	const fallbackToStreamWrite = (): void => {
		useAsyncFd = false;
		const parts = unsent();
		queue.length = 0;
		headOffset = 0;
		queuedBytes = 0;
		let ok = true;
		if (parts.length > 0) {
			try {
				const text = Buffer.concat(parts).toString("utf8");
				if (text.length > CONPTY_CHUNK_BYTES / 4 && conpty?.()) {
					each(chunkForConPTY(text), piece => {
						ok = stream.write(piece);
					});
				} else {
					ok = stream.write(text);
				}
			} catch (err) {
				writeError = err;
				resolveWaiters(drainWaiters);
				resolveWaiters(flushWaiters);
				onError?.(err);
				return;
			}
		}
		if (!ok || stream.writableNeedDrain) {
			stream.once("drain", () => {
				resolveWaiters(drainWaiters);
				resolveWaiters(flushWaiters);
			});
		} else {
			resolveWaiters(drainWaiters);
			resolveWaiters(flushWaiters);
		}
	};

	const failAsync = (err: unknown): void => {
		if (retryTimer !== undefined) {
			clearTimeout(retryTimer);
			retryTimer = undefined;
		}
		syncReplayTail = "";
		queue.length = 0;
		writeError = err;
		headOffset = 0;
		queuedBytes = 0;
		inFlightBytes = 0;
		resolveWaiters(drainWaiters);
		resolveWaiters(flushWaiters);
		onError?.(err);
	};

	const pump = (): void => {
		if (!useAsyncFd || inFlightBytes > 0 || syncMode || writeError !== undefined || queue.length === 0) return;

		const isConpty = conpty?.() ?? false;
		const first = queue[0]!;
		const firstRemaining = first.byteLength - headOffset;
		// Whole writes only: one ends where its sequences do, a cut into the next might not.
		if (!isConpty && queue.length > 1 && firstRemaining + queue[1]!.byteLength <= ASYNC_WRITE_CHUNK_BYTES) {
			const parts: Buffer[] = [headOffset === 0 ? first : first.subarray(headOffset)];
			let total = firstRemaining;
			let removeCount = 1;
			{
				let cursor4 = 1;
				const spin8 = (i: number, budget8: number): Break | undefined => {
					if (!(i < queue.length && total + queue[i]!.byteLength <= ASYNC_WRITE_CHUNK_BYTES)) return BREAK;
					parts.push(queue[i]!);
					total += queue[i]!.byteLength;
					removeCount++;

					if (budget8 === 0) {
						cursor4 = i + 1;
						return;
					}
					return spin8(i + 1, budget8 - 1);
				};
				unfold(() => spin8(cursor4, 64));
			}
			const merged = Buffer.concat(parts, total);
			queue.splice(0, removeCount, merged);
			headOffset = 0;
		}

		const buf = queue[0]!;
		const offset = headOffset;
		const end = offset + ASYNC_WRITE_CHUNK_BYTES;
		const len = (end < buf.byteLength ? asyncWriteEnd(buf, offset, end) : buf.byteLength) - offset;
		const gen = queueGen;
		inFlightBytes = len;

		try {
			fs.write(fd, buf, offset, len, null, (err, written) => {
				inFlightBytes = 0;
				if (gen !== queueGen) {
					if (syncMode && syncReplayTail !== "" && writeError === undefined) {
						const replay = syncReplayTail;
						syncReplayTail = "";
						try {
							writeSyncAll(fd, Buffer.from(replay, "utf8"));
							needsSyncReset = false;
						} catch (err) {
							writeError = err;
						}
					}
					if (queuedBytes === 0) {
						const flushes = flushWaiters.splice(0, flushWaiters.length);
						resolveWaiters(drainWaiters);
						each(flushes, cb => {
							cb();
						});
					} else if (!syncMode && writeError === undefined) {
						pump();
					}
					return;
				}
				if (err) {
					const code = (err as NodeJS.ErrnoException).code;
					if (!completedAsyncWrite && (code === "EINVAL" || code === "ENOSYS")) {
						fallbackToStreamWrite();
						return;
					}
					if (code === "EINTR") {
						pump();
						return;
					}
					if (code === "EAGAIN" || code === "EWOULDBLOCK") {
						retryTimer ??= setTimeout(() => {
							retryTimer = undefined;
							pump();
						}, EAGAIN_RETRY_MS);
						return;
					}
					failAsync(err);
					return;
				}
				if (written <= 0) {
					failAsync(new Error("fs.write wrote 0 bytes"));
					return;
				}

				completedAsyncWrite = true;
				queuedBytes -= written;
				headOffset += written;
				if (headOffset >= queue[0]!.byteLength) {
					queue.shift();
					headOffset = 0;
				}
				if (queue.length > 0 && !syncMode) {
					pump();
				}
				if (queuedBytes === 0) {
					const flushes = flushWaiters.splice(0, flushWaiters.length);
					resolveWaiters(drainWaiters);
					each(flushes, cb => {
						cb();
					});
				}
			});
		} catch (err) {
			inFlightBytes = 0;
			const code = (err as NodeJS.ErrnoException).code;
			if (!completedAsyncWrite && (code === "EINVAL" || code === "ENOSYS")) {
				fallbackToStreamWrite();
				return;
			}
			failAsync(err);
		}
	};

	const finishPendingWrites = (sync: boolean, queued: QueuedBytes): SyncWritesResult => {
		const parts = writeError === undefined ? unsent() : [];
		let unsentBytes = 0;
		each(parts, part => {
			unsentBytes += part.byteLength;
		});
		// An async drop keeps a small idle tail queued; its EAGAIN retry must stay armed to write it.
		if (!sync && inFlightBytes === 0 && unsentBytes <= SMALL_SYNC_TAIL_BYTES) return "flushed";
		if (retryTimer !== undefined) {
			clearTimeout(retryTimer);
			retryTimer = undefined;
		}
		let result: SyncWritesResult = "flushed";
		if (!sync) {
			// Discarded or cut-off bytes may leave a synchronized update (`?2026h`) open.
			needsSyncReset = true;
			result = unsentBytes > 0 ? "dropped" : "in-flight";
		} else if (queued === "flush") {
			if (inFlightBytes > 0) {
				if (unsentBytes > 0) {
					const resetBuf = Buffer.from(STREAM_RESET, "utf8");
					try {
						writeSyncAll(fd, Buffer.concat([resetBuf, ...parts], resetBuf.byteLength + unsentBytes));
					} catch (err) {
						writeError = err;
					}
				} else {
					needsSyncReset = true;
				}
				syncReplayTail = STREAM_RESET;
				result = "in-flight";
			} else if (unsentBytes > 0) {
				try {
					writeSyncAll(fd, Buffer.concat(parts, unsentBytes));
				} catch (err) {
					writeError = err;
				}
			}
		} else if (inFlightBytes === 0 && unsentBytes <= SMALL_SYNC_TAIL_BYTES) {
			if (unsentBytes > 0) {
				try {
					writeSyncAll(fd, Buffer.concat(parts, unsentBytes));
				} catch (err) {
					writeError = err;
				}
			}
		} else {
			needsSyncReset = true;
			if (inFlightBytes > 0) syncReplayTail = STREAM_RESET;
			result = unsentBytes > 0 ? "dropped" : "in-flight";
		}
		queueGen++;
		queue.length = 0;
		headOffset = 0;
		queuedBytes = 0;
		resolveWaiters(drainWaiters);
		if (inFlightBytes === 0) resolveWaiters(flushWaiters);
		return result;
	};
	return {
		write(data) {
			if (writeError !== undefined) throw writeError;
			if (logPath) appendWriteLog(logPath, data);
			if (data.length === 0) return;
			const chunks = data.length > CONPTY_CHUNK_BYTES / 4 && conpty?.() ? chunkForConPTY(data) : [data];
			if (!useAsyncFd) {
				each(chunks, chunk => {
					stream.write(chunk);
				});
				return;
			}
			const takePrefix = (): string => {
				if (!needsSyncReset) return "";
				needsSyncReset = false;
				return STREAM_RESET;
			};
			if (syncMode) {
				try {
					each(chunks, chunk => {
						if (chunk.length === 0) return;
						const prefix = takePrefix();
						const payload = prefix ? `${prefix}${chunk}` : chunk;
						if (inFlightBytes > 0 && syncReplayTail.length + payload.length <= SMALL_SYNC_TAIL_BYTES) {
							syncReplayTail += prefix && syncReplayTail === STREAM_RESET ? chunk : payload;
						}
						writeSyncAll(fd, Buffer.from(payload, "utf8"));
					});
				} catch (err) {
					writeError = err;
					throw err;
				}
				return;
			}
			each(chunks, chunk => {
				if (chunk.length === 0) return;
				const prefix = takePrefix();
				const buf = Buffer.from(prefix ? `${prefix}${chunk}` : chunk, "utf8");
				queue.push(buf);
				queuedBytes += buf.byteLength;
			});
			pump();
		},
		flush() {
			if (!useAsyncFd) {
				const { promise, resolve } = Promise.withResolvers<void>();
				drained(resolve);
				return promise;
			}
			if (queuedBytes === 0 && inFlightBytes === 0) return Promise.resolve();
			const { promise, resolve } = Promise.withResolvers<void>();
			flushWaiters.push(resolve);
			return promise;
		},
		pending: () => (useAsyncFd ? queuedBytes : (stream.writableLength ?? 0)),
		onDrain(callback) {
			if (!useAsyncFd) {
				drained(callback);
				return;
			}
			if (queuedBytes === 0 || writeError !== undefined) {
				callback();
				return;
			}
			drainWaiters.push(callback);
		},
		syncWrites(queued) {
			syncMode = true;
			return finishPendingWrites(true, queued);
		},
		dropQueued() {
			if (!useAsyncFd) return "flushed";
			return finishPendingWrites(false, "drop");
		},
		asyncWrites() {
			syncMode = false;
			needsSyncReset = false;
			syncReplayTail = "";
		},
	};
}

/**
 * Tells a stalled terminal (a reader that stopped consuming for good) from a
 * slow one draining a huge write. An episode starts once the backlog exceeds
 * `armBytes` and ends when it drains to `clearBytes`; during it, the terminal
 * counts as gone only after `stallMs` without a new low-water mark.
 */
export class StallWatchdog {
	#armed = false;
	#lowWater = Number.POSITIVE_INFINITY;
	#since = 0;

	constructor(
		readonly armBytes = 64 * 1024 * 1024,
		readonly clearBytes = 256 * 1024,
		readonly stallMs = 60_000,
	) {}

	/** An episode is running: keep sampling until it ends. */
	get armed(): boolean {
		return this.#armed;
	}

	/** Feed the backlog at `now`; true once the terminal stalled. */
	sample(pending: number, now: number): boolean {
		if (!this.#armed) {
			if (pending <= this.armBytes) return false;
			this.#armed = true;
			this.#lowWater = pending;
			this.#since = now;
			return false;
		}
		if (pending <= this.clearBytes) {
			this.reset();
			return false;
		}
		if (pending < this.#lowWater) {
			this.#lowWater = pending;
			this.#since = now;
			return false;
		}
		return now - this.#since >= this.stallMs;
	}

	reset(): void {
		this.#armed = false;
		this.#lowWater = Number.POSITIVE_INFINITY;
		this.#since = 0;
	}
}
