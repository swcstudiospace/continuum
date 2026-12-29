/** Count Unicode scalar values, matching Python string length semantics. */
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

export function codePointLength(text: string): number {
	let length = 0;
	{
		let index = 0;
		const spin = (budget: number): Break | undefined => {
			if (!(index < text.length)) return BREAK;
			const codePoint = text.codePointAt(index);
			if (codePoint === undefined) return BREAK;
			index += codePoint > 0xffff ? 2 : 1;

			length += 1;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return length;
}

/** Slice by Unicode scalar offsets rather than UTF-16 code units. */
export function sliceCodePoints(text: string, start: number, end?: number): string {
	const normalizedStart = Math.max(0, Math.trunc(start));
	const normalizedEnd = end === undefined ? Number.POSITIVE_INFINITY : Math.max(normalizedStart, Math.trunc(end));
	let ordinal = 0;
	let startOffset = text.length;
	let endOffset = text.length;
	{
		let index = 0;
		const spin2 = (budget2: number): Break | undefined => {
			if (!(index < text.length)) return BREAK;
			if (ordinal === normalizedStart) startOffset = index;
			if (ordinal === normalizedEnd) {
				endOffset = index;
				return BREAK;
			}
			const codePoint = text.codePointAt(index);
			if (codePoint === undefined) return BREAK;
			index += codePoint > 0xffff ? 2 : 1;
			ordinal += 1;

			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	if (normalizedStart === ordinal) startOffset = text.length;
	return text.slice(startOffset, endOffset);
}
