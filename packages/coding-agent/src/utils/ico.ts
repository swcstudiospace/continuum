/**
 * Windows icon (`.ico`) decoding: `Bun.Image` reads no ICO, so the largest
 * entry is taken out as PNG, an embedded PNG as is, a bitmap entry decoded.
 */
import { encodeRawPng, PNG_SIGNATURE } from "./png-encode";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

/** The largest picture of ICO `bytes` as PNG; `undefined` when `bytes` is no ICO or its entry is unreadable. */
export function icoLargestImage(bytes: Uint8Array): Uint8Array | undefined {
	if (bytes.length < 6) return undefined;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) return undefined;
	const count = view.getUint16(4, true);
	let best: { score: number; offset: number; size: number } | undefined;
	{
		let cursor = 0;
		const spin = (index: number, budget: number): Break | undefined => {
			if (!(index < count)) return BREAK;
			const at = 6 + index * 16;
			if (at + 16 > bytes.length) return BREAK;
			const width = bytes[at] || 256;
			const height = bytes[at + 1] || 256;
			const size = view.getUint32(at + 8, true);
			const offset = view.getUint32(at + 12, true);
			if (size === 0 || offset + size > bytes.length) {
				if (budget === 0) {
					cursor = index + 1;
					return;
				}
				return spin(index + 1, budget - 1);
			}
			const score = width * height * 64 + view.getUint16(at + 6, true);
			if (!best || score > best.score) best = { score, offset, size };

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	if (!best) return undefined;
	const entry = bytes.subarray(best.offset, best.offset + best.size);
	if (PNG_SIGNATURE.every((byte, index) => entry[index] === byte)) return entry;
	return dibToPng(entry);
}

/**
 * An icon bitmap (a DIB whose height counts its colour rows and its AND mask)
 * as RGBA PNG: 1/4/8-bit palettes, 24-bit and 32-bit BGR(A). The AND mask cuts
 * out transparency unless the 32-bit colour rows carry alpha themselves.
 */
function dibToPng(dib: Uint8Array): Uint8Array | undefined {
	if (dib.length < 40) return undefined;
	const view = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
	const headerSize = view.getUint32(0, true);
	const width = view.getInt32(4, true);
	const height = Math.abs(view.getInt32(8, true)) / 2;
	const bottomUp = view.getInt32(8, true) > 0;
	const bpp = view.getUint16(14, true);
	const compression = view.getUint32(16, true);
	// BI_RGB, or BI_BITFIELDS with the default 32-bit masks.
	if (width <= 0 || !Number.isInteger(height) || height <= 0 || (compression !== 0 && compression !== 3)) {
		return undefined;
	}
	if (![1, 4, 8, 24, 32].includes(bpp)) return undefined;
	const used = headerSize >= 36 ? view.getUint32(32, true) : 0;
	const paletteSize = bpp <= 8 ? used || 1 << bpp : 0;
	const palette = headerSize + (compression === 3 && headerSize === 40 ? 12 : 0);
	const colors = palette + paletteSize * 4;
	const colorStride = Math.ceil((width * bpp) / 32) * 4;
	const maskStride = Math.ceil(width / 32) * 4;
	const mask = colors + colorStride * height;
	if (mask > dib.length) return undefined;
	const hasMask = mask + maskStride * height <= dib.length;

	const pixels = new Uint8Array(width * height * 4);
	let anyAlpha = false;
	{
		let cursor2 = 0;
		const spin3 = (y: number, budget2: number): Break | undefined => {
			if (!(y < height)) return BREAK;
			const row = colors + (bottomUp ? height - 1 - y : y) * colorStride;
			{
				let cursor3 = 0;
				const spin2 = (x: number, budget3: number): Break | undefined => {
					if (!(x < width)) return BREAK;
					const out = (y * width + x) * 4;
					if (bpp >= 24) {
						const at = row + x * (bpp / 8);
						pixels[out] = dib[at + 2]!;
						pixels[out + 1] = dib[at + 1]!;
						pixels[out + 2] = dib[at]!;
						pixels[out + 3] = bpp === 32 ? dib[at + 3]! : 255;
						if (bpp === 32 && dib[at + 3] !== 0) anyAlpha = true;
					} else {
						const bit = x * bpp;
						const index = (dib[row + (bit >> 3)]! >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
						const entry = palette + index * 4;
						pixels[out] = dib[entry + 2] ?? 0;
						pixels[out + 1] = dib[entry + 1] ?? 0;
						pixels[out + 2] = dib[entry] ?? 0;
						pixels[out + 3] = 255;
					}

					if (budget3 === 0) {
						cursor3 = x + 1;
						return;
					}
					return spin2(x + 1, budget3 - 1);
				};
				unfold(() => spin2(cursor3, 64));
			}

			if (budget2 === 0) {
				cursor2 = y + 1;
				return;
			}
			return spin3(y + 1, budget2 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}
	if (bpp !== 32 || !anyAlpha) {
		{
			let y = 0;
			const spin5 = (budget4: number): Break | undefined => {
				if (!(y < height)) return BREAK;
				const row = mask + (bottomUp ? height - 1 - y : y) * maskStride;
				{
					let x = 0;
					const spin4 = (budget5: number): Break | undefined => {
						if (!(x < width)) return BREAK;
						const transparent = hasMask && ((dib[row + (x >> 3)]! >> (7 - (x & 7))) & 1) === 1;
						pixels[(y * width + x) * 4 + 3] = transparent ? 0 : 255;

						x++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					};
					unfold(() => spin4(64));
				}

				y++;
				return budget4 === 0 ? undefined : spin5(budget4 - 1);
			};
			unfold(() => spin5(64));
		}
	}
	return encodeRawPng(pixels, width, height, 4);
}
