import {
	type ArchiveFormat,
	archiveFormatFromPath,
	parseArchivePathCandidates,
	sniffArchiveFormat,
} from "@swcstudio/continuum-utils/ar";
import type { ToolSession } from "../sdk";
import { resolveReadPath } from "./path-utils";
import {
	findSuffixMatchCached,
	isNotFoundError,
	isRemoteMountPath,
	type SuffixMatchCache,
} from "./read-path-resolution";
import { parseSel } from "./read-selector";
import { type Returned, firstAsync, returning } from "@swcstudio/continuum-kernel/unfold";

/** Existing archive and the member or selector addressed by the read. */
export interface ResolvedArchiveReadPath {
	absolutePath: string;
	archiveSubPath: string;
	suffixResolution?: { from: string; to: string };
	/** Container format, when the file's extension does not name it (`report.docx:word/document.xml`). */
	format?: ArchiveFormat;
}

/** ZIP-container documents followed by a `:member` part (`doc.docx:word/document.xml`); bare reads convert to text. */
const ZIP_DOCUMENT_MEMBER_RE = /\.(?:docx|docm|dotx|xlsx|xlsm|pptx|pptm|odt|ods|odp|epub)(?=:)/gi;

/** Whether the file's first `length` bytes sniff as `format`; an unreadable file does not. */
async function hasMagic(absolutePath: string, format: ArchiveFormat, length: number): Promise<boolean> {
	try {
		return sniffArchiveFormat(await Bun.file(absolutePath).slice(0, length).bytes()) === format;
	} catch {
		return false;
	}
}

/**
 * Whether the non-directory at `absolutePath` is the archive its extension names; stat errors throw. `.lib` also
 * names text (SPICE models), so `ar` needs the `!<arch>` header; other extensions are trusted until opened.
 */
async function isClaimedArchive(archivePath: string, absolutePath: string): Promise<boolean> {
	if ((await Bun.file(absolutePath).stat()).isDirectory()) return false;
	return archiveFormatFromPath(archivePath) !== "ar" || hasMagic(absolutePath, "ar", 8);
}

/** `doc.docx:<member>` candidates: an existing ZIP file whose member part is no line selector. */
async function resolveZipDocumentMember(
	session: ToolSession,
	readPath: string,
): Promise<ResolvedArchiveReadPath | null> {
	const normalized = readPath.replace(/\\/g, "/");
	{
		const walked = await firstAsync(
			normalized.matchAll(ZIP_DOCUMENT_MEMBER_RE),
			async (match): Promise<Returned<ResolvedArchiveReadPath | null> | undefined> => {
				const end = (match.index ?? 0) + match[0].length;
				const subPath = normalized.slice(end + 1);
				if (subPath.length === 0 || parseSel(subPath).kind !== "none") return;
				const absolutePath = await resolveReadPath(readPath.slice(0, end), session.cwd);
				const stat = await Bun.file(absolutePath)
					.stat()
					.catch(() => null);
				if (stat?.isFile() && (await hasMagic(absolutePath, "zip", 4))) {
					return returning({ absolutePath, archiveSubPath: subPath, format: "zip" });
				}
			},
		);
		if (walked) return walked.value;
	}
	return null;
}

/** Resolve a candidate container path without opening it or indexing its members. */
export async function resolveArchiveReadPath(
	session: ToolSession,
	readPath: string,
	suffixCache: SuffixMatchCache,
	signal?: AbortSignal,
): Promise<ResolvedArchiveReadPath | null> {
	{
		const walked1 = await firstAsync(
			parseArchivePathCandidates(readPath),
			async ({ archivePath, subPath }): Promise<Returned<ResolvedArchiveReadPath | null> | undefined> => {
				const archiveSubPath = archivePath === readPath ? "" : subPath;
				const absolutePath = await resolveReadPath(archivePath, session.cwd);
				try {
					if (await isClaimedArchive(archivePath, absolutePath))
						return returning({ absolutePath, archiveSubPath });
					return;
				} catch (error) {
					if (!isNotFoundError(error) || isRemoteMountPath(absolutePath)) return;
				}
				const suffixMatch = await findSuffixMatchCached(session, suffixCache, archivePath, signal);
				if (!suffixMatch) return;
				try {
					if (await isClaimedArchive(archivePath, suffixMatch.absolutePath)) {
						return returning({
							absolutePath: suffixMatch.absolutePath,
							archiveSubPath,
							suffixResolution: { from: archivePath, to: suffixMatch.displayPath },
						});
					}
				} catch (error) {
					if (!isNotFoundError(error)) throw error;
				}
			},
		);
		if (walked1) return walked1.value;
	}
	return resolveZipDocumentMember(session, readPath);
}
