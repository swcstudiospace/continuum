/*
 * Decompression structure adapted from unrar5j by Stephane Bury
 * (Copyright 2025, Apache License 2.0).
 */
import { readInt32LE, writeUInt32LE } from "../bytes";
import { crc32 } from "../checksums";
import { ArchiveError } from "../error";
import { RarBits } from "./bit-reader";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const MAIN_SIZE = 299;
const DIST_SIZE = 60;
const LOW_DIST_SIZE = 17;
const LEN_SIZE = 28;
const TOTAL_SIZE = MAIN_SIZE + DIST_SIZE + LOW_DIST_SIZE + LEN_SIZE;
const LEN_BASE = [
	0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224,
] as const;
const LEN_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5] as const;
const SHORT_DIST_BASE = [0, 4, 8, 16, 32, 64, 128, 192] as const;
const SHORT_DIST_BITS = [2, 2, 3, 4, 5, 6, 6, 6] as const;
const DIST_BASE = new Int32Array(DIST_SIZE);
const DIST_BITS = new Uint8Array(DIST_SIZE);
{
	const counts = [4, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 14, 0, 12];
	let distance = 0;
	let slot = 0;
	{
		let cursor = 0;
		const spin2 = (bits: number, budget: number): Break | undefined => {
			if (!(bits < counts.length)) return BREAK;
			{
				let cursor2 = 0;
				const spin = (count: number, budget2: number): Break | undefined => {
					if (!(count < counts[bits]!)) return BREAK;
					DIST_BASE[slot] = distance;
					DIST_BITS[slot] = bits;
					distance += 2 ** bits;
					slot++;

					if (budget2 === 0) {
						cursor2 = count + 1;
						return;
					}
					return spin(count + 1, budget2 - 1);
				};
				unfold(() => spin(cursor2, 64));
			}

			if (budget === 0) {
				cursor = bits + 1;
				return;
			}
			return spin2(bits + 1, budget - 1);
		};
		unfold(() => spin2(cursor, 64));
	}
}

class Huffman {
	#counts = new Int32Array(16);
	#firstCode = new Int32Array(16);
	#firstSymbol = new Int32Array(16);
	#symbols: Int32Array;
	#ready = false;

	constructor(size: number) {
		this.#symbols = new Int32Array(size);
	}

	build(lengths: Uint8Array, offset: number, size: number): void {
		this.#counts.fill(0);
		{
			let cursor3 = 0;
			const spin3 = (i: number, budget3: number): Break | undefined => {
				if (!(i < size)) return BREAK;
				const length = lengths[offset + i]! & 15;
				if (length !== 0) this.#counts[length]++;

				if (budget3 === 0) {
					cursor3 = i + 1;
					return;
				}
				return spin3(i + 1, budget3 - 1);
			};
			unfold(() => spin3(cursor3, 64));
		}
		let code = 0;
		let symbolPosition = 0;
		{
			let bits = 1;
			const spin4 = (budget4: number): Break | undefined => {
				if (!(bits <= 15)) return BREAK;
				code = (code + this.#counts[bits - 1]!) << 1;
				this.#firstCode[bits] = code;
				this.#firstSymbol[bits] = symbolPosition;
				symbolPosition += this.#counts[bits]!;

				bits++;
				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			};
			unfold(() => spin4(64));
		}
		const next = this.#firstSymbol.slice();
		{
			let cursor4 = 0;
			const spin5 = (symbol: number, budget5: number): Break | undefined => {
				if (!(symbol < size)) return BREAK;
				const length = lengths[offset + symbol]! & 15;
				if (length !== 0) this.#symbols[next[length]++] = symbol;

				if (budget5 === 0) {
					cursor4 = symbol + 1;
					return;
				}
				return spin5(symbol + 1, budget5 - 1);
			};
			unfold(() => spin5(cursor4, 64));
		}
		this.#ready = symbolPosition !== 0;
	}

	decode(bits: RarBits): number {
		if (!this.#ready) corrupt("empty Huffman table");
		let code = 0;
		{
			let cursor5 = 1;
			const spin6 = (length: number, budget6: number): Returned<number> | Break | undefined => {
				if (!(length <= 15)) return BREAK;
				code = (code << 1) | bits.read(1);
				const index = code - this.#firstCode[length]!;
				if (index >= 0 && index < this.#counts[length]!)
					return returning(this.#symbols[this.#firstSymbol[length]! + index]!);

				if (budget6 === 0) {
					cursor5 = length + 1;
					return;
				}
				return spin6(length + 1, budget6 - 1);
			};
			{
				const walked = unfold(() => spin6(cursor5, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		corrupt("invalid Huffman symbol");
	}
}

interface PendingFilter {
	type: number;
	start: number;
	size: number;
	channels: number;
	fileOffset: number;
}

/** Stateful decoder for the RAR 2.9 LZ/Huffman algorithm used by RAR3/4 archives. */
export class Rar4Decoder {
	#history = new Uint8Array(0);
	#oldDistances = [0, 0, 0, 0];
	#lastDistance = 0;
	#lastLength = 0;
	#previousLowDistance = 0;
	#lowDistanceRepeats = 0;
	#carriedLengths = new Uint8Array(TOTAL_SIZE);
	#filterTypes: number[] = [];
	#filterLengths: number[] = [];
	#lastFilter = 0;

	reset(): void {
		this.#history = new Uint8Array(0);
		this.#oldDistances = [0, 0, 0, 0];
		this.#lastDistance = 0;
		this.#lastLength = 0;
		this.#previousLowDistance = 0;
		this.#lowDistanceRepeats = 0;
		this.#carriedLengths.fill(0);
		this.#filterTypes = [];
		this.#filterLengths = [];
		this.#lastFilter = 0;
	}

	decode(
		packed: Uint8Array,
		unpackedSize: number,
		dictionarySize: number,
		solid: boolean,
		version: number,
	): Uint8Array {
		if (version < 29) throw new ArchiveError(`Unsupported RAR4 compression algorithm version ${version}`);
		if (!solid) this.reset();
		const prior =
			this.#history.byteLength > dictionarySize
				? this.#history.subarray(this.#history.byteLength - dictionarySize)
				: this.#history;
		const output = new Uint8Array(prior.byteLength + unpackedSize + 260);
		output.set(prior);
		const outputStart = prior.byteLength;
		const outputEnd = outputStart + unpackedSize;
		let outputPosition = outputStart;
		const bits = new RarBits(packed, 4, 0, "RAR4");
		const main = new Huffman(MAIN_SIZE);
		const distanceDecoder = new Huffman(DIST_SIZE);
		const lowDistanceDecoder = new Huffman(LOW_DIST_SIZE);
		const lengthDecoder = new Huffman(LEN_SIZE);
		const filters: PendingFilter[] = [];

		const readTables = (): void => {
			bits.align();
			if (bits.read(1) !== 0) throw new ArchiveError("Unsupported RAR4 PPMd compressed block");
			const keepPrevious = bits.read(1) !== 0;
			this.#previousLowDistance = 0;
			this.#lowDistanceRepeats = 0;
			if (!keepPrevious) this.#carriedLengths.fill(0);
			const lengths = readLengthTable(bits, this.#carriedLengths, TOTAL_SIZE);
			let offset = 0;
			main.build(lengths, offset, MAIN_SIZE);
			offset += MAIN_SIZE;
			distanceDecoder.build(lengths, offset, DIST_SIZE);
			offset += DIST_SIZE;
			lowDistanceDecoder.build(lengths, offset, LOW_DIST_SIZE);
			offset += LOW_DIST_SIZE;
			lengthDecoder.build(lengths, offset, LEN_SIZE);
			this.#carriedLengths.set(lengths);
		};

		const copyMatch = (distance: number, length: number): void => {
			if (distance <= 0 || distance > dictionarySize || distance > outputPosition) corrupt("invalid LZ distance");
			length = Math.min(length, outputEnd - outputPosition);
			{
				let i = 0;
				const spin7 = (budget7: number): Break | undefined => {
					if (!(i < length)) return BREAK;
					output[outputPosition + i] = output[outputPosition + i - distance]!;
					i++;
					return budget7 === 0 ? undefined : spin7(budget7 - 1);
				};
				unfold(() => spin7(64));
			}
			outputPosition += length;
		};
		const rememberDistance = (distance: number): void => {
			this.#oldDistances[3] = this.#oldDistances[2]!;
			this.#oldDistances[2] = this.#oldDistances[1]!;
			this.#oldDistances[1] = this.#oldDistances[0]!;
			this.#oldDistances[0] = distance;
		};
		const readFilter = (): void => {
			const firstByte = bits.read(8);
			let size = (firstByte & 7) + 1;
			if (size === 7) size = bits.read(8) + 7;
			else if (size === 8) size = bits.read(16);
			const code = new Uint8Array(size);
			{
				let index = 0;
				const spin8 = (budget8: number): Break | undefined => {
					if (!(index < size)) return BREAK;
					code[index] = bits.read(8);
					index++;
					return budget8 === 0 ? undefined : spin8(budget8 - 1);
				};
				unfold(() => spin8(64));
			}
			const vm = new VmBits(code);
			let filterPosition: number;
			if ((firstByte & 0x80) !== 0) {
				filterPosition = vm.readData();
				if (filterPosition === 0) {
					this.#filterTypes = [];
					this.#filterLengths = [];
				} else filterPosition--;
			} else {
				filterPosition = this.#lastFilter;
			}
			if (filterPosition < 0 || filterPosition > this.#filterTypes.length) corrupt("invalid RarVM filter index");
			this.#lastFilter = filterPosition;
			const isNew = filterPosition === this.#filterTypes.length;
			let start = vm.readData();
			if ((firstByte & 0x40) !== 0) start += 258;
			start += outputPosition - outputStart;
			const blockSize = (firstByte & 0x20) !== 0 ? vm.readData() : (this.#filterLengths[filterPosition] ?? 0);
			const registers = new Int32Array(7);
			registers[3] = 0x3c000;
			registers[4] = blockSize;
			if ((firstByte & 0x10) !== 0) {
				const mask = vm.read(7);
				{
					let register = 0;
					const spin9 = (budget9: number): Break | undefined => {
						if (!(register < 7)) return BREAK;
						if ((mask & (1 << register)) !== 0) registers[register] = vm.readData();

						register++;
						return budget9 === 0 ? undefined : spin9(budget9 - 1);
					};
					unfold(() => spin9(64));
				}
			}
			let type: number;
			if (isNew) {
				const programSize = vm.readData();
				const program = new Uint8Array(programSize);
				{
					let index = 0;
					const spin10 = (budget10: number): Break | undefined => {
						if (!(index < programSize)) return BREAK;
						program[index] = vm.read(8);
						index++;
						return budget10 === 0 ? undefined : spin10(budget10 - 1);
					};
					unfold(() => spin10(64));
				}
				type = identifyFilter(program);
				this.#filterTypes.push(type);
				this.#filterLengths.push(blockSize);
			} else {
				type = this.#filterTypes[filterPosition]!;
				this.#filterLengths[filterPosition] = blockSize;
			}
			if (type !== 1 && type !== 2 && type !== 6) {
				throw new ArchiveError(`Unsupported RAR4 RarVM filter type ${type || "unknown"}`);
			}
			if (start < 0 || blockSize < 0 || start + blockSize > unpackedSize) corrupt("invalid RarVM filter range");
			// unrar's MAX3_UNPACK_CHANNELS: a forged count of 2^31 spins the delta loop for seconds per filter.
			if (type === 6 && (registers[0]! < 1 || registers[0]! > 1024)) corrupt("invalid delta filter channel count");
			filters.push({ type, start, size: blockSize, channels: registers[0]!, fileOffset: registers[6]! });
		};

		readTables();
		{
			const spin12 = (budget11: number): Break | undefined => {
				if (!(outputPosition < outputEnd)) return BREAK;
				const symbol = main.decode(bits);
				if (symbol < 256) {
					output[outputPosition++] = symbol;
				} else if (symbol >= 271) {
					const slot = symbol - 271;
					let length = LEN_BASE[slot]! + 3 + bits.read(LEN_BITS[slot]!);
					const distanceSlot = distanceDecoder.decode(bits);
					let distance = DIST_BASE[distanceSlot]! + 1;
					const extraBits = DIST_BITS[distanceSlot]!;
					if (extraBits !== 0) {
						if (distanceSlot > 9) {
							if (extraBits > 4) distance += bits.read(extraBits - 4) * 16;
							if (this.#lowDistanceRepeats > 0) {
								this.#lowDistanceRepeats--;
								distance += this.#previousLowDistance;
							} else {
								const low = lowDistanceDecoder.decode(bits);
								if (low === 16) {
									this.#lowDistanceRepeats = 15;
									distance += this.#previousLowDistance;
								} else {
									distance += low;
									this.#previousLowDistance = low;
								}
							}
						} else distance += bits.read(extraBits);
					}
					if (distance >= 0x2000) length++;
					if (distance >= 0x40000) length++;
					rememberDistance(distance);
					this.#lastDistance = distance;
					this.#lastLength = length;
					copyMatch(distance, length);
				} else if (symbol === 256) {
					if (bits.read(1) !== 0) {
						readTables();
					} else {
						const newTable = bits.read(1) !== 0;
						if (newTable) readTables();
						return BREAK;
					}
				} else if (symbol === 257) {
					readFilter();
				} else if (symbol === 258) {
					if (this.#lastLength !== 0) copyMatch(this.#lastDistance, this.#lastLength);
				} else if (symbol < 263) {
					const index = symbol - 259;
					const distance = this.#oldDistances[index]!;
					{
						let i = index;
						const spin11 = (budget12: number): Break | undefined => {
							if (!(i > 0)) return BREAK;
							this.#oldDistances[i] = this.#oldDistances[i - 1]!;
							i--;
							return budget12 === 0 ? undefined : spin11(budget12 - 1);
						};
						unfold(() => spin11(64));
					}
					this.#oldDistances[0] = distance;
					const slot = lengthDecoder.decode(bits);
					const length = LEN_BASE[slot]! + 2 + bits.read(LEN_BITS[slot]!);
					this.#lastDistance = distance;
					this.#lastLength = length;
					copyMatch(distance, length);
				} else {
					const slot = symbol - 263;
					const distance = SHORT_DIST_BASE[slot]! + 1 + bits.read(SHORT_DIST_BITS[slot]!);
					rememberDistance(distance);
					this.#lastDistance = distance;
					this.#lastLength = 2;
					copyMatch(distance, 2);
				}

				return budget11 === 0 ? undefined : spin12(budget11 - 1);
			};
			unfold(() => spin12(64));
		}
		if (outputPosition !== outputEnd)
			corrupt(`decompressed size mismatch (${outputPosition - outputStart} != ${unpackedSize})`);
		const extracted = output.slice(outputStart, outputEnd);
		applyFilters(extracted, filters);
		this.#history = output.slice(Math.max(0, outputEnd - dictionarySize), outputEnd);
		return extracted;
	}
}

class VmBits {
	readonly #bytes: Uint8Array;
	#position = 0;

	constructor(bytes: Uint8Array) {
		this.#bytes = bytes;
	}

	read(count: number): number {
		let value = 0;
		{
			let left = count;
			const spin13 = (budget13: number): Break | undefined => {
				if (!(left > 0)) return BREAK;
				const bytePosition = this.#position >>> 3;
				if (bytePosition >= this.#bytes.byteLength) corrupt("truncated RarVM code");
				const bitPosition = this.#position & 7;
				const take = Math.min(left, 8 - bitPosition);
				value = value * 2 ** take + ((this.#bytes[bytePosition]! >>> (8 - bitPosition - take)) & (2 ** take - 1));
				this.#position += take;
				left -= take;

				return budget13 === 0 ? undefined : spin13(budget13 - 1);
			};
			unfold(() => spin13(64));
		}
		return value;
	}

	readData(): number {
		const prefix = this.read(2);
		if (prefix === 0) return this.read(4);
		if (prefix === 1) {
			const first = this.read(4);
			if (first === 0) return this.read(8) | 0xffffff00 | 0;
			return first * 16 + this.read(4);
		}
		if (prefix === 2) return this.read(16);
		return this.read(16) * 0x10000 + this.read(16);
	}
}

function identifyFilter(program: Uint8Array): number {
	const checksum = crc32(program);
	if (program.byteLength === 53 && checksum === 0xad576887) return 1;
	if (program.byteLength === 57 && checksum === 0x3cd7e57e) return 2;
	if (program.byteLength === 29 && checksum === 0x0e06077d) return 6;
	if (program.byteLength === 120 && checksum === 0x3769893f) return 3;
	if (program.byteLength === 149 && checksum === 0x1c2c5dc8) return 4;
	if (program.byteLength === 216 && checksum === 0xbc85e701) return 5;
	if (program.byteLength === 40 && checksum === 0x46b9c560) return 7;
	return 0;
}

function applyFilters(output: Uint8Array, filters: PendingFilter[]): void {
	each(filters, filter => {
		const data = output.subarray(filter.start, filter.start + filter.size);
		if (filter.type === 6) {
			const source = data.slice();
			let sourcePosition = 0;
			{
				let cursor6 = 0;
				const spin15 = (channel: number, budget14: number): Break | undefined => {
					if (!(channel < filter.channels)) return BREAK;
					let previous = 0;
					{
						let position = channel;
						const spin14 = (budget15: number): Break | undefined => {
							if (!(position < data.byteLength)) return BREAK;
							previous = (previous - source[sourcePosition++]!) & 0xff;
							data[position] = previous;

							position += filter.channels;
							return budget15 === 0 ? undefined : spin14(budget15 - 1);
						};
						unfold(() => spin14(64));
					}

					if (budget14 === 0) {
						cursor6 = channel + 1;
						return;
					}
					return spin15(channel + 1, budget14 - 1);
				};
				unfold(() => spin15(cursor6, 64));
			}
			return;
		}
		const compareOpcode = filter.type === 2 ? 0xe9 : 0xe8;
		{
			let position = 0;
			const spin16 = (budget16: number): Break | undefined => {
				if (!(position + 4 < data.byteLength)) return BREAK;
				const opcode = data[position++]!;
				if (opcode !== 0xe8 && opcode !== compareOpcode) return budget16 === 0 ? undefined : spin16(budget16 - 1);
				const offset = position + (filter.fileOffset >>> 0);
				const address = readInt32LE(data, position);
				if (address < 0) {
					if (address + offset >= 0) writeUInt32LE(data, position, address + 0x1000000);
				} else if (address - 0x1000000 < 0) {
					writeUInt32LE(data, position, address - offset);
				}
				position += 4;

				return budget16 === 0 ? undefined : spin16(budget16 - 1);
			};
			unfold(() => spin16(64));
		}
	});
}

function readLengthTable(bits: RarBits, previous: Uint8Array, size: number): Uint8Array {
	const preLengths = new Uint8Array(20);
	{
		let index = 0;
		const spin18 = (budget17: number): Break | undefined => {
			if (!(index < 20)) return BREAK;
			const length = bits.read(4);
			if (length === 15) {
				let zeroCount = bits.read(4);
				if (zeroCount !== 0) {
					zeroCount += 2;
					{
						const spin17 = (budget18: number): Break | undefined => {
							if (!(zeroCount-- > 0 && index < 20)) return BREAK;
							preLengths[index++] = 0;
							return budget18 === 0 ? undefined : spin17(budget18 - 1);
						};
						unfold(() => spin17(64));
					}
					index--;
					{
						index++;
						return budget17 === 0 ? undefined : spin18(budget17 - 1);
					}
				}
			}
			preLengths[index] = length;

			index++;
			return budget17 === 0 ? undefined : spin18(budget17 - 1);
		};
		unfold(() => spin18(64));
	}
	const preTable = new Huffman(20);
	preTable.build(preLengths, 0, 20);
	const lengths = new Uint8Array(size);
	{
		let position = 0;
		const spin21 = (budget19: number): Break | undefined => {
			if (!(position < size)) return BREAK;
			const symbol = preTable.decode(bits);
			if (symbol < 16) {
				lengths[position] = (symbol + previous[position]!) & 15;
				position++;
			} else if (symbol === 16 || symbol === 17) {
				let count = bits.read(symbol === 16 ? 3 : 7) + (symbol === 16 ? 3 : 11);
				const value = position === 0 ? 0 : lengths[position - 1]!;
				{
					const spin19 = (budget20: number): Break | undefined => {
						if (!(count-- > 0 && position < size)) return BREAK;
						lengths[position++] = value;
						return budget20 === 0 ? undefined : spin19(budget20 - 1);
					};
					unfold(() => spin19(64));
				}
			} else {
				let count = bits.read(symbol === 18 ? 3 : 7) + (symbol === 18 ? 3 : 11);
				{
					const spin20 = (budget21: number): Break | undefined => {
						if (!(count-- > 0 && position < size)) return BREAK;
						lengths[position++] = 0;
						return budget21 === 0 ? undefined : spin20(budget21 - 1);
					};
					unfold(() => spin20(64));
				}
			}

			return budget19 === 0 ? undefined : spin21(budget19 - 1);
		};
		unfold(() => spin21(64));
	}
	return lengths;
}

function corrupt(reason: string): never {
	throw new ArchiveError(`Invalid RAR4 archive: ${reason}`);
}
