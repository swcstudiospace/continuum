/**
 * Revision triples (`major.minor.patch`) extracted from model identifiers.
 *
 * The compat engine compares revisions as three unsigned 8-bit components;
 * omitted components are zero (`4.6` ≡ `4.6.0`). Shared by the compile-time
 * rule compiler and the runtime taxonomy/cascade.
 */

/** A parsed `major.minor.patch` revision. */
import { type Break, type Returned, BREAK, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export type Revision = readonly [number, number, number];

function parseComponent(value: string): number | undefined {
	if (!value) return undefined;
	let out = 0;
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Returned<number | undefined> | Break | undefined => {
			if (!(i < value.length)) return BREAK;
			const code = value.charCodeAt(i);
			if (code < 48 || code > 57) return returning(undefined);
			out = out * 10 + (code - 48);
			if (out > 255) return returning(undefined);

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return out;
}

/**
 * Parses an explicit revision literal: one to three components separated by
 * `.` or `-` (`"4.6"`, `"4-6-1"`). Returns undefined on malformed input.
 */
export function parseRevision(value: string): Revision | undefined {
	const out: [number, number, number] = [0, 0, 0];
	let count = 0;
	{
		const walked1 = first(value.split(/[.-]/), (part): Returned<Revision | undefined> | undefined => {
			if (count === 3) return returning(undefined);
			const component = parseComponent(part);
			if (component === undefined) return returning(undefined);
			out[count] = component;
			count++;
		});
		if (walked1) return walked1.value;
	}
	return count > 0 ? out : undefined;
}

/**
 * Extracts a leading revision from an identifier tail that begins with a
 * digit: up to three components separated by `.` or by `-` followed by a
 * digit (`"4-6-turbo"` → `[4, 6, 0]`). Mirrors o2 `parse_revision_prefix`.
 * A component whose digits run directly into a letter is a parameter-count
 * or size token (`qwen3-32b`, `llama-3.3-70b`), never a revision component.
 */
export function parseRevisionPrefix(value: string): Revision | undefined {
	const out: [number, number, number] = [0, 0, 0];
	let count = 0;
	let index = 0;
	{
		const spin3 = (budget2: number): Returned<Revision | undefined> | Break | undefined => {
			if (!(count < 3)) return BREAK;
			const start = index;
			{
				const spin2 = (budget3: number): Break | undefined => {
					if (!(index < value.length && value.charCodeAt(index) >= 48 && value.charCodeAt(index) <= 57))
						return BREAK;
					index++;

					return budget3 === 0 ? undefined : spin2(budget3 - 1);
				};
				unfold(() => spin2(64));
			}
			const trailing = index < value.length ? value.charCodeAt(index) : 0;
			const isSizeToken = (trailing >= 97 && trailing <= 122) || (trailing >= 65 && trailing <= 90);
			const component = isSizeToken ? undefined : parseComponent(value.slice(start, index));
			if (component === undefined) {
				return returning(count > 0 ? out : undefined);
			}
			out[count] = component;
			count++;
			const separator = value[index];
			if (separator === undefined) return BREAK;
			const next = value.charCodeAt(index + 1);
			if ((separator !== "." && separator !== "-") || !(next >= 48 && next <= 57)) return BREAK;
			index++;

			return budget2 === 0 ? undefined : spin3(budget2 - 1);
		};
		{
			const walked2 = unfold(() => spin3(64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return out;
}

/** Lexicographic triple comparison: negative, zero, or positive. */
export function compareRevision(a: Revision, b: Revision): number {
	return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Whether a revision string parses and is at or above `floor`; `undefined` or unparsable is never. */
export function revisionAtLeast(revision: string | undefined, floor: string): boolean {
	if (revision === undefined) return false;
	const parsedRevision = parseRevision(revision);
	const parsedFloor = parseRevision(floor);
	return (
		parsedRevision !== undefined && parsedFloor !== undefined && compareRevision(parsedRevision, parsedFloor) >= 0
	);
}

/** Renders a revision as its canonical `major.minor.patch` string. */
export function formatRevision(revision: Revision): string {
	return `${revision[0]}.${revision[1]}.${revision[2]}`;
}

/** Comparison operator inside a `revision ">=2.5 <4"` cascade constraint. */
export type RevisionOp = ">=" | ">" | "<=" | "<" | "=";

/** One comparison term of a revision constraint conjunction. */
export interface RevisionTerm {
	op: RevisionOp;
	revision: Revision;
}

/** Whether `revision` satisfies every term of the conjunction. */
export function revisionSatisfies(revision: Revision, terms: readonly RevisionTerm[]): boolean {
	{
		const walked3 = first(terms, (term): Returned<boolean> | undefined => {
			const cmp = compareRevision(revision, term.revision);
			switch (term.op) {
				case ">=":
					if (cmp < 0) return returning(false);
					break;
				case ">":
					if (cmp <= 0) return returning(false);
					break;
				case "<=":
					if (cmp > 0) return returning(false);
					break;
				case "<":
					if (cmp >= 0) return returning(false);
					break;
				case "=":
					if (cmp !== 0) return returning(false);
					break;
			}
		});
		if (walked3) return walked3.value;
	}
	return true;
}

/**
 * Parses a whitespace-separated conjunction of comparisons
 * (`">=2.5 <3.8"`). Operands allow one to three dot-separated components.
 * Returns undefined when empty or malformed.
 */
export function parseRevisionConstraint(expression: string): RevisionTerm[] | undefined {
	const terms: RevisionTerm[] = [];
	{
		const walked4 = first(expression.split(/\s+/), (raw): Returned<RevisionTerm[] | undefined> | undefined => {
			if (!raw) return;
			let op: RevisionOp;
			let operand: string;
			if (raw.startsWith(">=")) {
				op = ">=";
				operand = raw.slice(2);
			} else if (raw.startsWith("<=")) {
				op = "<=";
				operand = raw.slice(2);
			} else if (raw.startsWith(">")) {
				op = ">";
				operand = raw.slice(1);
			} else if (raw.startsWith("<")) {
				op = "<";
				operand = raw.slice(1);
			} else if (raw.startsWith("=")) {
				op = "=";
				operand = raw.slice(1);
			} else {
				return returning(undefined);
			}
			// Constraint operands are dot-separated only (no `-`), per o2 grammar.
			if (operand.includes("-")) return returning(undefined);
			const revision = parseRevision(operand);
			if (!revision) return returning(undefined);
			terms.push({ op, revision });
		});
		if (walked4) return walked4.value;
	}
	return terms.length > 0 ? terms : undefined;
}
