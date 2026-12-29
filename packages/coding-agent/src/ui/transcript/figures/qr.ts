/**
 * QR Code symbols (ISO/IEC 18004) for short texts: byte mode, the smallest
 * version that holds the text at the requested error-correction level, and
 * the data mask with the lowest penalty score.
 */

/** Error-correction level: share of codewords that may be restored (~7/15/25/30 %). */
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export type QrLevel = "L" | "M" | "Q" | "H";

/** A QR symbol: `size`×`size` modules, row-major, `true` dark. */
export interface QrSymbol {
	readonly version: number;
	readonly level: QrLevel;
	readonly mask: number;
	readonly size: number;
	readonly modules: readonly (readonly boolean[])[];
}

/** Two-bit format code and table row of each level. */
const LEVELS: Readonly<Record<QrLevel, { readonly format: number; readonly row: number }>> = {
	L: { format: 1, row: 0 },
	M: { format: 0, row: 1 },
	Q: { format: 3, row: 2 },
	H: { format: 2, row: 3 },
};

/** Error-correction codewords per block, by level row then version (index 0 unused). */
const ECC_PER_BLOCK: readonly (readonly number[])[] = [
	[
		0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30,
		30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
	],
	[
		0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28,
		28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
	],
	[
		0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30,
		30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
	],
	[
		0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30,
		30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
	],
];

/** Error-correction blocks, by level row then version (index 0 unused). */
const BLOCKS: readonly (readonly number[])[] = [
	[
		0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18,
		19, 19, 20, 21, 22, 24, 25,
	],
	[
		0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31,
		33, 35, 37, 38, 40, 43, 45, 47, 49,
	],
	[
		0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40,
		43, 45, 48, 51, 53, 56, 59, 62, 65, 68,
	],
	[
		0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48,
		51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
	],
];

/** Modules of a version left for data and error correction (everything but function patterns). */
function rawDataModules(version: number): number {
	let modules = (16 * version + 128) * version + 64;
	if (version >= 2) {
		const aligns = Math.floor(version / 7) + 2;
		modules -= (25 * aligns - 10) * aligns - 55;
		if (version >= 7) modules -= 36;
	}
	return modules;
}

function dataCodewords(version: number, level: QrLevel): number {
	const row = LEVELS[level].row;
	return Math.floor(rawDataModules(version) / 8) - ECC_PER_BLOCK[row]![version]! * BLOCKS[row]![version]!;
}

/** Product in GF(2⁸) modulo x⁸+x⁴+x³+x²+1. */
function gfMultiply(a: number, b: number): number {
	let product = 0;
	{
		let cursor = 7;
		const spin = (bit: number, budget: number): Break | undefined => {
			if (!(bit >= 0)) return BREAK;
			product = (product << 1) ^ ((product >>> 7) * 0x11d);
			product ^= ((b >>> bit) & 1) * a;

			if (budget === 0) {
				cursor = bit - 1;
				return;
			}
			return spin(bit - 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return product;
}

/** Reed–Solomon generator polynomial of `degree` (leading 1 dropped). */
function rsDivisor(degree: number): number[] {
	const divisor: number[] = Array.from({ length: degree }, (_, i) => (i === degree - 1 ? 1 : 0));
	let root = 1;
	{
		let cursor2 = 0;
		const spin3 = (i: number, budget2: number): Break | undefined => {
			if (!(i < degree)) return BREAK;
			{
				let j = 0;
				const spin2 = (budget3: number): Break | undefined => {
					if (!(j < degree)) return BREAK;
					divisor[j] = gfMultiply(divisor[j]!, root);
					if (j + 1 < degree) divisor[j]! ^= divisor[j + 1]!;

					j++;
					return budget3 === 0 ? undefined : spin2(budget3 - 1);
				};
				unfold(() => spin2(64));
			}
			root = gfMultiply(root, 0x02);

			if (budget2 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin3(i + 1, budget2 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}
	return divisor;
}

function rsRemainder(data: readonly number[], divisor: readonly number[]): number[] {
	const remainder = divisor.map(() => 0);
	each(data, byte => {
		const factor = byte ^ remainder.shift()!;
		remainder.push(0);
		{
			let i = 0;
			const spin4 = (budget4: number): Break | undefined => {
				if (!(i < divisor.length)) return BREAK;
				remainder[i]! ^= gfMultiply(divisor[i]!, factor);
				i++;
				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			};
			unfold(() => spin4(64));
		}
	});
	return remainder;
}

/** The data codewords split into blocks, each with its error correction, interleaved. */
function interleave(data: readonly number[], version: number, level: QrLevel): number[] {
	const row = LEVELS[level].row;
	const blocks = BLOCKS[row]![version]!;
	const eccLength = ECC_PER_BLOCK[row]![version]!;
	const raw = Math.floor(rawDataModules(version) / 8);
	const shortBlocks = blocks - (raw % blocks);
	const shortLength = Math.floor(raw / blocks);
	const divisor = rsDivisor(eccLength);
	const dataBlocks: number[][] = [];
	const eccBlocks: number[][] = [];
	{
		let i = 0,
			at = 0;
		const spin5 = (budget5: number): Break | undefined => {
			if (!(i < blocks)) return BREAK;
			const length = shortLength - eccLength + (i < shortBlocks ? 0 : 1);
			const block = data.slice(at, at + length);
			at += length;
			dataBlocks.push(block);
			eccBlocks.push(rsRemainder(block, divisor));

			i++;
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		unfold(() => spin5(64));
	}
	const out: number[] = [];
	{
		let cursor3 = 0;
		const spin6 = (i: number, budget6: number): Break | undefined => {
			if (!(i <= shortLength - eccLength)) return BREAK;
			each(dataBlocks, block => {
				if (i < block.length) out.push(block[i]!);
			});

			if (budget6 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin6(i + 1, budget6 - 1);
		};
		unfold(() => spin6(cursor3, 64));
	}
	{
		let cursor4 = 0;
		const spin7 = (i: number, budget7: number): Break | undefined => {
			if (!(i < eccLength)) return BREAK;
			each(eccBlocks, block => {
				out.push(block[i]!);
			});
			if (budget7 === 0) {
				cursor4 = i + 1;
				return;
			}
			return spin7(i + 1, budget7 - 1);
		};
		unfold(() => spin7(cursor4, 64));
	}
	return out;
}

/** The data codewords of `bytes` in byte mode at a version, padded to capacity. */
function encodeData(bytes: Uint8Array, version: number, level: QrLevel): number[] | undefined {
	const capacity = dataCodewords(version, level) * 8;
	const countBits = version <= 9 ? 8 : 16;
	const bits: number[] = [];
	const put = (value: number, length: number): void => {
		{
			let cursor5 = length - 1;
			const spin8 = (bit: number, budget8: number): Break | undefined => {
				if (!(bit >= 0)) return BREAK;
				bits.push((value >>> bit) & 1);
				if (budget8 === 0) {
					cursor5 = bit - 1;
					return;
				}
				return spin8(bit - 1, budget8 - 1);
			};
			unfold(() => spin8(cursor5, 64));
		}
	};
	put(0b0100, 4);
	put(bytes.length, countBits);
	each(bytes, byte => {
		put(byte, 8);
	});
	if (bits.length > capacity || bytes.length >= 1 << countBits) return undefined;
	put(0, Math.min(4, capacity - bits.length));
	put(0, (8 - (bits.length % 8)) % 8);
	{
		let pad = 0xec;
		const spin9 = (budget9: number): Break | undefined => {
			if (!(bits.length < capacity)) return BREAK;
			put(pad, 8);
			pad ^= 0xec ^ 0x11;
			return budget9 === 0 ? undefined : spin9(budget9 - 1);
		};
		unfold(() => spin9(64));
	}
	const out: number[] = [];
	{
		let cursor6 = 0;
		const spin11 = (i: number, budget10: number): Break | undefined => {
			if (!(i < bits.length)) return BREAK;
			let byte = 0;
			{
				let cursor7 = 0;
				const spin10 = (j: number, budget11: number): Break | undefined => {
					if (!(j < 8)) return BREAK;
					byte = (byte << 1) | bits[i + j]!;
					if (budget11 === 0) {
						cursor7 = j + 1;
						return;
					}
					return spin10(j + 1, budget11 - 1);
				};
				unfold(() => spin10(cursor7, 64));
			}
			out.push(byte);

			if (budget10 === 0) {
				cursor6 = i + 8;
				return;
			}
			return spin11(i + 8, budget10 - 1);
		};
		unfold(() => spin11(cursor6, 64));
	}
	return out;
}

/** Whether data mask `mask` flips the module at (x, y). */
function masked(mask: number, x: number, y: number): boolean {
	switch (mask) {
		case 0:
			return (x + y) % 2 === 0;
		case 1:
			return y % 2 === 0;
		case 2:
			return x % 3 === 0;
		case 3:
			return (x + y) % 3 === 0;
		case 4:
			return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
		case 5:
			return ((x * y) % 2) + ((x * y) % 3) === 0;
		case 6:
			return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
		default:
			return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
	}
}

class Grid {
	readonly modules: boolean[][];
	readonly reserved: boolean[][];
	constructor(readonly size: number) {
		this.modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
		this.reserved = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
	}
	fixed(x: number, y: number, dark: boolean): void {
		this.modules[y]![x] = dark;
		this.reserved[y]![x] = true;
	}
}

function drawFunctionPatterns(grid: Grid, version: number): void {
	const size = grid.size;
	{
		let cursor8 = 0;
		const spin12 = (i: number, budget12: number): Break | undefined => {
			if (!(i < size)) return BREAK;
			grid.fixed(6, i, i % 2 === 0);
			grid.fixed(i, 6, i % 2 === 0);

			if (budget12 === 0) {
				cursor8 = i + 1;
				return;
			}
			return spin12(i + 1, budget12 - 1);
		};
		unfold(() => spin12(cursor8, 64));
	}
	each(
		[
			[3, 3],
			[size - 4, 3],
			[3, size - 4],
		] as const,
		([cx, cy]) => {
			{
				let cursor9 = -4;
				const spin14 = (dy: number, budget13: number): Break | undefined => {
					if (!(dy <= 4)) return BREAK;
					{
						let cursor10 = -4;
						const spin13 = (dx: number, budget14: number): Break | undefined => {
							if (!(dx <= 4)) return BREAK;
							const x = cx + dx;
							const y = cy + dy;
							if (x < 0 || y < 0 || x >= size || y >= size) {
								if (budget14 === 0) {
									cursor10 = dx + 1;
									return;
								}
								return spin13(dx + 1, budget14 - 1);
							}
							const ring = Math.max(Math.abs(dx), Math.abs(dy));
							grid.fixed(x, y, ring !== 2 && ring !== 4);

							if (budget14 === 0) {
								cursor10 = dx + 1;
								return;
							}
							return spin13(dx + 1, budget14 - 1);
						};
						unfold(() => spin13(cursor10, 64));
					}

					if (budget13 === 0) {
						cursor9 = dy + 1;
						return;
					}
					return spin14(dy + 1, budget13 - 1);
				};
				unfold(() => spin14(cursor9, 64));
			}
		},
	);
	const centers = alignmentCenters(version, size);
	each(centers, cy => {
		each(centers, cx => {
			const corner = (cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6);
			if (corner) return;
			{
				let cursor11 = -2;
				const spin16 = (dy: number, budget15: number): Break | undefined => {
					if (!(dy <= 2)) return BREAK;
					{
						let cursor12 = -2;
						const spin15 = (dx: number, budget16: number): Break | undefined => {
							if (!(dx <= 2)) return BREAK;
							grid.fixed(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
							if (budget16 === 0) {
								cursor12 = dx + 1;
								return;
							}
							return spin15(dx + 1, budget16 - 1);
						};
						unfold(() => spin15(cursor12, 64));
					}

					if (budget15 === 0) {
						cursor11 = dy + 1;
						return;
					}
					return spin16(dy + 1, budget15 - 1);
				};
				unfold(() => spin16(cursor11, 64));
			}
		});
	});
	drawFormat(grid, 0, 0);
	if (version >= 7) {
		let remainder = version;
		{
			let cursor13 = 0;
			const spin17 = (i: number, budget17: number): Break | undefined => {
				if (!(i < 12)) return BREAK;
				remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
				if (budget17 === 0) {
					cursor13 = i + 1;
					return;
				}
				return spin17(i + 1, budget17 - 1);
			};
			unfold(() => spin17(cursor13, 64));
		}
		const bits = (version << 12) | remainder;
		{
			let cursor14 = 0;
			const spin18 = (i: number, budget18: number): Break | undefined => {
				if (!(i < 18)) return BREAK;
				const dark = ((bits >>> i) & 1) === 1;
				const a = size - 11 + (i % 3);
				const b = Math.floor(i / 3);
				grid.fixed(a, b, dark);
				grid.fixed(b, a, dark);

				if (budget18 === 0) {
					cursor14 = i + 1;
					return;
				}
				return spin18(i + 1, budget18 - 1);
			};
			unfold(() => spin18(cursor14, 64));
		}
	}
}

function alignmentCenters(version: number, size: number): number[] {
	if (version === 1) return [];
	const count = Math.floor(version / 7) + 2;
	const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
	const centers = [6];
	{
		let at = size - 7;
		const spin19 = (budget19: number): Break | undefined => {
			if (!(centers.length < count)) return BREAK;
			centers.splice(1, 0, at);
			at -= step;
			return budget19 === 0 ? undefined : spin19(budget19 - 1);
		};
		unfold(() => spin19(64));
	}
	return centers;
}

/** Both copies of the 15-bit format information (level and mask), plus the dark module. */
function drawFormat(grid: Grid, levelFormat: number, mask: number): void {
	const size = grid.size;
	const data = (levelFormat << 3) | mask;
	let remainder = data;
	{
		let cursor15 = 0;
		const spin20 = (i: number, budget20: number): Break | undefined => {
			if (!(i < 10)) return BREAK;
			remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
			if (budget20 === 0) {
				cursor15 = i + 1;
				return;
			}
			return spin20(i + 1, budget20 - 1);
		};
		unfold(() => spin20(cursor15, 64));
	}
	const bits = ((data << 10) | remainder) ^ 0x5412;
	const bit = (i: number): boolean => ((bits >>> i) & 1) === 1;
	{
		let cursor16 = 0;
		const spin21 = (i: number, budget21: number): Break | undefined => {
			if (!(i <= 5)) return BREAK;
			grid.fixed(8, i, bit(i));
			if (budget21 === 0) {
				cursor16 = i + 1;
				return;
			}
			return spin21(i + 1, budget21 - 1);
		};
		unfold(() => spin21(cursor16, 64));
	}
	grid.fixed(8, 7, bit(6));
	grid.fixed(8, 8, bit(7));
	grid.fixed(7, 8, bit(8));
	{
		let cursor17 = 9;
		const spin22 = (i: number, budget22: number): Break | undefined => {
			if (!(i < 15)) return BREAK;
			grid.fixed(14 - i, 8, bit(i));
			if (budget22 === 0) {
				cursor17 = i + 1;
				return;
			}
			return spin22(i + 1, budget22 - 1);
		};
		unfold(() => spin22(cursor17, 64));
	}
	{
		let cursor18 = 0;
		const spin23 = (i: number, budget23: number): Break | undefined => {
			if (!(i < 8)) return BREAK;
			grid.fixed(size - 1 - i, 8, bit(i));
			if (budget23 === 0) {
				cursor18 = i + 1;
				return;
			}
			return spin23(i + 1, budget23 - 1);
		};
		unfold(() => spin23(cursor18, 64));
	}
	{
		let cursor19 = 8;
		const spin24 = (i: number, budget24: number): Break | undefined => {
			if (!(i < 15)) return BREAK;
			grid.fixed(8, size - 15 + i, bit(i));
			if (budget24 === 0) {
				cursor19 = i + 1;
				return;
			}
			return spin24(i + 1, budget24 - 1);
		};
		unfold(() => spin24(cursor19, 64));
	}
	grid.fixed(8, size - 8, true);
}

/** Codeword bits in the two-column zigzag from the bottom right, skipping function modules. */
function drawCodewords(grid: Grid, codewords: readonly number[]): void {
	const size = grid.size;
	let i = 0;
	{
		let right = size - 1;
		const spin27 = (budget25: number): Break | undefined => {
			if (!(right >= 1)) return BREAK;
			if (right === 6) right = 5;
			{
				let cursor20 = 0;
				const spin26 = (vertical: number, budget26: number): Break | undefined => {
					if (!(vertical < size)) return BREAK;
					{
						let cursor21 = 0;
						const spin25 = (j: number, budget27: number): Break | undefined => {
							if (!(j < 2)) return BREAK;
							const x = right - j;
							const upward = ((right + 1) & 2) === 0;
							const y = upward ? size - 1 - vertical : vertical;
							if (grid.reserved[y]![x] || i >= codewords.length * 8) {
								if (budget27 === 0) {
									cursor21 = j + 1;
									return;
								}
								return spin25(j + 1, budget27 - 1);
							}
							grid.modules[y]![x] = ((codewords[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
							i++;

							if (budget27 === 0) {
								cursor21 = j + 1;
								return;
							}
							return spin25(j + 1, budget27 - 1);
						};
						unfold(() => spin25(cursor21, 64));
					}

					if (budget26 === 0) {
						cursor20 = vertical + 1;
						return;
					}
					return spin26(vertical + 1, budget26 - 1);
				};
				unfold(() => spin26(cursor20, 64));
			}

			right -= 2;
			return budget25 === 0 ? undefined : spin27(budget25 - 1);
		};
		unfold(() => spin27(64));
	}
}

function applyMask(grid: Grid, mask: number): void {
	{
		let y = 0;
		const spin29 = (budget28: number): Break | undefined => {
			if (!(y < grid.size)) return BREAK;
			{
				let x = 0;
				const spin28 = (budget29: number): Break | undefined => {
					if (!(x < grid.size)) return BREAK;
					if (!grid.reserved[y]![x] && masked(mask, x, y)) grid.modules[y]![x] = !grid.modules[y]![x];

					x++;
					return budget29 === 0 ? undefined : spin28(budget29 - 1);
				};
				unfold(() => spin28(64));
			}

			y++;
			return budget28 === 0 ? undefined : spin29(budget28 - 1);
		};
		unfold(() => spin29(64));
	}
}

/** Finder-like 1:1:3:1:1 runs with 4 light modules on a side, in a history of the last 7 runs (newest first). */
function finderLike(runs: readonly number[]): number {
	const n = runs[1]!;
	const core = n > 0 && runs[2] === n && runs[3] === n * 3 && runs[4] === n && runs[5] === n;
	return (core && runs[0]! >= n * 4 && runs[6]! >= n ? 1 : 0) + (core && runs[6]! >= n * 4 && runs[0]! >= n ? 1 : 0);
}

/** Penalty of one row or column of modules: long runs (rule 1) and finder-like patterns (rule 3). */
function linePenalty(line: (i: number) => boolean, size: number): number {
	let penalty = 0;
	let color = false;
	let run = 0;
	const runs = [0, 0, 0, 0, 0, 0, 0];
	const push = (length: number): void => {
		// The light quiet zone extends the first run.
		runs.pop();
		runs.unshift(runs[0] === 0 ? length + size : length);
	};
	{
		let cursor22 = 0;
		const spin30 = (i: number, budget30: number): Break | undefined => {
			if (!(i < size)) return BREAK;
			if (line(i) === color) {
				run++;
				if (run === 5) penalty += 3;
				else if (run > 5) penalty++;
				{
					if (budget30 === 0) {
						cursor22 = i + 1;
						return;
					}
					return spin30(i + 1, budget30 - 1);
				}
			}
			push(run);
			if (!color) penalty += finderLike(runs) * 40;
			color = line(i);
			run = 1;

			if (budget30 === 0) {
				cursor22 = i + 1;
				return;
			}
			return spin30(i + 1, budget30 - 1);
		};
		unfold(() => spin30(cursor22, 64));
	}
	if (color) {
		push(run);
		run = 0;
	}
	push(run + size);
	return penalty + finderLike(runs) * 40;
}

function penalty(grid: Grid): number {
	const { size, modules } = grid;
	let score = 0;
	{
		let cursor23 = 0;
		const spin31 = (y: number, budget31: number): Break | undefined => {
			if (!(y < size)) return BREAK;
			score += linePenalty(x => modules[y]![x]!, size);
			if (budget31 === 0) {
				cursor23 = y + 1;
				return;
			}
			return spin31(y + 1, budget31 - 1);
		};
		unfold(() => spin31(cursor23, 64));
	}
	{
		let cursor24 = 0;
		const spin32 = (x: number, budget32: number): Break | undefined => {
			if (!(x < size)) return BREAK;
			score += linePenalty(y => modules[y]![x]!, size);
			if (budget32 === 0) {
				cursor24 = x + 1;
				return;
			}
			return spin32(x + 1, budget32 - 1);
		};
		unfold(() => spin32(cursor24, 64));
	}
	{
		let cursor25 = 0;
		const spin34 = (y: number, budget33: number): Break | undefined => {
			if (!(y < size - 1)) return BREAK;
			{
				let cursor26 = 0;
				const spin33 = (x: number, budget34: number): Break | undefined => {
					if (!(x < size - 1)) return BREAK;
					const dark = modules[y]![x];
					if (dark === modules[y]![x + 1] && dark === modules[y + 1]![x] && dark === modules[y + 1]![x + 1])
						score += 3;

					if (budget34 === 0) {
						cursor26 = x + 1;
						return;
					}
					return spin33(x + 1, budget34 - 1);
				};
				unfold(() => spin33(cursor26, 64));
			}

			if (budget33 === 0) {
				cursor25 = y + 1;
				return;
			}
			return spin34(y + 1, budget33 - 1);
		};
		unfold(() => spin34(cursor25, 64));
	}
	let dark = 0;
	each(modules, row => {
		each(row, module => {
			if (module) dark++;
		});
	});
	const total = size * size;
	return score + (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
}

/** The QR symbol of `text` (UTF-8, byte mode) at error-correction `level`. */
export function encodeQr(text: string, level: QrLevel = "M"): QrSymbol {
	const bytes = new TextEncoder().encode(text);
	{
		let cursor27 = 1;
		const spin36 = (version: number, budget35: number): Returned<QrSymbol> | Break | undefined => {
			if (!(version <= 40)) return BREAK;
			const data = encodeData(bytes, version, level);
			if (!data) {
				if (budget35 === 0) {
					cursor27 = version + 1;
					return;
				}
				return spin36(version + 1, budget35 - 1);
			}
			const grid = new Grid(version * 4 + 17);
			drawFunctionPatterns(grid, version);
			drawCodewords(grid, interleave(data, version, level));
			let best = 0;
			let bestScore = Number.POSITIVE_INFINITY;
			{
				let cursor28 = 0;
				const spin35 = (mask: number, budget36: number): Break | undefined => {
					if (!(mask < 8)) return BREAK;
					applyMask(grid, mask);
					drawFormat(grid, LEVELS[level].format, mask);
					const score = penalty(grid);
					if (score < bestScore) {
						best = mask;
						bestScore = score;
					}
					applyMask(grid, mask);

					if (budget36 === 0) {
						cursor28 = mask + 1;
						return;
					}
					return spin35(mask + 1, budget36 - 1);
				};
				unfold(() => spin35(cursor28, 64));
			}
			applyMask(grid, best);
			drawFormat(grid, LEVELS[level].format, best);
			return returning({ version, level, mask: best, size: grid.size, modules: grid.modules });
		};
		{
			const walked = unfold(() => spin36(cursor27, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	throw new Error(`text too long for a QR symbol (${bytes.length} bytes)`);
}

/** Quiet zone around a symbol, in modules. */
export const QR_QUIET_ZONE = 4;

/**
 * The symbol with its quiet zone as half-block rows (two modules per row):
 * `ink` says which modules draw as glyph ink, `"dark"` for text on a light
 * background, `"light"` for a light foreground on a dark one.
 */
export function qrHalfBlocks(symbol: QrSymbol, ink: "dark" | "light"): string[] {
	const span = symbol.size + QR_QUIET_ZONE * 2;
	const inked = (x: number, y: number): boolean => {
		const mx = x - QR_QUIET_ZONE;
		const my = y - QR_QUIET_ZONE;
		const dark = mx >= 0 && my >= 0 && mx < symbol.size && my < symbol.size && symbol.modules[my]![mx]!;
		return ink === "dark" ? dark : !dark;
	};
	const rows: string[] = [];
	{
		let cursor29 = 0;
		const spin38 = (y: number, budget37: number): Break | undefined => {
			if (!(y < span)) return BREAK;
			let row = "";
			{
				let cursor30 = 0;
				const spin37 = (x: number, budget38: number): Break | undefined => {
					if (!(x < span)) return BREAK;
					const top = inked(x, y);
					const bottom = y + 1 < span && inked(x, y + 1);
					row += top ? (bottom ? "█" : "▀") : bottom ? "▄" : " ";

					if (budget38 === 0) {
						cursor30 = x + 1;
						return;
					}
					return spin37(x + 1, budget38 - 1);
				};
				unfold(() => spin37(cursor30, 64));
			}
			rows.push(row);

			if (budget37 === 0) {
				cursor29 = y + 2;
				return;
			}
			return spin38(y + 2, budget37 - 1);
		};
		unfold(() => spin38(cursor29, 64));
	}
	return rows;
}
