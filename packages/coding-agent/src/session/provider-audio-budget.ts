import type { Context, Message, Model, TextContent } from "@swcstudio/continuum-ai";
import { decodeDataUri } from "@swcstudio/continuum-ai/providers/openai-data-uri";
import { modelSupportsVideoRead } from "@swcstudio/continuum-ai/providers/openai-shared";
import { getOpenAIResponsesHistoryItems } from "@swcstudio/continuum-ai/utils";
import { isUnresolvedBlobRef } from "@swcstudio/continuum-ai/utils/blob-ref";
import { resolveDecodedAudioBudget } from "@swcstudio/continuum-catalog/compat/request-size";
import { isRecord } from "@swcstudio/continuum-utils";
import { MAX_AUDIO_DURATION_SEC, readMp4DurationSeconds, readWavLayout } from "../utils/audio";
import { DEFAULT_EVICTION_STEP_PERCENT, steppedExcess } from "./provider-image-budget";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Sample rate the Responses wire assumes for headerless `audio/pcm` without one (`convertResponsesInputAudio`). */
const DEFAULT_PCM_SAMPLE_RATE = 16_000;
/** 3 KiB of decoded header bytes — past leading `LIST`/`bext` chunks in WAV or `ftyp`+`moov/mvhd` in faststart M4A. */
const HEADER_BASE64_CHARS = 4096;

type AudioOmissionReason = "limit" | "oversize";

type RecordingSite =
	| { kind: "block"; blockIndex: number }
	| { kind: "soundtrack" }
	| { kind: "replay"; itemIndex: number; partIndex: number }
	| { kind: "replaySoundtrack"; itemIndex: number };

interface Recording {
	messageIndex: number;
	site: RecordingSite;
	bytes: number;
	/** Charged from an upper-bound estimate, not a probed/header length: never judged `oversize`. */
	estimated: boolean;
	durationSeconds?: number;
	sourcePath?: string;
}

interface VideoReadCall {
	source: string;
	seconds?: number;
}

function formatAudioOmission(
	reason: AudioOmissionReason,
	durationSeconds: number | undefined,
	sourcePath: string | undefined,
): string {
	const why = reason === "oversize" ? "recording exceeds the provider audio limit" : "provider audio limit";
	let text = `[audio omitted: ${why}`;
	if (durationSeconds !== undefined && Number.isFinite(durationSeconds) && durationSeconds > 0) {
		text += `; ${durationSeconds >= 1 ? `${Math.round(durationSeconds)}s` : "<1s"}`;
	}
	if (sourcePath) text += `; source: ${sourcePath}`;
	return `${text}]`;
}

function payloadSeconds(
	base64: string,
	mimeType: string,
	pcmSampleRate: number | undefined,
): { seconds: number; estimated: boolean } {
	const bytes = Math.floor((base64.length * 3) / 4);
	if (mimeType.split(";")[0]!.trim().toLowerCase() === "audio/pcm") {
		return { seconds: bytes / (2 * (pcmSampleRate ?? DEFAULT_PCM_SAMPLE_RATE)), estimated: false };
	}
	const header = Buffer.from(base64.slice(0, HEADER_BASE64_CHARS), "base64");
	const wav = readWavLayout(header);
	if (wav && wav.byteRate > 0) {
		const available = wav.dataOffset < 0 ? bytes : bytes - wav.dataOffset;
		const dataBytes = wav.dataSize > 0 ? Math.min(wav.dataSize, available) : available;
		return { seconds: Math.max(0, dataBytes) / wav.byteRate, estimated: false };
	}
	const mp4Seconds = readMp4DurationSeconds(header);
	if (mp4Seconds !== undefined) return { seconds: mp4Seconds, estimated: false };
	return { seconds: MAX_AUDIO_DURATION_SEC, estimated: true };
}

function recordVideoReadCall(
	map: Map<string, VideoReadCall>,
	id: unknown,
	video: unknown,
	start: unknown,
	end: unknown,
): void {
	if (typeof id !== "string") return;
	const vid = typeof video === "string" ? video : "?";
	const startSec = typeof start === "number" && Number.isFinite(start) ? start : 0;
	const hasEnd = typeof end === "number" && Number.isFinite(end) && end > startSec;
	map.set(id, {
		source: hasEnd ? `video ${vid} ${startSec}s–${end}s` : `video ${vid}`,
		seconds: hasEnd ? end - startSec : undefined,
	});
}

function collectRecordings(
	context: Context,
	model: Model,
	bytesPerSecond: number,
): { recordings: Recording[]; total: number } {
	const recordings: Recording[] = [];
	let total = 0;
	const add = (
		messageIndex: number,
		site: RecordingSite,
		length: { seconds: number; estimated: boolean },
		durationSeconds: number | undefined,
		sourcePath?: string,
	) => {
		const bytes = Math.ceil(length.seconds * bytesPerSecond);
		total += bytes;
		recordings.push({ messageIndex, site, bytes, estimated: length.estimated, durationSeconds, sourcePath });
	};
	const sendsSoundtracks = modelSupportsVideoRead(model);
	const videoReads = new Map<string, VideoReadCall>();
	const addSoundtrack = (messageIndex: number, site: RecordingSite, audioUrl: unknown, callId: unknown) => {
		const audio = sendsSoundtracks && typeof audioUrl === "string" ? decodeDataUri(audioUrl) : undefined;
		if (!audio) return;
		const call = typeof callId === "string" ? videoReads.get(callId) : undefined;
		const raw = payloadSeconds(audio.data, audio.mimeType, undefined);
		const length = raw.estimated && call?.seconds !== undefined ? { seconds: call.seconds, estimated: true } : raw;
		const durationSeconds = length.estimated || length.seconds === call?.seconds ? undefined : length.seconds;
		add(messageIndex, site, length, durationSeconds, call?.source);
	};

	{
		let cursor = 0;
		const spin4 = (messageIndex: number, budget2: number): Break | undefined => {
			if (!(messageIndex < context.messages.length)) return BREAK;
			const message = context.messages[messageIndex]!;
			if (message.role === "assistant") {
				each(message.content, block => {
					if (block.type !== "toolCall" || block.providerMetadata?.type !== "video_read") return;
					const { videoId, fileId, startSeconds, endSeconds } = block.providerMetadata;
					recordVideoReadCall(videoReads, block.id, videoId ?? fileId, startSeconds, endSeconds);
				});
				{
					if (budget2 === 0) {
						cursor = messageIndex + 1;
						return;
					}
					return spin4(messageIndex + 1, budget2 - 1);
				}
			}
			const replayItems =
				message.role === "user" || message.role === "developer"
					? getOpenAIResponsesHistoryItems(message.providerPayload, model.provider)
					: undefined;
			if (replayItems) {
				{
					let cursor2 = 0;
					const spin2 = (itemIndex: number, budget3: number): Break | undefined => {
						if (!(itemIndex < replayItems.length)) return BREAK;
						const item = replayItems[itemIndex]!;
						if (item.type === "video_read_call") {
							recordVideoReadCall(
								videoReads,
								item.call_id,
								item.video_id ?? item.file_id,
								item.start_seconds,
								item.end_seconds,
							);
						} else if (item.type === "video_read_call_output" && isRecord(item.output)) {
							addSoundtrack(
								messageIndex,
								{ kind: "replaySoundtrack", itemIndex },
								isRecord(item.output.audio) ? item.output.audio.audio_url : undefined,
								item.call_id,
							);
						} else if (Array.isArray(item.content)) {
							const parts: readonly unknown[] = item.content;
							{
								let cursor3 = 0;
								const spin = (partIndex: number, budget4: number): Break | undefined => {
									if (!(partIndex < parts.length)) return BREAK;
									const part = parts[partIndex];
									if (!isRecord(part) || part.type !== "input_audio" || typeof part.audio_url !== "string") {
										if (budget4 === 0) {
											cursor3 = partIndex + 1;
											return;
										}
										return spin(partIndex + 1, budget4 - 1);
									}
									const audio = decodeDataUri(part.audio_url);
									if (!audio) {
										if (budget4 === 0) {
											cursor3 = partIndex + 1;
											return;
										}
										return spin(partIndex + 1, budget4 - 1);
									}
									const rate =
										isRecord(part.format) && typeof part.format.sample_rate === "number"
											? part.format.sample_rate
											: undefined;
									const length = payloadSeconds(audio.data, audio.mimeType, rate);
									add(
										messageIndex,
										{ kind: "replay", itemIndex, partIndex },
										length,
										length.estimated ? undefined : length.seconds,
									);

									if (budget4 === 0) {
										cursor3 = partIndex + 1;
										return;
									}
									return spin(partIndex + 1, budget4 - 1);
								};
								unfold(() => spin(cursor3, 64));
							}
						}

						if (budget3 === 0) {
							cursor2 = itemIndex + 1;
							return;
						}
						return spin2(itemIndex + 1, budget3 - 1);
					};
					unfold(() => spin2(cursor2, 64));
				}
				{
					if (budget2 === 0) {
						cursor = messageIndex + 1;
						return;
					}
					return spin4(messageIndex + 1, budget2 - 1);
				}
			}
			if (Array.isArray(message.content)) {
				const content = message.content;
				{
					let cursor4 = 0;
					const spin3 = (blockIndex: number, budget5: number): Break | undefined => {
						if (!(blockIndex < content.length)) return BREAK;
						const block = content[blockIndex]!;
						if (block.type !== "audio" || isUnresolvedBlobRef(block.data)) {
							if (budget5 === 0) {
								cursor4 = blockIndex + 1;
								return;
							}
							return spin3(blockIndex + 1, budget5 - 1);
						}
						const probed = block.durationSeconds;
						const length =
							probed !== undefined && Number.isFinite(probed) && probed > 0
								? { seconds: probed, estimated: false }
								: payloadSeconds(block.data, block.mimeType, block.format?.sampleRate);
						add(
							messageIndex,
							{ kind: "block", blockIndex },
							length,
							length.estimated ? undefined : length.seconds,
							block.sourcePath,
						);

						if (budget5 === 0) {
							cursor4 = blockIndex + 1;
							return;
						}
						return spin3(blockIndex + 1, budget5 - 1);
					};
					unfold(() => spin3(cursor4, 64));
				}
			}
			if (message.role === "toolResult" && message.providerMetadata?.type === "video_read") {
				const output = message.providerMetadata.output;
				addSoundtrack(
					messageIndex,
					{ kind: "soundtrack" },
					typeof output === "object" ? output.audio?.audio_url : undefined,
					message.toolCallId,
				);
			}

			if (budget2 === 0) {
				cursor = messageIndex + 1;
				return;
			}
			return spin4(messageIndex + 1, budget2 - 1);
		};
		unfold(() => spin4(cursor, 64));
	}
	return { recordings, total };
}

function chooseEvictions(
	recordings: readonly Recording[],
	budget: number,
	evictionStepPercent: number,
): Array<AudioOmissionReason | undefined> {
	const reasons: Array<AudioOmissionReason | undefined> = [];
	let kept = 0;
	let newestIndex = -1;
	{
		let i = 0;
		const spin5 = (budget6: number): Break | undefined => {
			if (!(i < recordings.length)) return BREAK;
			const recording = recordings[i]!;
			if (!recording.estimated && recording.bytes > budget) {
				reasons[i] = "oversize";
			} else {
				kept += recording.bytes;
				newestIndex = i;
			}

			i++;
			return budget6 === 0 ? undefined : spin5(budget6 - 1);
		};
		unfold(() => spin5(64));
	}
	if (kept <= budget) return reasons;
	const target = Math.max(0, kept - steppedExcess(kept - budget, budget, evictionStepPercent));
	// One eviction step in bytes (smallest non-zero excess rounds up to one step).
	const step = steppedExcess(1, budget, evictionStepPercent);
	{
		let i = 0;
		const spin6 = (budget7: number): Break | undefined => {
			if (!(i < recordings.length)) return BREAK;
			if (i === newestIndex || reasons[i] !== undefined) {
				i++;
				return budget7 === 0 ? undefined : spin6(budget7 - 1);
			}
			const recording = recordings[i]!;
			if (kept <= budget && (kept <= target || recording.bytes > step)) return BREAK;
			reasons[i] = "limit";
			kept -= recording.bytes;

			i++;
			return budget7 === 0 ? undefined : spin6(budget7 - 1);
		};
		unfold(() => spin6(64));
	}
	return reasons;
}

function rewriteMessage(message: Message, notes: ReadonlyArray<[RecordingSite, string]>): Message {
	if (message.role === "assistant") return message;
	const firstKind = notes[0]?.[0].kind;
	if (
		(firstKind === "replay" || firstKind === "replaySoundtrack") &&
		message.role !== "toolResult" &&
		message.providerPayload?.type === "openaiResponsesHistory"
	) {
		const replayNotes = new Map<number, Array<[RecordingSite, string]>>();
		each(notes, entry => {
			const site = entry[0];
			if (site.kind !== "replay" && site.kind !== "replaySoundtrack") return;
			const list = replayNotes.get(site.itemIndex);
			if (list) list.push(entry);
			else replayNotes.set(site.itemIndex, [entry]);
		});
		const items: Array<Record<string, unknown>> = [];
		let pendingNotes: Array<{ type: "input_text"; text: string }> = [];
		const flushPendingNotes = () => {
			if (pendingNotes.length === 0) return;
			items.push({ type: "message", role: "user", content: pendingNotes });
			pendingNotes = [];
		};
		const sourceItems = message.providerPayload.items;
		{
			let cursor5 = 0;
			const spin7 = (itemIndex: number, budget8: number): Break | undefined => {
				if (!(itemIndex < sourceItems.length)) return BREAK;
				const item = sourceItems[itemIndex]!;
				const isCallOutput = typeof item.type === "string" && item.type.endsWith("_call_output");
				if (!isCallOutput) flushPendingNotes();
				const itemNotes = replayNotes.get(itemIndex);
				if (!itemNotes) {
					items.push(item);
					{
						if (budget8 === 0) {
							cursor5 = itemIndex + 1;
							return;
						}
						return spin7(itemIndex + 1, budget8 - 1);
					}
				}
				const content = Array.isArray(item.content) ? [...item.content] : undefined;
				each(itemNotes, ([site, text]) => {
					if (site.kind === "replay" && content) {
						content[site.partIndex] = { type: "input_text", text };
					} else if (site.kind === "replaySoundtrack") {
						const frames = isRecord(item.output) && Array.isArray(item.output.frames) ? item.output.frames : [];
						if (frames.length === 0) {
							items.push({ ...item, output: text });
						} else {
							items.push({ ...item, output: { frames } });
							pendingNotes.push({ type: "input_text", text });
						}
					}
				});
				if (content) items.push({ ...item, content });

				if (budget8 === 0) {
					cursor5 = itemIndex + 1;
					return;
				}
				return spin7(itemIndex + 1, budget8 - 1);
			};
			unfold(() => spin7(cursor5, 64));
		}
		flushPendingNotes();
		return { ...message, providerPayload: { ...message.providerPayload, items } };
	}

	const blockNotes = new Map<number, string>();
	let soundtrackNote: string | undefined;
	each(notes, ([site, text]) => {
		if (site.kind === "block") blockNotes.set(site.blockIndex, text);
		else if (site.kind === "soundtrack") soundtrackNote = text;
	});
	const noted = (index: number): TextContent | undefined => {
		const text = blockNotes.get(index);
		return text === undefined ? undefined : { type: "text", text };
	};
	if (message.role === "toolResult") {
		const content = message.content.map((block, index) => noted(index) ?? block);
		if (soundtrackNote === undefined || message.providerMetadata?.type !== "video_read") {
			return { ...message, content };
		}
		const output = message.providerMetadata.output;
		const kept =
			typeof output === "object" && output.frames?.length
				? { output: { frames: output.frames }, note: soundtrackNote }
				: { output: soundtrackNote };
		return { ...message, content, providerMetadata: { ...message.providerMetadata, ...kept } };
	}
	if (typeof message.content === "string") return message;
	return { ...message, content: message.content.map((block, index) => noted(index) ?? block) };
}

/**
 * Drops the oldest recordings so the request's decoded audio fits the model's `decoded-audio-byte-budget`,
 * replacing each with a note naming its source. Request-time only: session history stays intact.
 */
export function clampProviderContextAudio(
	context: Context,
	model: Model,
	evictionStepPercent = DEFAULT_EVICTION_STEP_PERCENT,
): Context {
	if (!model.input.includes("audio")) return context;
	const budget = resolveDecodedAudioBudget(model);
	if (!budget) return context;
	const { recordings, total } = collectRecordings(context, model, budget.bytesPerSecond);
	if (total <= budget.byteBudget) return context;

	const reasons = chooseEvictions(recordings, budget.byteBudget, evictionStepPercent);
	const notesByMessage = new Map<number, Array<[RecordingSite, string]>>();
	{
		let cursor6 = 0;
		const spin8 = (i: number, budget9: number): Break | undefined => {
			if (!(i < recordings.length)) return BREAK;
			const reason = reasons[i];
			if (!reason) {
				if (budget9 === 0) {
					cursor6 = i + 1;
					return;
				}
				return spin8(i + 1, budget9 - 1);
			}
			const recording = recordings[i]!;
			const note = formatAudioOmission(reason, recording.durationSeconds, recording.sourcePath);
			const list = notesByMessage.get(recording.messageIndex);
			if (list) list.push([recording.site, note]);
			else notesByMessage.set(recording.messageIndex, [[recording.site, note]]);

			if (budget9 === 0) {
				cursor6 = i + 1;
				return;
			}
			return spin8(i + 1, budget9 - 1);
		};
		unfold(() => spin8(cursor6, 64));
	}
	if (notesByMessage.size === 0) return context;

	const messages = context.messages.map((message, index) => {
		const notes = notesByMessage.get(index);
		return notes ? rewriteMessage(message, notes) : message;
	});
	return { ...context, messages };
}
