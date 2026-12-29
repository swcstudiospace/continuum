/**
 * Runtime helpers shared by the closure validators (`closures.ts`) and the
 * generated ones (`codegen.ts`): JSON value equality, `uniqueItems`,
 * `multipleOf`, code-point string length, and the pattern cache.
 */

import {
	type Break,
	type Returned,
	BREAK,
	each,
	first,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

const hasOwn = Object.hasOwn;

/** JSON equality: numbers by value, arrays by order, objects by key set regardless of order. */
export function jsonEqual(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	const array = Array.isArray(a);
	if (array !== Array.isArray(b)) return false;
	if (array) {
		const left = a as unknown[];
		const right = b as unknown[];
		if (left.length !== right.length) return false;
		{
			let cursor = 0;
			const spin = (index: number, budget: number): Returned<boolean> | Break | undefined => {
				if (!(index < left.length)) return BREAK;
				if (!jsonEqual(left[index], right[index])) return returning(false);
				if (budget === 0) {
					cursor = index + 1;
					return;
				}
				return spin(index + 1, budget - 1);
			};
			{
				const walked = unfold(() => spin(cursor, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		return true;
	}
	const left = a as Record<string, unknown>;
	const right = b as Record<string, unknown>;
	let count = 0;
	{
		const walked1 = first(forInKeys(left), (key): Returned<boolean> | undefined => {
			if (!hasOwn(left, key)) return;
			if (!hasOwn(right, key) || !jsonEqual(left[key], right[key])) return returning(false);
			count++;
		});
		if (walked1) return walked1.value;
	}
	each(forInKeys(right), key => {
		if (hasOwn(right, key)) count--;
	});
	return count === 0;
}

/** True when `values` contains `value` under {@link jsonEqual}. */
export function jsonIncludes(values: readonly unknown[], value: unknown): boolean {
	{
		const walked2 = first(values, (candidate): Returned<boolean> | undefined => {
			if (jsonEqual(candidate, value)) return returning(true);
		});
		if (walked2) return walked2.value;
	}
	return false;
}

/** `uniqueItems`: no two elements are {@link jsonEqual}. */
export function uniqueItems(items: readonly unknown[]): boolean {
	const n = items.length;
	if (n < 2) return true;
	let primitive = true;
	{
		let cursor2 = 0;
		const spin2 = (index: number, budget2: number): Break | undefined => {
			if (!(index < n)) return BREAK;
			const item = items[index];
			if (typeof item === "object" && item !== null) {
				primitive = false;
				return BREAK;
			}

			if (budget2 === 0) {
				cursor2 = index + 1;
				return;
			}
			return spin2(index + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
	// SameValueZero matches JSON equality for primitives (0 equals -0).
	if (primitive && n > 16) return new Set(items).size === n;
	{
		let cursor3 = 1;
		const spin4 = (i: number, budget3: number): Returned<boolean> | Break | undefined => {
			if (!(i < n)) return BREAK;
			const item = items[i];
			{
				let cursor4 = 0;
				const spin3 = (j: number, budget4: number): Returned<boolean> | Break | undefined => {
					if (!(j < i)) return BREAK;
					if (primitive ? item === items[j] : jsonEqual(item, items[j])) return returning(false);

					if (budget4 === 0) {
						cursor4 = j + 1;
						return;
					}
					return spin3(j + 1, budget4 - 1);
				};
				{
					const walked3 = unfold(() => spin3(cursor4, 64));
					if (walked3 !== undefined && walked3 !== BREAK) return walked3;
				}
			}

			if (budget3 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin4(i + 1, budget3 - 1);
		};
		{
			const walked4 = unfold(() => spin4(cursor3, 64));
			if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
		}
	}
	return true;
}

/**
 * `multipleOf` with float tolerance: `0.0075` is a multiple of `0.0001` even
 * though the IEEE quotient is `74.99999999999999`. An overflowing quotient is
 * a multiple only when `divisor` divides 1 (every integer is a multiple of 0.5).
 */
export function isMultipleOf(value: number, divisor: number): boolean {
	const quotient = value / divisor;
	if (Number.isInteger(quotient)) return true;
	if (!Number.isFinite(quotient)) return Number.isInteger(value) && Number.isInteger(1 / divisor);
	return Math.abs(quotient - Math.round(quotient)) <= Number.EPSILON * Math.abs(quotient);
}

/** String length in Unicode code points, as `minLength`/`maxLength` count it. */
export function codePointLength(value: string): number {
	let length = value.length;
	{
		let index = 0;
		const spin5 = (budget5: number): Break | undefined => {
			if (!(index < value.length - 1)) return BREAK;
			const high = value.charCodeAt(index);
			if (high < 0xd800 || high > 0xdbff) {
				index++;
				return budget5 === 0 ? undefined : spin5(budget5 - 1);
			}
			const low = value.charCodeAt(index + 1);
			if (low >= 0xdc00 && low <= 0xdfff) {
				length--;
				index++;
			}

			index++;
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		unfold(() => spin5(64));
	}
	return length;
}

const patterns = new Map<string, RegExp>();
const PATTERN_CACHE_LIMIT = 1024;

/**
 * Compile a JSON Schema `pattern` as an ECMAScript regex with the `u` flag,
 * falling back to legacy syntax for patterns that only parse without it.
 * Regexes are stateless (no `g`/`y`), so equal sources share one instance.
 *
 * # Errors
 * Throws `SyntaxError` when the source is not a regular expression at all.
 */
export function compilePattern(source: string): RegExp {
	let regex = patterns.get(source);
	if (regex !== undefined) return regex;
	try {
		regex = new RegExp(source, "u");
	} catch {
		regex = new RegExp(source);
	}
	if (patterns.size >= PATTERN_CACHE_LIMIT) patterns.clear();
	patterns.set(source, regex);
	return regex;
}

/** Property names inherited by plain objects; reading them needs an own-property check. */
export function isInheritedName(key: string): boolean {
	return key in Object.prototype;
}
