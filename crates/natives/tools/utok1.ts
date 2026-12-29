// Helpers shared by the vocabulary pack scripts (pack-openai, pack-jev, pack-deepseek, pack-glm, pack-kimi, pack-qwen,
// pack-hf): the UTOK1 blob writer and the Hugging Face byte-level alphabet decoder.
//
// Layout: magic "UTOK1\n", u32le entry count, then per rank varint(len) + raw bytes;
// a zero-length entry is an unused slot the engine's parser skips.

/** The integers `from..=to`. */
function range(from: number, to: number): number[] {
	return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** GPT-2 `bytes_to_unicode`, inverted: byte-level alphabet codepoint → raw byte. */
const BYTE_OF_CODEPOINT: ReadonlyMap<number, number> = (() => {
	const bytes = [...range(0x21, 0x7e), ...range(0xa1, 0xac), ...range(0xae, 0xff)];
	const codepoints = bytes.slice();
	range(0, 255)
		.filter(b => !bytes.includes(b))
		.forEach((b, shifted) => {
			bytes.push(b);
			codepoints.push(256 + shifted);
		});
	return new Map(codepoints.map((cp, i) => [cp, bytes[i]!]));
})();

/**
 * Raw bytes of a Hugging Face byte-level BPE vocabulary key, or `undefined` when a char lies outside the
 * GPT-2 byte alphabet (a sentinel special stored in `model.vocab`).
 */
export function byteLevelBytes(key: string): Uint8Array | undefined {
	const out = Array.from(key, ch => BYTE_OF_CODEPOINT.get(ch.codePointAt(0)!));
	return out.every((byte): byte is number => byte !== undefined) ? Uint8Array.from(out) : undefined;
}

function varint(n: number, out: number[] = []): number[] {
	if (n < 0x80) {
		out.push(n);
		return out;
	}
	out.push((n & 0x7f) | 0x80);
	return varint(n >>> 7, out);
}

/** Write `tokens` (index = rank) as a zstd -19 UTOK1 blob at `file`; returns the raw and compressed byte sizes. */
export async function writeUtok1(file: string, tokens: readonly Uint8Array[]): Promise<{ raw: number; zst: number }> {
	const chunks: Uint8Array[] = [];
	let total = 0;
	const push = (b: Uint8Array) => {
		chunks.push(b);
		total += b.length;
	};
	const header = new Uint8Array(10);
	header.set(new TextEncoder().encode("UTOK1\n"), 0);
	new DataView(header.buffer).setUint32(6, tokens.length, true);
	push(header);
	tokens.forEach(token => {
		push(new Uint8Array(varint(token.length)));
		push(token);
	});
	const raw = new Uint8Array(total);
	let off = 0;
	chunks.forEach(c => {
		raw.set(c, off);
		off += c.length;
	});
	const zst = Bun.zstdCompressSync(raw, { level: 19 });
	await Bun.write(file, zst);
	return { raw: raw.length, zst: zst.length };
}
