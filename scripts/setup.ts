#!/usr/bin/env bun
/**
 * `bun setup` entrypoint. Chains the four setup steps (install → native
 * addon build → coding-agent link → continuum link). The native host build uses
 * the local Cargo/N-API backend by default; set
 * `CONTINUUM_NATIVE_BUILD_BACKEND=bazel` to opt into bazel. Flags after `--` are
 * appended to the native build invocation.
 *
 * On Windows the final `link continuum` step runs natively in this file instead of
 * spawning `sh` (issue #12483): same target check, same global-bin lookup
 * order, symlink with copy fallback.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type Break, BREAK, eachAsync, unfold } from "../packages/continuum/src/unfold";
const repoRoot = path.join(import.meta.dir, "..");

const argv = process.argv.slice(2);
const passthrough: string[] = [];
{
	let cursor = 0;
	const spin = (i: number, budget: number): Break | undefined => {
		if (!(i < argv.length)) return BREAK;
		const arg = argv[i];
		if (arg === "--") {
			passthrough.push(...argv.slice(i + 1));
			return BREAK;
		}
		passthrough.push(arg);

		if (budget === 0) {
			cursor = i + 1;
			return;
		}
		return spin(i + 1, budget - 1);
	};
	unfold(() => spin(cursor, 64));
}

interface Step {
	label: string;
	cmd: string[];
	cwd?: string;
}

/**
 * Native equivalent of `scripts/link-continuum.sh` for Windows, where `sh` is
 * unavailable (issue #12483). Same semantics: verify the wrapper target,
 * resolve Bun's global bin dir (`bun pm -g bin`, then
 * `${BUN_INSTALL:-$HOME/.bun}/bin`), link `continuum` to it — symlink first,
 * plain copy as a fallback when links need privileges the user lacks — and
 * remove the `omp` link earlier setups made to this checkout. rename:keep
 * Returns a process-like exit code for the shared runner below.
 */
function linkContinuumWindows(repoRoot: string): number {
	const scriptsDir = path.join(repoRoot, "packages", "coding-agent", "scripts");
	const target = path.join(scriptsDir, "continuum");
	try {
		fs.accessSync(target, fs.constants.F_OK);
	} catch {
		console.error(`link-continuum: target wrapper not found: ${target}`);
		return 1;
	}
	let globalBin = "";
	try {
		const out = Bun.spawnSync(["bun", "pm", "-g", "bin"], { stdout: "pipe", stderr: "ignore" });
		if (out.exitCode === 0) globalBin = Buffer.from(out.stdout).toString().trim();
	} catch {
		// fall through to the default below
	}
	if (!globalBin) globalBin = path.join(process.env.BUN_INSTALL ?? path.join(os.homedir(), ".bun"), "bin");
	const oldLink = path.join(globalBin, "omp"); // rename:keep
	try {
		if (fs.readlinkSync(oldLink) === path.join(scriptsDir, "omp")) {
			// rename:keep
			fs.unlinkSync(oldLink);
			console.log(`link-continuum: removed the old ${oldLink} link`);
		}
	} catch {
		// no old link
	}
	const linkPath = path.join(globalBin, "continuum");
	try {
		fs.mkdirSync(globalBin, { recursive: true });
		try {
			fs.unlinkSync(linkPath);
		} catch {
			// nothing to replace
		}
		fs.symlinkSync(target, linkPath, "file");
		console.log(`link-continuum: linked ${linkPath} -> ${target}`);
		return 0;
	} catch (error) {
		console.error(`link-continuum: symlink failed (${error}), falling back to copy`);
		try {
			fs.copyFileSync(target, linkPath);
			console.log(`link-continuum: copied ${target} -> ${linkPath}`);
			return 0;
		} catch (copyError) {
			console.error(`link-continuum: copy failed: ${copyError}`);
			return 1;
		}
	}
}

const steps: Step[] = [
	{ label: "bun install", cmd: ["bun", "install"] },
	{ label: "build:native", cmd: ["bun", "run", "build:native", ...passthrough] },
	{ label: "coding-agent link", cmd: ["bun", "--cwd=packages/coding-agent", "link"] },
	{ label: "link continuum", cmd: ["sh", "scripts/link-continuum.sh"] },
];

await eachAsync(steps, async step => {
	console.log(`\n▶ ${step.label}`);
	if (step.label === "link continuum" && process.platform === "win32") {
		const exitCode = linkContinuumWindows(repoRoot);
		if (exitCode !== 0) {
			console.error(`\nsetup step "${step.label}" failed (exit ${exitCode})`);
			process.exit(exitCode);
		}
		return;
	}
	const proc = Bun.spawn(step.cmd, {
		cwd: step.cwd ?? repoRoot,
		env: process.env,
		stdout: "inherit",
		stderr: "inherit",
	});
	const exitCode = await proc.exited;
	if (exitCode !== 0) {
		console.error(`\nsetup step "${step.label}" failed (exit ${exitCode})`);
		process.exit(exitCode || 1);
	}
});
