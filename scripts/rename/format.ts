/**
 * Reformats files the rename changed, since new names shift line widths and sort
 * order. A file is only touched when formatting its base content is a no-op, so
 * files the project does not keep formatted are left alone.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
// Relative import: this directory is not rewritten by the rename, so a package specifier would go stale.
import { BREAK, each, unfoldAsync } from "../../packages/continuum/src/unfold";

export interface FormatCandidate {
	/** Output path. */
	path: string;
	basePath: string;
	base: string;
	/** Renamed content; replaced by the formatted content. */
	text: string;
}

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

interface OxfmtConfig {
	options: Record<string, unknown>;
	ignored: Bun.Glob[];
}

/** Parses `.oxfmtrc.json` contents, keyed by the directory holding each file ("" for the root). */
function parseConfigs(files: ReadonlyMap<string, string>): Map<string, OxfmtConfig> {
	const configs = new Map<string, OxfmtConfig>();
	each(files, ([dir, content]) => {
		const { ignorePatterns = [], $schema, ...options } = Bun.JSONC.parse(content) as Record<string, unknown>;
		const ignored = (ignorePatterns as string[]).map(pattern => {
			// Gitignore style: a pattern without an inner slash matches at any depth.
			const anchored = pattern.slice(0, -1).includes("/");
			return new Bun.Glob(anchored ? pattern.replace(/^\//, "") : `**/${pattern}`);
		});
		configs.set(dir, { options, ignored });
	});
	return configs;
}

/** Options of the nearest config above `file`, or `null` when that config ignores it. */
function optionsFor(
	file: string,
	configs: ReadonlyMap<string, OxfmtConfig>,
	from = file,
): Record<string, unknown> | null {
	const dir = from.slice(0, Math.max(0, from.lastIndexOf("/")));
	const config = configs.get(dir);
	if (config) {
		const relative = dir ? file.slice(dir.length + 1) : file;
		return config.ignored.some(glob => glob.match(relative)) ? null : config.options;
	}
	return dir ? optionsFor(file, configs, dir) : {};
}

/** oxfmt's native binding needs AVX2; emulate it on x86 CPUs without it. */
function nodeCommand(): string[] {
	const emulate =
		process.platform === "linux" &&
		process.arch === "x64" &&
		!/\bavx2\b/.test(fs.readFileSync("/proc/cpuinfo", "utf8"));
	return emulate ? ["qemu-x86_64", "-cpu", "max", "/usr/bin/node"] : ["node"];
}

async function run(
	command: string[],
	stdin: string,
	cwd: string,
): Promise<{ stdout: string; stderr: string; code: number }> {
	const proc = Bun.spawn(command, { cwd, stdin: Buffer.from(stdin), stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
		proc.exited,
	]);
	return { stdout, stderr, code };
}

async function formatScripts(
	files: FormatCandidate[],
	configs: ReadonlyMap<string, OxfmtConfig>,
	root: string,
	errors: string[],
): Promise<number> {
	let requests = "";
	each(files.entries(), ([id, file]) => {
		const options = optionsFor(file.basePath, configs);
		if (!options) return;
		const { path: target, basePath, base, text } = file;
		requests += `${JSON.stringify({ id, path: target, text, basePath, base, options })}\n`;
	});
	if (!requests) return 0;

	const worker = path.join(import.meta.dir, "format-worker.mjs");
	const { stdout, stderr, code } = await run([...nodeCommand(), worker], requests, root);
	if (code !== 0) throw new Error(`format worker failed (${code}): ${stderr.trim()}`);
	let formatted = 0;
	each(stdout.split("\n"), line => {
		if (!line) return;
		const reply: { id: number; code?: string; error?: string } = JSON.parse(line);
		if (reply.error !== undefined) errors.push(`${files[reply.id].path}: ${reply.error}`);
		else if (reply.code !== undefined) {
			files[reply.id].text = reply.code;
			formatted++;
		}
	});
	return formatted;
}

/** Runs a stdin-to-stdout formatter, one process per file, a few at a time. */
async function formatPiped(
	files: FormatCandidate[],
	command: string[],
	root: string,
	errors: string[],
): Promise<number> {
	let next = 0;
	let formatted = 0;
	const lane = async () => {
		await unfoldAsync(async () => {
			if (!(next < files.length)) return BREAK;
			const file = files[next++];
			const result = await run(command, file.text, root);
			if (result.code !== 0) {
				errors.push(`${file.path}: ${result.stderr.trim().split("\n")[0]}`);
				return;
			}
			if (result.stdout === file.text) return;
			const before = await run(command, file.base, root);
			if (before.code !== 0 || before.stdout !== file.base) return;
			file.text = result.stdout;
			formatted++;
		});
	};
	await Promise.all(Array.from({ length: Math.min(os.availableParallelism(), 32) }, lane));
	return formatted;
}

/**
 * Formats TS/JS with oxfmt, Rust with rustfmt and Go with gofmt, updating each
 * candidate's `text` in place.
 *
 * @param root repository root: rustfmt picks up `rustfmt.toml` and the toolchain from it
 * @param oxfmtrc `.oxfmtrc.json` contents keyed by directory
 */
export async function formatChanged(
	candidates: readonly FormatCandidate[],
	root: string,
	oxfmtrc: ReadonlyMap<string, string>,
): Promise<{ formatted: number; errors: string[] }> {
	const scripts = candidates.filter(file => SCRIPT_FILE.test(file.basePath));
	const rust = candidates.filter(file => file.basePath.endsWith(".rs"));
	const go = candidates.filter(file => file.basePath.endsWith(".go"));
	const errors: string[] = [];
	const counts = await Promise.all([
		formatScripts(scripts, parseConfigs(oxfmtrc), root, errors),
		formatPiped(rust, ["rustfmt", "--edition", "2024"], root, errors),
		formatPiped(go, ["gofmt"], root, errors),
	]);
	return { formatted: counts[0] + counts[1] + counts[2], errors: errors.sort() };
}
