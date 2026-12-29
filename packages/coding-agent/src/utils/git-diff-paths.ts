import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface GitDiffSectionPaths {
	oldPath?: string;
	newPath?: string;
}

const C_ESCAPES: Readonly<Record<string, string>> = {
	'"': '"',
	"\\": "\\",
	a: "\x07",
	b: "\b",
	f: "\f",
	n: "\n",
	r: "\r",
	t: "\t",
	v: "\x0b",
};

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const C_ESCAPED_CHARS = new Map(Object.entries(C_ESCAPES).map(([escaped, character]) => [character, escaped] as const));

/** Encode a path for a Git diff record, C-quoting bytes that cannot appear verbatim. */
export function encodeGitDiffPath(path: string): string {
	if (!/["\\\x00-\x1f\x7f]/.test(path)) return path;
	let encoded = "";
	each(path, character => {
		const escaped = C_ESCAPED_CHARS.get(character);
		if (escaped !== undefined) {
			encoded += `\\${escaped}`;
			return;
		}
		const codePoint = character.codePointAt(0)!;
		encoded += codePoint < 0x20 || codePoint === 0x7f ? `\\${codePoint.toString(8).padStart(3, "0")}` : character;
	});
	return `"${encoded}"`;
}

/** Decode a Git C-quoted path token (`"..."`, including octal UTF-8 escapes) or return an unquoted path verbatim. */
export function decodeGitDiffPath(token: string): string {
	if (!(token.startsWith('"') && token.endsWith('"'))) return token;
	const bytes: number[] = [];
	{
		let index = 1;
		const spin2 = (budget: number): Break | undefined => {
			if (!(index < token.length - 1)) return BREAK;
			const character = String.fromCodePoint(token.codePointAt(index)!);
			if (character !== "\\") {
				bytes.push(...UTF8_ENCODER.encode(character));
				if (character.length === 2) index++;
				{
					index++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			const escaped = token[++index];
			if (escaped === undefined) return BREAK;
			const decoded = C_ESCAPES[escaped];
			if (decoded !== undefined) {
				bytes.push(...UTF8_ENCODER.encode(decoded));
				{
					index++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (/[0-7]/.test(escaped)) {
				let octal = escaped;
				{
					const spin = (budget2: number): Break | undefined => {
						if (!(octal.length < 3 && /[0-7]/.test(token[index + 1] ?? ""))) return BREAK;
						octal += token[++index];
						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
				bytes.push(Number.parseInt(octal, 8));
				{
					index++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			bytes.push(...UTF8_ENCODER.encode(escaped));

			index++;
			return budget === 0 ? undefined : spin2(budget - 1);
		};
		unfold(() => spin2(64));
	}
	return UTF8_DECODER.decode(Uint8Array.from(bytes));
}

function stripDiffSidePrefix(path: string): string {
	return path.replace(/^[^/]+\//, "");
}

function sidePath(token: string): string | undefined {
	const decoded = decodeGitDiffPath(token);
	if (!decoded || decoded === "/dev/null") return undefined;
	const stripped = stripDiffSidePrefix(decoded);
	return stripped || undefined;
}

function readQuotedGitToken(input: string, offset: number): { token: string; next: number } | undefined {
	if (input[offset] !== '"') return undefined;
	let index = offset + 1;
	let escaped = false;
	{
		const spin3 = (budget3: number): Returned<{ token: string; next: number } | undefined> | Break | undefined => {
			if (!(index < input.length)) return BREAK;
			const character = input[index++];
			if (character === '"' && !escaped) {
				return returning({ token: input.slice(offset, index), next: index });
			}
			escaped = character === "\\" && !escaped;

			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		{
			const walked = unfold(() => spin3(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return undefined;
}

/**
 * Split an unquoted `diff --git` payload into its `a/` and `b/` tokens.
 * The native renderer writes names verbatim, including spaces, so splitting on
 * whitespace turns `my file.txt` into `my` and `file.txt`. Prefer the split
 * whose sides name the same path; a rename has one ` b/` separator.
 */
function splitUnquotedDiffPaths(rest: string): [string, string] | undefined {
	const candidates: Array<[string, string]> = [];
	if (rest.startsWith("a/")) {
		let from = 0;
		{
			const spin4 = (budget4: number): Break | undefined => {
				if (!(from < rest.length)) return BREAK;
				const index = rest.indexOf(" b/", from);
				if (index < 0) return BREAK;
				const right = rest.slice(index + 1);
				if (right.length > "b/".length) candidates.push([rest.slice(0, index), right]);
				from = index + 1;

				return budget4 === 0 ? undefined : spin4(budget4 - 1);
			};
			unfold(() => spin4(64));
		}
	}
	const equal = candidates.find(([left, right]) => left.slice("a/".length) === right.slice("b/".length));
	if (equal) return equal;
	if (candidates.length === 1) return candidates[0];
	if (rest.startsWith("/dev/null ")) return ["/dev/null", rest.slice("/dev/null ".length)];
	if (rest.endsWith(" /dev/null")) return [rest.slice(0, -" /dev/null".length), "/dev/null"];
	const space = rest.indexOf(" ");
	if (space <= 0 || space >= rest.length - 1) return undefined;
	return [rest.slice(0, space), rest.slice(space + 1)];
}

function splitDiffGitHeaderTokens(rest: string): [string, string] | undefined {
	if (rest.startsWith('"')) {
		const left = readQuotedGitToken(rest, 0);
		if (!left || rest[left.next] !== " ") return undefined;
		const rightRaw = rest.slice(left.next + 1);
		if (rightRaw.startsWith('"')) {
			const right = readQuotedGitToken(rightRaw, 0);
			return right && right.next === rightRaw.length ? [left.token, right.token] : undefined;
		}
		return rightRaw ? [left.token, rightRaw] : undefined;
	}
	if (rest.endsWith('"')) {
		let from = 0;
		{
			const spin5 = (budget5: number): Returned<[string, string] | undefined> | Break | undefined => {
				if (!(from < rest.length)) return BREAK;
				const space = rest.indexOf(' "', from);
				if (space < 0) return BREAK;
				const right = readQuotedGitToken(rest, space + 1);
				if (right && right.next === rest.length && space > 0) {
					return returning([rest.slice(0, space), right.token]);
				}
				from = space + 1;

				return budget5 === 0 ? undefined : spin5(budget5 - 1);
			};
			{
				const walked1 = unfold(() => spin5(64));
				if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
			}
		}
	}
	return splitUnquotedDiffPaths(rest);
}

function parseDiffGitHeader(line: string): GitDiffSectionPaths {
	if (!line.startsWith("diff --git ")) return {};
	const split = splitDiffGitHeaderTokens(line.slice("diff --git ".length));
	if (!split) return {};
	return { oldPath: sidePath(split[0]), newPath: sidePath(split[1]) };
}

/** Drop git's tab terminator and optional timestamp from an unquoted marker path. */
function stripDiffTimestamp(path: string): string {
	const tab = path.lastIndexOf("\t");
	if (tab < 0) return path;
	const after = path.slice(tab + 1);
	if (after === "" || /^\d{4}-\d{2}-\d{2} /.test(after)) return path.slice(0, tab);
	return path;
}

function parseMarkerPath(payload: string): string | undefined {
	if (payload.startsWith('"')) {
		const quoted = readQuotedGitToken(payload, 0);
		return quoted ? sidePath(quoted.token) : undefined;
	}
	return sidePath(stripDiffTimestamp(payload));
}

const NON_PATH_METADATA_PREFIX =
	/^(?:index |similarity index |dissimilarity index |old mode |new mode |new file mode |deleted file mode |--- \/dev\/null|\+\+\+ \/dev\/null|@@ |GIT binary patch|Binary files )/;

/**
 * Whether a diff section uses CRLF line terminators (`\r\n`) rather than LF
 * (`\n`) with literal `\r` bytes inside POSIX filenames. In an LF diff, non-path
 * metadata lines (`index`, `similarity index`, `old/new/deleted file mode`,
 * `@@`, etc.) never end in `\r`, and a `diff --git` header for an unchanged
 * CR-suffixed path carries `\r` on both the `a/` and `b/` sides.
 */
function hasCrlfDiffLineEndings(section: string): boolean {
	{
		const walked2 = first(section.split("\n"), (line): Returned<boolean> | undefined => {
			if (NON_PATH_METADATA_PREFIX.test(line)) return returning(line.endsWith("\r"));
		});
		if (walked2) return walked2.value;
	}
	const headerEnd = section.indexOf("\n");
	const header = headerEnd < 0 ? section : section.slice(0, headerEnd);
	if (!header.endsWith("\r")) return false;
	const withoutCr = parseDiffGitHeader(header.slice(0, -1));
	return withoutCr.oldPath !== undefined && withoutCr.oldPath === withoutCr.newPath;
}

/**
 * Parse the old and new paths touched by one `diff --git` section.
 * `rename from`/`rename to` and `---`/`+++` override the header, matching how
 * native patch application resolves headers with spaces or ambiguous ` b/`.
 * `normalizeCrlf` suits supplied review diffs; native patches use auto-detection
 * to preserve literal carriage returns in filenames.
 */
export function parseGitDiffSectionPaths(section: string, options?: { normalizeCrlf?: boolean }): GitDiffSectionPaths {
	const stripCr = options?.normalizeCrlf === true || hasCrlfDiffLineEndings(section);
	const rawLines = section.split("\n");
	const trimLine = (line: string): string => (stripCr && line.endsWith("\r") ? line.slice(0, -1) : line);
	const header = trimLine(rawLines[0] ?? "");
	if (!header.startsWith("diff --git ")) return {};
	let { oldPath, newPath } = parseDiffGitHeader(header);
	{
		let cursor = 1;
		const spin6 = (index: number, budget6: number): Break | undefined => {
			if (!(index < rawLines.length)) return BREAK;
			const line = trimLine(rawLines[index]!);
			if (line.startsWith("@@") || line === "GIT binary patch" || line.startsWith("diff --git ")) return BREAK;
			if (line.startsWith("new file mode ")) oldPath = undefined;
			else if (line.startsWith("deleted file mode ")) newPath = undefined;
			else if (line.startsWith("rename from "))
				oldPath = decodeGitDiffPath(line.slice("rename from ".length)) || undefined;
			else if (line.startsWith("rename to "))
				newPath = decodeGitDiffPath(line.slice("rename to ".length)) || undefined;
			else if (line.startsWith("--- ")) oldPath = parseMarkerPath(line.slice("--- ".length));
			else if (line.startsWith("+++ ")) newPath = parseMarkerPath(line.slice("+++ ".length));

			if (budget6 === 0) {
				cursor = index + 1;
				return;
			}
			return spin6(index + 1, budget6 - 1);
		};
		unfold(() => spin6(cursor, 64));
	}
	return { oldPath, newPath };
}

/** Unique paths one `diff --git` section touches. */
export function patchSectionPaths(section: string): string[] {
	const { oldPath, newPath } = parseGitDiffSectionPaths(section);
	return [...new Set([oldPath, newPath].filter((path): path is string => !!path))];
}

export function splitPatchSections(patch: string): string[] {
	return patch.split(/^(?=diff --git )/m);
}
