import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { scriptLoops } from "./check-no-loops";
import { transform } from "./codemod";
import { oxfmt } from "./upstream-merge";

const SCRIPT = path.join(import.meta.dir, "upstream-merge.ts");
const FILE = "packages/x/src/a.ts";

/** Upstream's file, with a loop, a greeting both sides may edit and a tail only the fork edits. */
function upstream(greeting: string, added: string): string {
	return `export function total(values: number[]): number {
  let sum = 0;
  for (const value of values) {
    sum += value;
  }
  return sum;
}
${added}
export function greet(): string {
  return "${greeting}";
}

export const separator = 1;

export const tail = "upstream";
`;
}

/** The same file as this fork holds it: codemodded, formatted, plus a local edit. */
async function fork(source: string, edit: (text: string) => string): Promise<string> {
	const file = path.join(repo, FILE);
	await Bun.write(file, transform(FILE, source).output);
	await oxfmt(path.dirname(file));
	return edit(await Bun.file(file).text());
}

let repo: string;

async function git(...args: string[]): Promise<string> {
	const identity = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
	const child = Bun.spawn(["git", ...identity, ...args], { cwd: repo, stdout: "pipe", stderr: "pipe" });
	const [out, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	if ((await child.exited) !== 0) throw new Error(error);
	return out.trim();
}

async function commit(content: string): Promise<string> {
	await Bun.write(path.join(repo, FILE), content);
	await git("add", "-A");
	await git("commit", "-q", "--no-verify", "-m", "upstream");
	return git("rev-parse", "HEAD");
}

async function merge(...args: string[]): Promise<{ code: number; out: string }> {
	const child = Bun.spawn([process.execPath, SCRIPT, ...args], { cwd: repo, stdout: "pipe", stderr: "pipe" });
	const [out, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	return { code: await child.exited, out: out + error };
}

beforeEach(async () => {
	repo = await fs.mkdtemp(path.join(os.tmpdir(), "upstream-merge-test-"));
	await git("init", "-q");
});

afterEach(async () => {
	await fs.rm(repo, { recursive: true, force: true });
});

describe("upstream merge", () => {
	it("merges upstream changes into the codemodded file, converting the loops upstream adds", async () => {
		const original = upstream("hello", "");
		const before = await commit(original);
		const added = `
export function last(values: number[]): number {
  let found = 0;
  for (const value of values) found = value;
  return found;
}
`;
		const after = await commit(upstream("howdy", added));
		await Bun.write(path.join(repo, FILE), await fork(original, text => text.replace('"upstream"', '"fork"')));

		const result = await merge(before, after);

		expect(result).toMatchObject({ code: 0 });
		const merged = await Bun.file(path.join(repo, FILE)).text();
		expect(merged).toContain('"howdy"');
		expect(merged).toContain('"fork"');
		expect(merged).toContain("function last");
		expect(scriptLoops(FILE, merged)).toEqual([]);
	}, 60_000);

	it("renames upstream's names before merging and leaves removed files removed", async () => {
		const installer = path.join(repo, "scripts/install.sh");
		await Bun.write(installer, "echo one\n");
		const before = await commit(upstream("omp", ""));
		await Bun.write(installer, "echo two\n");
		const after = await commit(upstream("omp!", ""));
		await fs.rm(installer);
		await Bun.write(path.join(repo, FILE), await fork(upstream("continuum", ""), text => text));

		expect(await merge(before, after)).toMatchObject({ code: 0 });
		expect(await Bun.file(path.join(repo, FILE)).text()).toContain('"continuum!"');
		expect(await Bun.file(installer).exists()).toBe(false);
	}, 60_000);

	it("applies a mode-only upstream change to the codemodded file", async () => {
		const original = upstream("hello", "");
		const before = await commit(original);
		await git("update-index", "--chmod=+x", FILE);
		await git("commit", "-q", "--no-verify", "-m", "upstream mode");
		const after = await git("rev-parse", "HEAD");
		await Bun.write(path.join(repo, FILE), await fork(original, text => text));

		expect(await merge(before, after)).toMatchObject({ code: 0 });
		expect((await fs.stat(path.join(repo, FILE))).mode & 0o111).not.toBe(0);
	}, 60_000);

	it("keeps the executable bit of a file upstream renames", async () => {
		const original = upstream("hello", "");
		await commit(original);
		await git("update-index", "--chmod=+x", FILE);
		await git("commit", "-q", "--no-verify", "-m", "upstream executable");
		const before = await git("rev-parse", "HEAD");
		const renamed = "packages/x/src/b.ts";
		await git("mv", FILE, renamed);
		await git("commit", "-q", "--no-verify", "-m", "upstream rename");
		const after = await git("rev-parse", "HEAD");
		// The fork still holds its codemodded, executable file under the old name.
		await Bun.write(path.join(repo, FILE), await fork(original, text => text));
		await fs.chmod(path.join(repo, FILE), 0o755);
		await fs.rm(path.join(repo, renamed));

		expect(await merge(before, after)).toMatchObject({ code: 0 });
		expect((await fs.stat(path.join(repo, renamed))).mode & 0o111).not.toBe(0);
	}, 60_000);

	it("reports a conflict, exits non-zero, and writes only without --dry-run", async () => {
		const original = upstream("hello", "");
		const before = await commit(original);
		const after = await commit(upstream("howdy", ""));
		const ours = await fork(original, text => text.replace('"hello"', '"ahoy"'));
		await Bun.write(path.join(repo, FILE), ours);

		const dry = await merge(before, after, "--dry-run");
		expect(dry.code).toBe(1);
		expect(dry.out).toContain(`CONFLICT ${FILE}: 1 conflicting hunk(s)`);
		expect(await Bun.file(path.join(repo, FILE)).text()).toBe(ours);

		expect((await merge(before, after)).code).toBe(1);
		const merged = await Bun.file(path.join(repo, FILE)).text();
		expect(merged).toContain("<<<<<<< ours");
		expect(merged).toContain('"ahoy"');
		expect(merged).toContain('"howdy"');
	}, 60_000);
});
