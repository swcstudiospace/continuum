import { crc32 } from "./checksums";
import { ArchiveError } from "./error";
import { assertArchiveMemberSizeField, assertEntryCount, assertIndexSize, assertInMemorySize } from "./limits";
import {
	assertArchivePathBytes,
	assertArchivePathString,
	canonicalLinkTarget,
	normalizeArchiveEntryPath,
} from "./paths";
import {
	type SevenZipBindPair,
	type SevenZipCoder,
	type SevenZipFolderRecord,
	SevenZipFolderSource,
} from "./sevenzip/decode";
import type { ByteSource } from "./source";
import type { ArchiveIndexEntry, FormatReader, FormatReadOptions, MemberSource } from "./types";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	eachAsync,
	iterateAsync,
	returning,
	unfold,
	unfoldAsync,
} from "@swcstudio/continuum-kernel/unfold";

const SIGNATURE = Uint8Array.of(0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c);
// WHATWG maps the "utf-16" label to the UTF-16LE decoder 7z names use.
const UTF16_LE = new TextDecoder("utf-16", { fatal: true });
const UTF8 = new TextDecoder("utf-8", { fatal: true });
const FILETIME_EPOCH_MS = 11_644_473_600_000;

class HeaderReader {
	readonly bytes: Uint8Array;
	pos = 0;

	constructor(bytes: Uint8Array) {
		this.bytes = bytes;
	}

	get remaining(): number {
		return this.bytes.byteLength - this.pos;
	}

	readByte(): number {
		if (this.pos >= this.bytes.byteLength) throw new ArchiveError("Invalid 7z header: truncated data");
		return this.bytes[this.pos++]!;
	}

	readBytes(size: number): Uint8Array {
		if (!Number.isSafeInteger(size) || size < 0 || size > this.remaining)
			throw new ArchiveError("Invalid 7z header: truncated or invalid-sized data");
		const result = this.bytes.subarray(this.pos, this.pos + size);
		this.pos += size;
		return result;
	}

	readUInt32(): number {
		const bytes = this.readBytes(4);
		return (bytes[0]! | (bytes[1]! << 8) | (bytes[2]! << 16) | (bytes[3]! << 24)) >>> 0;
	}

	readUInt64BigInt(): bigint {
		const bytes = this.readBytes(8);
		let value = 0n;
		{
			let cursor = 0;
			const spin = (index: number, budget: number): Break | undefined => {
				if (!(index < 8)) return BREAK;
				value |= BigInt(bytes[index]!) << BigInt(index * 8);
				if (budget === 0) {
					cursor = index + 1;
					return;
				}
				return spin(index + 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
		return value;
	}

	readNumberBigInt(): bigint {
		const first = this.readByte();
		let value = 0n;
		let mask = 0x80;
		{
			let cursor2 = 0;
			const spin2 = (index: number, budget2: number): Returned<bigint> | Break | undefined => {
				if (!(index < 8)) return BREAK;
				if ((first & mask) === 0) return returning(value | (BigInt(first & (mask - 1)) << BigInt(index * 8)));
				value |= BigInt(this.readByte()) << BigInt(index * 8);
				mask >>>= 1;

				if (budget2 === 0) {
					cursor2 = index + 1;
					return;
				}
				return spin2(index + 1, budget2 - 1);
			};
			{
				const walked = unfold(() => spin2(cursor2, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		return value;
	}

	readNumber(what = "number"): number {
		const value = this.readNumberBigInt();
		if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ArchiveError(`7z ${what} is too large to read safely`);
		return Number(value);
	}

	skipSizedProperty(): void {
		this.readBytes(this.readNumber("property size"));
	}
}

interface Digests {
	defined: boolean[];
	values: Array<number | undefined>;
}

interface SevenZipSubstream {
	folderIndex: number;
	offset: number;
	size: number;
	crc?: number;
}

interface SevenZipStreams {
	packPosition: number;
	packSizes: number[];
	packCrcs: Array<number | undefined>;
	folders: SevenZipFolderRecord[];
	substreams: SevenZipSubstream[];
}

interface FileMetadata {
	names: string[];
	emptyStreams: boolean[];
	emptyFiles: boolean[];
	antiFiles: boolean[];
	mtimes: Array<number | undefined>;
	attributes: Array<number | undefined>;
}

function readBoolVector(reader: HeaderReader, count: number): boolean[] {
	// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
	const result = new Array<boolean>(count);
	let byte = 0;
	let mask = 0;
	{
		let index = 0;
		const spin3 = (budget3: number): Break | undefined => {
			if (!(index < count)) return BREAK;
			if (mask === 0) {
				byte = reader.readByte();
				mask = 0x80;
			}
			result[index] = (byte & mask) !== 0;
			mask >>>= 1;

			index++;
			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}
	return result;
}

function readDefinedVector(reader: HeaderReader, count: number): boolean[] {
	if (reader.readByte() !== 0) {
		// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
		return new Array<boolean>(count).fill(true);
	}
	return readBoolVector(reader, count);
}

function readDigests(reader: HeaderReader, count: number): Digests {
	const defined = readDefinedVector(reader, count);
	// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
	const values = new Array<number | undefined>(count);
	{
		let index = 0;
		const spin4 = (budget4: number): Break | undefined => {
			if (!(index < count)) return BREAK;
			if (defined[index]) values[index] = reader.readUInt32();
			index++;
			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		unfold(() => spin4(64));
	}
	return { defined, values };
}

function expectId(reader: HeaderReader, expected: number, context: string): void {
	const actual = reader.readNumber("property ID");
	if (actual !== expected)
		throw new ArchiveError(
			`Invalid 7z header: expected ${context} ID 0x${expected.toString(16)}, got 0x${actual.toString(16)}`,
		);
}

function parseFolder(reader: HeaderReader, options: FormatReadOptions): SevenZipFolderRecord {
	const coderCount = reader.readNumber("folder coder count");
	if (coderCount === 0 || coderCount > options.limits.maxEntries)
		throw new ArchiveError("Invalid 7z folder coder count");
	const coders: SevenZipCoder[] = [];
	let totalInputs = 0;
	let totalOutputs = 0;
	{
		let cursor3 = 0;
		const spin5 = (index: number, budget5: number): Break | undefined => {
			if (!(index < coderCount)) return BREAK;
			const flags = reader.readByte();
			if ((flags & 0xc0) !== 0) throw new ArchiveError("Unsupported 7z coder alternatives or reserved flags");
			const idSize = flags & 0x0f;
			if (idSize === 0 || idSize > 8) throw new ArchiveError("Invalid 7z coder method ID size");
			let id = 0n;
			each(reader.readBytes(idSize), byte => {
				id = (id << 8n) | BigInt(byte);
			});
			const complex = (flags & 0x10) !== 0;
			const numInputs = complex ? reader.readNumber("coder input count") : 1;
			const numOutputs = complex ? reader.readNumber("coder output count") : 1;
			if (
				numInputs === 0 ||
				numOutputs === 0 ||
				totalInputs + numInputs > options.limits.maxEntries ||
				totalOutputs + numOutputs > options.limits.maxEntries
			) {
				throw new ArchiveError("Invalid or excessive 7z coder stream count");
			}
			const propertySize = (flags & 0x20) !== 0 ? reader.readNumber("coder properties size") : 0;
			assertIndexSize(propertySize, options.limits, "coder properties");
			const properties = reader.readBytes(propertySize).slice();
			coders.push({ id, properties, inputStart: totalInputs, outputStart: totalOutputs, numInputs, numOutputs });
			totalInputs += numInputs;
			totalOutputs += numOutputs;

			if (budget5 === 0) {
				cursor3 = index + 1;
				return;
			}
			return spin5(index + 1, budget5 - 1);
		};
		unfold(() => spin5(cursor3, 64));
	}
	const bindCount = totalOutputs - 1;
	if (bindCount < 0 || bindCount > totalInputs) throw new ArchiveError("Invalid 7z folder bind-pair count");
	const bindPairs: SevenZipBindPair[] = [];
	const usedInputs = new Set<number>();
	const usedOutputs = new Set<number>();
	{
		let cursor4 = 0;
		const spin6 = (index: number, budget6: number): Break | undefined => {
			if (!(index < bindCount)) return BREAK;
			const input = reader.readNumber("bind input index");
			const output = reader.readNumber("bind output index");
			if (input >= totalInputs || output >= totalOutputs || usedInputs.has(input) || usedOutputs.has(output))
				throw new ArchiveError("Invalid 7z folder bind pair");
			usedInputs.add(input);
			usedOutputs.add(output);
			bindPairs.push({ input, output });

			if (budget6 === 0) {
				cursor4 = index + 1;
				return;
			}
			return spin6(index + 1, budget6 - 1);
		};
		unfold(() => spin6(cursor4, 64));
	}
	const packedCount = totalInputs - bindCount;
	const packedIndices: number[] = [];
	if (packedCount === 1) {
		{
			let cursor5 = 0;
			const spin7 = (index: number, budget7: number): Break | undefined => {
				if (!(index < totalInputs)) return BREAK;
				if (!usedInputs.has(index)) packedIndices.push(index);
				if (budget7 === 0) {
					cursor5 = index + 1;
					return;
				}
				return spin7(index + 1, budget7 - 1);
			};
			unfold(() => spin7(cursor5, 64));
		}
	} else {
		{
			let cursor6 = 0;
			const spin8 = (index: number, budget8: number): Break | undefined => {
				if (!(index < packedCount)) return BREAK;
				const packed = reader.readNumber("packed stream index");
				if (packed >= totalInputs || usedInputs.has(packed))
					throw new ArchiveError("Invalid 7z packed stream index");
				usedInputs.add(packed);
				packedIndices.push(packed);

				if (budget8 === 0) {
					cursor6 = index + 1;
					return;
				}
				return spin8(index + 1, budget8 - 1);
			};
			unfold(() => spin8(cursor6, 64));
		}
	}
	if (packedIndices.length !== packedCount) throw new ArchiveError("Invalid 7z folder packed-stream map");
	return { coders, bindPairs, packedIndices, unpackSizes: [], packOffsets: [], packSizes: [], packCrcs: [] };
}

function finalFolderOutput(folder: SevenZipFolderRecord): number {
	const bound = new Set(folder.bindPairs.map(pair => pair.output));
	const outputs = folder.coders.flatMap(coder =>
		Array.from({ length: coder.numOutputs }, (_, index) => coder.outputStart + index),
	);
	const final = outputs.filter(index => !bound.has(index));
	if (final.length !== 1) throw new ArchiveError("Unsupported 7z folder with multiple final output streams");
	return final[0]!;
}

function parsePackInfo(reader: HeaderReader, streams: SevenZipStreams, options: FormatReadOptions): void {
	streams.packPosition = reader.readNumber("pack position");
	const count = reader.readNumber("pack stream count");
	if (count > options.limits.maxEntries) throw new ArchiveError("7z has too many packed streams");
	{
		const spin10 = (budget9: number): Break | undefined => {
			const id = reader.readNumber("PackInfo property ID");
			if (id === 0) return BREAK;
			if (id === 9) {
				if (streams.packSizes.length !== 0) throw new ArchiveError("Invalid duplicate 7z pack sizes");
				{
					let cursor7 = 0;
					const spin9 = (index: number, budget10: number): Break | undefined => {
						if (!(index < count)) return BREAK;
						streams.packSizes.push(reader.readNumber("packed stream size"));
						if (budget10 === 0) {
							cursor7 = index + 1;
							return;
						}
						return spin9(index + 1, budget10 - 1);
					};
					unfold(() => spin9(cursor7, 64));
				}
			} else if (id === 10) {
				if (streams.packCrcs.length !== 0) throw new ArchiveError("Invalid duplicate 7z pack CRCs");
				streams.packCrcs = readDigests(reader, count).values;
			} else reader.skipSizedProperty();

			return budget9 === 0 ? undefined : spin10(budget9 - 1);
		};
		unfold(() => spin10(64));
	}
	if (streams.packSizes.length !== count) throw new ArchiveError("Invalid 7z PackInfo without complete sizes");
	if (streams.packCrcs.length === 0) {
		// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
		streams.packCrcs = new Array(count).fill(undefined);
	}
}

function parseUnpackInfo(reader: HeaderReader, streams: SevenZipStreams, options: FormatReadOptions): void {
	expectId(reader, 11, "Folder");
	const count = reader.readNumber("folder count");
	if (count > options.limits.maxEntries) throw new ArchiveError("7z has too many folders");
	if (reader.readByte() !== 0) throw new ArchiveError("Unsupported 7z external folder definitions");
	{
		let cursor8 = 0;
		const spin11 = (index: number, budget11: number): Break | undefined => {
			if (!(index < count)) return BREAK;
			streams.folders.push(parseFolder(reader, options));
			if (budget11 === 0) {
				cursor8 = index + 1;
				return;
			}
			return spin11(index + 1, budget11 - 1);
		};
		unfold(() => spin11(cursor8, 64));
	}
	expectId(reader, 12, "CodersUnpackSize");
	each(streams.folders, folder => {
		const outputCount = folder.coders.reduce((sum, coder) => sum + coder.numOutputs, 0);
		{
			let cursor9 = 0;
			const spin12 = (index: number, budget12: number): Break | undefined => {
				if (!(index < outputCount)) return BREAK;
				folder.unpackSizes.push(reader.readNumber("coder unpack size"));
				if (budget12 === 0) {
					cursor9 = index + 1;
					return;
				}
				return spin12(index + 1, budget12 - 1);
			};
			unfold(() => spin12(cursor9, 64));
		}
	});
	{
		const spin14 = (budget13: number): Break | undefined => {
			const id = reader.readNumber("UnpackInfo property ID");
			if (id === 0) return BREAK;
			if (id === 10) {
				const digests = readDigests(reader, count);
				{
					let index = 0;
					const spin13 = (budget14: number): Break | undefined => {
						if (!(index < count)) return BREAK;
						streams.folders[index]!.crc = digests.values[index];
						index++;
						return budget14 === 0 ? undefined : spin13(budget14 - 1);
					};
					unfold(() => spin13(64));
				}
			} else reader.skipSizedProperty();

			return budget13 === 0 ? undefined : spin14(budget13 - 1);
		};
		unfold(() => spin14(64));
	}
}

function parseSubStreamsInfo(reader: HeaderReader, streams: SevenZipStreams): void {
	// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
	const counts = new Array<number>(streams.folders.length).fill(1);
	let sizes: number[] | undefined;
	let rawDigests: Digests | undefined;
	{
		const spin19 = (budget15: number): Break | undefined => {
			const id = reader.readNumber("SubStreamsInfo property ID");
			if (id === 0) return BREAK;
			if (id === 13) {
				{
					let index = 0;
					const spin15 = (budget16: number): Break | undefined => {
						if (!(index < counts.length)) return BREAK;
						counts[index] = reader.readNumber("folder substream count");
						index++;
						return budget16 === 0 ? undefined : spin15(budget16 - 1);
					};
					unfold(() => spin15(64));
				}
			} else if (id === 9) {
				sizes = [];
				{
					let cursor10 = 0;
					const spin17 = (folderIndex: number, budget17: number): Break | undefined => {
						if (!(folderIndex < streams.folders.length)) return BREAK;
						{
							let cursor11 = 1;
							const spin16 = (index: number, budget18: number): Break | undefined => {
								if (!(index < counts[folderIndex]!)) return BREAK;
								sizes!.push(reader.readNumber("substream size"));
								if (budget18 === 0) {
									cursor11 = index + 1;
									return;
								}
								return spin16(index + 1, budget18 - 1);
							};
							unfold(() => spin16(cursor11, 64));
						}

						if (budget17 === 0) {
							cursor10 = folderIndex + 1;
							return;
						}
						return spin17(folderIndex + 1, budget17 - 1);
					};
					unfold(() => spin17(cursor10, 64));
				}
			} else if (id === 10) {
				let digestCount = 0;
				{
					let cursor12 = 0;
					const spin18 = (index: number, budget19: number): Break | undefined => {
						if (!(index < counts.length)) return BREAK;
						if (counts[index] !== 1 || streams.folders[index]!.crc === undefined) digestCount += counts[index]!;
						if (budget19 === 0) {
							cursor12 = index + 1;
							return;
						}
						return spin18(index + 1, budget19 - 1);
					};
					unfold(() => spin18(cursor12, 64));
				}
				rawDigests = readDigests(reader, digestCount);
			} else reader.skipSizedProperty();

			return budget15 === 0 ? undefined : spin19(budget15 - 1);
		};
		unfold(() => spin19(64));
	}
	let sizeIndex = 0;
	let digestIndex = 0;
	{
		let cursor13 = 0;
		const spin21 = (folderIndex: number, budget20: number): Break | undefined => {
			if (!(folderIndex < streams.folders.length)) return BREAK;
			const folder = streams.folders[folderIndex]!;
			const count = counts[folderIndex]!;
			let offset = 0;
			const folderSize = folder.unpackSizes[finalFolderOutput(folder)]!;
			{
				let cursor14 = 0;
				const spin20 = (index: number, budget21: number): Break | undefined => {
					if (!(index < count)) return BREAK;
					const size =
						index + 1 === count
							? folderSize - offset
							: (sizes?.[sizeIndex++] ??
								(() => {
									throw new ArchiveError("Invalid 7z SubStreamsInfo without sizes");
								})());
					if (size < 0 || offset + size > folderSize) throw new ArchiveError("Invalid 7z substream size total");
					let checksum: number | undefined;
					if (count === 1 && folder.crc !== undefined) checksum = folder.crc;
					else checksum = rawDigests?.values[digestIndex++];
					streams.substreams.push({ folderIndex, offset, size, crc: checksum });
					offset += size;

					if (budget21 === 0) {
						cursor14 = index + 1;
						return;
					}
					return spin20(index + 1, budget21 - 1);
				};
				unfold(() => spin20(cursor14, 64));
			}
			if (offset !== folderSize) throw new ArchiveError("Invalid 7z substream sizes");

			if (budget20 === 0) {
				cursor13 = folderIndex + 1;
				return;
			}
			return spin21(folderIndex + 1, budget20 - 1);
		};
		unfold(() => spin21(cursor13, 64));
	}
}

function assignPackStreams(streams: SevenZipStreams, sourceSize: number): void {
	let absolute = 32 + streams.packPosition;
	const offsets: number[] = [];
	each(streams.packSizes, size => {
		if (!Number.isSafeInteger(absolute) || absolute < 0 || size < 0 || absolute + size > sourceSize)
			throw new ArchiveError("Invalid 7z packed-stream range");
		offsets.push(absolute);
		absolute += size;
	});
	let packIndex = 0;
	each(streams.folders, folder => {
		{
			let cursor15 = 0;
			const spin22 = (index: number, budget22: number): Break | undefined => {
				if (!(index < folder.packedIndices.length)) return BREAK;
				if (packIndex >= streams.packSizes.length)
					throw new ArchiveError("Invalid 7z folder-to-pack-stream mapping");
				folder.packOffsets.push(offsets[packIndex]!);
				folder.packSizes.push(streams.packSizes[packIndex]!);
				folder.packCrcs.push(streams.packCrcs[packIndex]);
				packIndex++;

				if (budget22 === 0) {
					cursor15 = index + 1;
					return;
				}
				return spin22(index + 1, budget22 - 1);
			};
			unfold(() => spin22(cursor15, 64));
		}
	});
	if (packIndex !== streams.packSizes.length) throw new ArchiveError("Invalid unused 7z packed streams");
}

function parseStreamsInfo(reader: HeaderReader, sourceSize: number, options: FormatReadOptions): SevenZipStreams {
	const streams: SevenZipStreams = { packPosition: 0, packSizes: [], packCrcs: [], folders: [], substreams: [] };
	{
		const spin23 = (budget23: number): Break | undefined => {
			const id = reader.readNumber("StreamsInfo property ID");
			if (id === 0) return BREAK;
			if (id === 6) parsePackInfo(reader, streams, options);
			else if (id === 7) parseUnpackInfo(reader, streams, options);
			else if (id === 8) parseSubStreamsInfo(reader, streams);
			else throw new ArchiveError(`Unsupported 7z StreamsInfo property ID 0x${id.toString(16)}`);

			return budget23 === 0 ? undefined : spin23(budget23 - 1);
		};
		unfold(() => spin23(64));
	}
	if (streams.folders.length > 0 && streams.substreams.length === 0) {
		{
			let cursor16 = 0;
			const spin24 = (index: number, budget24: number): Break | undefined => {
				if (!(index < streams.folders.length)) return BREAK;
				const folder = streams.folders[index]!;
				streams.substreams.push({
					folderIndex: index,
					offset: 0,
					size: folder.unpackSizes[finalFolderOutput(folder)]!,
					crc: folder.crc,
				});

				if (budget24 === 0) {
					cursor16 = index + 1;
					return;
				}
				return spin24(index + 1, budget24 - 1);
			};
			unfold(() => spin24(cursor16, 64));
		}
	}
	assignPackStreams(streams, sourceSize);
	return streams;
}

async function decodeMetadataStreams(
	source: ByteSource,
	streams: SevenZipStreams,
	options: FormatReadOptions,
): Promise<Uint8Array[]> {
	const buffers: Uint8Array[] = [];
	await eachAsync(streams.folders, async folder => {
		const size = folder.unpackSizes[finalFolderOutput(folder)]!;
		assertIndexSize(size, options.limits, "decoded header");
		assertInMemorySize(size, options.limits);
		buffers.push(await new SevenZipFolderSource(source, folder, options.limits).read());
	});
	return buffers;
}

function selectPropertyStream(reader: HeaderReader, external: Uint8Array[]): HeaderReader {
	const isExternal = reader.readByte();
	if (isExternal === 0) return reader;
	if (isExternal !== 1) throw new ArchiveError("Invalid 7z external-property flag");
	const index = reader.readNumber("external property stream index");
	const bytes = external[index];
	if (!bytes) throw new ArchiveError("Invalid 7z external property stream index");
	return new HeaderReader(bytes);
}

function parseNames(reader: HeaderReader, count: number, external: Uint8Array[], maxPathBytes: number): string[] {
	const values = selectPropertyStream(reader, external);
	const names: string[] = [];
	{
		let cursor17 = 0;
		const spin26 = (index: number, budget25: number): Break | undefined => {
			if (!(index < count)) return BREAK;
			const start = values.pos;
			{
				const spin25 = (budget26: number): Break | undefined => {
					if (!(values.remaining >= 2 && (values.bytes[values.pos] !== 0 || values.bytes[values.pos + 1] !== 0)))
						return BREAK;
					values.pos += 2;
					return budget26 === 0 ? undefined : spin25(budget26 - 1);
				};
				unfold(() => spin25(64));
			}
			assertArchivePathBytes(values.pos - start, "encoded member path", maxPathBytes * 2);
			if (values.remaining < 2) throw new ArchiveError("Invalid 7z UTF-16 file-name table");
			let name: string;
			try {
				name = UTF16_LE.decode(values.bytes.subarray(start, values.pos));
			} catch {
				throw new ArchiveError("Invalid 7z UTF-16 file name");
			}
			values.pos += 2;
			assertArchivePathString(name, "member path", maxPathBytes);
			names.push(name);

			if (budget25 === 0) {
				cursor17 = index + 1;
				return;
			}
			return spin26(index + 1, budget25 - 1);
		};
		unfold(() => spin26(cursor17, 64));
	}
	return names;
}

/**
 * Read a per-file property vector: a defined-bit vector, then one `readValue` per defined file from the
 * property stream; undefined entries stay undefined.
 */
function parseDefinedProperty(
	reader: HeaderReader,
	count: number,
	external: Uint8Array[],
	readValue: (values: HeaderReader) => number | undefined,
): Array<number | undefined> {
	const defined = readDefinedVector(reader, count);
	const values = selectPropertyStream(reader, external);
	// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
	const result = new Array<number | undefined>(count);
	{
		let index = 0;
		const spin27 = (budget27: number): Break | undefined => {
			if (!(index < count)) return BREAK;
			if (defined[index]) result[index] = readValue(values);
			index++;
			return budget27 === 0 ? undefined : spin27(budget27 - 1);
		};
		unfold(() => spin27(64));
	}
	return result;
}

function parseTimes(reader: HeaderReader, count: number, external: Uint8Array[]): Array<number | undefined> {
	return parseDefinedProperty(reader, count, external, values => {
		const milliseconds = Number(values.readUInt64BigInt() / 10_000n) - FILETIME_EPOCH_MS;
		return Number.isFinite(milliseconds) ? milliseconds : undefined;
	});
}

function parseFilesInfo(reader: HeaderReader, external: Uint8Array[], options: FormatReadOptions): FileMetadata {
	const count = reader.readNumber("file count");
	assertEntryCount(count, options.limits);
	const metadata: FileMetadata = {
		// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
		names: new Array<string>(count).fill(""),
		// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
		emptyStreams: new Array<boolean>(count).fill(false),
		emptyFiles: [],
		antiFiles: [],
		// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
		mtimes: new Array<number | undefined>(count),
		// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
		attributes: new Array<number | undefined>(count),
	};
	{
		const spin29 = (budget28: number): Break | undefined => {
			const id = reader.readNumber("FilesInfo property ID");
			if (id === 0) return BREAK;
			const size = reader.readNumber("FilesInfo property size");
			assertIndexSize(size, options.limits, "file property");
			const property = new HeaderReader(reader.readBytes(size));
			if (id === 14) metadata.emptyStreams = readBoolVector(property, count);
			else if (id === 15)
				metadata.emptyFiles = readBoolVector(property, metadata.emptyStreams.filter(Boolean).length);
			else if (id === 16)
				metadata.antiFiles = readBoolVector(property, metadata.emptyStreams.filter(Boolean).length);
			else if (id === 17) metadata.names = parseNames(property, count, external, options.limits.maxPathBytes);
			else if (id === 20) metadata.mtimes = parseTimes(property, count, external);
			else if (id === 21)
				metadata.attributes = parseDefinedProperty(property, count, external, values => values.readUInt32());
			else if (id === 25) {
				const spin28 = (budget29: number): Break | undefined => {
					if (!(property.remaining > 0)) return BREAK;
					if (property.readByte() !== 0) throw new ArchiveError("Invalid non-zero 7z dummy property");
					else property.pos = property.bytes.byteLength;
					return budget29 === 0 ? undefined : spin28(budget29 - 1);
				};
				unfold(() => spin28(64));
			}
			if (property.remaining !== 0) throw new ArchiveError(`Invalid 7z file property 0x${id.toString(16)} length`);

			return budget28 === 0 ? undefined : spin29(budget28 - 1);
		};
		unfold(() => spin29(64));
	}
	return metadata;
}

async function parseHeader(
	source: ByteSource,
	bytes: Uint8Array,
	options: FormatReadOptions,
): Promise<{ streams: SevenZipStreams; files: FileMetadata }> {
	const reader = new HeaderReader(bytes);
	expectId(reader, 1, "Header");
	let additional: Uint8Array[] = [];
	let streams: SevenZipStreams | undefined;
	let files: FileMetadata | undefined;
	{
		await unfoldAsync(async () => {
			const id = reader.readNumber("Header property ID");
			if (id === 0) return BREAK;
			if (id === 2) {
				{
					const spin30 = (budget30: number): Break | undefined => {
						const propertyId = reader.readNumber("archive property ID");
						if (propertyId === 0) return BREAK;
						reader.skipSizedProperty();

						return budget30 === 0 ? undefined : spin30(budget30 - 1);
					};
					unfold(() => spin30(64));
				}
			} else if (id === 3)
				additional = await decodeMetadataStreams(source, parseStreamsInfo(reader, source.size, options), options);
			else if (id === 4) streams = parseStreamsInfo(reader, source.size, options);
			else if (id === 5) files = parseFilesInfo(reader, additional, options);
			else throw new ArchiveError(`Unsupported 7z header property ID 0x${id.toString(16)}`);
		});
	}
	if (reader.remaining !== 0) throw new ArchiveError("Invalid 7z trailing header data");
	if (!streams) streams = { packPosition: 0, packSizes: [], packCrcs: [], folders: [], substreams: [] };
	if (!files) files = { names: [], emptyStreams: [], emptyFiles: [], antiFiles: [], mtimes: [], attributes: [] };
	return { streams, files };
}

class SevenZipMemberSource implements MemberSource {
	readonly #folder: SevenZipFolderSource;
	readonly #offset: number;
	readonly #size: number;
	readonly #crc?: number;

	constructor(folder: SevenZipFolderSource, stream: SevenZipSubstream) {
		this.#folder = folder;
		this.#offset = stream.offset;
		this.#size = stream.size;
		this.#crc = stream.crc;
	}

	async read(size: number, memberPath: string): Promise<Uint8Array> {
		if (size !== this.#size)
			throw new ArchiveError(`7z member '${memberPath}' declared size changed during extraction`);
		const folder = await this.#folder.read();
		if (this.#offset < 0 || this.#offset + size > folder.byteLength)
			throw new ArchiveError(`Invalid 7z member '${memberPath}' folder range`);
		const bytes = folder.subarray(this.#offset, this.#offset + size);
		if (this.#crc !== undefined && crc32(bytes) !== this.#crc)
			throw new ArchiveError(`Invalid 7z member '${memberPath}' CRC32 mismatch`);
		return bytes.slice();
	}
}

class EmptyMemberSource implements MemberSource {
	async read(size: number, memberPath: string): Promise<Uint8Array> {
		if (size !== 0) throw new ArchiveError(`Invalid empty 7z member '${memberPath}' size`);
		return new Uint8Array(0);
	}
}

const EMPTY_MEMBER_SOURCE = new EmptyMemberSource();

async function buildEntries(
	source: ByteSource,
	streams: SevenZipStreams,
	files: FileMetadata,
	options: FormatReadOptions,
): Promise<ArchiveIndexEntry[]> {
	const folderSources = streams.folders.map(folder => new SevenZipFolderSource(source, folder, options.limits));
	const entries: ArchiveIndexEntry[] = [];
	let emptyIndex = 0;
	let streamIndex = 0;
	await iterateAsync(
		0 as number,
		fileIndex => fileIndex < files.names.length,
		fileIndex => fileIndex + 1,
		async (fileIndex: number) => {
			const rawPath = files.names[fileIndex]!;
			const path = normalizeArchiveEntryPath(rawPath);
			const emptyStream = files.emptyStreams[fileIndex] ?? false;
			const emptyFile = emptyStream ? (files.emptyFiles[emptyIndex] ?? false) : false;
			const anti = emptyStream ? (files.antiFiles[emptyIndex] ?? false) : false;
			if (emptyStream) emptyIndex++;
			const stream = emptyStream ? undefined : streams.substreams[streamIndex++];
			if (!emptyStream && !stream) throw new ArchiveError("Invalid 7z file-to-substream mapping");
			if (!path || anti) return;
			const attribute = files.attributes[fileIndex];
			const mode = attribute !== undefined && attribute >>> 16 !== 0 ? attribute >>> 16 : undefined;
			const isSymlink = mode !== undefined && (mode & 0o170000) === 0o120000;
			const isDirectory =
				(emptyStream && !emptyFile) ||
				(attribute !== undefined && (attribute & 0x10) !== 0) ||
				(mode !== undefined && (mode & 0o170000) === 0o040000);
			const size = stream?.size ?? 0;
			assertArchiveMemberSizeField(size, path);
			const entry: ArchiveIndexEntry = { path, isDirectory, size, mtimeMs: files.mtimes[fileIndex], mode };
			if (isSymlink && stream) {
				assertArchivePathBytes(size, "link target", options.limits.maxPathBytes);
				const member = new SevenZipMemberSource(folderSources[stream.folderIndex]!, stream);
				let target: string;
				try {
					target = UTF8.decode(await member.read(size, path));
				} catch (error) {
					if (error instanceof ArchiveError) throw error;
					throw new ArchiveError(`Invalid UTF-8 symlink target in 7z member '${path}'`);
				}
				assertArchivePathString(target, "link target", options.limits.maxPathBytes);
				const canonical = canonicalLinkTarget(path, target);
				entry.storage = { type: "link", targetPath: canonical.targetPath, resolveTarget: canonical.resolveTarget };
			} else if (!isDirectory) {
				entry.storage = stream
					? { type: "member", source: new SevenZipMemberSource(folderSources[stream.folderIndex]!, stream) }
					: { type: "member", source: EMPTY_MEMBER_SOURCE };
			}
			entries.push(entry);
			assertEntryCount(entries.length, options.limits);
		},
	);
	if (streamIndex !== streams.substreams.length) throw new ArchiveError("Invalid unused 7z substreams");
	return entries;
}

/** Whether bytes begin with the canonical 7z signature. */
export function sniffSevenZip(bytes: Uint8Array): boolean {
	if (bytes.byteLength < SIGNATURE.byteLength) return false;
	{
		let cursor18 = 0;
		const spin31 = (index: number, budget31: number): Returned<boolean> | Break | undefined => {
			if (!(index < SIGNATURE.byteLength)) return BREAK;
			if (bytes[index] !== SIGNATURE[index]) return returning(false);
			if (budget31 === 0) {
				cursor18 = index + 1;
				return;
			}
			return spin31(index + 1, budget31 - 1);
		};
		{
			const walked1 = unfold(() => spin31(cursor18, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return true;
}

/** Index a 7z archive and lazily decode member folders on extraction. */
export const readSevenZip: FormatReader = async (source, options) => {
	try {
		if (source.size < 32) throw new ArchiveError("Invalid 7z archive: truncated signature header");
		const signatureHeader = await source.read(0, 32);
		if (!sniffSevenZip(signatureHeader)) throw new ArchiveError("Invalid 7z archive signature");
		if (signatureHeader[6] !== 0) throw new ArchiveError(`Unsupported 7z major version ${signatureHeader[6]}`);
		if (crc32(signatureHeader.subarray(12, 32)) !== new HeaderReader(signatureHeader.subarray(8, 12)).readUInt32())
			throw new ArchiveError("Invalid 7z start-header CRC32 mismatch");
		const start = new HeaderReader(signatureHeader.subarray(12));
		const nextOffset = start.readUInt64BigInt();
		const nextSize = start.readUInt64BigInt();
		const nextCrc = start.readUInt32();
		if (nextOffset > BigInt(Number.MAX_SAFE_INTEGER) || nextSize > BigInt(Number.MAX_SAFE_INTEGER))
			throw new ArchiveError("7z header offsets or sizes are too large to read safely");
		const headerStart = 32 + Number(nextOffset);
		const headerSize = Number(nextSize);
		assertIndexSize(headerSize, options.limits, "next header");
		if (!Number.isSafeInteger(headerStart) || headerStart < 32 || headerStart + headerSize > source.size)
			throw new ArchiveError("Invalid 7z next-header range");
		let header = await source.read(headerStart, headerStart + headerSize);
		if (crc32(header) !== nextCrc) throw new ArchiveError("Invalid 7z next-header CRC32 mismatch");
		const first = new HeaderReader(header).readNumber("next-header ID");
		if (first === 23) {
			const encodedReader = new HeaderReader(header);
			encodedReader.readNumber();
			const encodedStreams = parseStreamsInfo(encodedReader, source.size, options);
			if (encodedReader.remaining !== 0) throw new ArchiveError("Invalid 7z encoded-header trailing data");
			const decoded = await decodeMetadataStreams(source, encodedStreams, options);
			if (decoded.length !== 1) throw new ArchiveError("Invalid 7z encoded header folder count");
			header = decoded[0]!;
			if (new HeaderReader(header).readNumber("decoded-header ID") !== 1)
				throw new ArchiveError("Invalid decoded 7z header marker");
		} else if (first !== 1) throw new ArchiveError(`Unsupported 7z next-header ID 0x${first.toString(16)}`);
		const parsed = await parseHeader(source, header, options);
		return await buildEntries(source, parsed.streams, parsed.files, options);
	} catch (error) {
		if (error instanceof ArchiveError) throw error;
		throw new ArchiveError(`Invalid 7z archive: ${error instanceof Error ? error.message : String(error)}`);
	}
};
