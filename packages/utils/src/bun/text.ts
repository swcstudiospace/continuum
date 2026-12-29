/**
 * Text, glob, and structured-format helpers with Bun fast paths and portable pure-JS fallbacks.
 * No static `bun*` or `node:*` imports are used so browsers and Node can bundle this module.
 */
import { getRawBun, isBrowser, isNode, loadBuiltinSync, UnsupportedRuntimeError } from "./detect";
import { getFileSystemAdapter } from "./fs";
import type {
	BrowserFileSystemAdapter,
	GlobOptions,
	GlobScanOptions,
	JsonlChunkResult,
	JsonlParser,
	StringWidthOptions,
	WrapAnsiOptions,
	XmlNode,
	XmlParseOptions,
} from "./types";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";
import { emit, end, generate, generateAsync } from "@swcstudio/continuum-kernel/generate";

const textDecoder = new TextDecoder();

// ── ANSI helpers ────────────────────────────────────────────────────────────

// Comprehensive ANSI escape matcher covering CSI, OSC, and single-character sequences.
const ANSI_ESCAPE_RE =
	/[\u001B\u009B][[\]()#;?]*(?:(?:(?:(?:;[-a-zA-Z\d/#&.:=?%@~_]+)*|[a-zA-Z\d]+(?:;[-a-zA-Z\d/#&.:=?%@~_]*)*)?\u0007)|(?:(?:\d{1,4}(?:[;:]\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;

/** Pure-JS ANSI escape stripper used outside Bun. */
export function fallbackStripANSI(text: string): string {
	return text.replace(ANSI_ESCAPE_RE, "");
}

const rawStripANSI: unknown = getRawBun()?.stripANSI;
/** Remove ANSI escape sequences from text. */
export const stripANSI: (text: string) => string =
	typeof rawStripANSI === "function" ? (rawStripANSI as (text: string) => string) : fallbackStripANSI;

const MARK_RE = /^\p{Mark}$/u;
const FORMAT_RE = /^\p{Format}$/u;

function isControlCodePoint(codePoint: number): boolean {
	return codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f);
}

function isWideCodePoint(codePoint: number): boolean {
	return (
		(codePoint >= 0x1100 && codePoint <= 0x115f) ||
		codePoint === 0x2329 ||
		codePoint === 0x232a ||
		(codePoint >= 0x2e80 && codePoint <= 0xa4cf && codePoint !== 0x303f) ||
		(codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
		(codePoint >= 0xf900 && codePoint <= 0xfaff) ||
		(codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
		(codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
		(codePoint >= 0xff00 && codePoint <= 0xff60) ||
		(codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
		(codePoint >= 0x1f300 && codePoint <= 0x1f64f) ||
		(codePoint >= 0x1f680 && codePoint <= 0x1f6ff) ||
		(codePoint >= 0x1f900 && codePoint <= 0x1f9ff) ||
		(codePoint >= 0x1fa70 && codePoint <= 0x1faff) ||
		(codePoint >= 0x20000 && codePoint <= 0x3fffd)
	);
}

function codePointWidth(codePoint: number, text: string): number {
	if (isControlCodePoint(codePoint)) return 0;
	if (MARK_RE.test(text) || FORMAT_RE.test(text)) return 0;
	return isWideCodePoint(codePoint) ? 2 : 1;
}

function measurePlainText(text: string): number {
	let width = 0;
	each(text, char => {
		const codePoint = char.codePointAt(0)!;
		width += codePointWidth(codePoint, char);
	});
	return width;
}

/** Pure-JS terminal display-width calculator used outside Bun. */
export function fallbackStringWidth(text: string, options?: StringWidthOptions): number {
	const input = options?.countAnsiEscapeCodes ? text : fallbackStripANSI(text);
	return measurePlainText(input);
}

const rawStringWidth: unknown = getRawBun()?.stringWidth;
/** Calculate terminal display width for text. */
export const stringWidth: (text: string, options?: StringWidthOptions) => number =
	typeof rawStringWidth === "function"
		? (rawStringWidth as (text: string, options?: StringWidthOptions) => number)
		: fallbackStringWidth;

interface WrapAtom {
	type: "ansi" | "space" | "char";
	text: string;
	width: number;
}

function tokenizeWrapLine(line: string): WrapAtom[] {
	const atoms: WrapAtom[] = [];
	let i = 0;
	{
		const spin = (budget: number): Break | undefined => {
			if (!(i < line.length)) return BREAK;
			ANSI_ESCAPE_RE.lastIndex = i;
			const match = ANSI_ESCAPE_RE.exec(line);
			if (match && match.index === i) {
				atoms.push({ type: "ansi", text: match[0], width: 0 });
				i += match[0].length;
				return budget === 0 ? undefined : spin(budget - 1);
			}
			const codePoint = line.codePointAt(i)!;
			const char = String.fromCodePoint(codePoint);
			i += char.length;
			if (char === " " || char === "\t") {
				atoms.push({ type: "space", text: char === "\t" ? " " : char, width: 1 });
			} else {
				atoms.push({ type: "char", text: char, width: codePointWidth(codePoint, char) });
			}

			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return atoms;
}

function wrapPlainLine(line: string, width: number, options: WrapAnsiOptions | undefined): string[] {
	if (width <= 0) return [line];
	const wordWrap = options?.wordWrap ?? true;
	const hard = options?.hard ?? false;
	const trim = options?.trim ?? true;
	const atoms = tokenizeWrapLine(line);
	const lines: string[] = [];
	let current = "";
	let currentWidth = 0;
	const activeAnsi: string[] = [];
	let pendingSpaceText = "";
	let pendingSpaceWidth = 0;

	const activePrefix = (): string => activeAnsi.join("");
	const flushLine = (): void => {
		let text = current;
		if (!trim && pendingSpaceText) text += pendingSpaceText;
		const prefix = activePrefix();
		if (prefix) text += "\x1b[0m";
		lines.push(text);
		current = prefix;
		currentWidth = 0;
		pendingSpaceText = "";
		pendingSpaceWidth = 0;
	};

	const appendAnsi = (token: string): void => {
		if (/^\x1b\[[0-9;]*m$/.test(token)) {
			if (token === "\x1b[0m" || token === "\x1b[m") activeAnsi.length = 0;
			else activeAnsi.push(token);
		}
		current += token;
	};

	if (!wordWrap) {
		each(atoms, atom => {
			if (atom.type === "ansi") {
				appendAnsi(atom.text);
				return;
			}
			if (atom.type === "space" && trim && currentWidth === 0) return;
			if (currentWidth > 0 && currentWidth + atom.width > width) {
				flushLine();
				if (atom.type === "space" && trim) return;
			}
			current += atom.text;
			currentWidth += atom.width;
		});
		if (trim) {
			current = current.replace(/ +$/, "");
		}
		lines.push(current);
		return lines;
	}

	let i = 0;
	{
		const spin3 = (budget2: number): Break | undefined => {
			if (!(i < atoms.length)) return BREAK;
			const atom = atoms[i]!;
			if (atom.type === "ansi") {
				appendAnsi(atom.text);
				i++;
				return budget2 === 0 ? undefined : spin3(budget2 - 1);
			}
			if (atom.type === "space") {
				pendingSpaceText += atom.text;
				pendingSpaceWidth += atom.width;
				i++;
				return budget2 === 0 ? undefined : spin3(budget2 - 1);
			}

			// Gather one word (characters and embedded ANSI sequences).
			const wordAtoms: WrapAtom[] = [];
			{
				const spin2 = (budget3: number): Break | undefined => {
					if (!(i < atoms.length && atoms[i]!.type !== "space")) return BREAK;
					wordAtoms.push(atoms[i]!);
					i++;

					return budget3 === 0 ? undefined : spin2(budget3 - 1);
				};
				unfold(() => spin2(64));
			}
			let wordWidth = 0;
			each(wordAtoms, part => {
				wordWidth += part.width;
			});

			if (trim && currentWidth === 0) {
				pendingSpaceText = "";
				pendingSpaceWidth = 0;
			}

			if (currentWidth > 0 && currentWidth + pendingSpaceWidth + wordWidth > width) {
				flushLine();
			} else if (currentWidth > 0) {
				current += pendingSpaceText;
				currentWidth += pendingSpaceWidth;
				pendingSpaceText = "";
				pendingSpaceWidth = 0;
			} else if (!trim && pendingSpaceText) {
				current += pendingSpaceText;
				currentWidth += pendingSpaceWidth;
				pendingSpaceText = "";
				pendingSpaceWidth = 0;
			}

			if (wordWidth <= width || !hard) {
				each(wordAtoms, part => {
					if (part.type === "ansi") appendAnsi(part.text);
					else {
						current += part.text;
						currentWidth += part.width;
					}
				});
				return budget2 === 0 ? undefined : spin3(budget2 - 1);
			}

			each(wordAtoms, part => {
				if (part.type === "ansi") {
					appendAnsi(part.text);
					return;
				}
				if (currentWidth > 0 && currentWidth + part.width > width) flushLine();
				current += part.text;
				currentWidth += part.width;
			});

			return budget2 === 0 ? undefined : spin3(budget2 - 1);
		};
		unfold(() => spin3(64));
	}

	if (!trim && pendingSpaceText) {
		current += pendingSpaceText;
	}
	if (trim) current = current.replace(/ +$/, "");
	lines.push(current);
	return lines;
}

/** Pure-JS ANSI-aware text wrapper used outside Bun. */
export function fallbackWrapAnsi(text: string, width: number, options?: WrapAnsiOptions): string {
	const paragraphs = text.split("\n");
	const out: string[] = [];
	each(paragraphs, paragraph => {
		out.push(...wrapPlainLine(paragraph, width, options));
	});
	return out.join("\n");
}

const rawWrapAnsi: unknown = getRawBun()?.wrapAnsi;
/** Wrap text to a terminal width, preserving ANSI sequences. */
export const wrapAnsi: (text: string, width: number, options?: WrapAnsiOptions) => string =
	typeof rawWrapAnsi === "function"
		? (rawWrapAnsi as (text: string, width: number, options?: WrapAnsiOptions) => string)
		: fallbackWrapAnsi;

// ── Glob ────────────────────────────────────────────────────────────────────

function expandBraces(pattern: string): string[] {
	const open = pattern.indexOf("{");
	if (open < 0) return [pattern];
	let depth = 0;
	let close = -1;
	const parts: string[] = [];
	let segmentStart = open + 1;
	{
		let i = open;
		const spin4 = (budget4: number): Break | undefined => {
			if (!(i < pattern.length)) return BREAK;
			const ch = pattern[i]!;
			if (ch === "\\") {
				i++;
				{
					i++;
					return budget4 === 0 ? undefined : spin4(budget4 - 1);
				}
			}
			if (ch === "{") {
				depth++;
				if (depth === 1) segmentStart = i + 1;
			} else if (ch === "}") {
				depth--;
				if (depth === 0) {
					parts.push(pattern.slice(segmentStart, i));
					close = i;
					return BREAK;
				}
			} else if (ch === "," && depth === 1) {
				parts.push(pattern.slice(segmentStart, i));
				segmentStart = i + 1;
			}

			i++;
			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		unfold(() => spin4(64));
	}
	if (close < 0) return [pattern];
	const prefix = pattern.slice(0, open);
	const suffix = pattern.slice(close + 1);
	if (parts.length === 1) {
		// A single brace group without commas is literal in most glob implementations.
		return [pattern];
	}
	const expanded: string[] = [];
	each(parts, part => {
		each(expandBraces(prefix + part + suffix), inner => {
			expanded.push(inner);
		});
	});
	return expanded;
}

function globToRegExp(pattern: string, dot: boolean): RegExp {
	const source: string[] = ["^"];
	let i = 0;
	let atSegmentStart = true;
	{
		const spin6 = (budget5: number): Break | undefined => {
			if (!(i < pattern.length)) return BREAK;
			const ch = pattern[i]!;
			if (ch === "\\") {
				const next = pattern[i + 1];
				if (next !== undefined) {
					source.push(/[\\^$.*+?()[\]{}|]/.test(next) ? `\\${next}` : next);
					i += 2;
				} else {
					source.push("\\\\");
					i++;
				}
				atSegmentStart = false;
				return budget5 === 0 ? undefined : spin6(budget5 - 1);
			}
			if (ch === "*") {
				if (pattern[i + 1] === "*") {
					if (pattern[i + 2] === "/") {
						source.push(dot ? "(?:.*/)?" : "(?:(?!\\.)[^/]+/)*");
						i += 3;
						atSegmentStart = true;
						return budget5 === 0 ? undefined : spin6(budget5 - 1);
					}
					source.push(".*");
					i += 2;
					atSegmentStart = false;
					return budget5 === 0 ? undefined : spin6(budget5 - 1);
				}
				source.push(dot || !atSegmentStart ? "[^/]*" : "(?!\\.)[^/]*");
				i++;
				atSegmentStart = false;
				return budget5 === 0 ? undefined : spin6(budget5 - 1);
			}
			if (ch === "?") {
				source.push(dot || !atSegmentStart ? "[^/]" : "(?!\\.)[^/]");
				i++;
				atSegmentStart = false;
				return budget5 === 0 ? undefined : spin6(budget5 - 1);
			}
			if (ch === "[") {
				let j = i + 1;
				let cls = "";
				if (pattern[j] === "!" || pattern[j] === "^") {
					cls += "^";
					j++;
				}
				if (pattern[j] === "]") {
					cls += "\\]";
					j++;
				}
				{
					const spin5 = (budget6: number): Break | undefined => {
						if (!(j < pattern.length && pattern[j] !== "]")) return BREAK;
						const c = pattern[j]!;
						cls += c === "\\" ? "\\\\" : c;
						j++;

						return budget6 === 0 ? undefined : spin5(budget6 - 1);
					};
					unfold(() => spin5(64));
				}
				if (j >= pattern.length) {
					source.push("\\[");
					i++;
					return budget5 === 0 ? undefined : spin6(budget5 - 1);
				}
				source.push(`[${cls}]`);
				i = j + 1;
				atSegmentStart = false;
				return budget5 === 0 ? undefined : spin6(budget5 - 1);
			}
			if (ch === "/") {
				source.push("/");
				atSegmentStart = true;
				i++;
				return budget5 === 0 ? undefined : spin6(budget5 - 1);
			}
			source.push(/[\\^$.*+?()[\]{}|]/.test(ch) ? `\\${ch}` : ch);
			atSegmentStart = false;
			i++;

			return budget5 === 0 ? undefined : spin6(budget5 - 1);
		};
		unfold(() => spin6(64));
	}
	source.push("$");
	return new RegExp(source.join(""));
}

function compileGlobPatterns(pattern: string, dot: boolean): RegExp[] {
	return expandBraces(pattern).map(expanded => globToRegExp(expanded, dot));
}

/** Test a glob pattern against a relative path using pure-JS matching. */
export function matchGlob(pattern: string, path: string, dot = false): boolean {
	const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
	if (pattern.startsWith("./")) pattern = pattern.slice(2);
	{
		const walked = firstKernel(compileGlobPatterns(pattern, dot), (regex): Returned<boolean> | undefined => {
			if (regex.test(normalized)) return returning(true);
		});
		if (walked) return walked.value;
	}
	return false;
}

interface NodeDirentLike {
	name: string;
	isDirectory(): boolean;
	isFile(): boolean;
	isSymbolicLink(): boolean;
}

interface NodeStatLike {
	isDirectory(): boolean;
	isFile(): boolean;
}

interface NodeFsLike {
	readdirSync(path: string, options: { withFileTypes: true }): NodeDirentLike[];
	statSync(path: string, options?: { throwIfNoEntry?: boolean }): NodeStatLike;
	realpathSync?: (path: string) => string;
}

interface NodePathLike {
	resolve(...parts: string[]): string;
	join(...parts: string[]): string;
}

interface BunGlobLike {
	scan(options?: string | GlobScanOptions): AsyncIterableIterator<string>;
	scanSync(options?: string | GlobScanOptions): IterableIterator<string>;
}

function currentWorkingDirectory(): string {
	const proc: unknown = Reflect.get(globalThis, "process");
	if (proc !== null && (typeof proc === "object" || typeof proc === "function")) {
		const cwd: unknown = Reflect.get(proc, "cwd");
		if (typeof cwd === "function") {
			const result: unknown = (cwd as () => string).call(proc);
			if (typeof result === "string") return result;
		}
	}
	return "/";
}

function normalizeGlobScanOptions(
	optionsOrCwd: string | GlobScanOptions | undefined,
	base: GlobOptions,
): GlobScanOptions {
	const scanOptions: GlobScanOptions = typeof optionsOrCwd === "string" ? { cwd: optionsOrCwd } : { ...optionsOrCwd };
	return {
		cwd: scanOptions.cwd ?? base.cwd ?? currentWorkingDirectory(),
		dot: scanOptions.dot ?? base.dot ?? false,
		absolute: scanOptions.absolute ?? base.absolute ?? false,
		onlyFiles: scanOptions.onlyFiles ?? base.onlyFiles ?? false,
		followSymlinks: scanOptions.followSymlinks ?? base.followSymlinks ?? false,
	};
}

function walkNodeDirectorySync(
	fs: NodeFsLike,
	pathMod: NodePathLike,
	root: string,
	relativeDir: string,
	pattern: string,
	options: GlobScanOptions,
	visited: Set<string>,
): IterableIterator<string> {
	/** The sorted entries of a directory, or nothing when it cannot be read. */
	const open = (dir: string) => {
		const directory = dir ? pathMod.join(root, dir) : root;
		let entries: NodeDirentLike[];
		try {
			entries = fs.readdirSync(directory, { withFileTypes: true });
		} catch {
			return undefined;
		}
		entries.sort((a, b) => a.name.localeCompare(b.name));
		return { dir, entries, index: 0 };
	};
	// The open directories, deepest last; read on the first pull.
	let stack: NonNullable<ReturnType<typeof open>>[] | undefined;
	const descend = (dir: string) => {
		const child = open(dir);
		if (child) stack!.push(child);
	};
	/** A directory entry still to be opened, so a consumer handles its path before it is read. */
	let pending: string | undefined;
	const enter = (relative: string) => {
		if (options.followSymlinks) {
			const fullPath = pathMod.join(root, relative);
			let real = fullPath;
			try {
				real = fs.realpathSync ? fs.realpathSync(fullPath) : fullPath;
			} catch {
				return;
			}
			if (visited.has(real)) return;
			visited.add(real);
		}
		descend(relative);
	};
	return generate<string>(() => {
		if (!stack) {
			stack = [];
			descend(relativeDir);
		}
		if (pending !== undefined) {
			enter(pending);
			pending = undefined;
		}
		const frame = stack[stack.length - 1];
		if (!frame) return end();
		const entry = frame.entries[frame.index++];
		if (!entry) {
			stack.pop();
			return undefined;
		}
		if (!options.dot && entry.name.startsWith(".")) return undefined;
		const relative = frame.dir ? `${frame.dir}/${entry.name}` : entry.name;
		const fullPath = pathMod.join(root, relative);
		let isDirectory = entry.isDirectory();
		let isFile = entry.isFile();
		if (entry.isSymbolicLink()) {
			if (options.followSymlinks) {
				try {
					const stat = fs.statSync(fullPath);
					isDirectory = stat.isDirectory();
					isFile = stat.isFile();
				} catch {
					return undefined;
				}
			} else {
				isFile = true;
			}
		}
		if (isDirectory) pending = relative;
		if ((!options.onlyFiles || isFile) && matchGlob(pattern, relative, Boolean(options.dot))) {
			return emit(options.absolute ? pathMod.resolve(root, relative) : relative);
		}
		return undefined;
	});
}

function walkVfsDirectory(
	adapter: BrowserFileSystemAdapter,
	root: string,
	relativeDir: string,
	pattern: string,
	options: GlobScanOptions,
): AsyncIterableIterator<string> {
	const base = root.replace(/\/+$/, "");
	const open = async (dir: string) => {
		if (!adapter.readDir) throw new UnsupportedRuntimeError("Bun.Glob.scan");
		const names = await adapter.readDir(dir ? `${base}/${dir}` : root);
		names.sort((a, b) => a.localeCompare(b));
		return { dir, names, index: 0 };
	};
	// The open directories, deepest last.
	const stack: Awaited<ReturnType<typeof open>>[] = [];
	/** A directory still to be read: the root, or one whose own path was just yielded. */
	let pending: string | undefined = relativeDir;
	return generateAsync<string>(async () => {
		if (pending !== undefined) {
			stack.push(await open(pending));
			pending = undefined;
		}
		const frame = stack[stack.length - 1];
		if (!frame) return end();
		if (frame.index >= frame.names.length) {
			stack.pop();
			return undefined;
		}
		const name = frame.names[frame.index++]!;
		if (!options.dot && name.startsWith(".")) return undefined;
		const relative = frame.dir ? `${frame.dir}/${name}` : name;
		const fullPath = `${base}/${relative}`;
		const stat = adapter.stat ? await adapter.stat(fullPath) : null;
		const isDirectory = stat?.isDirectory === true;
		const isFile = stat ? stat.isFile !== false && stat.isDirectory !== true : true;
		if (isDirectory) pending = relative;
		if ((!options.onlyFiles || isFile) && matchGlob(pattern, relative, Boolean(options.dot))) {
			return emit(options.absolute ? fullPath : relative);
		}
		return undefined;
	});
}

/** Glob matcher and scanner matching `Bun.Glob`; `.match()` is pure JS everywhere. */
export class Glob {
	/** Original glob pattern. */
	readonly pattern: string;
	/** Constructor options (dot, cwd, onlyFiles, etc.). */
	readonly options: GlobOptions;
	#matchers: RegExp[];

	constructor(pattern: string, options?: GlobOptions) {
		this.pattern = pattern;
		this.options = options ?? {};
		this.#matchers = compileGlobPatterns(pattern, Boolean(this.options.dot));
	}

	/** Check whether a path matches the glob pattern. */
	match(path: string): boolean {
		const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
		{
			const walked1 = firstKernel(this.#matchers, (matcher): Returned<boolean> | undefined => {
				if (matcher.test(normalized)) return returning(true);
			});
			if (walked1) return walked1.value;
		}
		return false;
	}

	/** Scan the filesystem asynchronously for matching entries. */
	async *scan(optionsOrCwd?: string | GlobScanOptions): AsyncIterableIterator<string> {
		const options = normalizeGlobScanOptions(optionsOrCwd, this.options);
		const rawGlobCtor: unknown = getRawBun()?.Glob;
		if (typeof rawGlobCtor === "function") {
			const rawGlob = new (rawGlobCtor as new (pattern: string) => BunGlobLike)(this.pattern);
			yield* rawGlob.scan(options);
			return;
		}
		if (isNode) {
			const fs = loadBuiltinSync<NodeFsLike>("node:fs");
			const pathMod = loadBuiltinSync<NodePathLike>("node:path");
			const root = pathMod.resolve(options.cwd ?? currentWorkingDirectory());
			yield* walkNodeDirectorySync(fs, pathMod, root, "", this.pattern, options, new Set<string>());
			return;
		}
		const adapter = getFileSystemAdapter();
		if (isBrowser && adapter?.readDir) {
			const root = adapter.resolvePath ? adapter.resolvePath(options.cwd ?? "/") : (options.cwd ?? "/");
			yield* walkVfsDirectory(adapter, root, "", this.pattern, options);
			return;
		}
		throw new UnsupportedRuntimeError("Bun.Glob.scan");
	}

	/** Scan the filesystem synchronously for matching entries. */
	*scanSync(optionsOrCwd?: string | GlobScanOptions): IterableIterator<string> {
		const options = normalizeGlobScanOptions(optionsOrCwd, this.options);
		const rawGlobCtor: unknown = getRawBun()?.Glob;
		if (typeof rawGlobCtor === "function") {
			const rawGlob = new (rawGlobCtor as new (pattern: string) => BunGlobLike)(this.pattern);
			yield* rawGlob.scanSync(options);
			return;
		}
		if (isNode) {
			const fs = loadBuiltinSync<NodeFsLike>("node:fs");
			const pathMod = loadBuiltinSync<NodePathLike>("node:path");
			const root = pathMod.resolve(options.cwd ?? currentWorkingDirectory());
			yield* walkNodeDirectorySync(fs, pathMod, root, "", this.pattern, options, new Set<string>());
			return;
		}
		throw new UnsupportedRuntimeError("Bun.Glob.scanSync");
	}
}

/** Pure-JS glob class alias for callers wanting to bypass Bun's scanner. */
export const fallbackGlob = Glob;

// ── JSONC / JSON5 / JSONL ───────────────────────────────────────────────────

function stripJsonComments(text: string): string {
	let out = "";
	let i = 0;
	const len = text.length;
	{
		const spin10 = (budget7: number): Break | undefined => {
			if (!(i < len)) return BREAK;
			const ch = text[i]!;
			if (ch === '"') {
				out += ch;
				i++;
				{
					const spin7 = (budget8: number): Break | undefined => {
						if (!(i < len)) return BREAK;
						const c = text[i]!;
						out += c;
						i++;
						if (c === "\\") {
							if (i < len) {
								out += text[i]!;
								i++;
							}
						} else if (c === '"') return BREAK;

						return budget8 === 0 ? undefined : spin7(budget8 - 1);
					};
					unfold(() => spin7(64));
				}
				return budget7 === 0 ? undefined : spin10(budget7 - 1);
			}
			if (ch === "/" && text[i + 1] === "/") {
				i += 2;
				{
					const spin8 = (budget9: number): Break | undefined => {
						if (!(i < len && text[i] !== "\n")) return BREAK;
						i++;
						return budget9 === 0 ? undefined : spin8(budget9 - 1);
					};
					unfold(() => spin8(64));
				}
				return budget7 === 0 ? undefined : spin10(budget7 - 1);
			}
			if (ch === "/" && text[i + 1] === "*") {
				i += 2;
				{
					const spin9 = (budget10: number): Break | undefined => {
						if (!(i < len && !(text[i] === "*" && text[i + 1] === "/"))) return BREAK;
						i++;
						return budget10 === 0 ? undefined : spin9(budget10 - 1);
					};
					unfold(() => spin9(64));
				}
				i += 2;
				return budget7 === 0 ? undefined : spin10(budget7 - 1);
			}
			out += ch;
			i++;

			return budget7 === 0 ? undefined : spin10(budget7 - 1);
		};
		unfold(() => spin10(64));
	}
	return out;
}

function stripTrailingCommas(text: string): string {
	let out = "";
	let i = 0;
	const len = text.length;
	{
		const spin13 = (budget11: number): Break | undefined => {
			if (!(i < len)) return BREAK;
			const ch = text[i]!;
			if (ch === '"') {
				out += ch;
				i++;
				{
					const spin11 = (budget12: number): Break | undefined => {
						if (!(i < len)) return BREAK;
						const c = text[i]!;
						out += c;
						i++;
						if (c === "\\") {
							if (i < len) {
								out += text[i]!;
								i++;
							}
						} else if (c === '"') return BREAK;

						return budget12 === 0 ? undefined : spin11(budget12 - 1);
					};
					unfold(() => spin11(64));
				}
				return budget11 === 0 ? undefined : spin13(budget11 - 1);
			}
			if (ch === ",") {
				let j = i + 1;
				{
					const spin12 = (budget13: number): Break | undefined => {
						if (!(j < len && /\s/.test(text[j]!))) return BREAK;
						j++;
						return budget13 === 0 ? undefined : spin12(budget13 - 1);
					};
					unfold(() => spin12(64));
				}
				if (text[j] === "}" || text[j] === "]") {
					i++;
					return budget11 === 0 ? undefined : spin13(budget11 - 1);
				}
			}
			out += ch;
			i++;

			return budget11 === 0 ? undefined : spin13(budget11 - 1);
		};
		unfold(() => spin13(64));
	}
	return out;
}

function parseJsoncText(text: string): unknown {
	const cleaned = stripTrailingCommas(stripJsonComments(text));
	return JSON.parse(cleaned);
}

/** Pure-JS JSONC parser used outside Bun. */
export const fallbackJSONC: { parse(text: string): unknown } = { parse: parseJsoncText };

interface Json5ParserState {
	text: string;
	index: number;
}

function json5Skip(state: Json5ParserState): void {
	const len = state.text.length;
	{
		const spin15 = (budget14: number): Break | undefined => {
			if (!(state.index < len)) return BREAK;
			const ch = state.text[state.index]!;
			if (/\s/.test(ch)) {
				state.index++;
				return budget14 === 0 ? undefined : spin15(budget14 - 1);
			}
			if (ch === "/" && state.text[state.index + 1] === "/") {
				state.index += 2;
				{
					const spin14 = (budget15: number): Break | undefined => {
						if (!(state.index < len && state.text[state.index] !== "\n")) return BREAK;
						state.index++;
						return budget15 === 0 ? undefined : spin14(budget15 - 1);
					};
					unfold(() => spin14(64));
				}
				return budget14 === 0 ? undefined : spin15(budget14 - 1);
			}
			if (ch === "/" && state.text[state.index + 1] === "*") {
				state.index += 2;
				const end = state.text.indexOf("*/", state.index);
				if (end < 0) throw new SyntaxError("Unterminated comment in JSON5");
				state.index = end + 2;
				return budget14 === 0 ? undefined : spin15(budget14 - 1);
			}
			return BREAK;
		};
		unfold(() => spin15(64));
	}
}

function json5ParseString(state: Json5ParserState): string {
	const quote = state.text[state.index]!;
	state.index++;
	let out = "";
	{
		const spin16 = (budget16: number): Returned<string> | Break | undefined => {
			if (!(state.index < state.text.length)) return BREAK;
			const ch = state.text[state.index]!;
			state.index++;
			if (ch === quote) return returning(out);
			if (ch === "\\") {
				const esc = state.text[state.index++];
				if (esc === undefined) throw new SyntaxError("Unterminated escape in JSON5 string");
				switch (esc) {
					case "b":
						out += "\b";
						break;
					case "f":
						out += "\f";
						break;
					case "n":
						out += "\n";
						break;
					case "r":
						out += "\r";
						break;
					case "t":
						out += "\t";
						break;
					case "v":
						out += "\v";
						break;
					case "0":
						out += "\0";
						break;
					case "x": {
						const hex = state.text.slice(state.index, state.index + 2);
						if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new SyntaxError("Invalid hex escape in JSON5 string");
						out += String.fromCharCode(Number.parseInt(hex, 16));
						state.index += 2;
						break;
					}
					case "u": {
						if (state.text[state.index] === "{") {
							const close = state.text.indexOf("}", state.index);
							if (close < 0) throw new SyntaxError("Invalid unicode escape in JSON5 string");
							const hex = state.text.slice(state.index + 1, close);
							if (!/^[0-9a-fA-F]+$/.test(hex)) throw new SyntaxError("Invalid unicode escape in JSON5 string");
							out += String.fromCodePoint(Number.parseInt(hex, 16));
							state.index = close + 1;
						} else {
							const hex = state.text.slice(state.index, state.index + 4);
							if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new SyntaxError("Invalid unicode escape in JSON5 string");
							out += String.fromCharCode(Number.parseInt(hex, 16));
							state.index += 4;
						}
						break;
					}
					case "\n":
						break;
					case "\r":
						if (state.text[state.index] === "\n") state.index++;
						break;
					default:
						out += esc;
				}
				return budget16 === 0 ? undefined : spin16(budget16 - 1);
			}
			if (ch === "\n" || ch === "\r") throw new SyntaxError("Unescaped newline in JSON5 string");
			out += ch;

			return budget16 === 0 ? undefined : spin16(budget16 - 1);
		};
		{
			const walked2 = unfold(() => spin16(64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	throw new SyntaxError("Unterminated JSON5 string");
}

function json5ParseNumber(state: Json5ParserState): number {
	const rest = state.text.slice(state.index);
	const match = /^[+-]?(?:0[xX][0-9a-fA-F]+|Infinity|NaN|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
	if (!match) throw new SyntaxError(`Invalid JSON5 number at position ${state.index}`);
	state.index += match[0].length;
	const token = match[0];
	const sign = token.startsWith("-") ? -1 : 1;
	const unsigned = token.replace(/^[+-]/, "");
	if (unsigned === "Infinity") return sign * Infinity;
	if (unsigned === "NaN") return NaN;
	if (/^0[xX]/.test(unsigned)) return sign * Number.parseInt(unsigned.slice(2), 16);
	return Number(token);
}

function json5ReadIdentifier(state: Json5ParserState): string | undefined {
	const match = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(state.text.slice(state.index));
	if (!match) return undefined;
	state.index += match[0].length;
	return match[0];
}

function json5ParseValue(state: Json5ParserState): unknown {
	json5Skip(state);
	const ch = state.text[state.index];
	if (ch === undefined) throw new SyntaxError("Unexpected end of JSON5 input");
	if (ch === "{") return json5ParseObject(state);
	if (ch === "[") return json5ParseArray(state);
	if (ch === '"' || ch === "'") return json5ParseString(state);
	if (ch === "-" || ch === "+" || ch === "." || (ch >= "0" && ch <= "9")) return json5ParseNumber(state);
	const identifier = json5ReadIdentifier(state);
	if (identifier === undefined) throw new SyntaxError(`Unexpected token '${ch}' in JSON5 at position ${state.index}`);
	switch (identifier) {
		case "true":
			return true;
		case "false":
			return false;
		case "null":
			return null;
		case "Infinity":
			return Infinity;
		case "NaN":
			return NaN;
		default:
			throw new SyntaxError(`Unexpected identifier '${identifier}' in JSON5`);
	}
}

function assignSafe(target: Record<string, unknown>, key: string, value: unknown): void {
	if (key === "__proto__") {
		Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
	} else {
		target[key] = value;
	}
}

function json5ParseObject(state: Json5ParserState): Record<string, unknown> {
	state.index++;
	const result: Record<string, unknown> = {};
	json5Skip(state);
	if (state.text[state.index] === "}") {
		state.index++;
		return result;
	}
	{
		const spin17 = (budget17: number): Returned<Record<string, unknown>> | undefined => {
			json5Skip(state);
			const ch = state.text[state.index];
			let key: string;
			if (ch === '"' || ch === "'") key = json5ParseString(state);
			else {
				const identifier = json5ReadIdentifier(state);
				if (identifier === undefined) throw new SyntaxError(`Invalid JSON5 object key at position ${state.index}`);
				key = identifier;
			}
			json5Skip(state);
			if (state.text[state.index] !== ":") throw new SyntaxError(`Expected ':' after JSON5 key '${key}'`);
			state.index++;
			const value = json5ParseValue(state);
			assignSafe(result, key, value);
			json5Skip(state);
			const next = state.text[state.index];
			if (next === ",") {
				state.index++;
				json5Skip(state);
				if (state.text[state.index] === "}") {
					state.index++;
					return returning(result);
				}
				return budget17 === 0 ? undefined : spin17(budget17 - 1);
			}
			if (next === "}") {
				state.index++;
				return returning(result);
			}
			throw new SyntaxError(`Expected ',' or '}' in JSON5 object at position ${state.index}`);
		};
		return unfold(() => spin17(64)).value;
	}
}

function json5ParseArray(state: Json5ParserState): unknown[] {
	state.index++;
	const result: unknown[] = [];
	json5Skip(state);
	if (state.text[state.index] === "]") {
		state.index++;
		return result;
	}
	{
		const spin18 = (budget18: number): Returned<unknown[]> | undefined => {
			result.push(json5ParseValue(state));
			json5Skip(state);
			const next = state.text[state.index];
			if (next === ",") {
				state.index++;
				json5Skip(state);
				if (state.text[state.index] === "]") {
					state.index++;
					return returning(result);
				}
				return budget18 === 0 ? undefined : spin18(budget18 - 1);
			}
			if (next === "]") {
				state.index++;
				return returning(result);
			}
			throw new SyntaxError(`Expected ',' or ']' in JSON5 array at position ${state.index}`);
		};
		return unfold(() => spin18(64)).value;
	}
}

function parseJson5Text(text: string): unknown {
	const state: Json5ParserState = { text, index: 0 };
	const value = json5ParseValue(state);
	json5Skip(state);
	if (state.index !== text.length)
		throw new SyntaxError(`Unexpected trailing data in JSON5 at position ${state.index}`);
	return value;
}

function stringifyJson5Value(value: unknown, indentSize: number, currentIndent: number): string | undefined {
	if (value === null) return "null";
	const type = typeof value;
	if (type === "string") return JSON.stringify(value);
	if (type === "number") {
		if (Number.isNaN(value)) return "NaN";
		if (value === Infinity) return "Infinity";
		if (value === -Infinity) return "-Infinity";
		if (Object.is(value, -0)) return "-0";
		return String(value);
	}
	if (type === "boolean") return String(value);
	if (type === "bigint") return String(value);
	if (type === "undefined" || type === "function" || type === "symbol") return undefined;

	if (value instanceof Date) return JSON.stringify(value.toISOString());
	if (Array.isArray(value)) {
		if (value.length === 0) return "[]";
		const parts: string[] = [];
		each(value, item => {
			const rendered = stringifyJson5Value(item, indentSize, currentIndent + indentSize) ?? "null";
			parts.push(rendered);
		});
		if (indentSize === 0) return `[${parts.join(",")}]`;
		const pad = " ".repeat(currentIndent + indentSize);
		const closePad = " ".repeat(currentIndent);
		return `[\n${parts.map(part => `${pad}${part}`).join(",\n")}\n${closePad}]`;
	}
	if (value !== null && typeof value === "object") {
		const entries: string[] = [];
		each(forInKeys(value), key => {
			if (!Object.hasOwn(value, key)) return;
			const rendered = stringifyJson5Value(Reflect.get(value, key), indentSize, currentIndent + indentSize);
			if (rendered === undefined) return;
			const keyText = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
			entries.push(`${keyText}:${indentSize > 0 ? " " : ""}${rendered}`);
		});
		if (entries.length === 0) return "{}";
		if (indentSize === 0) return `{${entries.join(",")}}`;
		const pad = " ".repeat(currentIndent + indentSize);
		const closePad = " ".repeat(currentIndent);
		return `{\n${entries.map(entry => `${pad}${entry}`).join(",\n")}\n${closePad}}`;
	}
	return undefined;
}

function stringifyJson5(value: unknown, _replacer?: null, space?: string | number): string | undefined {
	let indentSize = 0;
	if (typeof space === "number") indentSize = Math.min(10, Math.max(0, Math.floor(space)));
	else if (typeof space === "string") indentSize = Math.min(10, space.length);
	return stringifyJson5Value(value, indentSize, 0);
}

/** Pure-JS JSON5 parser/stringifier used outside Bun. */
export const fallbackJSON5: {
	parse(text: string): unknown;
	stringify(value: unknown, replacer?: null, space?: string | number): string | undefined;
} = {
	parse: parseJson5Text,
	stringify: stringifyJson5,
};

function jsonlParseStrings(text: string): unknown[] {
	const values: unknown[] = [];
	const lines = text.split("\n");
	{
		const walked3 = firstKernel(lines, (rawLine): Returned<unknown[]> | undefined => {
			const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
			if (line.trim() === "") return;
			try {
				values.push(JSON.parse(line));
			} catch (error) {
				if (values.length === 0) {
					throw new SyntaxError(
						`Failed to parse JSONL: ${error instanceof Error ? error.message : String(error)}`,
					);
				}
				return returning(values);
			}
		});
		if (walked3) return walked3.value;
	}
	return values;
}

function parseJsonlChunkString(input: string): JsonlChunkResult {
	const values: unknown[] = [];
	let offset = 0;
	const len = input.length;
	{
		const spin19 = (budget19: number): Returned<JsonlChunkResult> | Break | undefined => {
			if (!(offset < len)) return BREAK;
			const newline = input.indexOf("\n", offset);
			if (newline < 0) {
				const trailing = input.slice(offset).replace(/\r$/, "");
				if (trailing.trim() === "") return returning({ values, read: len, done: true, error: null });
				try {
					values.push(JSON.parse(trailing));
					return returning({ values, read: len, done: true, error: null });
				} catch {
					return returning({ values, read: offset, done: false, error: null });
				}
			}
			const line = input.slice(offset, newline).replace(/\r$/, "");
			if (line.trim() !== "") {
				try {
					values.push(JSON.parse(line));
				} catch (error) {
					return returning({
						values,
						read: offset,
						done: false,
						error: new SyntaxError(
							`Failed to parse JSONL: ${error instanceof Error ? error.message : String(error)}`,
						),
					});
				}
			}
			offset = newline + 1;

			return budget19 === 0 ? undefined : spin19(budget19 - 1);
		};
		{
			const walked4 = unfold(() => spin19(64));
			if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
		}
	}
	return { values, read: len, done: true, error: null };
}

function parseJsonlChunkBytes(input: Uint8Array): JsonlChunkResult {
	const values: unknown[] = [];
	let offset = 0;
	const len = input.length;
	{
		const spin21 = (budget20: number): Returned<JsonlChunkResult> | Break | undefined => {
			if (!(offset < len)) return BREAK;
			let newline = -1;
			{
				let cursor = offset;
				const spin20 = (i: number, budget21: number): Break | undefined => {
					if (!(i < len)) return BREAK;
					if (input[i] === 0x0a) {
						newline = i;
						return BREAK;
					}

					if (budget21 === 0) {
						cursor = i + 1;
						return;
					}
					return spin20(i + 1, budget21 - 1);
				};
				unfold(() => spin20(cursor, 64));
			}
			if (newline < 0) {
				const trailingBytes = input.subarray(offset);
				const text = textDecoder.decode(trailingBytes).replace(/\r$/, "");
				if (text.trim() === "") return returning({ values, read: len, done: true, error: null });
				try {
					values.push(JSON.parse(text));
					return returning({ values, read: len, done: true, error: null });
				} catch {
					return returning({ values, read: offset, done: false, error: null });
				}
			}
			const lineBytes = input.subarray(offset, newline);
			const line = textDecoder.decode(lineBytes).replace(/\r$/, "");
			if (line.trim() !== "") {
				try {
					values.push(JSON.parse(line));
				} catch (error) {
					return returning({
						values,
						read: offset,
						done: false,
						error: new SyntaxError(
							`Failed to parse JSONL: ${error instanceof Error ? error.message : String(error)}`,
						),
					});
				}
			}
			offset = newline + 1;

			return budget20 === 0 ? undefined : spin21(budget20 - 1);
		};
		{
			const walked5 = unfold(() => spin21(64));
			if (walked5 !== undefined && walked5 !== BREAK) return walked5.value;
		}
	}
	return { values, read: len, done: true, error: null };
}

function parseJsonlText(input: string | Uint8Array | ArrayBuffer): unknown[] {
	if (typeof input === "string") return jsonlParseStrings(input);
	return jsonlParseStrings(textDecoder.decode(input instanceof Uint8Array ? input : new Uint8Array(input)));
}

function parseJsonlChunk(input: string | Uint8Array | ArrayBuffer): JsonlChunkResult {
	if (typeof input === "string") return parseJsonlChunkString(input);
	return parseJsonlChunkBytes(input instanceof Uint8Array ? input : new Uint8Array(input));
}

/** Pure-JS JSONL parser used outside Bun. */
export const fallbackJSONL: JsonlParser = { parse: parseJsonlText, parseChunk: parseJsonlChunk };

// ── YAML ────────────────────────────────────────────────────────────────────

interface YamlLineInfo {
	indent: number;
	content: string;
}

function yamlLineInfo(raw: string): YamlLineInfo {
	let indent = 0;
	{
		const spin22 = (budget22: number): Break | undefined => {
			if (!(indent < raw.length && raw[indent] === " ")) return BREAK;
			indent++;
			return budget22 === 0 ? undefined : spin22(budget22 - 1);
		};
		unfold(() => spin22(64));
	}
	return { indent, content: raw.slice(indent) };
}

function yamlIsIgnorable(content: string): boolean {
	return content === "" || content.startsWith("#");
}

function yamlStripComment(text: string): string {
	let inSingle = false;
	let inDouble = false;
	{
		let i = 0;
		const spin23 = (budget23: number): Returned<string> | Break | undefined => {
			if (!(i < text.length)) return BREAK;
			const ch = text[i]!;
			if (inDouble) {
				if (ch === "\\") i++;
				else if (ch === '"') inDouble = false;
				{
					i++;
					return budget23 === 0 ? undefined : spin23(budget23 - 1);
				}
			}
			if (inSingle) {
				if (ch === "'") {
					if (text[i + 1] === "'") i++;
					else inSingle = false;
				}
				{
					i++;
					return budget23 === 0 ? undefined : spin23(budget23 - 1);
				}
			}
			if (ch === '"') inDouble = true;
			else if (ch === "'") inSingle = true;
			else if (ch === "#" && (i === 0 || /\s/.test(text[i - 1]!))) return returning(text.slice(0, i).trimEnd());

			i++;
			return budget23 === 0 ? undefined : spin23(budget23 - 1);
		};
		{
			const walked6 = unfold(() => spin23(64));
			if (walked6 !== undefined && walked6 !== BREAK) return walked6.value;
		}
	}
	return text;
}

function yamlFindMappingColon(content: string): number {
	let inSingle = false;
	let inDouble = false;
	{
		let i = 0;
		const spin24 = (budget24: number): Returned<number> | Break | undefined => {
			if (!(i < content.length)) return BREAK;
			const ch = content[i]!;
			if (inDouble) {
				if (ch === "\\") i++;
				else if (ch === '"') inDouble = false;
				{
					i++;
					return budget24 === 0 ? undefined : spin24(budget24 - 1);
				}
			}
			if (inSingle) {
				if (ch === "'") {
					if (content[i + 1] === "'") i++;
					else inSingle = false;
				}
				{
					i++;
					return budget24 === 0 ? undefined : spin24(budget24 - 1);
				}
			}
			if (ch === '"') inDouble = true;
			else if (ch === "'") inSingle = true;
			else if (ch === ":" && (i + 1 === content.length || content[i + 1] === " " || content[i + 1] === "\t"))
				return returning(i);

			i++;
			return budget24 === 0 ? undefined : spin24(budget24 - 1);
		};
		{
			const walked7 = unfold(() => spin24(64));
			if (walked7 !== undefined && walked7 !== BREAK) return walked7.value;
		}
	}
	return -1;
}

function yamlParseQuotedAt(text: string, start: number): { value: string; next: number } {
	const quote = text[start]!;
	let i = start + 1;
	let out = "";
	if (quote === "'") {
		{
			const spin25 = (budget25: number): Returned<{ value: string; next: number }> | Break | undefined => {
				if (!(i < text.length)) return BREAK;
				const ch = text[i]!;
				if (ch === "'") {
					if (text[i + 1] === "'") {
						out += "'";
						i += 2;
						return budget25 === 0 ? undefined : spin25(budget25 - 1);
					}
					return returning({ value: out, next: i + 1 });
				}
				out += ch;
				i++;

				return budget25 === 0 ? undefined : spin25(budget25 - 1);
			};
			{
				const walked8 = unfold(() => spin25(64));
				if (walked8 !== undefined && walked8 !== BREAK) return walked8.value;
			}
		}
		throw new SyntaxError("Unterminated single-quoted YAML string");
	}
	{
		const spin27 = (budget26: number): Returned<{ value: string; next: number }> | Break | undefined => {
			if (!(i < text.length)) return BREAK;
			const ch = text[i]!;
			i++;
			if (ch === '"') return returning({ value: out, next: i });
			if (ch !== "\\") {
				out += ch;
				return budget26 === 0 ? undefined : spin27(budget26 - 1);
			}
			const esc = text[i];
			if (esc === undefined) throw new SyntaxError("Unterminated escape in YAML string");
			i++;
			switch (esc) {
				case "0":
					out += "\0";
					break;
				case "a":
					out += "\x07";
					break;
				case "b":
					out += "\b";
					break;
				case "t":
				case "\t":
					out += "\t";
					break;
				case "n":
					out += "\n";
					break;
				case "v":
					out += "\v";
					break;
				case "f":
					out += "\f";
					break;
				case "r":
					out += "\r";
					break;
				case "e":
					out += "\x1b";
					break;
				case " ":
					out += " ";
					break;
				case '"':
					out += '"';
					break;
				case "/":
					out += "/";
					break;
				case "\\":
					out += "\\";
					break;
				case "N":
					out += "\u0085";
					break;
				case "_":
					out += "\u00a0";
					break;
				case "L":
					out += "\u2028";
					break;
				case "P":
					out += "\u2029";
					break;
				case "x":
				case "u":
				case "U": {
					const length = esc === "x" ? 2 : esc === "u" ? 4 : 8;
					const hex = text.slice(i, i + length);
					if (!new RegExp(`^[0-9a-fA-F]{${length}}$`).test(hex))
						throw new SyntaxError("Invalid unicode escape in YAML string");
					out += String.fromCodePoint(Number.parseInt(hex, 16));
					i += length;
					break;
				}
				case "\n":
					{
						const spin26 = (budget27: number): Break | undefined => {
							if (!(i < text.length && (text[i] === " " || text[i] === "\t"))) return BREAK;
							i++;
							return budget27 === 0 ? undefined : spin26(budget27 - 1);
						};
						unfold(() => spin26(64));
					}
					break;
				default:
					out += esc;
			}

			return budget26 === 0 ? undefined : spin27(budget26 - 1);
		};
		{
			const walked9 = unfold(() => spin27(64));
			if (walked9 !== undefined && walked9 !== BREAK) return walked9.value;
		}
	}
	throw new SyntaxError("Unterminated double-quoted YAML string");
}

function yamlParsePlainScalar(text: string): unknown {
	const value = text.trim();
	if (value === "" || value === "~" || value === "null" || value === "Null" || value === "NULL") return null;
	if (value === "true" || value === "True" || value === "TRUE") return true;
	if (value === "false" || value === "False" || value === "FALSE") return false;
	if (/^[-+]?\.(?:inf|Inf|INF)$/.test(value)) return value.startsWith("-") ? -Infinity : Infinity;
	if (/^\.(?:nan|NaN|NAN)$/.test(value)) return Number.NaN;
	if (/^[-+]?0x[0-9a-fA-F_]+$/.test(value)) {
		const negative = value.startsWith("-");
		const digits = value.replace(/^[-+]?0x/, "").replace(/_/g, "");
		const num = Number.parseInt(digits, 16);
		return negative ? -num : num;
	}
	if (/^[-+]?0o[0-7_]+$/.test(value)) {
		const negative = value.startsWith("-");
		const digits = value.replace(/^[-+]?0o/, "").replace(/_/g, "");
		const num = Number.parseInt(digits, 8);
		return negative ? -num : num;
	}
	if (/^[-+]?0b[01_]+$/.test(value)) {
		const negative = value.startsWith("-");
		const digits = value.replace(/^[-+]?0b/, "").replace(/_/g, "");
		const num = Number.parseInt(digits, 2);
		return negative ? -num : num;
	}
	if (/^[-+]?(?:0|[1-9][0-9_]*)$/.test(value)) {
		return Number(value.replace(/_/g, ""));
	}
	if (
		/^[-+]?(?:\d[\d_]*)?\.[\d_]+(?:[eE][-+]?\d+)?$/.test(value) ||
		/^[-+]?\d[\d_]*\.(?:[\d_]*)?(?:[eE][-+]?\d+)?$/.test(value) ||
		/^[-+]?\d[\d_]*[eE][-+]?\d+$/.test(value)
	) {
		return Number(value.replace(/_/g, ""));
	}
	return value;
}

interface YamlState {
	anchors: Map<string, unknown>;
}

function yamlParseFlow(text: string, state: YamlState): unknown {
	let i = 0;
	const skip = (): void => {
		{
			const spin29 = (budget28: number): Break | undefined => {
				if (!(i < text.length)) return BREAK;
				const ch = text[i]!;
				if (/\s/.test(ch)) {
					i++;
					return budget28 === 0 ? undefined : spin29(budget28 - 1);
				}
				if (ch === "#" && (i === 0 || /\s/.test(text[i - 1]!))) {
					{
						const spin28 = (budget29: number): Break | undefined => {
							if (!(i < text.length && text[i] !== "\n")) return BREAK;
							i++;
							return budget29 === 0 ? undefined : spin28(budget29 - 1);
						};
						unfold(() => spin28(64));
					}
					return budget28 === 0 ? undefined : spin29(budget28 - 1);
				}
				return BREAK;
			};
			unfold(() => spin29(64));
		}
	};
	const parseValue = (): unknown => {
		skip();
		const ch = text[i];
		if (ch === undefined) throw new SyntaxError("Unexpected end of YAML flow value");
		if (ch === "[") {
			i++;
			const items: unknown[] = [];
			skip();
			if (text[i] === "]") {
				i++;
				return items;
			}
			{
				const spin30 = (budget30: number): Returned<unknown> | undefined => {
					items.push(parseValue());
					skip();
					if (text[i] === ",") {
						i++;
						skip();
						if (text[i] === "]") {
							i++;
							return returning(items);
						}
						return budget30 === 0 ? undefined : spin30(budget30 - 1);
					}
					if (text[i] === "]") {
						i++;
						return returning(items);
					}
					throw new SyntaxError(`Expected ',' or ']' in YAML flow sequence at position ${i}`);
				};
				return unfold(() => spin30(64)).value;
			}
		}
		if (ch === "{") {
			i++;
			const map: Record<string, unknown> = {};
			skip();
			if (text[i] === "}") {
				i++;
				return map;
			}
			{
				const spin32 = (budget31: number): Returned<unknown> | undefined => {
					skip();
					let key: string;
					const keyStart = i;
					const first = text[i];
					if (first === '"' || first === "'") {
						const parsed = yamlParseQuotedAt(text, i);
						key = parsed.value;
						i = parsed.next;
					} else {
						{
							const spin31 = (budget32: number): Break | undefined => {
								if (!(i < text.length && text[i] !== ":" && text[i] !== "," && text[i] !== "}")) return BREAK;
								i++;
								return budget32 === 0 ? undefined : spin31(budget32 - 1);
							};
							unfold(() => spin31(64));
						}
						key = text.slice(keyStart, i).trim();
					}
					skip();
					if (text[i] !== ":") throw new SyntaxError(`Expected ':' in YAML flow mapping at position ${i}`);
					i++;
					const value = parseValue();
					assignSafe(map, key, value);
					skip();
					if (text[i] === ",") {
						i++;
						skip();
						if (text[i] === "}") {
							i++;
							return returning(map);
						}
						return budget31 === 0 ? undefined : spin32(budget31 - 1);
					}
					if (text[i] === "}") {
						i++;
						return returning(map);
					}
					throw new SyntaxError(`Expected ',' or '}' in YAML flow mapping at position ${i}`);
				};
				return unfold(() => spin32(64)).value;
			}
		}
		if (ch === '"' || ch === "'") {
			const parsed = yamlParseQuotedAt(text, i);
			i = parsed.next;
			return parsed.value;
		}
		if (ch === "&") {
			let j = i + 1;
			{
				const spin33 = (budget33: number): Break | undefined => {
					if (!(j < text.length && !/[\s,[\]{}]/.test(text[j]!))) return BREAK;
					j++;
					return budget33 === 0 ? undefined : spin33(budget33 - 1);
				};
				unfold(() => spin33(64));
			}
			const anchor = text.slice(i + 1, j);
			i = j;
			const value = parseValue();
			state.anchors.set(anchor, value);
			return value;
		}
		if (ch === "*") {
			let j = i + 1;
			{
				const spin34 = (budget34: number): Break | undefined => {
					if (!(j < text.length && !/[\s,[\]{}]/.test(text[j]!))) return BREAK;
					j++;
					return budget34 === 0 ? undefined : spin34(budget34 - 1);
				};
				unfold(() => spin34(64));
			}
			const alias = text.slice(i + 1, j);
			i = j;
			if (!state.anchors.has(alias)) throw new SyntaxError(`Unknown YAML alias *${alias}`);
			return state.anchors.get(alias);
		}
		const start = i;
		{
			const spin35 = (budget35: number): Break | undefined => {
				if (!(i < text.length && text[i] !== "," && text[i] !== "]" && text[i] !== "}")) return BREAK;
				i++;
				return budget35 === 0 ? undefined : spin35(budget35 - 1);
			};
			unfold(() => spin35(64));
		}
		return yamlParsePlainScalar(text.slice(start, i));
	};
	const result = parseValue();
	skip();
	if (i !== text.length) throw new SyntaxError(`Unexpected trailing YAML flow content at position ${i}`);
	return result;
}

function yamlFlowBalance(text: string): number {
	let depth = 0;
	let inSingle = false;
	let inDouble = false;
	{
		let i = 0;
		const spin36 = (budget36: number): Break | undefined => {
			if (!(i < text.length)) return BREAK;
			const ch = text[i]!;
			if (inDouble) {
				if (ch === "\\") i++;
				else if (ch === '"') inDouble = false;
				{
					i++;
					return budget36 === 0 ? undefined : spin36(budget36 - 1);
				}
			}
			if (inSingle) {
				if (ch === "'") {
					if (text[i + 1] === "'") i++;
					else inSingle = false;
				}
				{
					i++;
					return budget36 === 0 ? undefined : spin36(budget36 - 1);
				}
			}
			if (ch === '"') inDouble = true;
			else if (ch === "'") inSingle = true;
			else if (ch === "[" || ch === "{") depth++;
			else if (ch === "]" || ch === "}") depth--;

			i++;
			return budget36 === 0 ? undefined : spin36(budget36 - 1);
		};
		unfold(() => spin36(64));
	}
	return depth;
}

function yamlBlockScalarHeader(text: string): { style: "|" | ">"; chomp: "-" | "+" | ""; indent?: number } | undefined {
	const match = /^([|>])([+-]?)([1-9]?)\s*(?:#.*)?$/.exec(text) ?? /^([|>])([1-9]?)([+-]?)\s*(?:#.*)?$/.exec(text);
	if (!match) return undefined;
	const style = match[1] as "|" | ">";
	const second = match[2] ?? "";
	const third = match[3] ?? "";
	const chomp = second === "-" || second === "+" ? second : third === "-" || third === "+" ? third : "";
	const indentText = /^[1-9]$/.test(second) ? second : /^[1-9]$/.test(third) ? third : "";
	return { style, chomp, indent: indentText ? Number.parseInt(indentText, 10) : undefined };
}

class YamlBlockParser {
	#lines: string[];
	#index = 0;
	#anchors = new Map<string, unknown>();

	constructor(text: string) {
		this.#lines = text.replace(/\r\n?/g, "\n").split("\n");
	}

	#skipIgnorable(): void {
		{
			const spin37 = (budget37: number): Break | undefined => {
				if (!(this.#index < this.#lines.length)) return BREAK;
				const info = yamlLineInfo(this.#lines[this.#index]!);
				if (!yamlIsIgnorable(info.content)) return BREAK;
				this.#index++;

				return budget37 === 0 ? undefined : spin37(budget37 - 1);
			};
			unfold(() => spin37(64));
		}
	}

	#parseQuotedOrPlain(text: string): unknown {
		const trimmed = yamlStripComment(text).trim();
		if (trimmed === "") return null;
		if (trimmed.startsWith("*")) {
			const alias = trimmed.slice(1).trim();
			if (!this.#anchors.has(alias)) throw new SyntaxError(`Unknown YAML alias *${alias}`);
			return this.#anchors.get(alias);
		}
		if (trimmed.startsWith("&")) {
			const space = trimmed.search(/\s/);
			const anchor = space < 0 ? trimmed.slice(1) : trimmed.slice(1, space);
			const rest = space < 0 ? "" : trimmed.slice(space + 1).trim();
			const value = rest === "" ? null : this.#parseInline(rest, 0);
			this.#anchors.set(anchor, value);
			return value;
		}
		if (trimmed.startsWith("!!")) {
			const space = trimmed.search(/\s/);
			const tag = space < 0 ? trimmed : trimmed.slice(0, space);
			const rest = space < 0 ? "" : trimmed.slice(space + 1).trim();
			if (tag === "!!str") {
				if ((rest.startsWith('"') && rest.endsWith('"')) || (rest.startsWith("'") && rest.endsWith("'"))) {
					return yamlParseQuotedAt(rest, 0).value;
				}
				return rest;
			}
			return this.#parseQuotedOrPlain(rest);
		}
		if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
			const parsed = yamlParseQuotedAt(trimmed, 0);
			const trailing = trimmed.slice(parsed.next).trim();
			if (trailing !== "" && !trailing.startsWith("#"))
				throw new SyntaxError("Unexpected content after quoted YAML scalar");
			return parsed.value;
		}
		if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
			return yamlParseFlow(trimmed, { anchors: this.#anchors });
		}
		return yamlParsePlainScalar(trimmed);
	}

	#parseInline(text: string, parentIndent: number): unknown {
		let combined = yamlStripComment(text).trim();
		const startsFlow = combined.startsWith("[") || combined.startsWith("{");
		{
			const spin38 = (budget38: number): Break | undefined => {
				if (!(startsFlow && yamlFlowBalance(combined) > 0)) return BREAK;
				if (this.#index >= this.#lines.length) throw new SyntaxError("Unterminated YAML flow collection");
				const next = yamlLineInfo(this.#lines[this.#index]!);
				this.#index++;
				combined += ` ${yamlStripComment(next.content).trim()}`;

				return budget38 === 0 ? undefined : spin38(budget38 - 1);
			};
			unfold(() => spin38(64));
		}
		if (combined.startsWith("&")) {
			const space = combined.search(/\s/);
			const anchor = space < 0 ? combined.slice(1) : combined.slice(1, space);
			const rest = space < 0 ? "" : combined.slice(space + 1).trim();
			const value = rest === "" ? null : this.#parseInline(rest, parentIndent);
			this.#anchors.set(anchor, value);
			return value;
		}
		if (startsFlow) return yamlParseFlow(combined, { anchors: this.#anchors });
		if (combined.startsWith("*")) {
			const alias = combined.slice(1).trim();
			if (!this.#anchors.has(alias)) throw new SyntaxError(`Unknown YAML alias *${alias}`);
			return this.#anchors.get(alias);
		}
		if (combined.startsWith('"') || combined.startsWith("'")) {
			const parsed = yamlParseQuotedAt(combined, 0);
			const trailing = combined.slice(parsed.next).trim();
			if (trailing !== "" && !trailing.startsWith("#"))
				throw new SyntaxError("Unexpected content after quoted YAML scalar");
			return parsed.value;
		}
		if (combined.startsWith("!!")) {
			const space = combined.search(/\s/);
			const tag = space < 0 ? combined : combined.slice(0, space);
			const rest = space < 0 ? "" : combined.slice(space + 1).trim();
			if (tag === "!!str") return rest.replace(/^["']|["']$/g, "");
			return this.#parseQuotedOrPlain(rest);
		}
		return yamlParsePlainScalar(combined);
	}

	#parseBlockScalar(header: string, parentIndent: number): string {
		const info = yamlBlockScalarHeader(header);
		if (!info) throw new SyntaxError(`Invalid YAML block scalar header: ${header}`);
		const collected: string[] = [];
		let contentIndent = info.indent !== undefined ? parentIndent + info.indent : -1;
		{
			const spin39 = (budget39: number): Break | undefined => {
				if (!(this.#index < this.#lines.length)) return BREAK;
				const raw = this.#lines[this.#index]!;
				if (raw.trim() === "") {
					collected.push("");
					this.#index++;
					return budget39 === 0 ? undefined : spin39(budget39 - 1);
				}
				const lineInfo = yamlLineInfo(raw);
				if (contentIndent < 0) {
					if (lineInfo.indent <= parentIndent) return BREAK;
					contentIndent = lineInfo.indent;
				}
				if (lineInfo.indent < contentIndent) return BREAK;
				collected.push(raw.slice(contentIndent));
				this.#index++;

				return budget39 === 0 ? undefined : spin39(budget39 - 1);
			};
			unfold(() => spin39(64));
		}
		// Drop trailing blank lines that were followed by dedented content when chomping later.
		let content: string;
		if (info.style === "|") {
			content = collected.join("\n");
		} else {
			let folded = "";
			let pendingBlank = 0;
			let hasContent = false;
			each(collected, line => {
				if (line === "") {
					pendingBlank++;
					return;
				}
				if (hasContent) {
					if (pendingBlank > 0) folded += "\n".repeat(pendingBlank);
					else folded += " ";
				}
				folded += line;
				hasContent = true;
				pendingBlank = 0;
			});
			content = folded;
		}
		const stripped = content.replace(/\n+$/, "");
		if (info.chomp === "-") return stripped;
		if (info.chomp === "+") return collected.length > 0 ? `${content}\n` : "";
		return stripped === "" ? "" : `${stripped}\n`;
	}

	#assignKey(target: Record<string, unknown>, key: string, value: unknown): void {
		if (key === "<<") {
			const sources = Array.isArray(value) ? value : [value];
			each(sources, source => {
				if (source && typeof source === "object") {
					each(forInKeys(source), sourceKey => {
						if (Object.hasOwn(source, sourceKey) && !Object.hasOwn(target, sourceKey)) {
							assignSafe(target, sourceKey, Reflect.get(source, sourceKey));
						}
					});
				}
			});
			return;
		}
		assignSafe(target, key, value);
	}

	#parseNestedValue(indent: number): unknown {
		this.#skipIgnorable();
		const nextLine = this.#index < this.#lines.length ? yamlLineInfo(this.#lines[this.#index]!) : undefined;
		if (nextLine && nextLine.indent > indent) return this.#parseNode(nextLine.indent);
		if (nextLine && nextLine.indent === indent && (nextLine.content === "-" || nextLine.content.startsWith("- "))) {
			return this.#parseSequence(indent);
		}
		return null;
	}

	#parseEntryContent(target: Record<string, unknown>, content: string, keyIndent: number): void {
		const colon = yamlFindMappingColon(content);
		if (colon < 0) throw new SyntaxError(`Invalid YAML mapping entry: ${content}`);
		const rawKey = content.slice(0, colon).trim();
		let key: string;
		if (rawKey.startsWith('"') || rawKey.startsWith("'")) {
			key = yamlParseQuotedAt(rawKey, 0).value;
		} else {
			key = rawKey;
		}
		const rawRest = content.slice(colon + 1).trim();
		const rest = yamlStripComment(rawRest).trim();
		const anchorOnly = /^&([^\s#]+)\s*$/.exec(rest);
		if (rest === "" || anchorOnly) {
			const value = this.#parseNestedValue(keyIndent);
			if (anchorOnly) this.#anchors.set(anchorOnly[1]!, value);
			this.#assignKey(target, key, value);
			return;
		}
		const scalarHeader = yamlBlockScalarHeader(rest);
		if (scalarHeader) {
			const value = this.#parseBlockScalar(rest, keyIndent);
			this.#assignKey(target, key, value);
			return;
		}
		const value = this.#parseInline(rawRest, keyIndent);
		this.#assignKey(target, key, value);
	}

	#parseMapping(indent: number): Record<string, unknown> {
		const result: Record<string, unknown> = {};
		{
			const spin40 = (budget40: number): Break | undefined => {
				this.#skipIgnorable();
				if (this.#index >= this.#lines.length) return BREAK;
				const info = yamlLineInfo(this.#lines[this.#index]!);
				if (info.indent !== indent) return BREAK;
				if (info.content === "-" || info.content.startsWith("- ")) return BREAK;
				if (yamlFindMappingColon(info.content) < 0) return BREAK;
				this.#index++;
				this.#parseEntryContent(result, info.content, indent);

				return budget40 === 0 ? undefined : spin40(budget40 - 1);
			};
			unfold(() => spin40(64));
		}
		return result;
	}

	#parseMappingWithFirst(firstContent: string, firstIndent: number, parentIndent: number): Record<string, unknown> {
		const result: Record<string, unknown> = {};
		this.#parseEntryContent(result, firstContent, firstIndent);
		{
			const spin41 = (budget41: number): Break | undefined => {
				this.#skipIgnorable();
				if (this.#index >= this.#lines.length) return BREAK;
				const info = yamlLineInfo(this.#lines[this.#index]!);
				if (info.indent <= parentIndent || info.indent < firstIndent) return BREAK;
				if (info.content === "-" || info.content.startsWith("- ")) return BREAK;
				if (yamlFindMappingColon(info.content) < 0) return BREAK;
				this.#index++;
				this.#parseEntryContent(result, info.content, info.indent);

				return budget41 === 0 ? undefined : spin41(budget41 - 1);
			};
			unfold(() => spin41(64));
		}
		return result;
	}

	#parseSequence(indent: number): unknown[] {
		const result: unknown[] = [];
		{
			const spin42 = (budget42: number): Break | undefined => {
				this.#skipIgnorable();
				if (this.#index >= this.#lines.length) return BREAK;
				const info = yamlLineInfo(this.#lines[this.#index]!);
				if (info.indent !== indent) return BREAK;
				const content = info.content;
				if (!(content === "-" || content.startsWith("- "))) return BREAK;
				this.#index++;
				const afterDash = content.slice(1);
				const spacesAfter = /^[ \t]*/.exec(afterDash)?.[0].length ?? 0;
				const rest = afterDash.slice(spacesAfter);
				const itemIndent = indent + 1 + spacesAfter;
				if (rest.trim() === "" || rest.trim().startsWith("#")) {
					this.#skipIgnorable();
					if (this.#index < this.#lines.length) {
						const nextLine = yamlLineInfo(this.#lines[this.#index]!);
						if (nextLine.indent > indent) {
							result.push(this.#parseNode(nextLine.indent));
							return budget42 === 0 ? undefined : spin42(budget42 - 1);
						}
					}
					result.push(null);
					return budget42 === 0 ? undefined : spin42(budget42 - 1);
				}
				const restClean = yamlStripComment(rest).trim();
				const scalarHeader = yamlBlockScalarHeader(restClean);
				if (scalarHeader) {
					result.push(this.#parseBlockScalar(restClean, indent));
					return budget42 === 0 ? undefined : spin42(budget42 - 1);
				}
				if (yamlFindMappingColon(rest) >= 0) {
					result.push(this.#parseMappingWithFirst(rest, itemIndent, indent));
					return budget42 === 0 ? undefined : spin42(budget42 - 1);
				}
				result.push(this.#parseInline(rest, indent));

				return budget42 === 0 ? undefined : spin42(budget42 - 1);
			};
			unfold(() => spin42(64));
		}
		return result;
	}

	#parseNode(indent: number): unknown {
		this.#skipIgnorable();
		if (this.#index >= this.#lines.length) return null;
		const info = yamlLineInfo(this.#lines[this.#index]!);
		if (info.indent < indent) return null;
		const effectiveIndent = info.indent;
		const content = info.content;
		if (content === "-" || content.startsWith("- ")) return this.#parseSequence(effectiveIndent);
		if (yamlFindMappingColon(content) >= 0) return this.#parseMapping(effectiveIndent);
		this.#index++;
		return this.#parseInline(content, effectiveIndent);
	}

	parse(): unknown {
		this.#skipIgnorable();
		if (this.#index >= this.#lines.length) return null;
		return this.#parseNode(0);
	}
}

function splitYamlDocuments(text: string): string[] {
	const normalized = text.replace(/\r\n?/g, "\n");
	const lines = normalized.split("\n");
	const documents: string[] = [];
	let current: string[] = [];
	let started = false;
	let hasContent = false;
	each(lines, line => {
		const trimmed = line.trim();
		if (trimmed === "---") {
			if (hasContent || started) {
				documents.push(current.join("\n"));
				current = [];
			}
			started = true;
			hasContent = false;
			return;
		}
		if (trimmed === "...") {
			if (hasContent || current.length > 0) documents.push(current.join("\n"));
			current = [];
			started = false;
			hasContent = false;
			return;
		}
		if (!started && trimmed.startsWith("%")) return;
		current.push(line);
		if (trimmed !== "" && !trimmed.startsWith("#")) hasContent = true;
	});
	if (hasContent || current.some(line => line.trim() !== "")) documents.push(current.join("\n"));
	return documents;
}

function parseYamlText(text: string): unknown {
	const documents = splitYamlDocuments(text);
	if (documents.length === 0) return null;
	const values = documents.map(doc => new YamlBlockParser(doc).parse());
	return values.length === 1 ? values[0] : values;
}

function yamlNeedsQuote(text: string): boolean {
	if (text === "") return true;
	if (/^\s|\s$/.test(text)) return true;
	if (/^(?:~|null|true|false|yes|no|on|off|y|n)$/i.test(text)) return true;
	if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(text)) return true;
	if (/^[-+]?\.(?:inf|nan)$/i.test(text)) return true;
	if (/^0[xob]/i.test(text)) return true;
	if (/[:#[\]{},&*!|>'"%@`]/.test(text)) return true;
	if (text.includes("\n") || text.includes("\r") || text.includes("\t")) return true;
	if (/^[-?:]/.test(text)) return true;
	return false;
}

function yamlScalarText(value: unknown): string {
	if (value === null || value === undefined) return "null";
	if (typeof value === "string") return yamlNeedsQuote(value) ? JSON.stringify(value) : value;
	if (typeof value === "boolean") return String(value);
	if (typeof value === "number") {
		if (Number.isNaN(value)) return ".nan";
		if (value === Infinity) return ".inf";
		if (value === -Infinity) return "-.inf";
		return String(value);
	}
	if (typeof value === "bigint") return String(value);
	if (value instanceof Date) {
		const iso = value.toISOString();
		return yamlNeedsQuote(iso) ? JSON.stringify(iso) : iso;
	}
	return JSON.stringify(String(value));
}

function yamlIsContainer(value: unknown): value is Record<string, unknown> | unknown[] {
	return value !== null && typeof value === "object" && !(value instanceof Date);
}

function yamlEmit(value: unknown, indent: number, seen: WeakSet<object>): string[] {
	const pad = " ".repeat(indent);
	if (!yamlIsContainer(value)) return [`${pad}${yamlScalarText(value)}`];
	if (seen.has(value)) throw new TypeError("Converting circular structure to YAML");
	seen.add(value);
	try {
		if (Array.isArray(value)) {
			if (value.length === 0) return [`${pad}[]`];
			const lines: string[] = [];
			each(value, item => {
				if (!yamlIsContainer(item)) {
					lines.push(`${pad}- ${yamlScalarText(item)}`);
					return;
				}
				if (Array.isArray(item) && item.length === 0) {
					lines.push(`${pad}- []`);
					return;
				}
				if (!Array.isArray(item) && Object.keys(item).length === 0) {
					lines.push(`${pad}- {}`);
					return;
				}
				if (Array.isArray(item)) {
					lines.push(`${pad}-`);
					lines.push(...yamlEmit(item, indent + 2, seen));
					return;
				}
				const nested = yamlEmit(item, indent + 2, seen);
				if (nested.length === 0) {
					lines.push(`${pad}- {}`);
					return;
				}
				const first = nested[0]!;
				const firstContent = first.slice(indent + 2);
				lines.push(`${pad}- ${firstContent}`);
				{
					let cursor2 = 1;
					const spin43 = (i: number, budget43: number): Break | undefined => {
						if (!(i < nested.length)) return BREAK;
						lines.push(nested[i]!);
						if (budget43 === 0) {
							cursor2 = i + 1;
							return;
						}
						return spin43(i + 1, budget43 - 1);
					};
					unfold(() => spin43(cursor2, 64));
				}
			});
			return lines;
		}
		const object = value as Record<string, unknown>;
		const keys: string[] = [];
		each(forInKeys(object), key => {
			if (Object.hasOwn(object, key)) keys.push(key);
		});
		if (keys.length === 0) return [`${pad}{}`];
		const lines: string[] = [];
		each(keys, key => {
			const keyText = yamlNeedsQuote(key) ? JSON.stringify(key) : key;
			const entry = Reflect.get(object, key);
			if (!yamlIsContainer(entry)) {
				lines.push(`${pad}${keyText}: ${yamlScalarText(entry)}`);
				return;
			}
			if (Array.isArray(entry) && entry.length === 0) {
				lines.push(`${pad}${keyText}: []`);
				return;
			}
			if (!Array.isArray(entry) && Object.keys(entry).length === 0) {
				lines.push(`${pad}${keyText}: {}`);
				return;
			}
			lines.push(`${pad}${keyText}:`);
			lines.push(...yamlEmit(entry, indent + 2, seen));
		});
		return lines;
	} finally {
		seen.delete(value);
	}
}

function stringifyYaml(value: unknown, _replacer?: null, _space?: string | number): string {
	const lines = yamlEmit(value, 0, new WeakSet<object>());
	return lines.join("\n");
}

/** Pure-JS YAML parser/stringifier used outside Bun. */
export const fallbackYAML: {
	parse(text: string): unknown;
	stringify(value: unknown, replacer?: null, space?: string | number): string;
} = {
	parse: parseYamlText,
	stringify: stringifyYaml,
};

// ── TOML ────────────────────────────────────────────────────────────────────

class TomlParser {
	#text: string;
	#index = 0;
	#root: Record<string, unknown> = {};
	#current: Record<string, unknown> = this.#root;

	constructor(text: string) {
		this.#text = text;
	}

	#skipWhitespace(includeNewlines: boolean): void {
		{
			const spin45 = (budget44: number): Break | undefined => {
				if (!(this.#index < this.#text.length)) return BREAK;
				const ch = this.#text[this.#index]!;
				if (ch === " " || ch === "\t" || (includeNewlines && (ch === "\n" || ch === "\r"))) {
					this.#index++;
					return budget44 === 0 ? undefined : spin45(budget44 - 1);
				}
				if (ch === "#") {
					{
						const spin44 = (budget45: number): Break | undefined => {
							if (!(this.#index < this.#text.length && this.#text[this.#index] !== "\n")) return BREAK;
							this.#index++;
							return budget45 === 0 ? undefined : spin44(budget45 - 1);
						};
						unfold(() => spin44(64));
					}
					return budget44 === 0 ? undefined : spin45(budget44 - 1);
				}
				return BREAK;
			};
			unfold(() => spin45(64));
		}
	}

	#peek(): string | undefined {
		return this.#text[this.#index];
	}

	#parseBasicString(multiline: boolean): string {
		if (this.#text.startsWith('"""', this.#index)) this.#index += 3;
		else this.#index++;
		if (multiline && this.#text[this.#index] === "\r" && this.#text[this.#index + 1] === "\n") this.#index += 2;
		else if (multiline && this.#text[this.#index] === "\n") this.#index++;
		let out = "";
		{
			const spin47 = (budget46: number): Returned<string> | Break | undefined => {
				if (!(this.#index < this.#text.length)) return BREAK;
				if (multiline && this.#text.startsWith('"""', this.#index)) {
					this.#index += 3;
					return returning(out);
				}
				const ch = this.#text[this.#index]!;
				if (!multiline && ch === '"') {
					this.#index++;
					return returning(out);
				}
				if (ch === "\n" && !multiline) throw new SyntaxError("Unterminated TOML basic string");
				this.#index++;
				if (ch !== "\\") {
					out += ch;
					return budget46 === 0 ? undefined : spin47(budget46 - 1);
				}
				const esc = this.#text[this.#index];
				if (esc === undefined) throw new SyntaxError("Unterminated TOML escape");
				if (multiline && (esc === "\n" || esc === "\r" || esc === " " || esc === "\t")) {
					{
						const spin46 = (budget47: number): Break | undefined => {
							if (!(this.#index < this.#text.length && /[\s]/.test(this.#text[this.#index]!))) return BREAK;
							this.#index++;
							return budget47 === 0 ? undefined : spin46(budget47 - 1);
						};
						unfold(() => spin46(64));
					}
					return budget46 === 0 ? undefined : spin47(budget46 - 1);
				}
				this.#index++;
				switch (esc) {
					case "b":
						out += "\b";
						break;
					case "t":
						out += "\t";
						break;
					case "n":
						out += "\n";
						break;
					case "f":
						out += "\f";
						break;
					case "r":
						out += "\r";
						break;
					case '"':
						out += '"';
						break;
					case "\\":
						out += "\\";
						break;
					case "u":
					case "U": {
						const length = esc === "u" ? 4 : 8;
						const hex = this.#text.slice(this.#index, this.#index + length);
						if (!new RegExp(`^[0-9a-fA-F]{${length}}$`).test(hex))
							throw new SyntaxError("Invalid unicode escape in TOML string");
						out += String.fromCodePoint(Number.parseInt(hex, 16));
						this.#index += length;
						break;
					}
					default:
						throw new SyntaxError(`Invalid escape sequence \\${esc} in TOML string`);
				}

				return budget46 === 0 ? undefined : spin47(budget46 - 1);
			};
			{
				const walked10 = unfold(() => spin47(64));
				if (walked10 !== undefined && walked10 !== BREAK) return walked10.value;
			}
		}
		throw new SyntaxError("Unterminated TOML basic string");
	}

	#parseLiteralString(multiline: boolean): string {
		if (this.#text.startsWith("'''", this.#index)) this.#index += 3;
		else this.#index++;
		if (multiline && this.#text[this.#index] === "\r" && this.#text[this.#index + 1] === "\n") this.#index += 2;
		else if (multiline && this.#text[this.#index] === "\n") this.#index++;
		const delimiter = multiline ? "'''" : "'";
		const start = this.#index;
		const end = this.#text.indexOf(delimiter, this.#index);
		if (end < 0) throw new SyntaxError("Unterminated TOML literal string");
		this.#index = end + delimiter.length;
		return this.#text.slice(start, end);
	}

	#parseKeySegment(): string {
		this.#skipWhitespace(false);
		const ch = this.#peek();
		if (ch === '"') return this.#parseBasicString(false);
		if (ch === "'") return this.#parseLiteralString(false);
		const match = /^[A-Za-z0-9_-]+/.exec(this.#text.slice(this.#index));
		if (!match) throw new SyntaxError(`Invalid TOML key at position ${this.#index}`);
		this.#index += match[0].length;
		return match[0];
	}

	#parseKeyPath(stopAtEquals: boolean): string[] {
		const parts: string[] = [];
		{
			const spin48 = (budget48: number): Break | undefined => {
				this.#skipWhitespace(false);
				parts.push(this.#parseKeySegment());
				this.#skipWhitespace(false);
				const ch = this.#peek();
				if (ch === ".") {
					this.#index++;
					return budget48 === 0 ? undefined : spin48(budget48 - 1);
				}
				if (stopAtEquals && ch === "=") {
					this.#index++;
					return BREAK;
				}
				return BREAK;
			};
			unfold(() => spin48(64));
		}
		return parts;
	}

	#parseDateTimeOrNumberToken(): unknown {
		const rest = this.#text.slice(this.#index);
		const dateMatch =
			/^(?:\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:\d{2})?)?|\d{2}:\d{2}:\d{2}(?:\.\d+)?)/.exec(
				rest,
			);
		if (dateMatch) {
			this.#index += dateMatch[0].length;
			return dateMatch[0];
		}
		let end = this.#index;
		{
			const spin49 = (budget49: number): Break | undefined => {
				if (!(end < this.#text.length && !/[\s,\]}#]/.test(this.#text[end]!))) return BREAK;
				end++;
				return budget49 === 0 ? undefined : spin49(budget49 - 1);
			};
			unfold(() => spin49(64));
		}
		const token = this.#text.slice(this.#index, end);
		this.#index = end;
		if (token === "true") return true;
		if (token === "false") return false;
		const cleaned = token.replace(/_/g, "");
		if (/^[+-]?inf$/.test(cleaned.toLowerCase())) return cleaned.startsWith("-") ? -Infinity : Infinity;
		if (/^[+-]?nan$/.test(cleaned.toLowerCase())) return Number.NaN;
		const negative = cleaned.startsWith("-");
		const unsigned = cleaned.replace(/^[+-]/, "");
		if (/^0x[0-9a-fA-F]+$/.test(unsigned)) {
			const num = Number.parseInt(unsigned.slice(2), 16);
			return negative ? -num : num;
		}
		if (/^0o[0-7]+$/.test(unsigned)) {
			const num = Number.parseInt(unsigned.slice(2), 8);
			return negative ? -num : num;
		}
		if (/^0b[01]+$/.test(unsigned)) {
			const num = Number.parseInt(unsigned.slice(2), 2);
			return negative ? -num : num;
		}
		if (/^[+-]?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(cleaned)) return Number(cleaned);
		return token;
	}

	#parseValue(): unknown {
		this.#skipWhitespace(false);
		const ch = this.#peek();
		if (ch === undefined) throw new SyntaxError("Unexpected end of TOML value");
		if (ch === '"') return this.#parseBasicString(this.#text.startsWith('"""', this.#index));
		if (ch === "'") return this.#parseLiteralString(this.#text.startsWith("'''", this.#index));
		if (ch === "[") {
			this.#index++;
			const items: unknown[] = [];
			{
				const spin50 = (budget50: number): Returned<unknown> | undefined => {
					this.#skipWhitespace(true);
					if (this.#peek() === "]") {
						this.#index++;
						return returning(items);
					}
					items.push(this.#parseValue());
					this.#skipWhitespace(true);
					if (this.#peek() === ",") {
						this.#index++;
						return budget50 === 0 ? undefined : spin50(budget50 - 1);
					}
					if (this.#peek() === "]") {
						this.#index++;
						return returning(items);
					}
					throw new SyntaxError(`Expected ',' or ']' in TOML array at position ${this.#index}`);
				};
				return unfold(() => spin50(64)).value;
			}
		}
		if (ch === "{") {
			this.#index++;
			const table: Record<string, unknown> = {};
			{
				const spin51 = (budget51: number): Returned<unknown> | undefined => {
					this.#skipWhitespace(false);
					if (this.#peek() === "}") {
						this.#index++;
						return returning(table);
					}
					const path = this.#parseKeyPath(true);
					const value = this.#parseValue();
					this.#assignPath(table, path, value);
					this.#skipWhitespace(false);
					if (this.#peek() === ",") {
						this.#index++;
						return budget51 === 0 ? undefined : spin51(budget51 - 1);
					}
					if (this.#peek() === "}") {
						this.#index++;
						return returning(table);
					}
					throw new SyntaxError(`Expected ',' or '}' in TOML inline table at position ${this.#index}`);
				};
				return unfold(() => spin51(64)).value;
			}
		}
		return this.#parseDateTimeOrNumberToken();
	}

	#assignPath(target: Record<string, unknown>, path: string[], value: unknown): void {
		let current = target;
		{
			let cursor3 = 0;
			const spin52 = (i: number, budget52: number): Break | undefined => {
				if (!(i < path.length - 1)) return BREAK;
				const part = path[i]!;
				let next = current[part];
				if (Array.isArray(next)) next = next[next.length - 1];
				if (next === null || typeof next !== "object") {
					next = {};
					assignSafe(current, part, next);
				}
				current = next as Record<string, unknown>;

				if (budget52 === 0) {
					cursor3 = i + 1;
					return;
				}
				return spin52(i + 1, budget52 - 1);
			};
			unfold(() => spin52(cursor3, 64));
		}
		assignSafe(current, path[path.length - 1]!, value);
	}

	#resolveTableContainer(path: string[], arrayOfTables: boolean): Record<string, unknown> {
		let current: Record<string, unknown> = this.#root;
		{
			let cursor4 = 0;
			const spin53 = (i: number, budget53: number): Returned<Record<string, unknown>> | Break | undefined => {
				if (!(i < path.length)) return BREAK;
				const part = path[i]!;
				const isLast = i === path.length - 1;
				let next = current[part];
				if (isLast && arrayOfTables) {
					let list: Record<string, unknown>[];
					if (Array.isArray(next)) list = next as Record<string, unknown>[];
					else {
						list = [];
						assignSafe(current, part, list);
					}
					const item: Record<string, unknown> = {};
					list.push(item);
					return returning(item);
				}
				if (Array.isArray(next)) {
					const last = next[next.length - 1];
					if (last === null || typeof last !== "object")
						throw new SyntaxError(`Invalid TOML table path at ${part}`);
					current = last as Record<string, unknown>;
					{
						if (budget53 === 0) {
							cursor4 = i + 1;
							return;
						}
						return spin53(i + 1, budget53 - 1);
					}
				}
				if (next === null || typeof next !== "object") {
					next = {};
					assignSafe(current, part, next);
				}
				current = next as Record<string, unknown>;

				if (budget53 === 0) {
					cursor4 = i + 1;
					return;
				}
				return spin53(i + 1, budget53 - 1);
			};
			{
				const walked11 = unfold(() => spin53(cursor4, 64));
				if (walked11 !== undefined && walked11 !== BREAK) return walked11.value;
			}
		}
		return current;
	}

	parse(): Record<string, unknown> {
		{
			const spin57 = (budget54: number): Returned<Record<string, unknown>> | undefined => {
				this.#skipWhitespace(true);
				if (this.#index >= this.#text.length) return returning(this.#root);
				const ch = this.#peek();
				if (ch === "[") {
					const arrayOfTables = this.#text[this.#index + 1] === "[";
					this.#index += arrayOfTables ? 2 : 1;
					const path = this.#parseKeyPath(false);
					this.#skipWhitespace(false);
					const closing = arrayOfTables ? "]]" : "]";
					if (!this.#text.startsWith(closing, this.#index))
						throw new SyntaxError(`Expected '${closing}' in TOML table header`);
					this.#index += closing.length;
					{
						const spin55 = (budget55: number): Break | undefined => {
							if (!(this.#index < this.#text.length && this.#text[this.#index] !== "\n")) return BREAK;
							if (this.#peek() === "#") {
								{
									const spin54 = (budget56: number): Break | undefined => {
										if (!(this.#index < this.#text.length && this.#text[this.#index] !== "\n")) return BREAK;
										this.#index++;
										return budget56 === 0 ? undefined : spin54(budget56 - 1);
									};
									unfold(() => spin54(64));
								}
								return BREAK;
							}
							if (this.#peek() !== "\r" && this.#peek() !== " ")
								throw new SyntaxError("Unexpected trailing content after TOML table header");
							this.#index++;

							return budget55 === 0 ? undefined : spin55(budget55 - 1);
						};
						unfold(() => spin55(64));
					}
					this.#current = this.#resolveTableContainer(path, arrayOfTables);
					return budget54 === 0 ? undefined : spin57(budget54 - 1);
				}
				const path = this.#parseKeyPath(true);
				const value = this.#parseValue();
				this.#assignPath(this.#current, path, value);
				this.#skipWhitespace(false);
				if (this.#peek() === "#") {
					{
						const spin56 = (budget57: number): Break | undefined => {
							if (!(this.#index < this.#text.length && this.#text[this.#index] !== "\n")) return BREAK;
							this.#index++;
							return budget57 === 0 ? undefined : spin56(budget57 - 1);
						};
						unfold(() => spin56(64));
					}
				}
				if (this.#index < this.#text.length && this.#peek() !== "\n" && this.#peek() !== "\r") {
					throw new SyntaxError(`Unexpected trailing content after TOML value at position ${this.#index}`);
				}

				return budget54 === 0 ? undefined : spin57(budget54 - 1);
			};
			return unfold(() => spin57(64)).value;
		}
	}
}

function parseTomlText(text: string): Record<string, unknown> {
	return new TomlParser(text).parse();
}

/** Pure-JS TOML parser used outside Bun. */
export const fallbackTOML: { parse(text: string): Record<string, unknown> } = { parse: parseTomlText };

// ── XML ─────────────────────────────────────────────────────────────────────

function decodeXmlEntities(text: string): string {
	if (!text.includes("&")) return text;
	return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (entity, body: string) => {
		if (body.startsWith("#x") || body.startsWith("#X"))
			return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
		if (body.startsWith("#")) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
		switch (body) {
			case "amp":
				return "&";
			case "lt":
				return "<";
			case "gt":
				return ">";
			case "quot":
				return '"';
			case "apos":
				return "'";
			default:
				return entity;
		}
	});
}

class XmlParser {
	#text: string;
	#index = 0;

	constructor(text: string) {
		this.#text = text;
	}

	#startsWith(token: string): boolean {
		return this.#text.startsWith(token, this.#index);
	}

	#skipWhitespace(): void {
		{
			const spin58 = (budget58: number): Break | undefined => {
				if (!(this.#index < this.#text.length && /\s/.test(this.#text[this.#index]!))) return BREAK;
				this.#index++;
				return budget58 === 0 ? undefined : spin58(budget58 - 1);
			};
			unfold(() => spin58(64));
		}
	}

	#readName(): string {
		const start = this.#index;
		{
			const spin59 = (budget59: number): Break | undefined => {
				if (!(this.#index < this.#text.length && !/[\s/>=]/.test(this.#text[this.#index]!))) return BREAK;
				this.#index++;
				return budget59 === 0 ? undefined : spin59(budget59 - 1);
			};
			unfold(() => spin59(64));
		}
		if (this.#index === start) throw new SyntaxError(`Expected XML name at position ${this.#index}`);
		return this.#text.slice(start, this.#index);
	}

	#skipComment(): void {
		const end = this.#text.indexOf("-->", this.#index + 4);
		if (end < 0) throw new SyntaxError("Unterminated XML comment");
		this.#index = end + 3;
	}

	#skipProcessingInstruction(): void {
		const end = this.#text.indexOf("?>", this.#index + 2);
		if (end < 0) throw new SyntaxError("Unterminated XML processing instruction");
		this.#index = end + 2;
	}

	#skipDoctype(): void {
		let depth = 0;
		this.#index += 2;
		{
			const walked12 = unfold(() => {
				if (!(this.#index < this.#text.length)) return BREAK;
				const ch = this.#text[this.#index]!;
				if (ch === "[") depth++;
				else if (ch === "]") depth--;
				else if (ch === ">" && depth <= 0) {
					this.#index++;
					return returning(undefined);
				}
				this.#index++;
			});
			if (walked12 !== undefined && walked12 !== BREAK) return walked12.value;
		}
		throw new SyntaxError("Unterminated XML doctype");
	}

	#skipProlog(): void {
		{
			const spin60 = (budget60: number): Break | undefined => {
				if (!(this.#index < this.#text.length)) return BREAK;
				this.#skipWhitespace();
				if (this.#startsWith("<?")) this.#skipProcessingInstruction();
				else if (this.#startsWith("<!--")) this.#skipComment();
				else if (this.#startsWith("<!DOCTYPE") || this.#startsWith("<!doctype")) this.#skipDoctype();
				else return BREAK;

				return budget60 === 0 ? undefined : spin60(budget60 - 1);
			};
			unfold(() => spin60(64));
		}
	}

	#parseElement(): XmlNode {
		if (this.#text[this.#index] !== "<") throw new SyntaxError(`Expected '<' at position ${this.#index}`);
		this.#index++;
		const name = this.#readName();
		const attributes: Record<string, string> = {};
		let selfClosing = false;
		{
			const spin61 = (budget61: number): Break | undefined => {
				if (!(this.#index < this.#text.length)) return BREAK;
				this.#skipWhitespace();
				if (this.#startsWith("/>")) {
					this.#index += 2;
					selfClosing = true;
					return BREAK;
				}
				if (this.#text[this.#index] === ">") {
					this.#index++;
					return BREAK;
				}
				const attributeName = this.#readName();
				this.#skipWhitespace();
				if (this.#text[this.#index] !== "=")
					throw new SyntaxError(`Expected '=' after XML attribute ${attributeName}`);
				this.#index++;
				this.#skipWhitespace();
				const quote = this.#text[this.#index];
				if (quote !== '"' && quote !== "'") throw new SyntaxError("Expected quote for XML attribute value");
				this.#index++;
				const valueStart = this.#index;
				const valueEnd = this.#text.indexOf(quote, valueStart);
				if (valueEnd < 0) throw new SyntaxError("Unterminated XML attribute value");
				const rawValue = this.#text.slice(valueStart, valueEnd);
				attributes[attributeName] = decodeXmlEntities(rawValue);
				this.#index = valueEnd + 1;

				return budget61 === 0 ? undefined : spin61(budget61 - 1);
			};
			unfold(() => spin61(64));
		}
		const children: Array<string | XmlNode> = [];
		if (selfClosing) return { name, attributes, children };
		{
			const spin62 = (budget62: number): Returned<XmlNode> | Break | undefined => {
				if (!(this.#index < this.#text.length)) return BREAK;
				if (this.#text[this.#index] === "<") {
					if (this.#startsWith("</")) {
						this.#index += 2;
						const closingName = this.#readName();
						this.#skipWhitespace();
						if (this.#text[this.#index] !== ">")
							throw new SyntaxError(`Expected '>' closing XML element ${closingName}`);
						this.#index++;
						if (closingName !== name)
							throw new SyntaxError(`Mismatched XML closing tag </${closingName}> for <${name}>`);
						return returning({ name, attributes, children });
					}
					if (this.#startsWith("<!--")) {
						this.#skipComment();
						return budget62 === 0 ? undefined : spin62(budget62 - 1);
					}
					if (this.#startsWith("<![CDATA[")) {
						const end = this.#text.indexOf("]]>", this.#index + 9);
						if (end < 0) throw new SyntaxError("Unterminated XML CDATA section");
						const cdata = this.#text.slice(this.#index + 9, end);
						if (cdata.length > 0) children.push(cdata);
						this.#index = end + 3;
						return budget62 === 0 ? undefined : spin62(budget62 - 1);
					}
					if (this.#startsWith("<?")) {
						this.#skipProcessingInstruction();
						return budget62 === 0 ? undefined : spin62(budget62 - 1);
					}
					if (this.#startsWith("<!")) {
						this.#skipDoctype();
						return budget62 === 0 ? undefined : spin62(budget62 - 1);
					}
					children.push(this.#parseElement());
					return budget62 === 0 ? undefined : spin62(budget62 - 1);
				}
				const textStart = this.#index;
				const nextTag = this.#text.indexOf("<", this.#index);
				this.#index = nextTag < 0 ? this.#text.length : nextTag;
				const rawText = this.#text.slice(textStart, this.#index);
				if (rawText.length > 0) children.push(decodeXmlEntities(rawText));

				return budget62 === 0 ? undefined : spin62(budget62 - 1);
			};
			{
				const walked13 = unfold(() => spin62(64));
				if (walked13 !== undefined && walked13 !== BREAK) return walked13.value;
			}
		}
		throw new SyntaxError(`Unclosed XML element <${name}>`);
	}

	parseDocument(): XmlNode {
		this.#skipProlog();
		if (this.#index >= this.#text.length) throw new SyntaxError("XML document has no root element");
		const root = this.#parseElement();
		this.#skipProlog();
		if (this.#index < this.#text.length) {
			throw new SyntaxError(`Unexpected trailing XML content at position ${this.#index}`);
		}
		return root;
	}
}

function compactXmlElement(node: XmlNode): unknown {
	let text = "";
	const elementChildren: XmlNode[] = [];
	each(node.children, child => {
		if (typeof child === "string") {
			if (child.trim() !== "") text += child;
		} else {
			elementChildren.push(child);
		}
	});
	const attributeKeys: string[] = [];
	each(forInKeys(node.attributes), key => {
		if (Object.hasOwn(node.attributes, key)) attributeKeys.push(key);
	});
	if (attributeKeys.length === 0 && elementChildren.length === 0) {
		return text;
	}
	const result: Record<string, unknown> = {};
	each(attributeKeys, key => {
		result[`@${key}`] = node.attributes[key];
	});
	if (text !== "") result["#text"] = text;
	each(elementChildren, child => {
		const value = compactXmlElement(child);
		if (Object.hasOwn(result, child.name)) {
			const existing = result[child.name];
			if (Array.isArray(existing)) existing.push(value);
			else result[child.name] = [existing, value];
		} else {
			result[child.name] = value;
		}
	});
	return result;
}

function parseXmlText(input: string | Uint8Array | ArrayBuffer, options?: XmlParseOptions): unknown {
	let text: string;
	if (typeof input === "string") text = input;
	else {
		const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
		if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe)
			text = new TextDecoder("utf-16le").decode(bytes.subarray(2));
		else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff)
			text = new TextDecoder("utf-16be").decode(bytes.subarray(2));
		else text = textDecoder.decode(bytes);
	}
	if (text.startsWith("\uFEFF")) text = text.slice(1);
	const root = new XmlParser(text).parseDocument();
	if (options?.compact === false) return root;
	return { [root.name]: compactXmlElement(root) };
}

/** Pure-JS XML parser used outside Bun. */
export const fallbackXML: { parse(input: string | Uint8Array | ArrayBuffer, options?: XmlParseOptions): unknown } = {
	parse: parseXmlText,
};

// ── Runtime selection ───────────────────────────────────────────────────────

const rawBun = getRawBun();

function pickNamespace<T>(name: string, requiredMethod: string, fallback: T): T {
	const candidate: unknown = rawBun?.[name];
	if (candidate !== null && (typeof candidate === "object" || typeof candidate === "function")) {
		const method: unknown = Reflect.get(candidate, requiredMethod);
		if (typeof method === "function") return candidate as T;
	}
	return fallback;
}

/** JSONL parser delegating to `Bun.JSONL` on Bun. */
export const JSONL: JsonlParser = pickNamespace<JsonlParser>("JSONL", "parse", fallbackJSONL);

/** JSON5 parser/stringifier delegating to `Bun.JSON5` on Bun. */
export const JSON5: {
	parse(text: string): unknown;
	stringify(value: unknown, replacer?: null, space?: string | number): string | undefined;
} = pickNamespace("JSON5", "parse", fallbackJSON5);

/** JSONC parser delegating to `Bun.JSONC` on Bun. */
export const JSONC: { parse(text: string): unknown } = pickNamespace("JSONC", "parse", fallbackJSONC);

/** YAML parser/stringifier delegating to `Bun.YAML` on Bun. */
export const YAML: {
	parse(text: string): unknown;
	stringify(value: unknown, replacer?: null, space?: string | number): string;
} = pickNamespace("YAML", "parse", fallbackYAML);

/** TOML parser delegating to `Bun.TOML` on Bun. */
export const TOML: { parse(text: string): Record<string, unknown> } = pickNamespace("TOML", "parse", fallbackTOML);

/** XML parser delegating to `Bun.XML` on Bun. */
export const XML: { parse(input: string | Uint8Array | ArrayBuffer, options?: XmlParseOptions): unknown } =
	pickNamespace("XML", "parse", fallbackXML);
