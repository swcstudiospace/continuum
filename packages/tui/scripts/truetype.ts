/**
 * Minimal TrueType reader for the glyph-bundle generator: enough of `head`,
 * `hhea`, `hmtx`, `maxp`, `cmap`, `loca`, `glyf` and `name` to pull one
 * outline per codepoint, flatten composites, and re-encode the result as the
 * simple-glyph record the Glyph Protocol accepts (§8.2: no composites, no
 * hinting). Build-time only; the TUI never parses fonts at runtime.
 */

/** One outline point in font design units. */
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface GlyfPoint {
	x: number;
	y: number;
	onCurve: boolean;
}

/** A decoded outline: closed contours of quadratic-Bézier control points. */
export type GlyfOutline = GlyfPoint[][];

/** Vertical/horizontal design metrics the bundle needs for layout hints. */
export interface FontMetrics {
	unitsPerEm: number;
	ascender: number;
	descender: number;
}

const FLAG_ON_CURVE = 0x01;
const FLAG_X_SHORT = 0x02;
const FLAG_Y_SHORT = 0x04;
const FLAG_REPEAT = 0x08;
const FLAG_X_SAME_OR_POSITIVE = 0x10;
const FLAG_Y_SAME_OR_POSITIVE = 0x20;

const ARG_1_AND_2_ARE_WORDS = 0x0001;
const ARGS_ARE_XY_VALUES = 0x0002;
const WE_HAVE_A_SCALE = 0x0008;
const MORE_COMPONENTS = 0x0020;
const WE_HAVE_AN_X_AND_Y_SCALE = 0x0040;
const WE_HAVE_A_TWO_BY_TWO = 0x0080;

/** Parsed TrueType font exposing codepoint → outline lookups. */
export class TrueTypeFont {
	readonly #view: DataView;
	readonly #tables = new Map<string, { offset: number; length: number }>();
	readonly #cmap = new Map<number, number>();
	readonly #loca: Uint32Array;
	readonly #glyf: { offset: number; length: number };
	readonly #hmtx: { offset: number; numberOfHMetrics: number };
	readonly metrics: FontMetrics;
	/** `name` table full font name + version string, for provenance headers. */
	readonly fullName: string;
	readonly version: string;

	constructor(bytes: Uint8Array) {
		this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		this.#readTableDirectory();
		const head = this.#table("head");
		const unitsPerEm = this.#view.getUint16(head.offset + 18);
		const indexToLocFormat = this.#view.getInt16(head.offset + 50);
		const hhea = this.#table("hhea");
		this.metrics = {
			unitsPerEm,
			ascender: this.#view.getInt16(hhea.offset + 4),
			descender: this.#view.getInt16(hhea.offset + 6),
		};
		const numberOfHMetrics = this.#view.getUint16(hhea.offset + 34);
		this.#hmtx = { offset: this.#table("hmtx").offset, numberOfHMetrics };
		const numGlyphs = this.#view.getUint16(this.#table("maxp").offset + 4);
		this.#loca = this.#readLoca(numGlyphs, indexToLocFormat);
		this.#glyf = this.#table("glyf");
		this.#readCmap();
		const names = this.#readNames();
		this.fullName = names.get(4) ?? names.get(1) ?? "unknown";
		this.version = names.get(5) ?? "unknown";
	}

	/** Glyph index for a codepoint, or undefined when the font has no mapping. */
	glyphId(codepoint: number): number | undefined {
		return this.#cmap.get(codepoint);
	}

	/** Horizontal advance of a glyph in design units. */
	advanceWidth(glyphId: number): number {
		const index = Math.min(glyphId, this.#hmtx.numberOfHMetrics - 1);
		return this.#view.getUint16(this.#hmtx.offset + index * 4);
	}

	/**
	 * Decode a glyph to contours, recursively flattening composite references
	 * into their transformed component points. Empty glyphs yield `[]`.
	 */
	outline(glyphId: number, depth = 0): GlyfOutline {
		if (depth > 8) throw new Error(`composite glyph ${glyphId} nests too deeply`);
		const start = this.#loca[glyphId];
		const end = this.#loca[glyphId + 1];
		if (start === undefined || end === undefined || end <= start) return [];
		const base = this.#glyf.offset + start;
		const numberOfContours = this.#view.getInt16(base);
		if (numberOfContours >= 0) return readSimpleOutline(this.#view, base, numberOfContours).contours;
		return this.#compositeOutline(base, depth);
	}

	#compositeOutline(base: number, depth: number): GlyfOutline {
		const view = this.#view;
		let p = base + 10;
		const contours: GlyfOutline = [];
		{
			const spin = (budget: number): Break | undefined => {
				const flags = view.getUint16(p);
				const glyphIndex = view.getUint16(p + 2);
				p += 4;
				let dx: number;
				let dy: number;
				if (flags & ARG_1_AND_2_ARE_WORDS) {
					dx = view.getInt16(p);
					dy = view.getInt16(p + 2);
					p += 4;
				} else {
					dx = view.getInt8(p);
					dy = view.getInt8(p + 1);
					p += 2;
				}
				if (!(flags & ARGS_ARE_XY_VALUES)) {
					throw new Error("composite glyph uses point-matching arguments, which the flattener does not support");
				}
				let a = 1;
				let b = 0;
				let c = 0;
				let d = 1;
				if (flags & WE_HAVE_A_SCALE) {
					a = d = f2dot14(view, p);
					p += 2;
				} else if (flags & WE_HAVE_AN_X_AND_Y_SCALE) {
					a = f2dot14(view, p);
					d = f2dot14(view, p + 2);
					p += 4;
				} else if (flags & WE_HAVE_A_TWO_BY_TWO) {
					a = f2dot14(view, p);
					b = f2dot14(view, p + 2);
					c = f2dot14(view, p + 4);
					d = f2dot14(view, p + 6);
					p += 8;
				}
				each(this.outline(glyphIndex, depth + 1), contour => {
					contours.push(
						contour.map(pt => ({
							x: Math.round(a * pt.x + c * pt.y + dx),
							y: Math.round(b * pt.x + d * pt.y + dy),
							onCurve: pt.onCurve,
						})),
					);
				});
				if (!(flags & MORE_COMPONENTS)) return BREAK;

				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		return contours;
	}

	#table(tag: string): { offset: number; length: number } {
		const table = this.#tables.get(tag);
		if (!table) throw new Error(`font has no ${tag} table`);
		return table;
	}

	#readTableDirectory(): void {
		const view = this.#view;
		const numTables = view.getUint16(4);
		{
			let cursor = 0;
			const spin2 = (i: number, budget2: number): Break | undefined => {
				if (!(i < numTables)) return BREAK;
				const record = 12 + i * 16;
				const tag = String.fromCharCode(
					view.getUint8(record),
					view.getUint8(record + 1),
					view.getUint8(record + 2),
					view.getUint8(record + 3),
				);
				this.#tables.set(tag, { offset: view.getUint32(record + 8), length: view.getUint32(record + 12) });

				if (budget2 === 0) {
					cursor = i + 1;
					return;
				}
				return spin2(i + 1, budget2 - 1);
			};
			unfold(() => spin2(cursor, 64));
		}
	}

	#readLoca(numGlyphs: number, indexToLocFormat: number): Uint32Array {
		const loca = this.#table("loca");
		const offsets = new Uint32Array(numGlyphs + 1);
		{
			let i = 0;
			const spin3 = (budget3: number): Break | undefined => {
				if (!(i <= numGlyphs)) return BREAK;
				offsets[i] =
					indexToLocFormat === 0
						? this.#view.getUint16(loca.offset + i * 2) * 2
						: this.#view.getUint32(loca.offset + i * 4);

				i++;
				return budget3 === 0 ? undefined : spin3(budget3 - 1);
			};
			unfold(() => spin3(64));
		}
		return offsets;
	}

	#readCmap(): void {
		const view = this.#view;
		const cmap = this.#table("cmap");
		const numTables = view.getUint16(cmap.offset + 2);
		// Prefer a format-12 Unicode table (full plane coverage), else format 4.
		let format4: number | undefined;
		let format12: number | undefined;
		{
			let cursor2 = 0;
			const spin4 = (i: number, budget4: number): Break | undefined => {
				if (!(i < numTables)) return BREAK;
				const record = cmap.offset + 4 + i * 8;
				const platformId = view.getUint16(record);
				const encodingId = view.getUint16(record + 2);
				const offset = cmap.offset + view.getUint32(record + 4);
				const isUnicode = platformId === 0 || (platformId === 3 && (encodingId === 1 || encodingId === 10));
				if (!isUnicode) {
					if (budget4 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin4(i + 1, budget4 - 1);
				}
				const format = view.getUint16(offset);
				if (format === 12) format12 = offset;
				else if (format === 4) format4 = offset;

				if (budget4 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin4(i + 1, budget4 - 1);
			};
			unfold(() => spin4(cursor2, 64));
		}
		if (format12 !== undefined) this.#readCmapFormat12(format12);
		if (format4 !== undefined) this.#readCmapFormat4(format4);
	}

	#readCmapFormat12(offset: number): void {
		const view = this.#view;
		const numGroups = view.getUint32(offset + 12);
		{
			let cursor3 = 0;
			const spin6 = (g: number, budget5: number): Break | undefined => {
				if (!(g < numGroups)) return BREAK;
				const group = offset + 16 + g * 12;
				const startChar = view.getUint32(group);
				const endChar = view.getUint32(group + 4);
				const startGlyph = view.getUint32(group + 8);
				{
					let cursor4 = startChar;
					const spin5 = (cp: number, budget6: number): Break | undefined => {
						if (!(cp <= endChar)) return BREAK;
						if (!this.#cmap.has(cp)) this.#cmap.set(cp, startGlyph + (cp - startChar));

						if (budget6 === 0) {
							cursor4 = cp + 1;
							return;
						}
						return spin5(cp + 1, budget6 - 1);
					};
					unfold(() => spin5(cursor4, 64));
				}

				if (budget5 === 0) {
					cursor3 = g + 1;
					return;
				}
				return spin6(g + 1, budget5 - 1);
			};
			unfold(() => spin6(cursor3, 64));
		}
	}

	#readCmapFormat4(offset: number): void {
		const view = this.#view;
		const segCountX2 = view.getUint16(offset + 6);
		const segCount = segCountX2 / 2;
		const endCodes = offset + 14;
		const startCodes = endCodes + segCountX2 + 2;
		const idDeltas = startCodes + segCountX2;
		const idRangeOffsets = idDeltas + segCountX2;
		{
			let cursor5 = 0;
			const spin8 = (s: number, budget7: number): Break | undefined => {
				if (!(s < segCount)) return BREAK;
				const endCode = view.getUint16(endCodes + s * 2);
				const startCode = view.getUint16(startCodes + s * 2);
				const idDelta = view.getInt16(idDeltas + s * 2);
				const idRangeOffset = view.getUint16(idRangeOffsets + s * 2);
				if (startCode === 0xffff) {
					if (budget7 === 0) {
						cursor5 = s + 1;
						return;
					}
					return spin8(s + 1, budget7 - 1);
				}
				{
					let cursor6 = startCode;
					const spin7 = (cp: number, budget8: number): Break | undefined => {
						if (!(cp <= endCode)) return BREAK;
						let glyph: number;
						if (idRangeOffset === 0) {
							glyph = (cp + idDelta) & 0xffff;
						} else {
							const address = idRangeOffsets + s * 2 + idRangeOffset + (cp - startCode) * 2;
							glyph = view.getUint16(address);
							if (glyph !== 0) glyph = (glyph + idDelta) & 0xffff;
						}
						if (glyph !== 0 && !this.#cmap.has(cp)) this.#cmap.set(cp, glyph);

						if (budget8 === 0) {
							cursor6 = cp + 1;
							return;
						}
						return spin7(cp + 1, budget8 - 1);
					};
					unfold(() => spin7(cursor6, 64));
				}

				if (budget7 === 0) {
					cursor5 = s + 1;
					return;
				}
				return spin8(s + 1, budget7 - 1);
			};
			unfold(() => spin8(cursor5, 64));
		}
	}

	#readNames(): Map<number, string> {
		const names = new Map<number, string>();
		const table = this.#tables.get("name");
		if (!table) return names;
		const view = this.#view;
		const count = view.getUint16(table.offset + 2);
		const stringOffset = table.offset + view.getUint16(table.offset + 4);
		{
			let cursor7 = 0;
			const spin11 = (i: number, budget9: number): Break | undefined => {
				if (!(i < count)) return BREAK;
				const record = table.offset + 6 + i * 12;
				const platformId = view.getUint16(record);
				const nameId = view.getUint16(record + 6);
				const length = view.getUint16(record + 8);
				const offset = stringOffset + view.getUint16(record + 10);
				if (names.has(nameId)) {
					if (budget9 === 0) {
						cursor7 = i + 1;
						return;
					}
					return spin11(i + 1, budget9 - 1);
				}
				// Platform 3 (Windows) strings are UTF-16BE; platform 1 (Mac) is
				// single-byte Roman. Windows entries take precedence when present.
				if (platformId === 3) {
					let value = "";
					{
						let cursor8 = 0;
						const spin9 = (j: number, budget10: number): Break | undefined => {
							if (!(j + 1 < length)) return BREAK;
							value += String.fromCharCode(view.getUint16(offset + j));
							if (budget10 === 0) {
								cursor8 = j + 2;
								return;
							}
							return spin9(j + 2, budget10 - 1);
						};
						unfold(() => spin9(cursor8, 64));
					}
					names.set(nameId, value);
				} else if (platformId === 1) {
					let value = "";
					{
						let cursor9 = 0;
						const spin10 = (j: number, budget11: number): Break | undefined => {
							if (!(j < length)) return BREAK;
							value += String.fromCharCode(view.getUint8(offset + j));
							if (budget11 === 0) {
								cursor9 = j + 1;
								return;
							}
							return spin10(j + 1, budget11 - 1);
						};
						unfold(() => spin10(cursor9, 64));
					}
					names.set(nameId, value);
				}

				if (budget9 === 0) {
					cursor7 = i + 1;
					return;
				}
				return spin11(i + 1, budget9 - 1);
			};
			unfold(() => spin11(cursor7, 64));
		}
		return names;
	}
}

function f2dot14(view: DataView, offset: number): number {
	return view.getInt16(offset) / 16384;
}

/**
 * Encode contours as a TrueType simple-glyph record: header with the point
 * bounding box, `endPtsOfContours`, `instructionLength = 0`, run-length
 * compressed flags and short/same-encoded deltas — exactly the §8.2 subset.
 * Empty contours are dropped; an outline with no points encodes as an empty
 * record (zero contours), which the protocol renders as a blank cell.
 */
export function encodeSimpleGlyph(outline: GlyfOutline): Uint8Array {
	const contours = outline.filter(contour => contour.length > 0);
	const points = contours.flat();
	let xMin = 0;
	let yMin = 0;
	let xMax = 0;
	let yMax = 0;
	if (points.length > 0) {
		xMin = xMax = points[0]!.x;
		yMin = yMax = points[0]!.y;
		each(points, pt => {
			if (pt.x < xMin) xMin = pt.x;
			if (pt.x > xMax) xMax = pt.x;
			if (pt.y < yMin) yMin = pt.y;
			if (pt.y > yMax) yMax = pt.y;
		});
	}
	each(points, pt => {
		if (!Number.isInteger(pt.x) || !Number.isInteger(pt.y)) throw new Error("outline coordinates must be integers");
		if (pt.x < -32768 || pt.x > 32767 || pt.y < -32768 || pt.y > 32767) {
			throw new Error("outline coordinate out of int16 range");
		}
	});

	const flags: number[] = [];
	const xBytes: number[] = [];
	const yBytes: number[] = [];
	let prevX = 0;
	let prevY = 0;
	each(points, pt => {
		let flag = pt.onCurve ? FLAG_ON_CURVE : 0;
		const dx = pt.x - prevX;
		const dy = pt.y - prevY;
		prevX = pt.x;
		prevY = pt.y;
		if (dx === 0) {
			flag |= FLAG_X_SAME_OR_POSITIVE;
		} else if (dx >= -255 && dx <= 255) {
			flag |= FLAG_X_SHORT;
			if (dx > 0) flag |= FLAG_X_SAME_OR_POSITIVE;
			xBytes.push(Math.abs(dx));
		} else {
			xBytes.push((dx >> 8) & 0xff, dx & 0xff);
		}
		if (dy === 0) {
			flag |= FLAG_Y_SAME_OR_POSITIVE;
		} else if (dy >= -255 && dy <= 255) {
			flag |= FLAG_Y_SHORT;
			if (dy > 0) flag |= FLAG_Y_SAME_OR_POSITIVE;
			yBytes.push(Math.abs(dy));
		} else {
			yBytes.push((dy >> 8) & 0xff, dy & 0xff);
		}
		flags.push(flag);
	});

	// Run-length compress identical consecutive flags (repeat count ≤ 255).
	const flagBytes: number[] = [];
	{
		let i = 0;
		const spin13 = (budget12: number): Break | undefined => {
			if (!(i < flags.length)) return BREAK;
			const flag = flags[i]!;
			let run = 1;
			{
				const spin12 = (budget13: number): Break | undefined => {
					if (!(i + run < flags.length && flags[i + run] === flag && run < 256)) return BREAK;
					run++;
					return budget13 === 0 ? undefined : spin12(budget13 - 1);
				};
				unfold(() => spin12(64));
			}
			if (run > 1) flagBytes.push(flag | FLAG_REPEAT, run - 1);
			else flagBytes.push(flag);
			i += run;

			return budget12 === 0 ? undefined : spin13(budget12 - 1);
		};
		unfold(() => spin13(64));
	}

	const out = new Uint8Array(10 + contours.length * 2 + 2 + flagBytes.length + xBytes.length + yBytes.length);
	const view = new DataView(out.buffer);
	view.setInt16(0, contours.length);
	view.setInt16(2, xMin);
	view.setInt16(4, yMin);
	view.setInt16(6, xMax);
	view.setInt16(8, yMax);
	let p = 10;
	let end = -1;
	each(contours, contour => {
		end += contour.length;
		view.setUint16(p, end);
		p += 2;
	});
	view.setUint16(p, 0);
	p += 2;
	out.set(flagBytes, p);
	p += flagBytes.length;
	out.set(xBytes, p);
	p += xBytes.length;
	out.set(yBytes, p);
	return out;
}

/**
 * Decode a simple-glyph record produced by {@link encodeSimpleGlyph} (or any
 * conforming §8.2 payload) back into contours. Throws on composite records
 * and on non-zero instruction lengths so a bundle can be validated against
 * the protocol subset before it ships.
 */
export function decodeSimpleGlyph(bytes: Uint8Array): GlyfOutline {
	if (bytes.length === 0) return [];
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const numberOfContours = view.getInt16(0);
	if (numberOfContours < 0) throw new Error("composite glyph records are not allowed");
	if (view.getUint16(10 + 2 * numberOfContours) !== 0) throw new Error("hinting instructions are not allowed");
	const { contours, end } = readSimpleOutline(view, 0, numberOfContours);
	if (end !== bytes.length) throw new Error(`trailing bytes after glyph record (${bytes.length - end})`);
	return contours;
}

/**
 * Contours of the simple glyph record whose header starts at `base` (§8.2: end points, instructions, flags,
 * x then y deltas), with the offset just past its coordinates.
 */
function readSimpleOutline(
	view: DataView,
	base: number,
	numberOfContours: number,
): { contours: GlyfOutline; end: number } {
	let p = base + 10;
	const endPts: number[] = [];
	{
		let cursor10 = 0;
		const spin14 = (i: number, budget14: number): Break | undefined => {
			if (!(i < numberOfContours)) return BREAK;
			endPts.push(view.getUint16(p));
			p += 2;

			if (budget14 === 0) {
				cursor10 = i + 1;
				return;
			}
			return spin14(i + 1, budget14 - 1);
		};
		unfold(() => spin14(cursor10, 64));
	}
	const instructionLength = view.getUint16(p);
	p += 2 + instructionLength;
	const pointCount = numberOfContours === 0 ? 0 : endPts[numberOfContours - 1]! + 1;
	const flags = new Uint8Array(pointCount);
	{
		let i = 0;
		const spin16 = (budget15: number): Break | undefined => {
			if (!(i < pointCount)) return BREAK;
			const flag = view.getUint8(p++);
			flags[i++] = flag;
			if (flag & FLAG_REPEAT) {
				let repeat = view.getUint8(p++);
				{
					const spin15 = (budget16: number): Break | undefined => {
						if (!(repeat-- > 0 && i < pointCount)) return BREAK;
						flags[i++] = flag;
						return budget16 === 0 ? undefined : spin15(budget16 - 1);
					};
					unfold(() => spin15(64));
				}
			}

			return budget15 === 0 ? undefined : spin16(budget15 - 1);
		};
		unfold(() => spin16(64));
	}
	const xs = new Int32Array(pointCount);
	let x = 0;
	{
		let i = 0;
		const spin17 = (budget17: number): Break | undefined => {
			if (!(i < pointCount)) return BREAK;
			const flag = flags[i]!;
			if (flag & FLAG_X_SHORT) {
				const delta = view.getUint8(p++);
				x += flag & FLAG_X_SAME_OR_POSITIVE ? delta : -delta;
			} else if (!(flag & FLAG_X_SAME_OR_POSITIVE)) {
				x += view.getInt16(p);
				p += 2;
			}
			xs[i] = x;

			i++;
			return budget17 === 0 ? undefined : spin17(budget17 - 1);
		};
		unfold(() => spin17(64));
	}
	const ys = new Int32Array(pointCount);
	let y = 0;
	{
		let i = 0;
		const spin18 = (budget18: number): Break | undefined => {
			if (!(i < pointCount)) return BREAK;
			const flag = flags[i]!;
			if (flag & FLAG_Y_SHORT) {
				const delta = view.getUint8(p++);
				y += flag & FLAG_Y_SAME_OR_POSITIVE ? delta : -delta;
			} else if (!(flag & FLAG_Y_SAME_OR_POSITIVE)) {
				y += view.getInt16(p);
				p += 2;
			}
			ys[i] = y;

			i++;
			return budget18 === 0 ? undefined : spin18(budget18 - 1);
		};
		unfold(() => spin18(64));
	}
	const contours: GlyfOutline = [];
	let first = 0;
	each(endPts, last => {
		const contour: GlyfPoint[] = [];
		{
			let cursor11 = first;
			const spin19 = (i: number, budget19: number): Break | undefined => {
				if (!(i <= last)) return BREAK;
				contour.push({ x: xs[i]!, y: ys[i]!, onCurve: (flags[i]! & FLAG_ON_CURVE) !== 0 });

				if (budget19 === 0) {
					cursor11 = i + 1;
					return;
				}
				return spin19(i + 1, budget19 - 1);
			};
			unfold(() => spin19(cursor11, 64));
		}
		contours.push(contour);
		first = last + 1;
	});
	return { contours, end: p };
}
