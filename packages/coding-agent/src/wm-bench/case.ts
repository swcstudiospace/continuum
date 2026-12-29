import { seededRandom } from "@swcstudio/continuum-utils/seeded-random";
import namePools from "./names.json";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

interface NamePool {
	surnames: string[];
	givenNames: string[];
}

const { korean: koreanPool, chinese: chinesePool } = namePools;

/** Largest balanced fixture that can be drawn without repeating a full name. */
export const MAX_NAMES = Math.min(
	2 * koreanPool.surnames.length * koreanPool.givenNames.length,
	2 * chinesePool.surnames.length * chinesePool.givenNames.length,
);

/** A shuffled working-memory fixture and its exact, ordinal-sorted Korean subset. */
export interface WmBenchCase {
	size: number;
	input: string;
	expected: string;
}

interface Name {
	text: string;
	korean: boolean;
}

function sampleNames(
	names: Name[],
	{ surnames, givenNames }: NamePool,
	count: number,
	korean: boolean,
	random: () => number,
): void {
	const poolSize = surnames.length * givenNames.length;
	const used = new Set<number>();
	{
		const spin = (budget: number): Break | undefined => {
			if (!(used.size < count)) return BREAK;
			const id = Math.floor(random() * poolSize);
			if (used.has(id)) return budget === 0 ? undefined : spin(budget - 1);
			used.add(id);
			const surname = surnames[Math.floor(id / givenNames.length)]!;
			const given = givenNames[id % givenNames.length]!;
			names.push({ text: surname + given, korean });

			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
}

function shuffle<T>(items: T[], random: () => number): void {
	{
		let i = items.length - 1;
		const spin2 = (budget2: number): Break | undefined => {
			if (!(i > 0)) return BREAK;
			const j = Math.floor(random() * (i + 1));
			const item = items[i]!;
			items[i] = items[j]!;
			items[j] = item;

			i--;
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
}

/**
 * Generate a standalone fixture whose seed and size suffice to replay it.
 *
 * Uses `[N] Name` instead of `N. Name` so instruct models do not trigger Markdown
 * ordered-list auto-renumbering starting at `1.` when `[1]` is Chinese.
 */
export function makeWmBenchCase(seed: number, size: number): WmBenchCase {
	const random = seededRandom(seed ^ Math.imul(size, 0x9e3779b9));
	const names: Name[] = [];
	const koreanCount = Math.ceil(size / 2);
	sampleNames(names, koreanPool, koreanCount, true, random);
	sampleNames(names, chinesePool, size - koreanCount, false, random);
	// Assign ordinals independently of both origin and display order.
	shuffle(names, random);
	const answer: string[] = [];
	const lines = names.map(({ text, korean }, index) => {
		const line = `[${index + 1}] ${text}`;
		if (korean) answer.push(line);
		return line;
	});
	shuffle(lines, random);
	return { size, input: lines.join("\n"), expected: answer.join("\n") };
}

/** Verdict for one reply, separating format, selection, and ordering errors with set fidelity. */
export type WmBenchScore =
	| { status: "pass"; matched: number; expectedCount: number; fidelity: 1 }
	| { status: "format"; matched: number; expectedCount: number; missing: number; extra: number; fidelity: number }
	| { status: "selection"; matched: number; expectedCount: number; missing: number; extra: number; fidelity: number }
	| { status: "order"; matched: number; expectedCount: number; misordered: number; fidelity: 1 };

const NAME_LINE = /^\[([1-9][0-9]*)\] (?:\p{Script=Hangul}{3}|\p{Script=Han}{3})$/u;

/** Score final text only; incidental outer whitespace, blank lines, trailing spaces, and CRLF are ignored. */
export function scoreWmBenchReply(reply: string, expected: string): WmBenchScore {
	const expectedLines = expected.split("\n");
	const expectedCount = expectedLines.length;
	const lines = reply
		.replaceAll("\r\n", "\n")
		.trim()
		.split("\n")
		.map(line => line.trim())
		.filter(line => line.length > 0);
	if (lines.length === expectedCount && lines.every((line, index) => line === expectedLines[index])) {
		return { status: "pass", matched: expectedCount, expectedCount, fidelity: 1 };
	}

	const missing = new Set(expectedLines);
	let extra = 0;
	let invalidFormat = false;
	const ordinals: number[] = [];
	each(lines, line => {
		const match = NAME_LINE.exec(line);
		if (!match) invalidFormat = true;
		else ordinals.push(Number.parseInt(match[1]!, 10));
		if (!missing.delete(line)) extra += 1;
	});

	const matched = expectedCount - missing.size;
	const unionCount = expectedCount + extra;
	const fidelity = unionCount > 0 ? matched / unionCount : 0;
	if (invalidFormat || lines.length === 0) {
		return { status: "format", matched, expectedCount, missing: missing.size, extra, fidelity };
	}
	if (missing.size > 0 || extra > 0) {
		return { status: "selection", matched, expectedCount, missing: missing.size, extra, fidelity };
	}

	let misordered = 0;
	{
		let cursor = 1;
		const spin3 = (i: number, budget3: number): Break | undefined => {
			if (!(i < ordinals.length)) return BREAK;
			if (ordinals[i]! < ordinals[i - 1]!) misordered += 1;

			if (budget3 === 0) {
				cursor = i + 1;
				return;
			}
			return spin3(i + 1, budget3 - 1);
		};
		unfold(() => spin3(cursor, 64));
	}
	return { status: "order", matched: expectedCount, expectedCount, misordered, fidelity: 1 };
}
