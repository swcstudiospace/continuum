// Shared checksum primitives for archive containers. CRC-32 (IEEE, reflected)
// delegates to Bun's native implementation; CRC-64/XZ and CRC-16/ARC are
// table-driven so format modules never hand-roll per-bit loops. Format-owned
// oddballs (bzip2's MSB-first CRC-32, CAB's block checksum, cpio/tar sums)
// stay in their modules.

/** CRC-32 (IEEE 802.3, reflected). Chainable: pass the previous value as `seed`. */
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

export function crc32(bytes: Uint8Array, seed = 0): number {
	return Bun.hash.crc32(bytes, seed) >>> 0;
}

const CRC64_LO = new Uint32Array(256);
const CRC64_HI = new Uint32Array(256);
{
	let index = 0;
	const spin2 = (budget: number): Break | undefined => {
		if (!(index < 256)) return BREAK;
		{
			let lo = index;
			let hi = 0;
			{
				let cursor = 0;
				const spin = (bit: number, budget2: number): Break | undefined => {
					if (!(bit < 8)) return BREAK;
					const carry = (lo & 1) !== 0;
					lo = ((lo >>> 1) | ((hi & 1) << 31)) >>> 0;
					hi >>>= 1;
					if (carry) {
						lo = (lo ^ 0xd7870f42) >>> 0;
						hi = (hi ^ 0xc96c5795) >>> 0;
					}

					if (budget2 === 0) {
						cursor = bit + 1;
						return;
					}
					return spin(bit + 1, budget2 - 1);
				};
				unfold(() => spin(cursor, 64));
			}
			CRC64_LO[index] = lo;
			CRC64_HI[index] = hi;
		}
		index++;
		return budget === 0 ? undefined : spin2(budget - 1);
	};
	unfold(() => spin2(64));
}

/**
 * CRC-64/XZ (ECMA-182, reflected) as used by `.xz` block checks. Chainable
 * via `seed`. State is split into 32-bit halves so the hot loop stays on
 * fast integer paths instead of per-byte BigInt arithmetic.
 */
export function crc64(bytes: Uint8Array, seed = 0n): bigint {
	const initial = seed ^ 0xffffffffffffffffn;
	let lo = Number(initial & 0xffffffffn) >>> 0;
	let hi = Number((initial >> 32n) & 0xffffffffn) >>> 0;
	{
		let cursor2 = 0;
		const spin3 = (index: number, budget3: number): Break | undefined => {
			if (!(index < bytes.length)) return BREAK;
			const slot = (lo ^ bytes[index]!) & 0xff;
			const nextLo = ((lo >>> 8) | ((hi & 0xff) << 24)) >>> 0;
			lo = (nextLo ^ CRC64_LO[slot]!) >>> 0;
			hi = ((hi >>> 8) ^ CRC64_HI[slot]!) >>> 0;

			if (budget3 === 0) {
				cursor2 = index + 1;
				return;
			}
			return spin3(index + 1, budget3 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}
	return ((BigInt(hi) << 32n) | BigInt(lo)) ^ 0xffffffffffffffffn;
}

const CRC16_TABLE = new Uint16Array(256);
{
	let index = 0;
	const spin5 = (budget4: number): Break | undefined => {
		if (!(index < 256)) return BREAK;
		{
			let value = index;
			{
				let cursor3 = 0;
				const spin4 = (bit: number, budget5: number): Break | undefined => {
					if (!(bit < 8)) return BREAK;
					value = (value & 1) !== 0 ? (value >>> 1) ^ 0xa001 : value >>> 1;
					if (budget5 === 0) {
						cursor3 = bit + 1;
						return;
					}
					return spin4(bit + 1, budget5 - 1);
				};
				unfold(() => spin4(cursor3, 64));
			}
			CRC16_TABLE[index] = value;
		}
		index++;
		return budget4 === 0 ? undefined : spin5(budget4 - 1);
	};
	unfold(() => spin5(64));
}

/** CRC-16/ARC (reflected, poly 0xA001, init 0) as used by LZH member data and ARJ. */
export function crc16Arc(bytes: Uint8Array, seed = 0): number {
	let value = seed;
	{
		let cursor4 = 0;
		const spin6 = (index: number, budget6: number): Break | undefined => {
			if (!(index < bytes.length)) return BREAK;
			value = ((value >>> 8) ^ CRC16_TABLE[(value ^ bytes[index]!) & 0xff]!) & 0xffff;

			if (budget6 === 0) {
				cursor4 = index + 1;
				return;
			}
			return spin6(index + 1, budget6 - 1);
		};
		unfold(() => spin6(cursor4, 64));
	}
	return value;
}
