import { ArchiveError } from "../error";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const FRAME_SIZE = 32 * 1024;
const MIN_MATCH = 2;
const NUM_PRIMARY_LENGTHS = 7;
const NUM_SECONDARY_LENGTHS = 249;
const POSITION_SLOTS = [30, 32, 34, 36, 38, 42, 50] as const;

class LzxBitReader {
	readonly #bytes: Uint8Array;
	#offset = 0;
	#word = 0;
	#remaining = 0;

	constructor(bytes: Uint8Array) {
		this.#bytes = bytes;
	}

	readBits(count: number): number {
		let value = 0;
		let needed = count;
		{
			const spin = (budget: number): Break | undefined => {
				if (!(needed > 0)) return BREAK;
				if (this.#remaining === 0) {
					if (this.#offset + 2 > this.#bytes.byteLength) {
						throw new ArchiveError("Invalid CAB archive: truncated LZX bitstream");
					}
					this.#word = this.#bytes[this.#offset]! | (this.#bytes[this.#offset + 1]! << 8);
					this.#offset += 2;
					this.#remaining = 16;
				}
				const take = Math.min(needed, this.#remaining);
				value = value * 2 ** take + ((this.#word >>> (this.#remaining - take)) & (2 ** take - 1));
				this.#remaining -= take;
				needed -= take;

				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		return value;
	}

	alignWord(): void {
		this.#remaining = 0;
	}

	readByte(): number {
		if (this.#remaining !== 0) {
			throw new ArchiveError("Invalid CAB archive: misaligned LZX byte stream");
		}
		if (this.#offset >= this.#bytes.byteLength) {
			throw new ArchiveError("Invalid CAB archive: truncated LZX data");
		}
		return this.#bytes[this.#offset++]!;
	}

	readUInt32LE(): number {
		const b0 = this.readByte();
		const b1 = this.readByte();
		const b2 = this.readByte();
		const b3 = this.readByte();
		return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
	}
}

class LzxHuffmanTable {
	readonly #counts = new Uint32Array(17);
	readonly #firstCodes = new Uint32Array(17);
	readonly #firstSymbols = new Uint32Array(17);
	readonly #symbols: Uint16Array;
	readonly empty: boolean;

	constructor(lengths: Uint8Array, allowEmpty = false) {
		let symbolCount = 0;
		each(lengths, length => {
			if (length > 16) throw new ArchiveError("Invalid CAB archive: invalid LZX Huffman code length");
			if (length !== 0) {
				this.#counts[length]++;
				symbolCount++;
			}
		});
		this.empty = symbolCount === 0;
		if (this.empty && !allowEmpty) {
			throw new ArchiveError("Invalid CAB archive: empty LZX Huffman tree");
		}

		let code = 0;
		let symbolOffset = 0;
		{
			let length = 1;
			const spin2 = (budget2: number): Break | undefined => {
				if (!(length <= 16)) return BREAK;
				code = (code + this.#counts[length - 1]!) * 2;
				if (code + this.#counts[length]! > 2 ** length) {
					throw new ArchiveError("Invalid CAB archive: oversubscribed LZX Huffman tree");
				}
				this.#firstCodes[length] = code;
				this.#firstSymbols[length] = symbolOffset;
				symbolOffset += this.#counts[length]!;

				length++;
				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			};
			unfold(() => spin2(64));
		}

		this.#symbols = new Uint16Array(symbolCount);
		const next = this.#firstSymbols.slice();
		{
			let cursor = 0;
			const spin3 = (symbol: number, budget3: number): Break | undefined => {
				if (!(symbol < lengths.byteLength)) return BREAK;
				const length = lengths[symbol]!;
				if (length !== 0) this.#symbols[next[length]!] = symbol;
				next[length]!++;

				if (budget3 === 0) {
					cursor = symbol + 1;
					return;
				}
				return spin3(symbol + 1, budget3 - 1);
			};
			unfold(() => spin3(cursor, 64));
		}
	}

	decode(reader: LzxBitReader): number {
		if (this.empty) throw new ArchiveError("Invalid CAB archive: LZX stream uses an empty Huffman tree");
		let code = 0;
		{
			let cursor2 = 1;
			const spin4 = (length: number, budget4: number): Returned<number> | Break | undefined => {
				if (!(length <= 16)) return BREAK;
				code = code * 2 + reader.readBits(1);
				const relative = code - this.#firstCodes[length]!;
				if (relative >= 0 && relative < this.#counts[length]!) {
					return returning(this.#symbols[this.#firstSymbols[length]! + relative]!);
				}

				if (budget4 === 0) {
					cursor2 = length + 1;
					return;
				}
				return spin4(length + 1, budget4 - 1);
			};
			{
				const walked = unfold(() => spin4(cursor2, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		throw new ArchiveError("Invalid CAB archive: invalid LZX Huffman symbol");
	}
}

function readCodeLengths(reader: LzxBitReader, lengths: Uint8Array, first: number, last: number): void {
	const pretreeLengths = new Uint8Array(20);
	{
		let index = 0;
		const spin5 = (budget5: number): Break | undefined => {
			if (!(index < pretreeLengths.byteLength)) return BREAK;
			pretreeLengths[index] = reader.readBits(4);
			index++;
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		unfold(() => spin5(64));
	}
	const pretree = new LzxHuffmanTable(pretreeLengths);
	let index = first;
	{
		const spin6 = (budget6: number): Break | undefined => {
			if (!(index < last)) return BREAK;
			const symbol = pretree.decode(reader);
			if (symbol === 17 || symbol === 18) {
				const run = reader.readBits(symbol === 17 ? 4 : 5) + (symbol === 17 ? 4 : 20);
				if (index + run > last) throw new ArchiveError("Invalid CAB archive: LZX code-length run exceeds its tree");
				lengths.fill(0, index, index + run);
				index += run;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			}
			if (symbol === 19) {
				const run = reader.readBits(1) + 4;
				if (index + run > last) throw new ArchiveError("Invalid CAB archive: LZX code-length run exceeds its tree");
				const delta = pretree.decode(reader);
				const length = (lengths[index]! - delta + 17) % 17;
				lengths.fill(length, index, index + run);
				index += run;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			}
			lengths[index] = (lengths[index]! - symbol + 17) % 17;
			index++;

			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		unfold(() => spin6(64));
	}
}

function signedUInt32(value: number): number {
	return value > 0x7fffffff ? value - 0x100000000 : value;
}

/** Stateful Microsoft LZX decoder used by CAB folders, retaining trees and window history between 32 KiB frames. */
export class LzxDecoder {
	readonly #window: Uint8Array;
	readonly #positionBase: Uint32Array;
	readonly #extraBits: Uint8Array;
	readonly #mainLengths: Uint8Array;
	readonly #lengthLengths = new Uint8Array(NUM_SECONDARY_LENGTHS);
	#mainTable?: LzxHuffmanTable;
	#lengthTable?: LzxHuffmanTable;
	#alignedTable?: LzxHuffmanTable;
	#windowPosition = 0;
	#decodedSize = 0;
	#frame = 0;
	#r0 = 1;
	#r1 = 1;
	#r2 = 1;
	#headerRead = false;
	#intelFileSize = 0;
	#intelStarted = false;
	#blockType = 0;
	#blockLength = 0;
	#blockRemaining = 0;
	#uncompressedPadding = false;

	constructor(windowBits: number) {
		if (!Number.isInteger(windowBits) || windowBits < 15 || windowBits > 21) {
			throw new ArchiveError(`Unsupported CAB LZX window size: ${windowBits} bits (expected 15-21)`);
		}
		this.#window = new Uint8Array(2 ** windowBits);
		const slots = POSITION_SLOTS[windowBits - 15]!;
		this.#mainLengths = new Uint8Array(256 + slots * 8);
		this.#extraBits = new Uint8Array(slots);
		this.#positionBase = new Uint32Array(slots);
		{
			let slot = 0;
			const spin7 = (budget7: number): Break | undefined => {
				if (!(slot < slots)) return BREAK;
				this.#extraBits[slot] = slot < 4 ? 0 : Math.min(17, Math.floor(slot / 2) - 1);
				if (slot > 0) this.#positionBase[slot] = this.#positionBase[slot - 1]! + 2 ** this.#extraBits[slot - 1]!;

				slot++;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			};
			unfold(() => spin7(64));
		}
	}

	/** Decode one CAB CFDATA LZX frame while preserving the folder's dictionary and Huffman state. */
	decompressFrame(bytes: Uint8Array, outputSize: number): Uint8Array {
		if (!Number.isInteger(outputSize) || outputSize < 0 || outputSize > FRAME_SIZE) {
			throw new ArchiveError(`Invalid CAB archive: LZX frame size ${outputSize} exceeds 32768 bytes`);
		}
		if (outputSize === 0) return new Uint8Array(0);
		const reader = new LzxBitReader(bytes);
		if (!this.#headerRead) {
			if (reader.readBits(1) !== 0) {
				const high = reader.readBits(16);
				const low = reader.readBits(16);
				this.#intelFileSize = signedUInt32((high * 0x10000 + low) >>> 0);
			}
			this.#headerRead = true;
		}

		const raw = new Uint8Array(outputSize);
		let outputPosition = 0;
		{
			const spin8 = (budget8: number): Break | undefined => {
				if (!(outputPosition < outputSize)) return BREAK;
				if (this.#blockRemaining === 0) this.#readBlockHeader(reader);
				const run = Math.min(this.#blockRemaining, outputSize - outputPosition);
				const produced = this.#decodeRun(reader, raw, outputPosition, run);
				if (produced !== run)
					throw new ArchiveError("Invalid CAB archive: LZX block produced the wrong byte count");
				outputPosition += produced;
				this.#blockRemaining -= produced;

				return budget8 === 0 ? undefined : spin8(budget8 - 1);
			};
			unfold(() => spin8(64));
		}
		if (this.#blockRemaining === 0 && this.#blockType === 3 && this.#uncompressedPadding) {
			reader.readByte();
			this.#uncompressedPadding = false;
		}
		reader.alignWord();

		const translated = this.#translateE8(raw);
		this.#frame++;
		return translated;
	}

	#readBlockHeader(reader: LzxBitReader): void {
		if (this.#blockType === 3 && this.#uncompressedPadding) reader.readByte();
		this.#uncompressedPadding = false;
		this.#blockType = reader.readBits(3);
		this.#blockLength = reader.readBits(16) * 256 + reader.readBits(8);
		if (this.#blockLength === 0) throw new ArchiveError("Invalid CAB archive: zero-length LZX block");
		this.#blockRemaining = this.#blockLength;

		if (this.#blockType === 1 || this.#blockType === 2) {
			if (this.#blockType === 2) {
				const alignedLengths = new Uint8Array(8);
				{
					let index = 0;
					const spin9 = (budget9: number): Break | undefined => {
						if (!(index < alignedLengths.byteLength)) return BREAK;
						alignedLengths[index] = reader.readBits(3);
						index++;
						return budget9 === 0 ? undefined : spin9(budget9 - 1);
					};
					unfold(() => spin9(64));
				}
				this.#alignedTable = new LzxHuffmanTable(alignedLengths);
			}
			readCodeLengths(reader, this.#mainLengths, 0, 256);
			readCodeLengths(reader, this.#mainLengths, 256, this.#mainLengths.byteLength);
			this.#mainTable = new LzxHuffmanTable(this.#mainLengths);
			if (this.#mainLengths[0xe8] !== 0) this.#intelStarted = true;
			readCodeLengths(reader, this.#lengthLengths, 0, this.#lengthLengths.byteLength);
			this.#lengthTable = new LzxHuffmanTable(this.#lengthLengths, true);
			return;
		}
		if (this.#blockType === 3) {
			this.#intelStarted = true;
			reader.alignWord();
			this.#r0 = reader.readUInt32LE();
			this.#r1 = reader.readUInt32LE();
			this.#r2 = reader.readUInt32LE();
			if (this.#r0 === 0 || this.#r1 === 0 || this.#r2 === 0) {
				throw new ArchiveError("Invalid CAB archive: invalid LZX repeated offset");
			}
			this.#uncompressedPadding = (this.#blockLength & 1) !== 0;
			return;
		}
		throw new ArchiveError(`Invalid CAB archive: unsupported LZX block type ${this.#blockType}`);
	}

	#decodeRun(reader: LzxBitReader, output: Uint8Array, outputStart: number, count: number): number {
		if (this.#blockType === 3) {
			{
				let cursor3 = 0;
				const spin10 = (index: number, budget10: number): Break | undefined => {
					if (!(index < count)) return BREAK;
					this.#writeByte(reader.readByte(), output, outputStart + index);
					if (budget10 === 0) {
						cursor3 = index + 1;
						return;
					}
					return spin10(index + 1, budget10 - 1);
				};
				unfold(() => spin10(cursor3, 64));
			}
			return count;
		}
		if (!this.#mainTable || !this.#lengthTable)
			throw new ArchiveError("Invalid CAB archive: missing LZX decode trees");

		const mainTable = this.#mainTable;
		const lengthTable = this.#lengthTable;
		let produced = 0;
		{
			const spin12 = (budget11: number): Break | undefined => {
				if (!(produced < count)) return BREAK;
				const element = mainTable.decode(reader);
				if (element < 256) {
					this.#writeByte(element, output, outputStart + produced);
					produced++;
					return budget11 === 0 ? undefined : spin12(budget11 - 1);
				}

				const match = element - 256;
				let matchLength = match & NUM_PRIMARY_LENGTHS;
				if (matchLength === NUM_PRIMARY_LENGTHS) matchLength += lengthTable.decode(reader);
				matchLength += MIN_MATCH;
				if (matchLength > count - produced || matchLength > this.#blockRemaining - produced) {
					throw new ArchiveError("Invalid CAB archive: LZX match crosses a frame or block boundary");
				}

				const slot = match >>> 3;
				let matchOffset: number;
				if (slot === 0) {
					matchOffset = this.#r0;
				} else if (slot === 1) {
					matchOffset = this.#r1;
					this.#r1 = this.#r0;
					this.#r0 = matchOffset;
				} else if (slot === 2) {
					matchOffset = this.#r2;
					this.#r2 = this.#r0;
					this.#r0 = matchOffset;
				} else {
					if (slot >= this.#positionBase.byteLength)
						throw new ArchiveError("Invalid CAB archive: LZX position slot is out of range");
					const extra = this.#extraBits[slot]!;
					matchOffset = this.#positionBase[slot]! - 2;
					if (this.#blockType === 2 && extra >= 3) {
						if (extra > 3) matchOffset += reader.readBits(extra - 3) * 8;
						if (!this.#alignedTable) throw new ArchiveError("Invalid CAB archive: missing LZX aligned tree");
						matchOffset += this.#alignedTable.decode(reader);
					} else if (extra !== 0) {
						matchOffset += reader.readBits(extra);
					}
					this.#r2 = this.#r1;
					this.#r1 = this.#r0;
					this.#r0 = matchOffset;
				}

				if (matchOffset <= 0 || matchOffset > Math.min(this.#decodedSize, this.#window.byteLength)) {
					throw new ArchiveError("Invalid CAB archive: LZX match offset exceeds available history");
				}
				{
					let cursor4 = 0;
					const spin11 = (index: number, budget12: number): Break | undefined => {
						if (!(index < matchLength)) return BREAK;
						const source =
							(this.#windowPosition - matchOffset + this.#window.byteLength) % this.#window.byteLength;
						this.#writeByte(this.#window[source]!, output, outputStart + produced + index);

						if (budget12 === 0) {
							cursor4 = index + 1;
							return;
						}
						return spin11(index + 1, budget12 - 1);
					};
					unfold(() => spin11(cursor4, 64));
				}
				produced += matchLength;

				return budget11 === 0 ? undefined : spin12(budget11 - 1);
			};
			unfold(() => spin12(64));
		}
		return produced;
	}

	#writeByte(value: number, output: Uint8Array, outputPosition: number): void {
		output[outputPosition] = value;
		this.#window[this.#windowPosition] = value;
		this.#windowPosition = (this.#windowPosition + 1) % this.#window.byteLength;
		this.#decodedSize++;
	}

	#translateE8(raw: Uint8Array): Uint8Array {
		if (!this.#intelStarted || this.#intelFileSize === 0 || this.#frame >= 32768 || raw.byteLength <= 10) return raw;
		const output = raw.slice();
		let position = 0;
		let current = this.#decodedSize - raw.byteLength;
		const end = output.byteLength - 10;
		{
			const spin13 = (budget13: number): Break | undefined => {
				if (!(position < end)) return BREAK;
				if (output[position++] !== 0xe8) {
					current++;
					return budget13 === 0 ? undefined : spin13(budget13 - 1);
				}
				const absolute = signedUInt32(
					(output[position]! |
						(output[position + 1]! << 8) |
						(output[position + 2]! << 16) |
						(output[position + 3]! << 24)) >>>
						0,
				);
				if (absolute >= -current && absolute < this.#intelFileSize) {
					const relative = absolute >= 0 ? absolute - current : absolute + this.#intelFileSize;
					output[position] = relative & 0xff;
					output[position + 1] = (relative >>> 8) & 0xff;
					output[position + 2] = (relative >>> 16) & 0xff;
					output[position + 3] = (relative >>> 24) & 0xff;
				}
				position += 4;
				current += 5;

				return budget13 === 0 ? undefined : spin13(budget13 - 1);
			};
			unfold(() => spin13(64));
		}
		return output;
	}
}
