/* ---------------------------------------------------------------- *
 *  Shared SEO constants + pure helpers. Used by the client <Seo/>
 *  tree (React 19 <title>/<meta> hoisting keeps document.head in
 *  sync on client-side navigation) and by the build-time prerender
 *  step (src/entry-server.tsx + scripts/prerender.ts), so static
 *  files and client navigation always agree.
 * ---------------------------------------------------------------- */

/** Canonical origin and base path; the Rsbuild base, canonicals, sitemap and social tags derive from it. */
export const SITE = "https://swcstudiospace.github.io/continuum";
export const REPO = "https://github.com/swcstudiospace/continuum";

export const HOME_TITLE = "Continuum — every step a recorded transition";
export const HOME_DESCRIPTION =
	"Continuum is a terminal coding agent whose work advances by recorded transitions instead of loops: every tool call is gated and recorded in a phase graph.";
export const HOME_OG_DESCRIPTION =
	"A terminal coding agent whose work advances by recorded transitions instead of loops.";

export const DOCS_INDEX_TITLE = "Docs — Continuum";

/** `<title>` of a docs page; the index (slug "") has its own. */
export function docsTitle(slug: string, title: string): string {
	return slug === "" ? DOCS_INDEX_TITLE : `${title} — Continuum docs`;
}

export const NOT_FOUND_TITLE = "Page not found — Continuum";
export const NOT_FOUND_DESCRIPTION =
	"We couldn't find that page. It may have moved, or the address is wrong — start from the docs overview or pick a guide.";

/** Absolute canonical URL: no trailing slash, except `/` which keeps the trailing one. */
export function canonicalFor(path: string): string {
	return path === "/" ? `${SITE}/` : `${SITE}${path}`;
}

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	nbsp: " ",
	rsquo: "’",
	lsquo: "‘",
	ldquo: "“",
	rdquo: "”",
	mdash: "—",
	ndash: "–",
	hellip: "…",
};

/** Decode the HTML entities React escapes into static markup. */
export function decodeEntities(text: string): string {
	return text.replace(/&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (entity, body: string) => {
		if (body[0] === "#") {
			const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
			if (Number.isFinite(code)) return String.fromCodePoint(code);
			return entity;
		}
		return NAMED_ENTITIES[body] ?? entity;
	});
}

/** Length after React's attribute escaping (`&` → `&amp;`, `'` → `&#x27;`, …). */
function escapedLength(text: string): number {
	return Array.from(text).reduce(
		(len, ch) => len + (ch === "&" ? 5 : ch === "<" || ch === ">" ? 4 : ch === '"' || ch === "'" ? 6 : 1),
		0,
	);
}

/* Cut at a word boundary so the escaped meta content is ≤ max chars,
   appending `…` only when cut. Measures the escaped length because
   React escapes quotes/apostrophes after truncation. */
export function truncateDescription(text: string, max = 155): string {
	const clean = text.replace(/\s+/g, " ").trim();
	if (escapedLength(clean) <= max) return clean;
	const shorten = (end: number): string => {
		const cut = clean.lastIndexOf(" ", end);
		const candidate = cut <= 0 ? clean.slice(0, end) : clean.slice(0, cut);
		if (escapedLength(candidate) + 1 <= max) return `${candidate}…`;
		const next = cut > 0 ? cut - 1 : end - 8;
		return next <= 0 ? "…" : shorten(next);
	};
	return shorten(max);
}

/** Text of the page's first rendered paragraph: the first `<p>` after the `<h1>`. */
export function firstParagraph(html: string): string {
	const h1 = html.search(/<h1[\s>]/);
	const scope = h1 >= 0 ? html.slice(h1) : html;
	const match = /<p\b[^>]*>([\s\S]*?)<\/p>/.exec(scope);
	if (!match) return "";
	return decodeEntities(match[1].replace(/<[^>]*>/g, ""))
		.replace(/\s+/g, " ")
		.trim();
}

/* Per-route tags rendered inside the route tree. The prerender step
   moves this same markup into <head> of each static file, so strip
   the inline copies out of the prerendered body fragment. */
const INLINE_SEO_PATTERNS = [
	/<title>[\s\S]*?<\/title>/,
	/<meta\b[^>]*\bname="description"[^>]*>/,
	/<link\b[^>]*\brel="canonical"[^>]*>/,
	/<meta\b[^>]*\bproperty="og:(?:title|description|url)"[^>]*>/g,
	/<meta\b[^>]*\bname="twitter:(?:title|description)"[^>]*>/g,
	/<meta\b[^>]*\bname="robots"[^>]*\bcontent="noindex"[^>]*>/,
];

/** Remove the in-tree <Seo/> tags from a prerendered body fragment. */
export function stripInlineSeo(html: string): string {
	return INLINE_SEO_PATTERNS.reduce((out, pattern) => {
		pattern.lastIndex = 0;
		return out.replace(pattern, "");
	}, html);
}
