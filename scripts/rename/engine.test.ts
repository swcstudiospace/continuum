import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { canonicalizeCargoLock, type Compat, type Rules, renameTree } from "./rename";
import { collapse, lineRules } from "./rules";

const rules: Rules = {
	lineRules: [{ name: "omp", apply: line => line.replaceAll("omp", "continuum") }],
	isExcluded: file => file.startsWith("vendor/") || file.endsWith("/LICENSE"),
	renamePath: file => (file.startsWith("vendor/") ? file : file.replaceAll("omp", "continuum")),
	deletePaths: ["omp-gone.txt"],
};

const base: Record<string, string> = {
	"src/omp.ts": 'const a = "omp";\nconst b = "omp"; // rename:keep\nconst c = old();\n',
	"vendor/omp.txt": "omp\r\nomp",
	"omp-pkg/LICENSE": "omp\n",
	"omp-gone.txt": "omp\n",
	"bin/omp.dat": "omp\0omp",
};

let repo = "";

function git(...args: string[]): Buffer {
	const result = Bun.spawnSync(["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args]);
	if (result.exitCode !== 0) throw new Error(result.stderr.toString());
	return result.stdout;
}

const compat = (edits: Compat["edits"], newFiles: Compat["newFiles"] = []): Compat => ({
	name: "compat/test.ts",
	edits,
	newFiles,
});

const run = (module: Compat, format = false) =>
	renameTree("HEAD", { compat: true, format, repo, modules: { rules, compat: [module] } });

beforeAll(async () => {
	repo = fs.mkdtempSync(path.join(os.tmpdir(), "rename-engine-"));
	await Promise.all(Object.entries(base).map(([file, content]) => Bun.write(path.join(repo, file), content)));
	fs.chmodSync(path.join(repo, "src/omp.ts"), 0o755);
	fs.symlinkSync("src/omp.ts", path.join(repo, "omp-link"));
	git("init", "-q");
	git("config", "core.autocrlf", "false");
	git("add", "-A");
	git("commit", "-qm", "base");
});

afterAll(() => fs.rmSync(repo, { recursive: true, force: true }));

describe("renameTree", () => {
	test("applies edits to base text before rules and leaves the checkout alone", async () => {
		const report = await run(
			compat(
				[{ path: "src/omp.ts", find: "const c = old();", replace: 'const c = "omp";' }],
				[{ path: "omp-new.txt", content: "omp\n" }],
			),
		);
		const show = (file: string) => git("show", `${report.tree}:${file}`).toString();

		expect(show("src/continuum.ts")).toBe(
			'const a = "continuum";\nconst b = "omp"; // rename:keep\nconst c = "continuum";\n',
		);
		expect(show("vendor/omp.txt")).toBe(base["vendor/omp.txt"]);
		// Excluded content moves with its renamed directory.
		expect(show("continuum-pkg/LICENSE")).toBe(base["omp-pkg/LICENSE"]);
		expect(show("bin/continuum.dat")).toBe(base["bin/omp.dat"]);
		expect(show("omp-new.txt")).toBe("omp\n");
		expect(show("continuum-link")).toBe("src/continuum.ts");

		const listing = git("ls-tree", "-r", report.tree).toString();
		expect(listing).toMatch(/^100755 blob \w+\tsrc\/continuum\.ts$/m);
		expect(listing).toMatch(/^120000 blob \w+\tcontinuum-link$/m);
		expect(listing).not.toContain("gone");
		expect(listing).not.toContain("src/omp.ts");
		expect(git("status", "--porcelain").toString()).toBe("");
	});

	test("rules-only runs ignore compat", async () => {
		const report = await renameTree("HEAD", {
			compat: false,
			format: false,
			repo,
			modules: { rules, compat: [compat([{ path: "src/omp.ts", find: "absent", replace: "" }])] },
		});
		expect(git("show", `${report.tree}:src/continuum.ts`).toString()).toContain("const c = old();");
	});

	test("rejects a missing or ambiguous anchor, naming the edit", async () => {
		const missing = compat([{ path: "src/omp.ts", find: "absent", replace: "" }]);
		await expect(run(missing)).rejects.toThrow(/compat\/test\.ts edit #0 .*anchor not found/);
		const ambiguous = compat([{ path: "src/omp.ts", find: "const ", replace: "" }]);
		await expect(run(ambiguous)).rejects.toThrow(/anchor is ambiguous/);
	});

	test("rejects two files landing on one path", async () => {
		const clash = compat([], [{ path: "src/continuum.ts", content: "" }]);
		await expect(run(clash)).rejects.toThrow(/path collision: src\/continuum\.ts/);
	});
});

test("reformats renamed code only where the base was already formatted", async () => {
	const call =
		"export const value = omp(firstArgument, secondArgument, thirdArgument, fourthArgument, fifthArgumentName);\n";
	await Bun.write(path.join(repo, "tidy.ts"), call);
	await Bun.write(path.join(repo, "untidy.ts"), "export const  other = omp;\n");
	await Bun.write(path.join(repo, ".oxfmtrc.json"), '{ "printWidth": 110 }\n');
	git("add", "-A");
	git("commit", "-qm", "format");

	const report = await run(compat([]), true);
	const show = (file: string) => git("show", `${report.tree}:${file}`).toString();

	expect(report.formatErrors).toEqual([]);
	expect(show("tidy.ts").split("\n").length).toBeGreaterThan(2);
	expect(show("untidy.ts")).toBe("export const  other = continuum;\n");
}, 60_000);

test("renames the kernel crate after a string escape, as in an embedded manifest", () => {
	const manifest = 'let toml = "[dependencies]\\nomp-continuum = {{ path = {kernel:?} }}\\n";';

	expect(lineRules.reduce((line, rule) => rule.apply(line, "scripts/x/tests/rewrite.rs"), manifest)).toBe(
		'let toml = "[dependencies]\\ncontinuum-kernel = {{ path = {kernel:?} }}\\n";',
	);
});

test("collapses env keys the rename repeats, keeping cleared legacy names cleared", () => {
	const renamed = [
		"const env = {",
		"\tCONTINUUM_PROFILE: undefined,",
		"\tCONTINUUM_PROFILE: undefined,",
		'\tCONTINUUM_TUI_NATIVE: "0",',
		'\tCONTINUUM_TUI_NATIVE: "0",',
		'\tchild: { CONTINUUM_PROFILE: "", CONTINUUM_PROFILE: "" },',
		"};",
	].join("\n");

	expect(collapse(renamed)).toBe(
		[
			"const env = {",
			"\tCONTINUUM_PROFILE: undefined,",
			"\tOMP_PROFILE: undefined, // rename:keep",
			"\tPI_PROFILE: undefined, // rename:keep",
			'\tCONTINUUM_TUI_NATIVE: "0",',
			'\tchild: { CONTINUUM_PROFILE: "" },',
			"};",
		].join("\n"),
	);
});

test("canonicalizeCargoLock restores name and semver order after a rename", () => {
	const pkg = (name: string, version: string, extra = "") =>
		`[[package]]\nname = "${name}"\nversion = "${version}"${extra}`;
	const deps = (...names: string[]) => `\ndependencies = [\n${names.map(name => ` "${name}",`).join("\n")}\n]`;
	const lock = (...blocks: string[]) => `version = 4\n\n${blocks.join("\n\n")}\n`;

	const renamed = lock(
		pkg("serde", "0.10.0"),
		pkg("serde", "0.9.0"),
		pkg("continuum-shell", "1.0.0", deps("serde 0.10.0", "serde 0.9.0", "anyhow")),
	);
	expect(canonicalizeCargoLock(renamed)).toBe(
		lock(
			pkg("continuum-shell", "1.0.0", deps("anyhow", "serde 0.9.0", "serde 0.10.0")),
			pkg("serde", "0.9.0"),
			pkg("serde", "0.10.0"),
		),
	);
});
