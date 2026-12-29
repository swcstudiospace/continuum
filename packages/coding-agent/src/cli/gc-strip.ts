/**
 * Provider replay data stripping for idle session transcripts (`continuum gc --strip`).
 *
 * Assistant turns persist state only their provider can read back, so a
 * resumed turn replays natively: signed or encrypted reasoning, the verbatim
 * wire response kept for prompt caching, request controls, uploaded-file
 * references. Once a transcript has sat idle past every provider's cache and
 * response retention, that state is dead weight. {@link stripRecord} removes
 * it, leaving each turn as one recorded by another model, which every provider
 * already replays (reasoning as plain text, or not at all), so the session
 * stays resumable on any model.
 *
 * Kept on purpose:
 * - The latest replay turn, verbatim: the run of assistant responses that ends
 *   the latest surviving assistant turn, joined by tool results or adjacency as
 *   a provider's message list joins them. Providers validate that run as one
 *   assistant message, so a resumed turn that continues its tool loop must
 *   replay each response's reasoning unmodified.
 * - Replay state that carries context found nowhere else: reasoning source
 *   markers ({@link isReasoningSourceSignature}, also the one a
 *   `reasoning_details` envelope carries), text signatures (OpenAI
 *   message phase), Anthropic message controls and native compaction blocks,
 *   OpenAI snapshot histories, and compaction entries (an OpenAI remote
 *   compaction's stored summary is a placeholder for its encrypted history).
 *
 * A rewrite keeps every line without replay data byte for byte (the title slot
 * included) and the transcript's timestamps.
 */
import type { BigIntStats } from "node:fs";
import * as fsSync from "node:fs";
import * as fs from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { AgentMessage } from "@swcstudio/continuum-agent-core";
import type { ProviderPayload } from "@swcstudio/continuum-ai";
import { isReplayTurnBoundary, isSurvivingAssistant } from "@swcstudio/continuum-ai/providers/transform-messages";
import {
	isReasoningSourceSignature,
	parseReasoningDetailsSignature,
} from "@swcstudio/continuum-ai/utils/reasoning-source";
import { isRecord, readLines, tryParseJson } from "@swcstudio/continuum-utils";
import { convertMessagesForContextView } from "../session/messages";
import { buildSessionContext } from "../session/session-context";
import type { FileEntry, RawFileEntry, SessionEntry } from "../session/session-entries";
import { migrateToCurrentVersion } from "../session/session-migrations";
import { type FileSessionStorage, sessionStagingPath } from "../session/session-storage";
import { emit, end, generateAsync } from "@swcstudio/continuum-kernel/generate";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	forAwait,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

const GZIP_SUFFIX = ".gz";
/** Keys only replay data uses: a line without one has nothing to strip. */
const REPLAY_KEY_RE =
	/"(?:providerPayload|requestControls|inputTransformations|thinkingSignature|itemId|redactedThinking|thoughtSignature|partialArgs|streamIndex|providerFile)"/;
const NEWLINE = new Uint8Array([0x0a]);
const WRITE_CHUNK_BYTES = 1 << 20;
const FILE_PERMISSION_MASK = 0o7777n;
/** Carries a message entry's physical JSONL line index through context rebuilding. */
const LINE_INDEX = Symbol("lineIndex");

type TaggedMessage = AgentMessage & { [LINE_INDEX]?: number };

/** What stripping one transcript removes, planned against the file as it was at `stat`. */
export interface StripPlan {
	file: string;
	stat: BigIntStats;
	/** Line indices whose replay data is removed. */
	strip: ReadonlySet<number>;
	/** Records that lose replay data. */
	records: number;
	/** JSONL bytes removed; uncompressed for an archived `.jsonl.gz`. */
	bytes: number;
}

/**
 * Whether `payload` caches the wire form of content its turn already holds,
 * which replay rebuilds from the content when it is absent. An OpenAI history
 * without `dt` is a snapshot that replaces the whole input, so it stays.
 */
function isContentCache(payload: unknown): boolean {
	if (!isRecord(payload)) return false;
	switch (payload.type) {
		case "openaiResponsesHistory" satisfies ProviderPayload["type"]:
			return payload.dt === true;
		case "cursorHistory" satisfies ProviderPayload["type"]:
		// Written by the removed Factory Droid Gemini transport; nothing replays it now.
		case "geminiNativeContent":
			return true;
		default:
			return false;
	}
}

/** Delete `keys` from `target`; whether any was present. */
function drop(target: Record<string, unknown>, keys: readonly string[]): boolean {
	let dropped = false;
	each(keys, key => {
		if (!Object.hasOwn(target, key)) return;
		delete target[key];
		dropped = true;
	});
	return dropped;
}

function hasImageSource(block: Record<string, unknown>): boolean {
	return (
		(typeof block.data === "string" && block.data.length > 0) ||
		(typeof block.url === "string" && block.url.length > 0)
	);
}

function stripBlock(block: Record<string, unknown>): boolean {
	switch (block.type) {
		case "thinking": {
			const signature = block.thinkingSignature;
			if (typeof signature !== "string" || isReasoningSourceSignature(signature)) return drop(block, ["itemId"]);
			// A `reasoning_details` envelope reduces to the reasoning field marker it carries.
			const field = parseReasoningDetailsSignature(signature)?.field;
			if (field) block.thinkingSignature = field;
			else delete block.thinkingSignature;
			drop(block, ["itemId"]);
			return true;
		}
		case "toolCall":
			// `partialArgs`/`streamIndex`: streaming state an interrupted openai-completions stream left behind.
			return drop(block, ["thoughtSignature", "partialArgs", "streamIndex"]);
		case "image":
			return hasImageSource(block) && drop(block, ["providerFile"]);
		default:
			return false;
	}
}

/**
 * Remove provider replay data from one parsed session record, in place.
 * Returns whether anything was removed; records other than messages are never touched.
 */
function stripRecord(record: unknown): boolean {
	if (!isRecord(record) || record.type !== "message" || !isRecord(record.message)) return false;
	const message = record.message;
	let changed = false;
	if (message.role === "assistant") {
		if (isContentCache(message.providerPayload)) changed = drop(message, ["providerPayload"]);
		changed = drop(message, ["requestControls", "inputTransformations"]) || changed;
	}
	if (!Array.isArray(message.content)) return changed;
	// Redacted thinking is nothing but the encrypted reasoning.
	const content = message.content.filter(block => !isRecord(block) || block.type !== "redactedThinking");
	if (content.length !== message.content.length) {
		message.content = content;
		changed = true;
	}
	each(content, block => {
		if (isRecord(block)) changed = stripBlock(block) || changed;
	});
	return changed;
}

function parseRecord(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		// A malformed line is kept as it is.
		return undefined;
	}
}

/**
 * Parse a JSONL line into a {@link FileEntry} tagged with its physical line
 * index for {@link buildSessionContext}.
 */
function parseFileEntry(text: string, index: number): FileEntry | undefined {
	const entry = tryParseJson<RawFileEntry>(text);
	if (!isRecord(entry) || typeof entry.type !== "string" || entry.type === "title") return undefined;
	if (entry.type === "message") {
		const message: unknown = entry.message;
		if (!isRecord(message) || typeof message.role !== "string") return undefined;
		if (message.role === "assistant" && !Array.isArray(message.content)) return undefined;
		if (message.role === "toolResult" && typeof message.toolName !== "string") message.toolName = "";
		(entry.message as TaggedMessage)[LINE_INDEX] = index;
	}
	return entry;
}

/**
 * Line indices belonging to the latest replay turn on the active branch, as
 * {@link buildSessionContext} and {@link convertMessagesForContextView} rebuild
 * it on resume: the run of surviving assistant responses joined only by tool
 * results that ends at the last surviving assistant response. Undefined when a
 * message in that run lost its physical line index, so the caller fails closed.
 */
function protectedTurnLines(entries: SessionEntry[]): Set<number> | undefined {
	const keep = new Set<number>();
	if (entries.length === 0) return keep;
	const context = buildSessionContext(entries, undefined, undefined, {
		maxFrameDataBytes: 0,
	});
	const converted = convertMessagesForContextView(context.messages);
	const lastAssistant = converted.findLastIndex(
		({ message }) => message.role === "assistant" && isSurvivingAssistant(message),
	);
	if (lastAssistant < 0) return keep;
	let firstAssistant = lastAssistant;
	{
		let cursor = lastAssistant - 1;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const { message } = converted[i]!;
			if (message.role === "assistant") {
				if (isSurvivingAssistant(message)) firstAssistant = i;
			} else if (message.role === "toolResult") {
				{
					if (budget === 0) {
						cursor = i - 1;
						return;
					}
					return spin(i - 1, budget - 1);
				}
			} else if (isReplayTurnBoundary(message)) {
				return BREAK;
			}

			if (budget === 0) {
				cursor = i - 1;
				return;
			}
			return spin(i - 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	let turnEnd = lastAssistant;
	{
		const spin2 = (budget2: number): Break | undefined => {
			if (!(turnEnd + 1 < converted.length && converted[turnEnd + 1]!.message.role === "toolResult")) return BREAK;
			turnEnd += 1;

			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	{
		let cursor2 = firstAssistant;
		const spin3 = (i: number, budget3: number): Returned<Set<number> | undefined> | Break | undefined => {
			if (!(i <= turnEnd)) return BREAK;
			const { message, sourceIndex } = converted[i]!;
			if (message.role !== "assistant" && message.role !== "toolResult") {
				if (budget3 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin3(i + 1, budget3 - 1);
			}
			if (message.role === "assistant" && !isSurvivingAssistant(message)) {
				if (budget3 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin3(i + 1, budget3 - 1);
			}
			const lineIndex = (context.messages[sourceIndex] as TaggedMessage | undefined)?.[LINE_INDEX];
			if (lineIndex === undefined) return returning(undefined);
			keep.add(lineIndex);

			if (budget3 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin3(i + 1, budget3 - 1);
		};
		{
			const walked = unfold(() => spin3(cursor2, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return keep;
}

/** Decoded lines of a transcript, gunzipped for an archived `.jsonl.gz`. */
function transcriptLines(file: string): AsyncGenerator<{ bytes: Uint8Array; text: string }> {
	const decoder = new TextDecoder();
	let lines: AsyncIterator<Uint8Array> | undefined;
	const open = (): AsyncIterator<Uint8Array> => {
		const source = Bun.file(file).stream();
		const stream = file.endsWith(GZIP_SUFFIX) ? source.pipeThrough(new DecompressionStream("gzip")) : source;
		return readLines(stream)[Symbol.asyncIterator]();
	};
	return generateAsync(
		async () => {
			lines ??= open();
			const next = await lines.next();
			return next.done ? end() : emit({ bytes: next.value, text: decoder.decode(next.value) });
		},
		() => lines?.return?.(),
	);
}

/**
 * Plan stripping `file`. Undefined when it was modified after `idleBeforeMs`,
 * is not a regular file with a single link (a rename would split the links),
 * or carries no replay data outside its latest replay turn.
 */
export async function planStrip(file: string, idleBeforeMs: number): Promise<StripPlan | undefined> {
	const stat = await fs.lstat(file, { bigint: true });
	if (!stat.isFile() || stat.nlink !== 1n || Number(stat.mtimeMs) > idleBeforeMs) return undefined;
	const fileEntries: FileEntry[] = [];
	const candidates: Array<{ index: number; byteLength: number; record: Record<string, unknown> }> = [];
	let index = -1;

	await forAwait(transcriptLines(file), async ({ bytes, text }) => {
		index += 1;
		const entry = parseFileEntry(text, index);
		if (!entry) return;
		fileEntries.push(entry);
		if (entry.type === "message" && REPLAY_KEY_RE.test(text)) {
			const record = parseRecord(text);
			if (isRecord(record)) candidates.push({ index, byteLength: bytes.length, record });
		}
	});
	if (candidates.length === 0) return undefined;
	migrateToCurrentVersion(fileEntries);
	const entries = fileEntries.filter((entry): entry is SessionEntry => entry.type !== "session");
	const keep = protectedTurnLines(entries);
	if (!keep) return undefined;

	const strip = new Set<number>();
	const plan: StripPlan = { file, stat, strip, records: 0, bytes: 0 };
	each(candidates, ({ index: lineIndex, byteLength, record }) => {
		if (keep.has(lineIndex) || !stripRecord(record)) return;
		strip.add(lineIndex);
		plan.records += 1;
		plan.bytes += byteLength - Buffer.byteLength(JSON.stringify(record));
	});
	return plan.records > 0 ? plan : undefined;
}

/** The planned file's lines, stripped, batched into write-sized chunks. */
function strippedChunks(plan: StripPlan): AsyncGenerator<Buffer> {
	const lines = transcriptLines(plan.file);
	const parts: Uint8Array[] = [];
	let size = 0;
	let index = -1;
	const flush = () => {
		const chunk = Buffer.concat(parts, size);
		parts.length = 0;
		size = 0;
		return emit(chunk);
	};
	return generateAsync(
		async () => {
			const next = await lines.next();
			if (next.done) return size > 0 ? flush() : end();
			const { bytes, text } = next.value;
			index += 1;
			const record = plan.strip.has(index) ? parseRecord(text) : undefined;
			const line = stripRecord(record) ? Buffer.from(JSON.stringify(record)) : bytes;
			parts.push(line, NEWLINE);
			size += line.length + 1;
			return size < WRITE_CHUNK_BYTES ? undefined : flush();
		},
		() => lines.return(undefined),
	);
}

/** The planned file is still the one scanned: same inode, size, and mtime, and still its only link. */
function unchangedSincePlan(plan: StripPlan): boolean {
	const current = fsSync.lstatSync(plan.file, { bigint: true });
	return (
		current.ino === plan.stat.ino &&
		current.nlink === 1n &&
		current.size === plan.stat.size &&
		current.mtimeNs === plan.stat.mtimeNs &&
		current.mode === plan.stat.mode
	);
}

/** `fs.utimes` seconds for a nanosecond timestamp, to the microsecond. */
function utimeSeconds(ns: bigint): number {
	return Number(ns / 1000n) / 1e6;
}

/**
 * Replace the planned transcript with its stripped copy, staged beside it with
 * the original's timestamps. A `.jsonl` transcript is swapped under the session
 * publish lock that serializes appends. Returns false, replacing nothing, when
 * the file changed since it was planned.
 *
 * @throws When the copy cannot be written or a writer holds the publish lock.
 */
export async function applyStrip(plan: StripPlan, storage: FileSessionStorage): Promise<boolean> {
	const staged = sessionStagingPath(plan.file);
	const mode = Number(plan.stat.mode & FILE_PERMISSION_MASK);
	try {
		const handle = await fs.open(staged, "wx", mode);
		try {
			await handle.chmod(mode);
		} catch (error) {
			await handle.close();
			throw error;
		}
		const sink = handle.createWriteStream();
		if (plan.file.endsWith(GZIP_SUFFIX)) await pipeline(strippedChunks(plan), createGzip({ level: 9 }), sink);
		else await pipeline(strippedChunks(plan), sink);
		await fs.utimes(staged, utimeSeconds(plan.stat.atimeNs), utimeSeconds(plan.stat.mtimeNs));
		if (!plan.file.endsWith(GZIP_SUFFIX)) {
			return storage.replaceSessionFileSync(plan.file, staged, () => unchangedSincePlan(plan));
		}
		// No process appends to an archive.
		if (!unchangedSincePlan(plan)) return false;
		fsSync.renameSync(staged, plan.file);
		return true;
	} finally {
		// Gone after a publish; otherwise the unpublished copy.
		await fs.rm(staged, { force: true });
	}
}
