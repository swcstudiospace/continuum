/**
 * Environment variables of earlier releases: `OMP_X` and `PI_X` fill an unset `CONTINUUM_X`, `OMP_X`
 * winning. `./dirs` and the package index import this module first, so the current names are in place
 * before anything reads the environment. OpenMP's own `OMP_*` variables are left alone.
 */
import { BREAK, each, first, returning } from "@swcstudio/continuum-kernel/unfold";
import { ffi } from "./bun/builtin";

/** Variables the OpenMP specification defines; they configure an OpenMP runtime, not this program. */
const OPENMP_ENV_NAMES: ReadonlySet<string> = new Set([
	"OMP_AFFINITY_FORMAT",
	"OMP_ALLOCATOR",
	"OMP_AVAILABLE_DEVICES",
	"OMP_CANCELLATION",
	"OMP_DEBUG",
	"OMP_DEFAULT_DEVICE",
	"OMP_DISPLAY_AFFINITY",
	"OMP_DISPLAY_ENV",
	"OMP_DYNAMIC",
	"OMP_MAX_ACTIVE_LEVELS",
	"OMP_MAX_TASK_PRIORITY",
	"OMP_NESTED",
	"OMP_NUM_TEAMS",
	"OMP_NUM_THREADS",
	"OMP_PLACES",
	"OMP_PROC_BIND",
	"OMP_SCHEDULE",
	"OMP_STACKSIZE",
	"OMP_TARGET_OFFLOAD",
	"OMP_TEAMS_THREAD_LIMIT",
	"OMP_THREAD_LIMIT",
	"OMP_TOOL",
	"OMP_TOOL_LIBRARIES",
	"OMP_TOOL_VERBOSE_INIT",
	"OMP_WAIT_POLICY",
]);

/** Legacy prefixes, highest precedence first. */
const LEGACY_PREFIXES = ["OMP_", "PI_"] as const;

/**
 * Current names no legacy spelling may fill. `CONTINUUM_WORKTREE_DIR` was retired with the worktree
 * commands (owner ruling 2026-12-29): neither `OMP_WORKTREE_DIR` nor `PI_WORKTREE_DIR` may silently
 * re-register it.
 */
const RETIRED_CURRENT_ENV_NAMES: ReadonlySet<string> = new Set(["CONTINUUM_WORKTREE_DIR"]);

/** Set each unset `CONTINUUM_X` in `env` from its legacy spelling; returns the names it set. */
export function adoptLegacyEnv(env: Record<string, string | undefined>): string[] {
	const adopted: string[] = [];
	const names = Object.keys(env);
	each(LEGACY_PREFIXES, prefix => {
		each(names, name => {
			if (!name.startsWith(prefix) || OPENMP_ENV_NAMES.has(name)) return;
			const current = `CONTINUUM_${name.slice(prefix.length)}`;
			if (RETIRED_CURRENT_ENV_NAMES.has(current)) return;
			if (env[current] !== undefined || env[name] === undefined) return;
			env[current] = env[name];
			adopted.push(current);
		});
	});
	return adopted;
}

/**
 * Write `names` into the libc environment: Bun keeps `process.env` writes to itself, so native code
 * reading `getenv` would not see them.
 */
function setNativeEnv(names: readonly string[]): void {
	const sonames = process.platform === "darwin" ? ["libSystem.B.dylib"] : ["libc.so.6", "libc.so"];
	first(sonames, soname => {
		try {
			const libc = ffi.dlopen(soname, {
				setenv: { args: [ffi.FFIType.ptr, ffi.FFIType.ptr, ffi.FFIType.i32], returns: ffi.FFIType.i32 },
			}) as { symbols: { setenv(...args: unknown[]): number }; close(): void };
			try {
				each(names, name => {
					const key = Buffer.from(`${name}\0`, "utf8");
					const value = Buffer.from(`${process.env[name]}\0`, "utf8");
					libc.symbols.setenv(ffi.ptr(key), ffi.ptr(value), 1);
				});
			} finally {
				libc.close();
			}
			return returning(BREAK);
		} catch {
			// bun:ffi unavailable or this soname missing; try the next candidate.
		}
	});
}

const adopted = adoptLegacyEnv(process.env);
if (adopted.length > 0 && process.platform !== "win32" && ffi.isAvailable) setNativeEnv(adopted);
