/**
 * Query-derived keywords for the lexical prior: quoted phrases whole, then
 * alphanumeric tokens minus stopwords, cheaply stemmed and deduplicated.
 */

import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const STOPWORDS: Record<string, true> = Object.fromEntries(
	[
		"the",
		"a",
		"an",
		"or",
		"and",
		"to",
		"is",
		"are",
		"be",
		"when",
		"where",
		"how",
		"that",
		"this",
		"of",
		"in",
		"on",
		"at",
		"for",
		"with",
		"by",
		"its",
		"it",
		"as",
		"from",
		"into",
		"like",
		"gets",
		"get",
		"up",
		"which",
		"what",
		"does",
		"do",
		"code",
		"file",
		"files",
		"over",
		"all",
		"user",
		"using",
		"then",
		"than",
		"there",
		"their",
		"they",
		"them",
		"you",
		"your",
		"we",
		"our",
		"has",
		"have",
		"had",
		"was",
		"were",
		"been",
		"being",
		"will",
		"would",
		"should",
		"can",
		"could",
		"not",
		"but",
		"if",
		"so",
		"such",
		"via",
		"per",
		"any",
		"some",
		"each",
		"every",
		"also",
		"just",
		"only",
		"more",
		"most",
		"other",
		"out",
		"off",
		"about",
		"after",
		"before",
		"between",
		"through",
		"during",
		"without",
		"within",
		"one",
		"two",
		"new",
		"used",
		"use",
		"make",
		"makes",
		"made",
		"run",
		"runs",
		"way",
		"thing",
		"things",
		"something",
		"actually",
		"really",
		"still",
		"yet",
	].map(word => [word, true]),
);

/** Cheap stem so a substring match covers inflections: spawned→spawn, compacted→compact. */
function stem(token: string): string {
	{
		const walked = first(["ing", "ed", "es", "s"], (suffix): Returned<string> | undefined => {
			if (token.endsWith(suffix)) {
				const base = token.slice(0, -suffix.length);
				if (base.length >= 4) return returning(base);
			}
		});
		if (walked) return walked.value;
	}
	return token;
}

/** Unicode letter, digit, or underscore — the token alphabet of the query. */
const TOKEN_RE = /[^\p{L}\p{N}_]+/u;
const DIGITS_RE = /^[0-9]+$/;

/** Keywords for the grep prior: quoted phrases whole, then tokens minus stopwords. */
export function keywordsFromQuery(query: string): string[] {
	const out: string[] = [];
	let rest = "";
	const chars = Array.from(query);
	{
		let i = 0;
		const spin2 = (budget: number): Break | undefined => {
			if (!(i < chars.length)) return BREAK;
			const c = chars[i]!;
			if (c !== '"' && c !== "'") {
				rest += c;
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			let phrase = "";
			let closed = false;
			{
				const spin = (budget2: number): Break | undefined => {
					if (!(++i < chars.length)) return BREAK;
					if (chars[i] === c) {
						closed = true;
						return BREAK;
					}
					phrase += chars[i];

					return budget2 === 0 ? undefined : spin(budget2 - 1);
				};
				unfold(() => spin(64));
			}
			phrase = phrase.trim().toLowerCase();
			if (closed && Buffer.byteLength(phrase) >= 3) {
				out.push(phrase);
				rest += " ";
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			rest += `${phrase} `;

			i++;
			return budget === 0 ? undefined : spin2(budget - 1);
		};
		unfold(() => spin2(64));
	}
	each(rest.split(TOKEN_RE), token => {
		const lower = token.toLowerCase();
		if (Buffer.byteLength(lower) < 3 || Object.hasOwn(STOPWORDS, lower) || DIGITS_RE.test(lower)) return;
		const stemmed = stem(lower);
		if (!out.includes(stemmed)) out.push(stemmed);
	});
	return out;
}

/** {@link keywordsFromQuery} plus the caller's extra keywords, lowercased and deduplicated. */
export function keywords(query: string, extra: readonly string[]): string[] {
	const out = keywordsFromQuery(query);
	each(extra, raw => {
		const keyword = raw.trim().toLowerCase();
		if (keyword.length > 0 && !out.includes(keyword)) out.push(keyword);
	});
	return out;
}
