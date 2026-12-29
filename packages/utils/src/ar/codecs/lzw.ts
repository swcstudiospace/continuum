import { ArchiveError, toArchiveError } from "../error";
import { BoundedOutput } from "./bounded-output";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const CLEAR_CODE = 256;
const FIRST_BLOCK_CODE = 257;
const MIN_BITS = 9;
const MAX_BITS = 16;

class LsbCodeReader {
	readonly #bytes: Uint8Array;
	#bitPosition = 0;
	#groupStart = 0;

	constructor(bytes: Uint8Array) {
		this.#bytes = bytes;
	}

	get remainingBits(): number {
		return this.#bytes.byteLength * 8 - this.#bitPosition;
	}

	read(width: number): number | undefined {
		if (this.remainingBits < width) {
			return undefined;
		}
		let value = 0;
		{
			let cursor = 0;
			const spin = (bit: number, budget: number): Break | undefined => {
				if (!(bit < width)) return BREAK;
				const position = this.#bitPosition + bit;
				value += ((this.#bytes[position >>> 3]! >>> (position & 7)) & 1) * 2 ** bit;

				if (budget === 0) {
					cursor = bit + 1;
					return;
				}
				return spin(bit + 1, budget - 1);
			};
			unfold(() => spin(cursor, 64));
		}
		this.#bitPosition += width;
		return value;
	}

	alignCodeGroup(width: number): void {
		const groupBits = width * 8;
		const aligned = this.#groupStart + Math.ceil((this.#bitPosition - this.#groupStart) / groupBits) * groupBits;
		if (aligned > this.#bytes.byteLength * 8) {
			throw new ArchiveError("Truncated compress (.Z) code group");
		}
		this.#bitPosition = aligned;
		this.#groupStart = aligned;
	}

	assertFinalPadding(): void {
		this.#assertZeroBits(this.#bytes.byteLength * 8);
	}

	#assertZeroBits(end: number): void {
		{
			let cursor2 = this.#bitPosition;
			const spin2 = (position: number, budget2: number): Break | undefined => {
				if (!(position < end)) return BREAK;
				if (((this.#bytes[position >>> 3]! >>> (position & 7)) & 1) !== 0) {
					throw new ArchiveError("Invalid non-zero compress (.Z) padding");
				}

				if (budget2 === 0) {
					cursor2 = position + 1;
					return;
				}
				return spin2(position + 1, budget2 - 1);
			};
			unfold(() => spin2(cursor2, 64));
		}
	}
}

function decode(bytes: Uint8Array, maxOutput: number): Uint8Array {
	if (!Number.isSafeInteger(maxOutput) || maxOutput < 0) {
		throw new ArchiveError("Invalid compress (.Z) output limit");
	}
	if (bytes.byteLength < 3) {
		throw new ArchiveError("Truncated compress (.Z) header");
	}
	if (bytes[0] !== 0x1f || bytes[1] !== 0x9d) {
		throw new ArchiveError("Invalid compress (.Z) header");
	}

	const flags = bytes[2]!;
	if ((flags & 0x60) !== 0) {
		throw new ArchiveError("Unsupported compress (.Z) header flags");
	}
	const maxBits = flags & 0x1f;
	if (maxBits < MIN_BITS || maxBits > MAX_BITS) {
		throw new ArchiveError(`Invalid compress (.Z) maximum code width ${maxBits}`);
	}
	const blockMode = (flags & 0x80) !== 0;
	const dictionaryLimit = 2 ** maxBits;
	const parents = new Uint16Array(dictionaryLimit);
	const suffixes = new Uint8Array(dictionaryLimit);
	const stack = new Uint8Array(dictionaryLimit);
	const reader = new LsbCodeReader(bytes.subarray(3));
	const output = new BoundedOutput(maxOutput, bytes.byteLength, "Compress (.Z)");

	let width = MIN_BITS;
	let dictionaryHead = blockMode ? FIRST_BLOCK_CODE : 256;
	let needsPreviousSuffix = false;

	{
		const spin4 = (budget3: number): Returned<Uint8Array> | undefined => {
			const code = reader.read(width);
			if (code === undefined) {
				reader.assertFinalPadding();
				return returning(output.finish());
			}
			if (code >= dictionaryHead) {
				throw new ArchiveError(`Corrupt compress (.Z) dictionary code ${code}`);
			}
			if (blockMode && code === CLEAR_CODE) {
				reader.alignCodeGroup(width);
				width = MIN_BITS;
				dictionaryHead = FIRST_BLOCK_CODE;
				needsPreviousSuffix = false;
				return budget3 === 0 ? undefined : spin4(budget3 - 1);
			}

			let current = code;
			let stackLength = 0;
			{
				const spin3 = (budget4: number): Break | undefined => {
					if (!(current >= 256)) return BREAK;
					if (current >= dictionaryHead || stackLength >= stack.length - 1) {
						throw new ArchiveError("Corrupt compress (.Z) dictionary chain");
					}
					stack[stackLength++] = suffixes[current]!;
					current = parents[current]!;

					return budget4 === 0 ? undefined : spin3(budget4 - 1);
				};
				unfold(() => spin3(64));
			}
			stack[stackLength++] = current;

			if (needsPreviousSuffix) {
				suffixes[dictionaryHead - 1] = current;
				if (code === dictionaryHead - 1) {
					stack[0] = current;
				}
			}
			output.appendReversed(stack, stackLength);

			if (dictionaryHead < dictionaryLimit) {
				needsPreviousSuffix = true;
				parents[dictionaryHead++] = code;
				if (dictionaryHead > 2 ** width && width < maxBits) {
					reader.alignCodeGroup(width);
					width++;
				}
			} else {
				needsPreviousSuffix = false;
			}

			return budget3 === 0 ? undefined : spin4(budget3 - 1);
		};
		return unfold(() => spin4(64)).value;
	}
}

/** Return whether bytes begin with the ncompress `.Z` magic number. */
export function isCompressZ(bytes: Uint8Array): boolean {
	return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x9d;
}

/** Decompress an ncompress `.Z` stream while enforcing a hard output bound. */
export async function lzwDecompress(bytes: Uint8Array, maxOutput: number): Promise<Uint8Array> {
	try {
		return decode(bytes, maxOutput);
	} catch (error) {
		throw toArchiveError(error);
	}
}
