import { encodeRawPng } from "../../../../utils/png-encode";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Encoded image and geometry used by terminal protocol probes. */
export interface SampleImage {
	base64: string;
	mimeType: string;
	dimensions: { widthPx: number; heightPx: number };
}

/** Build a deterministic RGB gradient PNG (red across, green down, constant blue). */
export function buildSampleImage(width = 192, height = 128): SampleImage {
	const denomX = Math.max(1, width - 1);
	const denomY = Math.max(1, height - 1);
	const rgb = new Uint8Array(width * height * 3);
	{
		let cursor = 0;
		const spin2 = (y: number, budget: number): Break | undefined => {
			if (!(y < height)) return BREAK;
			{
				let cursor2 = 0;
				const spin = (x: number, budget2: number): Break | undefined => {
					if (!(x < width)) return BREAK;
					const i = (y * width + x) * 3;
					rgb[i] = Math.round((x / denomX) * 255);
					rgb[i + 1] = Math.round((y / denomY) * 255);
					rgb[i + 2] = 128;

					if (budget2 === 0) {
						cursor2 = x + 1;
						return;
					}
					return spin(x + 1, budget2 - 1);
				};
				unfold(() => spin(cursor2, 64));
			}

			if (budget === 0) {
				cursor = y + 1;
				return;
			}
			return spin2(y + 1, budget - 1);
		};
		unfold(() => spin2(cursor, 64));
	}
	const png = encodeRawPng(rgb, width, height, 3);
	return {
		base64: png.toString("base64"),
		mimeType: "image/png",
		dimensions: { widthPx: width, heightPx: height },
	};
}
