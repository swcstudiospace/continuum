import { describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const dirsUrl = JSON.stringify(pathToFileURL(path.join(import.meta.dir, "..", "src", "dirs.ts")).href);

/** Runs `body` in a fresh process whose environment holds only `env`, after importing `dirs`. */
function probe(home: string, env: Record<string, string>, body: string): unknown {
	const script = `const dirs = await import(${dirsUrl});\n${body}`;
	const child = Bun.spawnSync([process.execPath, "--no-env-file", "--eval", script], {
		cwd: home,
		env: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, ...env },
	});
	if (child.exitCode !== 0) throw new Error(child.stderr.toString());
	return JSON.parse(child.stdout.toString());
}

function tempHome(...existing: string[]): string {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "continuum-compat-"));
	existing.forEach(dir => fs.mkdirSync(path.join(home, dir), { recursive: true }));
	return home;
}

describe("config root", () => {
	const report = `process.stdout.write(JSON.stringify([dirs.getConfigRootDir(), dirs.getProjectAgentDir(process.cwd())]));`;

	it.each([
		{ existing: [], expectedRoot: ".continuum", expectedProject: ".continuum" },
		{ existing: [".omp"], expectedRoot: ".omp", expectedProject: ".omp" },
		// Marker-governed home resolution (W2): a marker-less `.continuum` beside a legacy
		// root leaves the home root on legacy until the layout migration writes its marker.
		// Project-local resolution keeps the existence-based semantics.
		{ existing: [".omp", ".continuum"], expectedRoot: ".omp", expectedProject: ".continuum" },
	])(
		"is $expectedRoot (project $expectedProject) when $existing exist",
		({ existing, expectedRoot, expectedProject }) => {
			const home = tempHome(...existing);
			try {
				const dir = path.join(fs.realpathSync(home), expectedRoot);
				const [root, project] = probe(home, {}, report) as string[];
				expect([fs.realpathSync(path.dirname(root)), path.basename(root)]).toEqual([
					path.dirname(dir),
					expectedRoot,
				]);
				expect(path.basename(project)).toBe(expectedProject);
			} finally {
				fs.rmSync(home, { recursive: true, force: true });
			}
		},
	);
});

describe("legacy environment variables", () => {
	it("fill unset CONTINUUM_ names, OMP_ before PI_, without touching OpenMP variables", () => {
		const home = tempHome();
		try {
			const result = probe(
				home,
				{
					OMP_BOTH: "omp",
					PI_BOTH: "pi",
					PI_ONLY: "pi",
					OMP_SET: "legacy",
					CONTINUUM_SET: "current",
					OMP_NUM_THREADS: "3",
				},
				`const e = process.env;
				process.stdout.write(JSON.stringify([e.CONTINUUM_BOTH, e.CONTINUUM_ONLY, e.CONTINUUM_SET, e.CONTINUUM_NUM_THREADS ?? null]));`,
			);
			expect(result).toEqual(["omp", "pi", "current", null]);
		} finally {
			fs.rmSync(home, { recursive: true, force: true });
		}
	});

	it.skipIf(process.platform !== "linux")("reach native getenv", () => {
		const home = tempHome();
		try {
			const result = probe(
				home,
				{ OMP_NATIVE_PROBE: "seen" },
				`const { dlopen, FFIType, ptr } = await import("bun:ffi");
				const libc = dlopen("libc.so.6", { getenv: { args: [FFIType.ptr], returns: FFIType.cstring } });
				const value = libc.symbols.getenv(ptr(Buffer.from("CONTINUUM_NATIVE_PROBE\\0")));
				process.stdout.write(JSON.stringify(String(value)));`,
			);
			expect(result).toBe("seen");
		} finally {
			fs.rmSync(home, { recursive: true, force: true });
		}
	});
});
