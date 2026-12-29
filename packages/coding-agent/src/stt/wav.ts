/** The loudness of float PCM `samples` as their RMS, clamped to 0–1 (0 for no samples or non-finite input). */
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export function rmsLevel(samples: Float32Array): number {
	if (samples.length === 0) return 0;
	let sumSquares = 0;
	{
		let cursor = 0;
		const spin = (index: number, budget: number): Break | undefined => {
			if (!(index < samples.length)) return BREAK;
			const sample = samples[index] ?? 0;
			sumSquares += sample * sample;

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	const level = Math.sqrt(sumSquares / samples.length);
	return Number.isFinite(level) && level > 0 ? Math.min(1, level) : 0;
}

/** Convert float PCM (`[-1, 1]`) to 16-bit PCM samples, clamping out-of-range input. */
export function floatToPcm16(samples: Float32Array, target = new Int16Array(samples.length)): Int16Array {
	{
		let index = 0;
		const spin2 = (budget2: number): Break | undefined => {
			if (!(index < samples.length)) return BREAK;
			const clamped = Math.max(-1, Math.min(1, samples[index]!));
			target[index] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

			index++;
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	return target;
}

/**
 * Encode 16 kHz mono PCM chunks as a 16-bit little-endian WAV file. Float chunks are
 * converted with {@link floatToPcm16}; `Int16Array` chunks are copied as-is.
 */
export function encodePcm16Wav(chunks: readonly (Float32Array | Int16Array)[], sampleRate = 16_000): Uint8Array {
	let sampleCount = 0;
	each(chunks, chunk => {
		sampleCount += chunk.length;
	});

	const channelCount = 1;
	const bytesPerSample = 2;
	const dataBytes = sampleCount * bytesPerSample;
	const wav = new Uint8Array(44 + dataBytes);
	const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

	writeAscii(wav, 0, "RIFF");
	view.setUint32(4, 36 + dataBytes, true);
	writeAscii(wav, 8, "WAVE");
	writeAscii(wav, 12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channelCount, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
	view.setUint16(32, channelCount * bytesPerSample, true);
	view.setUint16(34, bytesPerSample * 8, true);
	writeAscii(wav, 36, "data");
	view.setUint32(40, dataBytes, true);

	// Every supported host is little-endian, so the Int16 view writes WAV byte order directly.
	const pcm = new Int16Array(wav.buffer, wav.byteOffset + 44, sampleCount);
	let offset = 0;
	each(chunks, chunk => {
		if (chunk instanceof Int16Array) pcm.set(chunk, offset);
		else floatToPcm16(chunk, pcm.subarray(offset, offset + chunk.length));
		offset += chunk.length;
	});
	return wav;
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
	{
		let index = 0;
		const spin3 = (budget3: number): Break | undefined => {
			if (!(index < text.length)) return BREAK;
			target[offset + index] = text.charCodeAt(index);
			index++;
			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}
}
