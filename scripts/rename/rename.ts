#!/usr/bin/env bun
/**
 * Rewrites a committed git tree with the Continuum rename rules.
 *
 * Works on git objects only, through a throwaway index, so the real index and
 * working tree are never read or written.
 *
 *   bun scripts/rename/rename.ts --base <rev> [--rules-only] [--no-format] [--message "..."] [--ref refs/heads/NAME] [--report <file>]
 */
import { isUtf8 } from "node:buffer";
import * as fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { type FormatCandidate, formatChanged } from "./format";
import * as defaultRules from "./rules";
import type { LineRule } from "./rules";
// Relative import: this directory is not rewritten by the rename, so a package specifier would go stale.
import {
	type Break,
	type Returned,
	BREAK,
	each,
	eachAsync,
	first as firstKernel,
	iterateAsync,
	returning,
	unfold,
} from "../../packages/continuum/src/unfold";

export interface Rules {
	lineRules: readonly LineRule[];
	/** Whole-file cleanup of a rewritten script file, for what no line can see. */
	collapse?(text: string): string;
	isExcluded(path: string): boolean;
	renamePath(path: string): string;
	deletePaths: readonly string[];
}

export interface Edit {
	path: string;
	find: string;
	replace: string;
}

export interface Compat {
	/** Label used in error messages. */
	name: string;
	edits: readonly Edit[];
	newFiles: readonly { path: string; content: string }[];
	deletePaths?: readonly string[];
}

export interface RenameOptions {
	/** Apply `compat/*.ts` (edits, new files, deletions) on top of the rules. */
	compat: boolean;
	/** Reformat changed TS/JS, Rust and Go files whose base content was already formatted. Default true. */
	format?: boolean;
	/** Any directory inside the repository; defaults to the current directory. */
	repo?: string;
	/** Rule set to use instead of `./rules` and `./compat/*.ts`. */
	modules?: { rules: Rules; compat: readonly Compat[] };
}

export interface TokenResidue {
	token: string;
	count: number;
	/** How many of `count` sit on `rename:keep` lines. */
	kept: number;
	samples: string[];
}

export interface RenameReport {
	base: string;
	tree: string;
	counts: {
		baseFiles: number;
		outputFiles: number;
		changedContent: number;
		renamed: number;
		deleted: number;
		added: number;
		edits: number;
		excluded: number;
		binary: number;
		formatted: number;
		residueLines: number;
	};
	/** Changed files a formatter rejected; they keep their unformatted content. */
	formatErrors: string[];
	renamedPaths: [from: string, to: string][];
	/** Always empty on success: a collision aborts the run. */
	collisions: string[];
	/** `deletePaths` entries that the base tree does not have. */
	missingDeletes: string[];
	/** Output paths that still carry an old name. */
	residualPaths: string[];
	/** Old names still in non-excluded text, most frequent first. `compact`, `prompt`, `fromPeer` and the like are not listed. */
	residue: TokenResidue[];
}

interface TreeEntry {
	mode: string;
	sha: string;
	path: string;
}

interface OutputEntry {
	mode: string;
	/** Existing blob; absent when `data` still has to be written. */
	sha?: string;
	data?: Buffer;
	path: string;
	from: string;
}

const KEEP_MARKER = "rename:keep";
const SYMLINK = "120000";
const GITLINK = "160000";
const OLD_NAME = /omp|oh[- ]my[- ]pi/i;
const TOKEN_CHAR = /[\w.-]/;
const RESIDUE_LIMIT = 300;

async function git(repo: string, args: string[], stdin?: string, env?: Record<string, string>): Promise<Buffer> {
	const proc = Bun.spawn(["git", "-C", repo, ...args], {
		stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
		stdout: "pipe",
		stderr: "pipe",
		env: { ...process.env, ...env },
	});
	const [stdout, stderr, code] = await Promise.all([
		new Response(proc.stdout).arrayBuffer(),
		new Response(proc.stderr).text(),
		proc.exited,
	]);
	if (code !== 0) throw new Error(`git ${args[0]} failed (${code}): ${stderr.trim()}`);
	return Buffer.from(stdout);
}

async function readBlobs(repo: string, shas: Iterable<string>): Promise<Map<string, Buffer>> {
	const wanted = [...new Set(shas)];
	const blobs = new Map<string, Buffer>();
	if (wanted.length === 0) return blobs;
	const out = await git(repo, ["cat-file", "--batch"], `${wanted.join("\n")}\n`);
	let offset = 0;
	each(wanted, sha => {
		const eol = out.indexOf(10, offset);
		const header = out.toString("latin1", offset, eol).split(" ");
		if (header[1] !== "blob") throw new Error(`cannot read blob ${sha}: ${header.join(" ")}`);
		const start = eol + 1;
		const end = start + Number(header[2]);
		blobs.set(sha, out.subarray(start, end));
		offset = end + 1;
	});
	return blobs;
}

/** Writes every pending `data` as a blob and records its object id. */
async function writeBlobs(repo: string, dir: string, entries: OutputEntry[]): Promise<void> {
	const pending = entries.filter(entry => entry.data !== undefined);
	if (pending.length === 0) return;
	const files = pending.map((_, i) => path.join(dir, `blob-${i}`));
	await iterateAsync(
		0 as number,
		i => i < pending.length,
		i => i + 256,
		async (i: number) => {
			await Promise.all(pending.slice(i, i + 256).map((entry, j) => Bun.write(files[i + j], entry.data!)));
		},
	);
	const out = await git(repo, ["hash-object", "-w", "--no-filters", "--stdin-paths"], `${files.join("\n")}\n`);
	const shas = out.toString().trim().split("\n");
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < pending.length)) return BREAK;
			pending[i].sha = shas[i];
			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
}

async function loadCompat(): Promise<Compat[]> {
	const compat: Compat[] = [];
	const dir = path.join(import.meta.dir, "compat");
	if (!fs.existsSync(dir)) return compat;
	const names = [...new Bun.Glob("*.ts").scanSync(dir)].filter(name => !name.endsWith(".test.ts")).sort();
	await eachAsync(names, async name => {
		// Dynamic: the set of compat modules is whatever the directory holds.
		const mod: Omit<Compat, "name"> = await import(path.join(dir, name));
		compat.push({ name: `compat/${name}`, edits: mod.edits, newFiles: mod.newFiles, deletePaths: mod.deletePaths });
	});
	return compat;
}

interface NamedEdit extends Edit {
	label: string;
}

/** Applies anchored edits; every anchor is located in the original text. */
function applyEdits(text: string, edits: readonly NamedEdit[], errors: string[]): string {
	const spans: { start: number; end: number; edit: NamedEdit }[] = [];
	each(edits, edit => {
		const start = edit.find === "" ? -1 : text.indexOf(edit.find);
		if (start === -1) errors.push(`${edit.label}: anchor not found`);
		else if (text.indexOf(edit.find, start + 1) !== -1) errors.push(`${edit.label}: anchor is ambiguous`);
		else spans.push({ start, end: start + edit.find.length, edit });
	});
	spans.sort((a, b) => a.start - b.start);
	let result = "";
	let done = 0;
	let previous: NamedEdit | undefined;
	each(spans, ({ start, end, edit }) => {
		if (start < done) {
			errors.push(`${edit.label}: anchor overlaps ${previous?.label}`);
			return;
		}
		result += text.slice(done, start) + edit.replace;
		done = end;
		previous = edit;
	});
	return result + text.slice(done);
}

function applyLineRules(text: string, file: string, lineRules: readonly LineRule[]): string {
	const lines = text.split("\n");
	{
		let cursor2 = 0;
		const spin2 = (i: number, budget2: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			let line = lines[i];
			if (line.includes(KEEP_MARKER)) {
				if (budget2 === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin2(i + 1, budget2 - 1);
			}
			const crlf = line.endsWith("\r");
			if (crlf) line = line.slice(0, -1);
			each(lineRules, rule => {
				line = rule.apply(line, file);
			});
			lines[i] = crlf ? `${line}\r` : line;

			if (budget2 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin2(i + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
	return lines.join("\n");
}

function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function compareIdentifiers(a: string, b: string): number {
	const left = a.split(".");
	const right = b.split(".");
	{
		let cursor3 = 0;
		const spin3 = (i: number, budget3: number): Returned<number> | Break | undefined => {
			if (!(i < Math.min(left.length, right.length))) return BREAK;
			const leftNumeric = /^\d+$/.test(left[i]);
			const rightNumeric = /^\d+$/.test(right[i]);
			let order: number;
			if (leftNumeric && rightNumeric) order = Number(left[i]) - Number(right[i]);
			else if (leftNumeric !== rightNumeric) order = leftNumeric ? -1 : 1;
			else order = compareText(left[i], right[i]);
			if (order !== 0) return returning(order);

			if (budget3 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin3(i + 1, budget3 - 1);
		};
		{
			const walked = unfold(() => spin3(cursor3, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return left.length - right.length;
}

function compareVersions(a: string, b: string): number {
	const pattern = /^([^-+]*)(?:-([^+]*))?(?:\+(.*))?$/;
	const [, coreA = "", preA, buildA] = pattern.exec(a) ?? [];
	const [, coreB = "", preB, buildB] = pattern.exec(b) ?? [];
	const core = compareIdentifiers(coreA, coreB);
	if (core !== 0) return core;
	// A release sorts after its pre-releases.
	if (preA !== preB) {
		if (preA === undefined) return 1;
		if (preB === undefined) return -1;
		return compareIdentifiers(preA, preB);
	}
	return compareIdentifiers(buildA ?? "", buildB ?? "");
}

type PackageKey = [name: string, version: string, source: string];

function comparePackages(a: PackageKey, b: PackageKey): number {
	return compareText(a[0], b[0]) || compareVersions(a[1], b[1]) || compareText(a[2], b[2]);
}

/** Restores Cargo's ordering after crate names changed, so `cargo --locked` accepts the lockfile. */
export function canonicalizeCargoLock(text: string): string {
	const chunks = text.replace(/\n+$/, "").split("\n\n");
	const first = chunks.findIndex(chunk => chunk.startsWith("[[package]]"));
	if (first === -1) return text;
	let last = first;
	{
		const spin4 = (budget4: number): Break | undefined => {
			if (!(last < chunks.length && chunks[last].startsWith("[[package]]"))) return BREAK;
			last++;
			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		unfold(() => spin4(64));
	}

	const packages = chunks.slice(first, last).map(chunk => {
		const field = (name: string) => new RegExp(`^${name} = "([^"]*)"$`, "m").exec(chunk)?.[1] ?? "";
		const key: PackageKey = [field("name"), field("version"), field("source")];
		const body = chunk.replace(/^dependencies = \[\n([\s\S]*?)\n\]$/m, (_, list: string) => {
			const deps = list.split("\n").map(line => {
				const [name = "", version = "", source = ""] = line
					.trim()
					.replace(/^"|",?$/g, "")
					.split(" ");
				return { line, key: [name, version, source] as PackageKey };
			});
			deps.sort((a, b) => comparePackages(a.key, b.key));
			return `dependencies = [\n${deps.map(dep => dep.line).join("\n")}\n]`;
		});
		return { key, body };
	});
	packages.sort((a, b) => comparePackages(a.key, b.key));

	const ordered = [...chunks.slice(0, first), ...packages.map(pkg => pkg.body), ...chunks.slice(last)];
	return `${ordered.join("\n\n")}\n`;
}

/** New path of a repository directory, following where the files under it went. */
function renameDirectory(dir: string, moved: ReadonlyMap<string, string>, rules: Rules): string {
	const prefix = `${dir}/`;
	{
		const walked1 = firstKernel(moved, ([from, to]): Returned<string> | undefined => {
			if (!from.startsWith(prefix)) return;
			const depth = from.slice(prefix.length).split("/").length;
			return returning(to.split("/").slice(0, -depth).join("/"));
		});
		if (walked1) return walked1.value;
	}
	return rules.renamePath(dir);
}

function renameLinkTarget(
	target: string,
	from: string,
	to: string,
	moved: ReadonlyMap<string, string>,
	rules: Rules,
): string {
	const resolved = path.posix.join(path.posix.dirname(from), target).replace(/\/$/, "");
	if (path.posix.isAbsolute(target) || resolved === ".." || resolved.startsWith("../")) {
		return applyLineRules(target, from, rules.lineRules);
	}
	const renamed = moved.get(resolved) ?? renameDirectory(resolved, moved, rules);
	if (renamed === resolved && path.posix.dirname(from) === path.posix.dirname(to)) return target;
	return path.posix.relative(path.posix.dirname(to), renamed) || ".";
}

/** True when an `omp` hit is just part of English words, as in `compact`, `prompt` or `fromPeer`. */
function isOrdinaryWord(token: string, index: number): boolean {
	if (!/^(?:omp|Omp|OMP)$/.test(token.slice(index, index + 3))) return true;
	const before = token.slice(Math.max(0, index - 2), index).toLowerCase();
	if (!before.endsWith("c") && before !== "pr") return false;
	// `rustcOmp` is a camelCase boundary, not a word.
	return !(token[index] === "O" && /[a-z]/.test(token[index - 1]));
}

class Residue {
	lines = 0;
	readonly tokens = new Map<string, TokenResidue>();

	scan(file: string, text: string): void {
		if (!OLD_NAME.test(text)) return;
		const lines = text.split("\n");
		const pattern = new RegExp(OLD_NAME, "gi");
		{
			let cursor4 = 0;
			const spin8 = (i: number, budget5: number): Break | undefined => {
				if (!(i < lines.length)) return BREAK;
				const line = lines[i];
				if (!OLD_NAME.test(line)) {
					if (budget5 === 0) {
						cursor4 = i + 1;
						return;
					}
					return spin8(i + 1, budget5 - 1);
				}
				const kept = line.includes(KEEP_MARKER) ? 1 : 0;
				let found = false;
				let consumed = 0;
				pattern.lastIndex = 0;
				{
					let match = pattern.exec(line);
					const spin7 = (budget6: number): Break | undefined => {
						if (!match) return BREAK;
						if (match.index < consumed) {
							match = pattern.exec(line);
							return budget6 === 0 ? undefined : spin7(budget6 - 1);
						}
						let start = match.index;
						let end = match.index + match[0].length;
						{
							const spin5 = (budget7: number): Break | undefined => {
								if (!(start > consumed && TOKEN_CHAR.test(line[start - 1]))) return BREAK;
								start--;
								return budget7 === 0 ? undefined : spin5(budget7 - 1);
							};
							unfold(() => spin5(64));
						}
						{
							const spin6 = (budget8: number): Break | undefined => {
								if (!(end < line.length && TOKEN_CHAR.test(line[end]))) return BREAK;
								end++;
								return budget8 === 0 ? undefined : spin6(budget8 - 1);
							};
							unfold(() => spin6(64));
						}
						consumed = end;
						const token = line.slice(start, end).replace(/^\.+|\.+$/g, "");
						const hits = [...token.matchAll(new RegExp(OLD_NAME, "gi"))];
						if (hits.every(hit => hit[0].length === 3 && isOrdinaryWord(token, hit.index))) {
							match = pattern.exec(line);
							return budget6 === 0 ? undefined : spin7(budget6 - 1);
						}
						found = true;
						let residue = this.tokens.get(token);
						if (!residue) {
							residue = { token, count: 0, kept: 0, samples: [] };
							this.tokens.set(token, residue);
						}
						residue.count++;
						residue.kept += kept;
						if (residue.samples.length < 5) residue.samples.push(`${file}:${i + 1}`);

						match = pattern.exec(line);
						return budget6 === 0 ? undefined : spin7(budget6 - 1);
					};
					unfold(() => spin7(64));
				}
				if (found) this.lines++;

				if (budget5 === 0) {
					cursor4 = i + 1;
					return;
				}
				return spin8(i + 1, budget5 - 1);
			};
			unfold(() => spin8(cursor4, 64));
		}
	}

	top(): TokenResidue[] {
		return [...this.tokens.values()]
			.sort((a, b) => b.count - a.count || compareText(a.token, b.token))
			.slice(0, RESIDUE_LIMIT);
	}
}

function findCollisions(entries: readonly OutputEntry[]): string[] {
	const collisions: string[] = [];
	const owners = new Map<string, string>();
	each(entries, entry => {
		const other = owners.get(entry.path);
		if (other !== undefined) collisions.push(`${entry.path} <- ${other}, ${entry.from}`);
		else owners.set(entry.path, entry.from);
	});
	// A path cannot be both a file and a directory; git would silently drop one.
	each(entries, entry => {
		{
			let slash = entry.path.indexOf("/");
			const spin9 = (budget9: number): Break | undefined => {
				if (!(slash !== -1)) return BREAK;
				const parent = entry.path.slice(0, slash);
				const owner = owners.get(parent);
				if (owner !== undefined)
					collisions.push(`${parent} is both a file (${owner}) and a directory (${entry.from})`);

				slash = entry.path.indexOf("/", slash + 1);
				return budget9 === 0 ? undefined : spin9(budget9 - 1);
			};
			unfold(() => spin9(64));
		}
	});
	return collisions;
}

/** Builds the renamed tree of `baseRev` and stores it in the repository's object database. */
export async function renameTree(baseRev: string, options: RenameOptions): Promise<RenameReport> {
	const repo = options.repo ?? process.cwd();
	const rules: Rules = options.modules?.rules ?? defaultRules;
	const compat = options.compat ? (options.modules?.compat ?? (await loadCompat())) : [];

	const base = (await git(repo, ["rev-parse", "--verify", `${baseRev}^{commit}`])).toString().trim();
	const tree: TreeEntry[] = [];
	each((await git(repo, ["ls-tree", "-r", "-z", "--full-tree", base])).toString().split("\0"), record => {
		if (!record) return;
		const tab = record.indexOf("\t");
		const [mode, , sha] = record.slice(0, tab).split(" ");
		tree.push({ mode, sha, path: record.slice(tab + 1) });
	});
	const basePaths = new Set(tree.map(entry => entry.path));

	const deleted = new Set<string>();
	const missingDeletes: string[] = [];
	each([...rules.deletePaths, ...compat.flatMap(module => module.deletePaths ?? [])], file => {
		if (basePaths.has(file)) deleted.add(file);
		else missingDeletes.push(file);
	});

	const errors: string[] = [];
	const edits = new Map<string, NamedEdit[]>();
	let editCount = 0;
	each(compat, module => {
		each(module.edits.entries(), ([index, edit]) => {
			const label = `${module.name} edit #${index} (${edit.path}: ${JSON.stringify(edit.find.slice(0, 80))})`;
			if (!basePaths.has(edit.path)) errors.push(`${label}: path not in ${base}`);
			else if (deleted.has(edit.path)) errors.push(`${label}: path is also deleted`);
			else {
				const list = edits.get(edit.path);
				if (list) list.push({ ...edit, label });
				else edits.set(edit.path, [{ ...edit, label }]);
				editCount++;
			}
		});
	});

	const survivors = tree.filter(entry => !deleted.has(entry.path));
	const excluded = new Set(survivors.filter(entry => rules.isExcluded(entry.path)).map(entry => entry.path));
	const moved = new Map<string, string>();
	each(survivors, entry => {
		// Exclusion protects content only; `renamePath` decides which paths stay put.
		moved.set(entry.path, rules.renamePath(entry.path));
	});
	const blobs = await readBlobs(
		repo,
		survivors
			.filter(entry => entry.mode !== GITLINK && (!excluded.has(entry.path) || edits.has(entry.path)))
			.map(entry => entry.sha),
	);

	const residue = new Residue();
	const output: OutputEntry[] = [];
	const texts: (FormatCandidate & { result: OutputEntry; encoding: "utf8" | "latin1" })[] = [];
	const oxfmtrc = new Map<string, string>();
	let binary = 0;
	each(survivors, entry => {
		const from = entry.path;
		const result: OutputEntry = { mode: entry.mode, sha: entry.sha, path: moved.get(from)!, from };
		output.push(result);
		const isExcluded = excluded.has(from);
		const fileEdits = edits.get(from);
		const blob = entry.mode === GITLINK ? undefined : blobs.get(entry.sha);
		if (!blob) {
			if (fileEdits) errors.push(...fileEdits.map(edit => `${edit.label}: path is a submodule`));
			return;
		}
		if (blob.includes(0)) {
			binary++;
			if (fileEdits) errors.push(...fileEdits.map(edit => `${edit.label}: file is binary`));
			return;
		}
		// Non-UTF-8 text goes through latin1 so untouched bytes survive the round trip.
		const utf8 = isUtf8(blob);
		if (!utf8 && fileEdits) {
			errors.push(...fileEdits.map(edit => `${edit.label}: file is not UTF-8`));
			return;
		}
		const encoding = utf8 ? "utf8" : "latin1";
		const original = blob.toString(encoding);
		if (path.posix.basename(from) === ".oxfmtrc.json") {
			oxfmtrc.set(from.slice(0, -".oxfmtrc.json".length).replace(/\/$/, ""), original);
		}
		let text = fileEdits ? applyEdits(original, fileEdits, errors) : original;
		if (!isExcluded) {
			if (entry.mode === SYMLINK) {
				text = renameLinkTarget(text, from, result.path, moved, rules);
			} else {
				text = applyLineRules(text, from, rules.lineRules);
				if (rules.collapse && text !== original && /\.[cm]?[jt]sx?$/.test(from)) text = rules.collapse(text);
				if (text !== original && path.posix.basename(from) === "Cargo.lock") text = canonicalizeCargoLock(text);
			}
		}
		// Excluded files appear here only when compat edited them.
		if (!isExcluded || text !== original) {
			texts.push({ result, encoding, path: result.path, basePath: from, base: original, text });
		}
	});

	// New files go through the same formatting and residue scan, from an empty base.
	let added = 0;
	const modes = new Map(tree.filter(entry => deleted.has(entry.path)).map(entry => [entry.path, entry.mode]));
	each(compat, module => {
		each(module.newFiles, file => {
			const mode = modes.get(file.path) ?? (file.content.startsWith("#!") ? "100755" : "100644");
			const result: OutputEntry = { mode, path: file.path, from: `${module.name} new file` };
			output.push(result);
			if (rules.isExcluded(file.path)) excluded.add(file.path);
			texts.push({ result, encoding: "utf8", path: file.path, basePath: file.path, base: "", text: file.content });
			added++;
		});
	});

	let formatted = 0;
	let formatErrors: string[] = [];
	if (options.format !== false && errors.length === 0) {
		const candidates = texts.filter(
			file =>
				file.text !== file.base &&
				file.encoding === "utf8" &&
				file.result.mode !== SYMLINK &&
				!excluded.has(file.basePath),
		);
		const root = (await git(repo, ["rev-parse", "--show-toplevel"])).toString().trim();
		({ formatted, errors: formatErrors } = await formatChanged(candidates, root, oxfmtrc));
	}
	each(texts, file => {
		if (!excluded.has(file.basePath)) residue.scan(file.path, file.text);
		if (file.text !== file.base) {
			file.result.sha = undefined;
			file.result.data = Buffer.from(file.text, file.encoding);
		}
	});

	const collisions = findCollisions(output);
	if (collisions.length > 0) errors.push(...collisions.map(collision => `path collision: ${collision}`));
	if (errors.length > 0) throw new Error(`rename failed:\n${errors.join("\n")}`);

	const changedContent = output.filter(entry => entry.data !== undefined).length - added;
	const scratch = await mkdtemp(path.join(fs.existsSync("/dev/shm") ? "/dev/shm" : os.tmpdir(), "rename-"));
	let newTree: string;
	try {
		await writeBlobs(repo, scratch, output);
		const env = { GIT_INDEX_FILE: path.join(scratch, "index") };
		const info = output.map(entry => `${entry.mode} ${entry.sha}\t${entry.path}\0`).join("");
		await git(repo, ["update-index", "-z", "--index-info"], info, env);
		newTree = (await git(repo, ["write-tree"], undefined, env)).toString().trim();
	} finally {
		await rm(scratch, { recursive: true, force: true });
	}

	const renamedPaths: [string, string][] = [...moved].filter(([from, to]) => from !== to);
	return {
		base,
		tree: newTree,
		counts: {
			baseFiles: tree.length,
			outputFiles: output.length,
			changedContent,
			renamed: renamedPaths.length,
			deleted: deleted.size,
			added,
			edits: editCount,
			excluded: excluded.size,
			binary,
			formatted,
			residueLines: residue.lines,
		},
		formatErrors,
		renamedPaths,
		collisions,
		missingDeletes,
		residualPaths: output
			.filter(entry => OLD_NAME.test(entry.path) && !excluded.has(entry.from))
			.map(entry => entry.path)
			.filter(file => [...file.matchAll(new RegExp(OLD_NAME, "gi"))].some(hit => !isOrdinaryWord(file, hit.index))),
		residue: residue.top(),
	};
}

async function main(): Promise<void> {
	const { values } = parseArgs({
		options: {
			base: { type: "string" },
			"rules-only": { type: "boolean", default: false },
			"no-format": { type: "boolean", default: false },
			message: { type: "string" },
			ref: { type: "string" },
			report: { type: "string" },
		},
	});
	if (!values.base) {
		throw new Error(
			'usage: rename.ts --base <rev> [--rules-only] [--no-format] [--message "..."] [--ref refs/heads/NAME] [--report <file>]',
		);
	}
	const repo = process.cwd();
	const report = await renameTree(values.base, {
		compat: !values["rules-only"],
		format: !values["no-format"],
		repo,
	});
	const message = values.message ?? "refactor: renamed the project to Continuum";
	const commit = (await git(repo, ["commit-tree", report.tree, "-p", report.base, "-m", message])).toString().trim();
	if (values.ref) await git(repo, ["update-ref", values.ref, commit]);

	const summary = { base: report.base, tree: report.tree, commit, ref: values.ref, counts: report.counts };
	if (values.report) {
		await Bun.write(values.report, `${JSON.stringify({ commit, ...report }, null, "\t")}\n`);
		console.log(JSON.stringify(summary, null, "\t"));
	} else {
		console.log(JSON.stringify({ commit, ...report }, null, "\t"));
	}
}

if (import.meta.main) await main();
