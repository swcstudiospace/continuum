/*
 * Decompression structure adapted from unrar5j by Stephane Bury
 * (Copyright 2025, Apache License 2.0).
 */
import { readInt32LE, writeUInt32LE } from "../bytes";
import { ArchiveError } from "../error";
import { RarBits } from "./bit-reader";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const MAIN_SIZE = 306;
const DIST_SIZE = 80;
const ALIGN_SIZE = 16;
const LEN_SIZE = 44;
const TABLE_SIZE = MAIN_SIZE + DIST_SIZE + ALIGN_SIZE + LEN_SIZE;
const LEN_PLUS = [
	0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
	3,
] as const;
const MAX_MATCH = 0x1004;
const MAX_FILTER_SIZE = 1 << 22;

class Bits extends RarBits {
	blockEnd = 0;
	blockEndBit = 0;

	constructor(bytes: Uint8Array) {
		super(bytes, 16, 0xff, "RAR5");
	}

	byte(): number {
		if (this.bit !== 0) fail("unaligned compressed data");
		if (this.pos >= this.end) fail("truncated compressed data");
		return this.bytes[this.pos++]!;
	}

	atBlockEnd(): boolean {
		return this.pos > this.blockEnd || (this.pos === this.blockEnd && this.bit >= this.blockEndBit);
	}
}

class Huffman {
	readonly #maxBits: number;
	readonly #size: number;
	#counts: Int32Array;
	#firstCode: Int32Array;
	#firstSymbol: Int32Array;
	#symbols: Int32Array;
	#ready = false;

	constructor(size: number, maxBits = 15) {
		this.#size = size;
		this.#maxBits = maxBits;
		this.#counts = new Int32Array(maxBits + 1);
		this.#firstCode = new Int32Array(maxBits + 1);
		this.#firstSymbol = new Int32Array(maxBits + 1);
		this.#symbols = new Int32Array(size);
	}

	build(lengths: Uint8Array, offset = 0): void {
		this.#counts.fill(0);
		{
			let cursor = 0;
			const spin = (i: number, budget: number): Break | undefined => {
				if (!(i < this.#size)) return BREAK;
				const length = lengths[offset + i]!;
				if (length > this.#maxBits) fail("invalid Huffman code length");
				if (length !== 0) this.#counts[length]++;

				if (budget === 0) {
					cursor = i + 1;
					return;
				}
				return spin(i + 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
		let code = 0;
		let symbols = 0;
		{
			let bits = 1;
			const spin2 = (budget2: number): Break | undefined => {
				if (!(bits <= this.#maxBits)) return BREAK;
				code = (code + this.#counts[bits - 1]!) << 1;
				this.#firstCode[bits] = code;
				this.#firstSymbol[bits] = symbols;
				symbols += this.#counts[bits]!;

				bits++;
				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			};
			unfold(() => spin2(64));
		}
		if (symbols !== 0 && code + this.#counts[this.#maxBits]! !== 1 << this.#maxBits) fail("incomplete Huffman table");
		const next = this.#firstSymbol.slice();
		{
			let cursor2 = 0;
			const spin3 = (symbol: number, budget3: number): Break | undefined => {
				if (!(symbol < this.#size)) return BREAK;
				const length = lengths[offset + symbol]!;
				if (length !== 0) this.#symbols[next[length]++] = symbol;

				if (budget3 === 0) {
					cursor2 = symbol + 1;
					return;
				}
				return spin3(symbol + 1, budget3 - 1);
			};
			unfold(() => spin3(cursor2, 64));
		}
		this.#ready = symbols !== 0;
	}

	decode(bits: Bits): number {
		if (!this.#ready) fail("empty Huffman table");
		let code = 0;
		{
			let cursor3 = 1;
			const spin4 = (length: number, budget4: number): Returned<number> | Break | undefined => {
				if (!(length <= this.#maxBits)) return BREAK;
				code = (code << 1) | bits.read(1);
				const index = code - this.#firstCode[length]!;
				if (index >= 0 && index < this.#counts[length]!)
					return returning(this.#symbols[this.#firstSymbol[length]! + index]!);

				if (budget4 === 0) {
					cursor3 = length + 1;
					return;
				}
				return spin4(length + 1, budget4 - 1);
			};
			{
				const walked = unfold(() => spin4(cursor3, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		fail("invalid Huffman symbol");
	}
}

interface Filter {
	type: number;
	channels: number;
	start: number;
	size: number;
}

/** Stateful RAR5 LZSS decoder; reuse one instance for members in a solid chain. */
export class Rar5Decoder {
	#history = new Uint8Array(0);
	#reps = [0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff];
	#lastLen = 0;
	#main = new Huffman(MAIN_SIZE);
	#dist = new Huffman(DIST_SIZE);
	#align = new Huffman(ALIGN_SIZE);
	#length = new Huffman(LEN_SIZE);
	#useAlign = false;

	reset(): void {
		this.#history = new Uint8Array(0);
		this.#reps = [0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff];
		this.#lastLen = 0;
		this.#main = new Huffman(MAIN_SIZE);
		this.#dist = new Huffman(DIST_SIZE);
		this.#align = new Huffman(ALIGN_SIZE);
		this.#length = new Huffman(LEN_SIZE);
		this.#useAlign = false;
	}

	decode(
		packed: Uint8Array,
		unpackedSize: number,
		dictionarySize: number,
		solid: boolean,
		version: number,
	): Uint8Array {
		if (version !== 0 && version !== 1) {
			throw new ArchiveError(`Unsupported RAR5 compression algorithm version ${version}`);
		}
		if (!solid) this.reset();
		if (!Number.isSafeInteger(dictionarySize) || dictionarySize < 128 * 1024) fail("invalid dictionary size");
		const prior =
			this.#history.byteLength > dictionarySize
				? this.#history.subarray(this.#history.byteLength - dictionarySize)
				: this.#history;
		const data = new Uint8Array(prior.byteLength + unpackedSize + MAX_MATCH);
		data.set(prior);
		let outPos = prior.byteLength;
		const outStart = outPos;
		const outEnd = outStart + unpackedSize;
		const filters: Filter[] = [];
		const bits = new Bits(packed);
		const main = this.#main;
		const dist = this.#dist;
		const align = this.#align;
		const lenDecoder = this.#length;
		let lastBlock = false;

		const readTables = (): void => {
			bits.align();
			const flags = bits.byte();
			let checksum = flags ^ bits.byte();
			const sizeBytes = (flags >>> 3) & 3;
			if (sizeBytes === 3) fail("invalid compressed block header");
			let blockSize = bits.byte();
			checksum ^= blockSize;
			{
				let cursor4 = 0;
				const spin5 = (i: number, budget5: number): Break | undefined => {
					if (!(i < sizeBytes)) return BREAK;
					const b = bits.byte();
					checksum ^= b;
					blockSize += b * 2 ** (8 * (i + 1));

					if (budget5 === 0) {
						cursor4 = i + 1;
						return;
					}
					return spin5(i + 1, budget5 - 1);
				};
				unfold(() => spin5(cursor4, 64));
			}
			if (checksum !== 0x5a) fail("compressed block checksum mismatch");
			let endBits = (flags & 7) + 1;
			blockSize += endBits >>> 3;
			if (blockSize === 0) fail("empty compressed block");
			blockSize--;
			endBits &= 7;
			bits.blockEnd = bits.pos + blockSize;
			bits.blockEndBit = endBits;
			lastBlock = (flags & 0x40) !== 0;
			if ((flags & 0x80) === 0) return;

			const levelLengths = new Uint8Array(20);
			{
				let i = 0;
				const spin6 = (budget6: number): Break | undefined => {
					if (!(i < 20)) return BREAK;
					const length = bits.read(4);
					if (length === 15) {
						const zeros = bits.read(4);
						if (zeros !== 0) {
							i = Math.min(20, i + zeros + 2);
							return budget6 === 0 ? undefined : spin6(budget6 - 1);
						}
					}
					levelLengths[i++] = length;

					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				};
				unfold(() => spin6(64));
			}
			const level = new Huffman(20);
			level.build(levelLengths);
			const tableLength = version === 1 ? TABLE_SIZE : TABLE_SIZE - 16;
			const lengthsCompact = new Uint8Array(tableLength);
			{
				let i = 0;
				const spin7 = (budget7: number): Break | undefined => {
					if (!(i < tableLength)) return BREAK;
					const symbol = level.decode(bits);
					if (symbol < 16) {
						lengthsCompact[i++] = symbol;
						return budget7 === 0 ? undefined : spin7(budget7 - 1);
					}
					let count = ((symbol - 16) & 1) * 4;
					count += count + 3 + bits.read(count + 3);
					const value = symbol < 18 ? (i === 0 ? fail("invalid Huffman repeat") : lengthsCompact[i - 1]!) : 0;
					const end = Math.min(tableLength, i + count);
					lengthsCompact.fill(value, i, end);
					i = end;

					return budget7 === 0 ? undefined : spin7(budget7 - 1);
				};
				unfold(() => spin7(64));
			}
			const lengths = new Uint8Array(TABLE_SIZE);
			if (version === 0) {
				lengths.set(lengthsCompact.subarray(0, MAIN_SIZE + 64));
				lengths.set(lengthsCompact.subarray(MAIN_SIZE + 64), MAIN_SIZE + DIST_SIZE);
			} else {
				lengths.set(lengthsCompact);
			}
			main.build(lengths);
			dist.build(lengths, MAIN_SIZE);
			align.build(lengths, MAIN_SIZE + DIST_SIZE);
			lenDecoder.build(lengths, MAIN_SIZE + DIST_SIZE + ALIGN_SIZE);
			this.#useAlign = false;
			{
				let cursor5 = 0;
				const spin8 = (i: number, budget8: number): Break | undefined => {
					if (!(i < ALIGN_SIZE)) return BREAK;
					if (lengths[MAIN_SIZE + DIST_SIZE + i] !== 4) this.#useAlign = true;

					if (budget8 === 0) {
						cursor5 = i + 1;
						return;
					}
					return spin8(i + 1, budget8 - 1);
				};
				unfold(() => spin8(cursor5, 64));
			}
		};

		readTables();
		{
			const spin13 = (budget9: number): Break | undefined => {
				if (!(outPos < outEnd)) return BREAK;
				if (bits.atBlockEnd()) {
					if (bits.pos > bits.blockEnd || (bits.pos === bits.blockEnd && bits.bit > bits.blockEndBit))
						fail("compressed block overread");
					bits.align();
					if (lastBlock) return BREAK;
					readTables();
					return budget9 === 0 ? undefined : spin13(budget9 - 1);
				}
				const symbol = main.decode(bits);
				if (symbol < 256) {
					data[outPos++] = symbol;
					return budget9 === 0 ? undefined : spin13(budget9 - 1);
				}
				if (symbol === 256) {
					const bytes = (bits.read(2) + 1) * 8;
					let start = 0;
					{
						let cursor6 = 0;
						const spin9 = (shift: number, budget10: number): Break | undefined => {
							if (!(shift < bytes)) return BREAK;
							start += bits.read(8) * 2 ** shift;
							if (budget10 === 0) {
								cursor6 = shift + 8;
								return;
							}
							return spin9(shift + 8, budget10 - 1);
						};
						unfold(() => spin9(cursor6, 64));
					}
					const sizeBytes = (bits.read(2) + 1) * 8;
					let size = 0;
					{
						let cursor7 = 0;
						const spin10 = (shift: number, budget11: number): Break | undefined => {
							if (!(shift < sizeBytes)) return BREAK;
							size += bits.read(8) * 2 ** shift;
							if (budget11 === 0) {
								cursor7 = shift + 8;
								return;
							}
							return spin10(shift + 8, budget11 - 1);
						};
						unfold(() => spin10(cursor7, 64));
					}
					const type = bits.read(3);
					const channels = type === 0 ? bits.read(5) + 1 : 0;
					if (type > 3) throw new ArchiveError(`Unsupported RAR5 filter type ${type}`);
					if (size > MAX_FILTER_SIZE || outPos - outStart + start + size > unpackedSize)
						fail("invalid filter range");
					filters.push({ type, channels, start: outPos - outStart + start, size });
					return budget9 === 0 ? undefined : spin13(budget9 - 1);
				}

				let length: number;
				let distance = this.#reps[0]!;
				if (symbol < 262) {
					if (symbol >= 258) {
						const repIndex = symbol - 258;
						distance = this.#reps[repIndex]!;
						{
							let i = repIndex;
							const spin11 = (budget12: number): Break | undefined => {
								if (!(i > 0)) return BREAK;
								this.#reps[i] = this.#reps[i - 1]!;
								i--;
								return budget12 === 0 ? undefined : spin11(budget12 - 1);
							};
							unfold(() => spin11(64));
						}
						this.#reps[0] = distance;
						const slot = lenDecoder.decode(bits);
						length = slot >= 8 ? slotToLength(bits, slot) : slot;
						length += 2;
						this.#lastLen = length;
					} else {
						length = this.#lastLen;
						if (length === 0) return budget9 === 0 ? undefined : spin13(budget9 - 1);
					}
				} else {
					this.#reps[3] = this.#reps[2]!;
					this.#reps[2] = this.#reps[1]!;
					this.#reps[1] = this.#reps[0]!;
					const slot = symbol - 262;
					length = slot >= 8 ? slotToLength(bits, slot) : slot;
					length += 2;
					let distanceSlot = dist.decode(bits);
					if (distanceSlot >= 4) {
						const extraBits = (distanceSlot - 2) >>> 1;
						distanceSlot = (2 | (distanceSlot & 1)) * 2 ** extraBits;
						if (extraBits < 4) distanceSlot += bits.read(extraBits);
						else {
							length += LEN_PLUS[extraBits] ?? 3;
							if (this.#useAlign) distanceSlot += bits.read(extraBits - 4) * 16 + align.decode(bits);
							else distanceSlot += bits.read(extraBits);
						}
					}
					distance = distanceSlot + 1;
					this.#reps[0] = distance;
					this.#lastLen = length;
				}
				if (distance <= 0 || distance > dictionarySize || distance > outPos) fail("invalid LZ distance");
				if (outPos + length > data.byteLength) fail("invalid LZ match length");
				{
					let i = 0;
					const spin12 = (budget13: number): Break | undefined => {
						if (!(i < length)) return BREAK;
						data[outPos + i] = data[outPos + i - distance]!;
						i++;
						return budget13 === 0 ? undefined : spin12(budget13 - 1);
					};
					unfold(() => spin12(64));
				}
				outPos += length;

				return budget9 === 0 ? undefined : spin13(budget9 - 1);
			};
			unfold(() => spin13(64));
		}
		if (outPos !== outEnd) fail(`decompressed size mismatch (${outPos - outStart} != ${unpackedSize})`);
		const output = data.slice(outStart, outEnd);
		applyFilters(output, filters);
		const historyStart = Math.max(0, outEnd - dictionarySize);
		this.#history = data.slice(historyStart, outEnd);
		return output;
	}
}

function slotToLength(bits: Bits, slot: number): number {
	const count = (slot >>> 2) - 1;
	return ((4 | (slot & 3)) << count) + bits.read(count);
}

function applyFilters(output: Uint8Array, filters: Filter[]): void {
	each(filters, filter => {
		const data = output.subarray(filter.start, filter.start + filter.size);
		if (filter.type === 0) {
			const source = data.slice();
			let sourcePos = 0;
			{
				let cursor8 = 0;
				const spin15 = (channel: number, budget14: number): Break | undefined => {
					if (!(channel < filter.channels)) return BREAK;
					let previous = 0;
					{
						let pos = channel;
						const spin14 = (budget15: number): Break | undefined => {
							if (!(pos < data.byteLength)) return BREAK;
							previous = (previous - source[sourcePos++]!) & 0xff;
							data[pos] = previous;

							pos += filter.channels;
							return budget15 === 0 ? undefined : spin14(budget15 - 1);
						};
						unfold(() => spin14(64));
					}

					if (budget14 === 0) {
						cursor8 = channel + 1;
						return;
					}
					return spin15(channel + 1, budget14 - 1);
				};
				unfold(() => spin15(cursor8, 64));
			}
		} else if (filter.type === 1 || filter.type === 2) {
			const fileSize = 1 << 24;
			{
				let pos = 0;
				const spin16 = (budget16: number): Break | undefined => {
					if (!(pos + 4 < data.byteLength)) return BREAK;
					const opcode = data[pos++]!;
					if (opcode !== 0xe8 && (filter.type === 1 || opcode !== 0xe9))
						return budget16 === 0 ? undefined : spin16(budget16 - 1);
					const offset = (filter.start + pos) & (fileSize - 1);
					let address = readInt32LE(data, pos);
					if (address >>> 0 < fileSize) address -= offset;
					else if (address >>> 0 >= -offset >>> 0) address += fileSize;
					else {
						pos += 4;
						return budget16 === 0 ? undefined : spin16(budget16 - 1);
					}
					writeUInt32LE(data, pos, address);
					pos += 4;

					return budget16 === 0 ? undefined : spin16(budget16 - 1);
				};
				unfold(() => spin16(64));
			}
		} else {
			{
				let cursor9 = 0;
				const spin17 = (pos: number, budget17: number): Break | undefined => {
					if (!(pos + 3 < data.byteLength)) return BREAK;
					if (data[pos + 3] !== 0xeb) {
						if (budget17 === 0) {
							cursor9 = pos + 4;
							return;
						}
						return spin17(pos + 4, budget17 - 1);
					}
					const instruction = readInt32LE(data, pos);
					const address =
						((instruction & 0xff000000) | ((instruction - ((filter.start + pos) >> 2)) & 0xffffff)) >>> 0;
					writeUInt32LE(data, pos, address);

					if (budget17 === 0) {
						cursor9 = pos + 4;
						return;
					}
					return spin17(pos + 4, budget17 - 1);
				};
				unfold(() => spin17(cursor9, 64));
			}
		}
	});
}

function fail(reason: string): never {
	throw new ArchiveError(`Invalid RAR5 archive: ${reason}`);
}
