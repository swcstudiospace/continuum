/**
 * Shared grammar for `continuum://` docs scopes: which doc a URL names, and the
 * whole embedded corpus for the docs root (the handler's `enumerate`).
 */
import * as path from "node:path";
import { getDocFilenames, getEmbeddedDoc } from "./docs-index";
import type { InternalUrl, ResolveContext } from "./types";
import { eachAsync } from "@swcstudio/continuum-kernel/unfold";

/** Host + path of an `continuum://` URL, exactly as the handler reads it; `""` when the URL names the docs root. */
export function continuumDocFilename(url: InternalUrl): string {
	const host = url.rawHost || url.hostname;
	const pathname = url.rawPathname ?? url.pathname;
	return host ? (pathname && pathname !== "/" ? host + pathname : host) : "";
}

/**
 * Canonical doc path relative to `docs/` for an `continuum://` URL, or `""` for the
 * docs root (`continuum://`, `continuum:///`, `continuum://docs`, `continuum://docs/`). Throws on
 * absolute paths and `..` traversal — the rejections the handler reports.
 */
export function continuumDocRel(url: InternalUrl): string {
	const filename = continuumDocFilename(url);
	if (filename.length === 0) return "";
	if (path.isAbsolute(filename)) throw new Error("Absolute paths are not allowed in continuum:// URLs");
	const normalized = path.posix.normalize(filename.replaceAll("\\", "/"));
	if (normalized === ".." || normalized.startsWith("../") || normalized.includes("/../")) {
		throw new Error("Path traversal (..) is not allowed in continuum:// URLs");
	}
	if (normalized === "." || normalized === "docs") return "";
	return normalized.startsWith("docs/") ? normalized.slice("docs/".length) : normalized;
}

/** One embedded doc of a `continuum://` root scope. */
interface ContinuumDocEntry {
	/** Canonical `continuum://<rel>` URL. */
	url: string;
	/** Doc text. */
	content: string;
}

/**
 * Every embedded doc for a root scope, in docs-index (sorted) order. Empty
 * when no docs corpus is reachable.
 */
export async function continuumDocsScopeEntries(context?: ResolveContext): Promise<ContinuumDocEntry[]> {
	const entries: ContinuumDocEntry[] = [];
	await eachAsync(getDocFilenames(), async rel => {
		context?.signal?.throwIfAborted();
		const content = await getEmbeddedDoc(rel);
		if (content === undefined) return;
		entries.push({ url: `continuum://${rel}`, content });
	});
	return entries;
}
