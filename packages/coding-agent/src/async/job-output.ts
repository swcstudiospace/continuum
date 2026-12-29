import type { PipeStreamInfo, PipeStreams, Shell } from "@swcstudio/continuum-natives";
import { sanitizeText } from "@swcstudio/continuum-utils";
import { replaceTabs } from "../utils/text-width";
import type { AsyncJob } from "./job-manager";
import {
	type Break,
	type Returned,
	BREAK,
	first as firstKernel,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

export type JobOutputKind = "output" | "pipe" | "file";

export interface JobOutputStreamInfo {
	readonly id: number;
	readonly kind: JobOutputKind;
	readonly label: string;
	readonly lines: number;
	readonly partial: boolean;
	readonly firstKeptLine: number;
	readonly bytes: number;
	readonly open: boolean;
	readonly binary: boolean;
	readonly modified?: number;
	readonly replacedBy?: number;
}
export interface JobOutputReadRequest {
	readonly from: number;
	readonly max: number;
	readonly newest?: boolean;
}
export interface JobOutputLines {
	readonly from: number;
	readonly lines: readonly string[];
	readonly clipped: readonly number[];
	readonly firstKeptLine: number;
	readonly total: number;
	readonly partial: boolean;
	readonly open: boolean;
	readonly binary: boolean;
}
export interface JobOutputSet {
	list(): Promise<readonly JobOutputStreamInfo[]>;
	readLines(streamId: number, request: JobOutputReadRequest): Promise<JobOutputLines | undefined>;
}
export interface JobOutputSource extends JobOutputStreamInfo {
	readonly jobId: string;
	readonly generation: number;
	readonly uri: string;
	readLines(from: number, max: number, options?: { newest?: boolean }): Promise<JobOutputLines | undefined>;
}
export interface JobResultTail {
	readonly streamId: number;
	readonly uri: string;
	readonly from: number;
	readonly lines: readonly string[];
	readonly fragment?: string;
	/** True when `uri` points at a saved artifact that outlives the job row. */
	readonly spilled?: boolean;
}
export const RESULT_TAIL_LINES = 20;
const RETAINED_BYTES = 1024 * 1024;

type Sanitizer = (text: string) => string;

function normalize(text: string, sanitize?: Sanitizer): string {
	let line = sanitize ? sanitize(text) : text;
	if (line.includes("\x1b")) line = Bun.stripANSI(line);
	if (line.endsWith("\r")) line = line.slice(0, -1);
	return replaceTabs(sanitizeText(line.slice(line.lastIndexOf("\r") + 1))).replaceAll("\n", " ");
}

export function jobStreamUri(jobId: string, streamId: number): string {
	return `proc://${jobId}/streams/${streamId}`;
}

export async function jobOutputSources(
	job: Pick<AsyncJob, "id" | "generation" | "outputs">,
): Promise<JobOutputSource[]> {
	const { outputs, id: jobId, generation } = job;
	if (!outputs) return [];
	return (await outputs.list()).map(info => ({
		...info,
		jobId,
		generation,
		uri: jobStreamUri(jobId, info.id),
		readLines: (from, max, options) => outputs.readLines(info.id, { from, max, ...options }),
	}));
}

/**
 * The stream a job result or `wait` tail shows unasked: the job's own output, else the oldest
 * redirected file with unread lines. Never a pipe: its bytes are one stage's input to the next,
 * which the job may filter precisely to keep out of its output. Pipes are read by URI only.
 */
export function primaryOutputSource(
	sources: readonly JobOutputSource[],
	after: (streamId: number) => number,
): JobOutputSource | undefined {
	let best: JobOutputSource | undefined;
	{
		const walked = firstKernel(sources, (source): Returned<JobOutputSource | undefined> | undefined => {
			if (source.kind === "pipe" || source.binary) return;
			if (source.lines <= after(source.id) || source.firstKeptLine > source.lines) return;
			if (source.id === 0) return returning(source);
			if (!best || source.id < best.id) best = source;
		});
		if (walked) return walked.value;
	}
	return best;
}

/** A bounded UTF-8 ring. LF counts survive byte eviction, even if a single line exceeds the whole ring. */
export class LineJournal {
	#ring = Buffer.alloc(0);
	#head = 0;
	#length = 0;
	#bytes = 0;
	#lines = 0;
	#retainedLF = 0;
	#cutHead = false;
	#fragment = false;
	#highSurrogate = "";
	#open = true;
	#binary = false;
	#modified?: number;

	push(chunk: string): void {
		if (!chunk || !this.#open) return;
		this.#modified = Date.now();
		if (this.#highSurrogate) {
			chunk = this.#highSurrogate + chunk;
			this.#highSurrogate = "";
		}
		const last = chunk.charCodeAt(chunk.length - 1);
		if (last >= 0xd800 && last <= 0xdbff) {
			// A string producer may split a surrogate pair even though the underlying stream is valid UTF-8.
			this.#highSurrogate = chunk.slice(-1);
			chunk = chunk.slice(0, -1);
			if (!chunk) return;
		}
		this.#binary ||= chunk.includes("\0");
		this.#fragment = !chunk.endsWith("\n");
		const size = Buffer.byteLength(chunk);
		const previousBytes = this.#bytes;
		const previousLines = this.#lines;
		this.#bytes += size;
		{
			let i = chunk.indexOf("\n");
			const spin = (budget: number): Break | undefined => {
				if (!(i >= 0)) return BREAK;
				this.#lines++;
				i = chunk.indexOf("\n", i + 1);
				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		// Encode only the retained suffix (plus one byte of preceding context).
		const data = Buffer.from(chunk.length > RETAINED_BYTES + 1 ? chunk.slice(-RETAINED_BYTES - 1) : chunk);
		if (size >= RETAINED_BYTES) {
			const start = data.length - RETAINED_BYTES;
			this.#cutHead = start > 0 ? data[start - 1] !== 10 : previousBytes > 0 && this.#byte(this.#length - 1) !== 10;
			if (this.#ring.length !== RETAINED_BYTES) this.#ring = Buffer.allocUnsafe(RETAINED_BYTES);
			data.copy(this.#ring, 0, start);
			this.#head = 0;
			this.#length = RETAINED_BYTES;
			this.#retainedLF = this.#countLF(this.#ring);
			return;
		}
		const capacity = Math.min(RETAINED_BYTES, this.#length + size);
		if (this.#ring.length < capacity) {
			const grown = Buffer.allocUnsafe(Math.min(RETAINED_BYTES, Math.max(256, capacity, this.#ring.length * 2)));
			const contiguous = Math.min(this.#length, this.#ring.length - this.#head);
			this.#ring.copy(grown, 0, this.#head, this.#head + contiguous);
			this.#ring.copy(grown, contiguous, 0, this.#length - contiguous);
			this.#ring = grown;
			this.#head = 0;
		}
		const drop = this.#length + size - capacity;
		if (drop > 0) {
			this.#cutHead = this.#byte(drop - 1) !== 10;
			{
				let cursor = 0;
				const spin2 = (i: number, budget2: number): Break | undefined => {
					if (!(i < drop)) return BREAK;
					if (this.#byte(i) === 10) this.#retainedLF--;
					if (budget2 === 0) {
						cursor = i + 1;
						return;
					}
					return spin2(i + 1, budget2 - 1);
				};
				unfold(() => spin2(cursor, 64));
			}
			this.#head = (this.#head + drop) % this.#ring.length;
			this.#length -= drop;
		}
		const writeAt = (this.#head + this.#length) % this.#ring.length;
		const written = data.copy(this.#ring, writeAt);
		if (written < size) data.copy(this.#ring, 0, written);
		this.#length += size;
		this.#retainedLF += this.#lines - previousLines;
	}

	#countLF(bytes: Buffer): number {
		let lines = 0;
		{
			let i = bytes.indexOf(10);
			const spin3 = (budget3: number): Break | undefined => {
				if (!(i >= 0)) return BREAK;
				lines++;
				i = bytes.indexOf(10, i + 1);
				return budget3 === 0 ? undefined : spin3(budget3 - 1);
			};
			unfold(() => spin3(64));
		}
		return lines;
	}
	#byte(offset: number): number {
		return this.#ring[(this.#head + offset) % this.#ring.length];
	}

	end(): void {
		if (this.#highSurrogate) {
			const modified = this.#modified;
			this.#highSurrogate = "";
			this.push("�");
			this.#modified = modified;
		}
		this.#open = false;
	}

	info(): JobOutputStreamInfo {
		return {
			id: 0,
			kind: "output",
			label: "output",
			bytes: this.#bytes,
			modified: this.#modified,
			lines: this.#lines + Number(!this.#open && this.#fragment),
			partial: this.#open && (this.#fragment || Boolean(this.#highSurrogate)),
			firstKeptLine: this.#lines - this.#retainedLF + 1 + Number(this.#cutHead),
			open: this.#open,
			binary: this.#binary,
		};
	}

	readLines(request: JobOutputReadRequest, sanitize?: Sanitizer): JobOutputLines {
		const { lines: total, firstKeptLine, open, partial, binary } = this.info();
		const from = Math.max(request.from, firstKeptLine, request.newest ? total - request.max + 1 : 1);
		const lines: string[] = [];
		const page = { from, lines, clipped: [], firstKeptLine, total, partial, open, binary };
		if (binary || from > total || request.max <= 0) return page;
		let number = firstKeptLine - Number(this.#cutHead);
		let start = 0;
		// In the common tail read, seek from the end rather than scanning a MiB of old progress on every wait.
		if (from > firstKeptLine && this.#lines + 1 - from < from - firstKeptLine) {
			let next = this.#lines + 1;
			{
				let cursor2 = this.#length - 1;
				const spin4 = (i: number, budget4: number): Break | undefined => {
					if (!(i >= 0)) return BREAK;
					if (this.#byte(i) !== 10 || next-- !== from) {
						if (budget4 === 0) {
							cursor2 = i - 1;
							return;
						}
						return spin4(i - 1, budget4 - 1);
					}
					start = i + 1;
					number = from;
					return BREAK;
				};
				unfold(() => spin4(cursor2, 64));
			}
		}
		{
			let cursor3 = start;
			const spin5 = (end: number, budget5: number): Break | undefined => {
				if (!(end <= this.#length)) return BREAK;
				if (end !== this.#length && this.#byte(end) !== 10) {
					if (budget5 === 0) {
						cursor3 = end + 1;
						return;
					}
					return spin5(end + 1, budget5 - 1);
				}
				if (number >= from) {
					const at = (this.#head + start) % this.#ring.length;
					const len = end - start;
					const first = this.#ring.subarray(at, at + len);
					const text =
						first.length === len
							? first.toString()
							: Buffer.concat([first, this.#ring.subarray(0, len - first.length)]).toString();
					lines.push(normalize(text, sanitize));
				}
				if (++number > total || lines.length === request.max) return BREAK;
				start = end + 1;

				if (budget5 === 0) {
					cursor3 = end + 1;
					return;
				}
				return spin5(end + 1, budget5 - 1);
			};
			unfold(() => spin5(cursor3, 64));
		}
		return page;
	}
}

function streamInfo(info: PipeStreamInfo, sanitize?: Sanitizer): JobOutputStreamInfo {
	const label =
		info.kind === "output" ? "output" : info.kind === "file" ? info.consumer : `${info.producer} → ${info.consumer}`;
	return {
		id: info.id,
		kind: info.kind,
		label: normalize(label, sanitize),
		bytes: info.total,
		open: info.open,
		lines: info.lines,
		partial: info.partial,
		binary: info.binary,
		firstKeptLine: info.firstKeptLine,
		modified: info.total > 0 ? info.modified : undefined,
		replacedBy: info.replacedBy,
	};
}

function outputSet(
	primary: LineJournal | undefined,
	native: () => PipeStreams | null | undefined,
	sanitize?: Sanitizer,
): JobOutputSet {
	return {
		async list() {
			const list = (await native()?.scan())?.map(info => streamInfo(info, sanitize)) ?? [];
			if (primary) list.unshift(primary.info());
			return list;
		},
		async readLines(id, request) {
			if (primary && id === 0) return primary.readLines(request, sanitize);
			const result = await native()?.readLines(id, { ...request, maxLineBytes: RETAINED_BYTES });
			return result
				? { ...result, lines: result.binary ? [] : result.lines.map(line => normalize(line, sanitize)) }
				: undefined;
		},
	};
}

export function shellJobOutputs(shell: Shell, token: number, sanitize?: Sanitizer): JobOutputSet {
	return outputSet(undefined, () => shell.jobStreams(token), sanitize);
}

export function runJobOutputs(
	primary: LineJournal | undefined,
	streams: PipeStreams | undefined,
	sanitize?: Sanitizer,
): JobOutputSet {
	return outputSet(primary, () => streams, sanitize);
}
