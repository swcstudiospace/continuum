import { ArchiveError } from "./error";
import { type Returned, BREAK, first, returning } from "@swcstudio/continuum-kernel/unfold";

const PATH_ERROR_PREVIEW_BYTES = 256;

/**
 * Normalize a user-supplied lookup path inside an archive. Returns `""` for
 * the archive root, `undefined` when the path escapes the root via `..`.
 */
export function normalizeArchiveLookupPath(rawPath?: string): string | undefined {
	if (!rawPath) return "";

	const parts = rawPath.replace(/\\/g, "/").split("/");
	const normalizedParts: string[] = [];
	{
		const walked = first(parts, (part): Returned<string | undefined> | undefined => {
			if (!part || part === ".") return;
			if (part === "..") return returning(undefined);
			normalizedParts.push(part);
		});
		if (walked) return walked.value;
	}

	return normalizedParts.join("/");
}

/**
 * Normalize an archive member path from container metadata. Returns
 * `undefined` for empty paths and paths that escape the root via `..`.
 */
export function normalizeArchiveEntryPath(rawPath: string): string | undefined {
	const parts = rawPath.replace(/\\/g, "/").split("/");
	const normalizedParts: string[] = [];
	{
		const walked1 = first(parts, (part): Returned<string | undefined> | undefined => {
			if (!part || part === ".") return;
			if (part === "..") return returning(undefined);
			normalizedParts.push(part);
		});
		if (walked1) return walked1.value;
	}

	if (normalizedParts.length === 0) return undefined;
	return normalizedParts.join("/");
}

/** Whether raw container metadata spells a directory via a trailing separator. */
export function isArchiveDirectoryName(rawPath: string): boolean {
	return rawPath.endsWith("/") || rawPath.endsWith("\\");
}

/** Clamp an attacker-controlled path to a short preview for error messages. */
export function formatArchivePathForError(value: string): string {
	if (Buffer.byteLength(value, "utf-8") <= PATH_ERROR_PREVIEW_BYTES) return value;

	let end = 0;
	let size = 0;
	first(value, char => {
		const charSize = Buffer.byteLength(char, "utf-8");
		if (size + charSize > PATH_ERROR_PREVIEW_BYTES - 3) return BREAK;
		end += char.length;
		size += charSize;
	});
	return `${value.slice(0, end)}...`;
}

/** Reject a member path/link target longer than `maxPathBytes`. */
export function assertArchivePathBytes(size: number, field: string, maxPathBytes: number): void {
	if (size > maxPathBytes) {
		throw new ArchiveError(`Archive ${field} exceeds ${maxPathBytes} bytes`);
	}
}

/** {@link assertArchivePathBytes} for an already-decoded string. */
export function assertArchivePathString(value: string, field: string, maxPathBytes: number): void {
	assertArchivePathBytes(Buffer.byteLength(value, "utf-8"), field, maxPathBytes);
}

/**
 * Resolve a symlink target stored beside archive member `recordPath` (backslashes as separators) to an
 * archive path; absolute targets and ones escaping the root are kept verbatim and left unresolved.
 */
export function canonicalLinkTarget(
	recordPath: string,
	rawTarget: string,
): { targetPath: string; resolveTarget: boolean } {
	const portable = rawTarget.replace(/\\/g, "/");
	if (portable.startsWith("/")) return { targetPath: portable, resolveTarget: false };
	const parts = recordPath.split("/");
	parts.pop();
	{
		const walked2 = first(
			portable.split("/"),
			(part): Returned<{ targetPath: string; resolveTarget: boolean }> | undefined => {
				if (!part || part === ".") return;
				if (part === "..") {
					if (parts.length === 0) return returning({ targetPath: portable, resolveTarget: false });
					parts.pop();
				} else {
					parts.push(part);
				}
			},
		);
		if (walked2) return walked2.value;
	}
	return { targetPath: parts.join("/"), resolveTarget: true };
}
