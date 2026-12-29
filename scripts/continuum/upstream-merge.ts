#!/usr/bin/env bun
/**
 * Brings an upstream omp range into this loop-free fork.
 *
 *   bun scripts/continuum/upstream-merge.ts <old-upstream-rev> <new-upstream-rev> [--dry-run]
 *
 * Both upstream revisions are first rewritten with the Continuum rename
 * (`scripts/rename`), and files this fork removed are ignored. Each file
 * upstream changed is then merged three ways with `git merge-file`:
 * base = codemod(old), theirs = codemod(new), ours = the working-tree file, so
 * upstream code is never rewritten by hand twice. Only the working tree is
 * written; history, the index and branches are left alone. Run it from the
 * repository being merged into.
 *
 * Exits 1 when a conflict or a loop is left for a hand rewrite, 2 on failure.
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { each, eachAsync } from "@swcstudio/continuum-kernel/unfold";
import { deletePaths } from "../rename/compat/distribution";
import { renameTree } from "../rename/rename";
import {
	isSource,
	isTestOnlyModule,
	type Loop,
	pythonLoops,
	rustLoops,
	scriptLoops,
	testModulePaths,
} from "./check-no-loops";
import { EXCLUDED, transform } from "./codemod";

const RUST_CODEMOD = path.join(import.meta.dir, "rust-codemod/Cargo.toml");
const OXFMT = path.resolve(import.meta.dir, "../../node_modules/oxfmt/bin/oxfmt");
const OXFMT_CONFIG = ".oxfmtrc.json";
/** Exit status of a process killed by SIGILL: oxfmt's native binding needs AVX2. */
const SIGILL_EXIT = 132;
/** Upstream files this fork no longer ships; upstream's changes to them are dropped. */
const REMOVED: ReadonlySet<string> = new Set(deletePaths);
/** Files whose facts (exiting macros, aliases, test-only modules) the Rust codemod reads tree-wide. */
const RUST_FACTS = "macro_rules!|type +[A-Za-z0-9_]+.*=.*(Result|Option)|cfg\\(test\\)";

interface Change {
	readonly status: "A" | "D" | "M" | "R" | "T";
	readonly from: string;
	readonly to: string;
	readonly oldMode: string;
	readonly newMode: string;
	readonly oldBlob: string;
	readonly newBlob: string;
}

/** One side of a file upstream changed: as committed, and as this fork would hold it. */
interface Version {
	readonly raw: Buffer;
	readonly converted: Buffer;
	/** `line reason` of every loop the codemod left unchanged. */
	readonly manual: readonly string[];
}

type Side = "old" | "new";

interface Context {
	readonly root: string;
	readonly tmp: string;
	/** Codemodded files of each revision, by path; every other file is taken as committed. */
	readonly converted: Readonly<Record<Side, ReadonlyMap<string, Version>>>;
}

/** What to do to the working tree for one change. */
interface Outcome {
	readonly action: string;
	readonly write?: { readonly file: string; readonly content: Buffer; readonly executable?: boolean };
	readonly remove?: string;
	readonly conflict?: string;
}

async function run(
	command: readonly string[],
	cwd: string,
	input?: Buffer,
): Promise<{ code: number; out: Buffer; error: string }> {
	const child = Bun.spawn([...command], { cwd, stdin: input ?? "ignore", stdout: "pipe", stderr: "pipe" });
	const [out, error, code] = await Promise.all([
		new Response(child.stdout).arrayBuffer(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	return { code, out: Buffer.from(out), error };
}

/** Standard output of a command that must succeed. */
async function output(command: readonly string[], cwd: string, input?: Buffer): Promise<Buffer> {
	const result = await run(command, cwd, input);
	if (result.code !== 0)
		throw new Error(`${command.slice(0, 3).join(" ")} failed (${result.code}): ${result.error.trim()}`);
	return result.out;
}

async function changedFiles(root: string, oldRev: string, newRev: string): Promise<Change[]> {
	const raw = await output(["git", "diff", "--raw", "-z", "--no-abbrev", "-M", oldRev, newRev, "--"], root);
	const changes: Change[] = [];
	const fields = raw.toString("utf8").split("\0");
	let header: string[] | undefined;
	let from: string | undefined;
	each(fields, field => {
		if (!header) {
			if (field.startsWith(":")) header = field.slice(1).split(" ");
			return;
		}
		const [oldMode, newMode, oldBlob, newBlob, score] = header as [string, string, string, string, string];
		const status = score[0] as Change["status"];
		if (status === "R" && from === undefined) {
			from = field;
			return;
		}
		changes.push({ status, from: from ?? field, to: field, oldMode, newMode, oldBlob, newBlob });
		header = undefined;
		from = undefined;
	});
	return changes;
}

function isRust(file: string): boolean {
	return file.endsWith(".rs") && path.basename(file) !== "build.rs" && isSource(file);
}

function isScript(file: string): boolean {
	return /\.(ts|tsx|mts)$/.test(file) && !EXCLUDED.test(file) && isSource(file);
}

async function rustfmt(root: string, content: Buffer): Promise<Buffer> {
	const config = path.join(root, "rustfmt.toml");
	const flags = (await Bun.file(config).exists()) ? ["--config-path", config] : [];
	return output(["rustfmt", "--edition", "2024", "--emit", "stdout", "--quiet", ...flags], root, content);
}

/**
 * Runs the Rust codemod over one revision: the changed files, plus the files
 * it takes cross-file facts from, extracted from git objects into `tmp`.
 */
async function rustSide(
	root: string,
	tmp: string,
	rev: string,
	side: Side,
	files: readonly string[],
): Promise<Map<string, Version>> {
	const versions = new Map<string, Version>();
	if (files.length === 0) return versions;
	const tree = path.join(tmp, `rust-${side}`);
	await fs.mkdir(tree);
	const grep = await run(["git", "grep", "-l", "-z", "-E", RUST_FACTS, rev, "--", "*.rs"], root);
	if (grep.code > 1) throw new Error(`git grep failed: ${grep.error.trim()}`);
	const wanted = new Set(files);
	each(grep.out.toString("utf8").split("\0"), entry => {
		if (entry) wanted.add(entry.slice(entry.indexOf(":") + 1));
	});
	const archive = await output(["git", "archive", "--format=tar", rev, "--", ...wanted], root);
	await output(["tar", "-x", "-C", tree], root, archive);
	const raws = new Map<string, Buffer>();
	await eachAsync(files, async file => {
		raws.set(file, await fs.readFile(path.join(tree, file)));
	});
	const report = (
		await output(["cargo", "run", "--release", "--quiet", "--manifest-path", RUST_CODEMOD, "--", tree], root)
	).toString("utf8");
	const manual = new Map<string, string[]>();
	each(report.matchAll(/^MANUAL (.+?):(\d+) (.*)$/gm), ([, file, line, reason]) => {
		const relative = path.relative(tree, file!);
		const list = manual.get(relative) ?? [];
		list.push(`${line} ${reason}`);
		manual.set(relative, list);
	});
	await eachAsync(files, async file => {
		const raw = raws.get(file)!;
		const rewritten = await fs.readFile(path.join(tree, file));
		const converted = rewritten.equals(raw) ? raw : await rustfmt(root, rewritten);
		versions.set(file, { raw, converted, manual: manual.get(file) ?? [] });
	});
	return versions;
}

/** Formats every file under `dir` in place with oxfmt, under qemu where the host CPU cannot run it. */
export async function oxfmt(dir: string): Promise<void> {
	const config = (await Bun.file(path.join(dir, OXFMT_CONFIG)).exists()) ? ["-c", OXFMT_CONFIG] : [];
	const command = [process.execPath, OXFMT, ...config, "--no-error-on-unmatched-pattern", "."];
	let result = await run(command, dir);
	if (result.code === SIGILL_EXIT) result = await run(["qemu-x86_64", "-cpu", "max", ...command], dir);
	if (result.code !== 0) throw new Error(`oxfmt failed (${result.code}): ${result.error.trim()}`);
}

/**
 * Runs the TypeScript codemod over one revision's changed files and formats,
 * in `tmp` and in one oxfmt run, those it rewrote.
 */
async function scriptSide(
	root: string,
	tmp: string,
	side: Side,
	files: readonly { readonly file: string; readonly blob: string }[],
): Promise<Map<string, Version>> {
	const versions = new Map<string, Version>();
	const tree = path.join(tmp, `script-${side}`);
	const rewritten: { file: string; raw: Buffer; manual: string[] }[] = [];
	await eachAsync(files, async ({ file, blob }) => {
		const raw = await output(["git", "cat-file", "blob", blob], root);
		const result = transform(file, raw.toString("utf8"));
		// The codemod reports `file:line reason`; keep what follows the file.
		const manual = result.manual.map(entry => entry.slice(file.length + 1));
		if (result.converted === 0) {
			versions.set(file, { raw, converted: raw, manual });
			return;
		}
		await Bun.write(path.join(tree, file), result.output);
		rewritten.push({ file, raw, manual });
	});
	if (rewritten.length === 0) return versions;
	// Beside the copies, so its `ignorePatterns` match the same paths as in the repository.
	const config = await read(path.join(root, OXFMT_CONFIG));
	if (config) await Bun.write(path.join(tree, OXFMT_CONFIG), config);
	await oxfmt(tree);
	await eachAsync(rewritten, async ({ file, raw, manual }) => {
		versions.set(file, { raw, converted: await fs.readFile(path.join(tree, file)), manual });
	});
	return versions;
}

async function version(context: Context, side: Side, file: string, blob: string): Promise<Version> {
	const converted = context.converted[side].get(file);
	if (converted) return converted;
	const raw = await output(["git", "cat-file", "blob", blob], context.root);
	return { raw, converted: raw, manual: [] };
}

async function read(file: string): Promise<Buffer | undefined> {
	try {
		return await fs.readFile(file);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
}

/** `git merge-file` of `ours` and `theirs` over `base`; `conflicts` is the number of conflicting hunks. */
async function mergeFile(
	context: Context,
	ours: Buffer,
	base: Buffer,
	theirs: Buffer,
): Promise<{ content: Buffer; conflicts: number }> {
	const names = ["ours", "base", "theirs"];
	await Promise.all([ours, base, theirs].map((content, i) => Bun.write(path.join(context.tmp, names[i]!), content)));
	const labels = ["-L", "ours", "-L", "base", "-L", "upstream"];
	const result = await run(["git", "merge-file", "-p", "--diff3", ...labels, ...names], context.tmp);
	// 0..127 is the conflict count; anything above is an error.
	if (result.code > 127) throw new Error(`git merge-file failed: ${result.error.trim()}`);
	return { content: result.out, conflicts: result.code };
}

async function resolve(context: Context, change: Change, manual: string[]): Promise<Outcome> {
	const { status, from, to, oldMode, newMode, oldBlob, newBlob } = change;
	const name = status === "R" ? `${from} -> ${to}` : to;
	if ([oldMode, newMode].some(mode => mode === "120000" || mode === "160000")) {
		return { action: "skip", conflict: `${name}: symlink or submodule changed upstream; apply by hand` };
	}
	const [base, theirs] = await Promise.all([
		status === "A" ? undefined : version(context, "old", from, oldBlob),
		status === "D" ? undefined : version(context, "new", to, newBlob),
	]);
	let source = from;
	let ours = await read(path.join(context.root, from));
	if (status === "R") {
		const target = await read(path.join(context.root, to));
		if (ours === undefined) {
			ours = target;
			source = to;
		} else if (target !== undefined && !target.equals(theirs!.converted) && !target.equals(theirs!.raw)) {
			return { action: "skip", conflict: `${name}: renamed upstream, but ${to} already differs here` };
		}
	}
	const matches = (side: Version): boolean => ours!.equals(side.converted) || ours!.equals(side.raw);

	if (!theirs) {
		if (ours === undefined) return { action: "unchanged" };
		if (matches(base!)) return { action: "delete", remove: from };
		return { action: "skip", conflict: `${name}: deleted upstream, modified here` };
	}

	const moved = source !== to;
	// A rename writes a new file, which takes the mode of the one it replaces unless upstream changed it.
	const executable =
		oldMode !== newMode
			? newMode === "100755"
			: moved && ours !== undefined
				? ((await fs.stat(path.join(context.root, source))).mode & 0o111) !== 0
				: undefined;
	const take = (content: Buffer, action: string, conflict?: string): Outcome => {
		// Codemod reports matter where upstream's text reaches the tree unscanned, that is, inside conflicts.
		if (conflict !== undefined) each(theirs.manual, entry => manual.push(`${to}:${entry} (upstream version)`));
		return { action, write: { file: to, content, executable }, remove: source === to ? undefined : source, conflict };
	};
	if (ours === undefined) {
		if (status === "A") return take(theirs.converted, "add");
		if (status !== "R" && theirs.converted.equals(base!.converted)) return { action: "unchanged" };
		return { action: "skip", conflict: `${name}: changed upstream, deleted here` };
	}
	// A mode-only upstream change still has to reach the file.
	const kept = moved ? take(ours, "rename") : executable === undefined ? { action: "unchanged" } : take(ours, "mode");
	if (ours.equals(theirs.converted)) return kept;
	if (ours.equals(theirs.raw)) return take(theirs.converted, "update");
	if (base && theirs.converted.equals(base.converted)) return kept;
	if (base && matches(base)) return take(theirs.converted, moved ? "rename" : "update");
	const before = base?.converted ?? Buffer.alloc(0);
	if ([ours, before, theirs.converted].some(content => content.includes(0))) {
		return { action: "skip", conflict: `${name}: binary file changed on both sides` };
	}
	const merged = await mergeFile(context, ours, before, theirs.converted);
	if (merged.conflicts === 0 && merged.content.equals(ours)) return kept;
	return take(
		merged.content,
		moved ? "rename+merge" : "merge",
		merged.conflicts === 0 ? undefined : `${name}: ${merged.conflicts} conflicting hunk(s)`,
	);
}

/** The test-only module files of the tree as the merge would leave it, which the gate skips. */
async function testModules(root: string, outcomes: readonly Outcome[]): Promise<string[]> {
	const written = new Map(
		outcomes.flatMap(({ write }) => (write ? [[write.file, write.content.toString("utf8")] as const] : [])),
	);
	const tracked = (await output(["git", "ls-files", "-z", "*.rs"], root)).toString("utf8").split("\0");
	const files = [...new Set([...tracked, ...written.keys()])].filter(file => file.endsWith(".rs"));
	const declared = await Promise.all(
		files.map(async file => {
			const text = written.get(file) ?? (await read(path.join(root, file)))?.toString("utf8") ?? "";
			return testModulePaths(file, text);
		}),
	);
	return declared.flat();
}

/** Loop statements the merged files would still hold, which the gate would reject. */
async function remainingLoops(root: string, tmp: string, outcomes: readonly Outcome[]): Promise<Loop[]> {
	const loops: Loop[] = [];
	const rust: Loop[] = [];
	const python = new Map<string, string>();
	await eachAsync(outcomes, async (outcome, index) => {
		const written = outcome.write;
		// Conflict markers do not parse; conflicted files are reported as such.
		if (!written || outcome.conflict !== undefined || !isSource(written.file)) return;
		const text = written.content.toString("utf8");
		if (written.file.endsWith(".py")) {
			const copy = path.join(tmp, `${index}.py`);
			python.set(copy, written.file);
			await Bun.write(copy, text);
		} else if (written.file.endsWith(".rs")) {
			rust.push(...rustLoops(written.file, text));
		} else {
			loops.push(...scriptLoops(written.file, text));
		}
	});
	each(await pythonLoops([...python.keys()]), loop => loops.push({ ...loop, file: python.get(loop.file)! }));
	if (rust.length > 0) {
		const modules = await testModules(root, outcomes);
		loops.push(...rust.filter(loop => !isTestOnlyModule(loop.file, modules)));
	}
	return loops;
}

async function apply(root: string, outcome: Outcome): Promise<void> {
	const { write, remove } = outcome;
	if (write) {
		const file = path.join(root, write.file);
		await fs.mkdir(path.dirname(file), { recursive: true });
		await fs.writeFile(file, write.content);
		if (write.executable !== undefined) await fs.chmod(file, write.executable ? 0o755 : 0o644);
	}
	if (remove !== undefined) await fs.rm(path.join(root, remove), { force: true });
}

async function merge(oldRev: string, newRev: string, dryRun: boolean, tmp: string): Promise<number> {
	const root = (await output(["git", "rev-parse", "--show-toplevel"], process.cwd())).toString("utf8").trimEnd();
	// Upstream's trees under this fork's names; git takes a tree wherever the revisions are used below.
	const [oldTree, newTree] = await Promise.all(
		[oldRev, newRev].map(async rev => (await renameTree(rev, { compat: false, repo: root })).tree),
	);
	const changes = (await changedFiles(root, oldTree!, newTree!)).filter(change => !REMOVED.has(change.from));
	const convert = async (side: Side, rev: string): Promise<Map<string, Version>> => {
		const absent = side === "old" ? "A" : "D";
		const files = changes
			.filter(change => change.status !== absent)
			.map(change =>
				side === "old" ? { file: change.from, blob: change.oldBlob } : { file: change.to, blob: change.newBlob },
			);
		const [rust, script] = await Promise.all([
			rustSide(
				root,
				tmp,
				rev,
				side,
				files.flatMap(entry => (isRust(entry.file) ? entry.file : [])),
			),
			scriptSide(
				root,
				tmp,
				side,
				files.filter(entry => isScript(entry.file)),
			),
		]);
		return new Map([...rust, ...script]);
	};
	const [before, after] = await Promise.all([convert("old", oldTree!), convert("new", newTree!)]);
	const context: Context = { root, tmp, converted: { old: before, new: after } };
	const outcomes: Outcome[] = [];
	const manual: string[] = [];
	// One at a time: the merge scratch files are shared.
	await eachAsync(changes, async change => {
		const outcome = await resolve(context, change, manual);
		outcomes.push(outcome);
		const name = change.status === "R" ? `${change.from} -> ${change.to}` : change.to;
		process.stdout.write(`${outcome.conflict === undefined ? outcome.action : "CONFLICT"}\t${name}\n`);
	});
	each(await remainingLoops(root, tmp, outcomes), loop => manual.push(`${loop.file}:${loop.line} ${loop.kind}`));
	if (!dryRun) await eachAsync(outcomes, outcome => apply(root, outcome));
	const conflicts = outcomes.flatMap(outcome => outcome.conflict ?? []);
	each(conflicts, conflict => process.stdout.write(`CONFLICT ${conflict}\n`));
	each(manual.sort(), entry => process.stdout.write(`MANUAL ${entry}\n`));
	process.stdout.write(
		`${dryRun ? "dry run: " : ""}${changes.length} files changed upstream, ${conflicts.length} conflicts, ${manual.length} MANUAL loops\n`,
	);
	return conflicts.length > 0 || manual.length > 0 ? 1 : 0;
}

async function main(args: readonly string[]): Promise<number> {
	const flags = args.filter(arg => arg.startsWith("-"));
	const revs = args.filter(arg => !arg.startsWith("-"));
	if (revs.length !== 2 || flags.some(flag => flag !== "--dry-run")) {
		process.stderr.write("usage: upstream-merge.ts <old-upstream-rev> <new-upstream-rev> [--dry-run]\n");
		return 2;
	}
	const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "continuum-merge-"));
	try {
		return await merge(revs[0]!, revs[1]!, flags.length > 0, tmp);
	} catch (error) {
		process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
		return 2;
	} finally {
		await fs.rm(tmp, { recursive: true, force: true });
	}
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
