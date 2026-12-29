/**
 * Centralized path helpers for continuum config directories.
 *
 * Uses CONTINUUM_CONFIG_DIR (default ".continuum") for the config root and
 * CONTINUUM_CODING_AGENT_DIR to override the agent directory.
 *
 * The home config root is governed by the layout marker (`layout.json`, see
 * {@link ensureContinuumLayoutMigration}): while no valid marker exists and a
 * legacy root (`~/.omp`) is present, the home root resolves to the legacy
 * root; the staged-copy migration moves the legacy tree into the current
 * root and writes the marker that flips resolution. Project-local roots keep
 * the existence-based {@link resolveConfigDirName} semantics.
 *
 * On Linux, if XDG_DATA_HOME / XDG_STATE_HOME / XDG_CACHE_HOME environment
 * variables are set, paths are redirected to XDG-compliant locations under
 * $XDG_*_HOME/continuum/. This requires running `continuum config migrate` first to
 * move data to the new locations. No filesystem existence checks are performed
 * — if the env var is set, continuum trusts that the migration has been done.
 */

// Side effect, ahead of every import that reads the environment: imports legacy OMP_/PI_ variables. rename:keep
import "./legacy-env";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isMainThread } from "node:worker_threads";
import { expandWindowsLongPath } from "@swcstudio/continuum-natives/path";
import packageJson from "../package.json" with { type: "json" };
import { isEnoent, isEnotdir } from "./fs-error";
import { isBunTestRuntime } from "./test-runtime";
import { BREAK, each, first, iterate } from "@swcstudio/continuum-kernel/unfold";

/** The command users run, and the compiled binary's name. */
export const CLI_NAME: string = "continuum";
/** On-disk identity (XDG directory, log file names). */
export const STORAGE_NAME: string = "continuum";
/** {@link STORAGE_NAME} of earlier releases: its XDG directory stays in use while no current one exists. */
export const LEGACY_STORAGE_NAME: string = "omp"; // rename:keep

/** Public homepage that inference gateways (OpenRouter, Vercel AI Gateway) credit continuum traffic to. */
export const APP_URL: string = "https://swcstudiospace.github.io/continuum/";
/** Name those gateways show for the traffic, paired with {@link APP_URL}. */
export const APP_TITLE: string = "Continuum";

/** Config directory name. */
export const CONFIG_DIR_NAME: string = ".continuum";
/** {@link CONFIG_DIR_NAME} of earlier releases: stays in use while no current directory exists. */
export const LEGACY_CONFIG_DIR_NAME: string = ".omp"; // rename:keep

/**
 * The config directory name in force under `base` (a project directory, or the home outside
 * {@link getConfigDirName}): the current name when that directory exists, else an existing legacy
 * one, else the current name. Nothing is moved. The home root itself is marker-governed instead —
 * see {@link resolveHomeConfigDirName}.
 */
export function resolveConfigDirName(base: string): string {
	if (fs.existsSync(path.join(base, CONFIG_DIR_NAME))) return CONFIG_DIR_NAME;
	return fs.existsSync(path.join(base, LEGACY_CONFIG_DIR_NAME)) ? LEGACY_CONFIG_DIR_NAME : CONFIG_DIR_NAME;
}

/** The app directory under an XDG base: the current name, or the legacy one while only that exists. */
export function resolveStorageRoot(xdgHome: string): string {
	const current = path.join(xdgHome, STORAGE_NAME);
	if (fs.existsSync(current)) return current;
	const legacy = path.join(xdgHome, LEGACY_STORAGE_NAME);
	return fs.existsSync(legacy) ? legacy : current;
}

/** Ordered main settings filenames: canonical write target first, legacy-compatible YAML fallback second. */
export const MAIN_CONFIG_FILENAMES = ["config.yml", "config.yaml"] as const;

/** Version (e.g. "1.0.0") */
export const VERSION: string = packageJson.version;

/** Default User-Agent header string (e.g. "continuum/17.2.12") */
export const USER_AGENT = `continuum/${VERSION}`;

/** Google attributes plan traffic, and Stencil its requests, by upstream's name. */
export const PARTNER_USER_AGENT = `omp/${VERSION}`; // rename:keep

/**
 * The client Stencil sees: {@link PARTNER_USER_AGENT} with its platform in release-asset naming,
 * `<name>/<version> (<os>-<arch>)`.
 */
export const CLIENT_IDENTITY = `${PARTNER_USER_AGENT} (${process.platform === "win32" ? "windows" : process.platform}-${process.arch})`;

/** Minimum Bun version */
export const MIN_BUN_VERSION: string = packageJson.engines.bun.replace(/[^0-9.]/g, "");

const PROFILE_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
/** The profile variable and its legacy spellings. Clearing clears all, so no child re-imports a stale one. */
const PROFILE_ENV_KEYS = [
	"CONTINUUM_PROFILE",
	"OMP_PROFILE", // rename:keep
	"PI_PROFILE", // rename:keep
] as const;
/** The agent dir override and its legacy spellings, cleared together for the same reason. */
const CODING_AGENT_DIR_ENV_KEYS = [
	"CONTINUUM_CODING_AGENT_DIR",
	"OMP_CODING_AGENT_DIR", // rename:keep
	"PI_CODING_AGENT_DIR", // rename:keep
] as const;

/**
 * Names Windows treats as reserved device aliases. Matches the basename
 * itself as well as any `BASENAME.<anything>` form, because Windows reserves
 * `CON.foo`/`PRN.txt`/etc. too — using them as a profile name would let
 * `setProfile` accept the input only for directory creation to fail later
 * with a confusing `ENOENT`/`EINVAL`. Case-insensitive: NTFS treats `CON`
 * and `con` identically.
 */
const WINDOWS_RESERVED_BASENAME_RE = /^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?$/i;

/**
 * Whether `name` is a Windows reserved device name (`CON`, `PRN`, `AUX`, `NUL`,
 * `COM0`-`COM9`, `LPT0`-`LPT9`). Windows reserves these in any letter case, also
 * with an extension (`con.txt`), so no file or folder can take such a name.
 */
export function isWindowsReservedBasename(name: string): boolean {
	return WINDOWS_RESERVED_BASENAME_RE.test(name);
}

/**
 * Normalize and validate a profile name. Returns `undefined` for the implicit
 * default (empty string, whitespace, or the explicit "default" sentinel) and
 * throws for syntactically invalid or platform-reserved names.
 *
 * Exported so consumers of `@swcstudio/continuum-utils/dirs` (CLI bootstrap, tests,
 * downstream tools) can validate user input without re-deriving the rules.
 */
export function normalizeProfileName(profile: string | undefined): string | undefined {
	const normalized = profile?.trim();
	if (!normalized || normalized === "default") return undefined;
	if (
		normalized === "." ||
		normalized === ".." ||
		normalized.endsWith(".") ||
		!PROFILE_NAME_RE.test(normalized) ||
		isWindowsReservedBasename(normalized)
	) {
		throw new Error(
			`Invalid Continuum profile "${profile}". Profile names must match ${PROFILE_NAME_RE.source}, ` +
				`cannot be "." or "..", cannot end with ".", and cannot be a Windows reserved device name ` +
				`(CON, PRN, AUX, NUL, COM0-9, LPT0-9, or any of those with an extension).`,
		);
	}
	return normalized;
}

function getProfileFromEnv(): string | undefined {
	return normalizeProfileName(process.env.CONTINUUM_PROFILE);
}

/**
 * Module-load profile resolution. Unlike {@link getProfileFromEnv}, an invalid
 * CONTINUUM_PROFILE/CONTINUUM_PROFILE value does NOT throw here — a bad env var must not
 * crash a bare `import` of this module with an uncaught stack trace before the
 * CLI's error handling is in scope. The default profile is used instead; the
 * CLI re-validates the env (see `runCli` in coding-agent/src/cli.ts) so the
 * user still gets a clean "Invalid Continuum profile" message.
 */
function readProfileFromEnvSafe(): string | undefined {
	try {
		return getProfileFromEnv();
	} catch {
		return undefined;
	}
}

/**
 * Resolve a config-dir override value against `base`: an absolute value is honoured as-is
 * (`path.resolve` semantics, matching the agent-dir override in {@link DirResolver}), while a
 * bare name or relative path joins onto `base`. Joining an absolute value onto `base` instead
 * produced a nonsense nested path under home (the W1 nested-path anomaly).
 */
export function resolveConfigRootPath(base: string, nameOrPath: string): string {
	return path.isAbsolute(nameOrPath) ? path.resolve(nameOrPath) : path.join(base, nameOrPath);
}

/** Profile-independent config root (~/.continuum), shared by every continuum profile. */
export function getBaseConfigRoot(): string {
	return resolveConfigRootPath(os.homedir(), getConfigDirName());
}

function getProfileConfigRoot(profile: string | undefined): string {
	const root = getBaseConfigRoot();
	return profile ? path.join(root, "profiles", profile) : root;
}

function readPiProfileFromEnvSafe(): string | undefined {
	try {
		return normalizeProfileName(process.env.PI_PROFILE); // rename:keep
	} catch {
		return undefined;
	}
}

function getProfileAgentDir(profile: string): string {
	return path.join(getProfileConfigRoot(profile), "agent");
}

function isProfileDerivedAgentDir(profile: string | undefined, agentDirEnv: string | undefined): boolean {
	return profile !== undefined && agentDirEnv === getProfileAgentDir(profile);
}
// =============================================================================
// Project directory
// =============================================================================

/**
 * On macOS, strip /private prefix only when both paths resolve to the same location.
 * This preserves aliases like /private/tmp -> /tmp without rewriting unrelated paths.
 */
function standardizeMacOSPath(p: string): string {
	if (process.platform !== "darwin" || !p.startsWith("/private/")) return p;
	const stripped = p.slice("/private".length);
	try {
		if (fs.realpathSync(p) === fs.realpathSync(stripped)) {
			return stripped;
		}
	} catch {}
	return p;
}

/** Keep the current directory's spelling while expanding Windows 8.3 aliases. */
function standardizeProjectPath(p: string): string {
	return process.platform === "win32" ? expandWindowsLongPath(p) : standardizeMacOSPath(p);
}

export interface EquivalentPathOptions {
	/**
	 * Resolve a path that does not exist yet through its deepest existing ancestor, keeping the
	 * missing suffix, so a symlinked parent canonicalizes the same before and after the path appears.
	 */
	throughMissing?: boolean;
	/**
	 * With `throughMissing`, a memo shared across calls, keyed by resolved input path. Every resolved
	 * path and missing-path ancestor lands in it, so a bulk scan resolves each shared directory once.
	 * Valid only while the paths it holds do not change: create one per scan.
	 */
	cache?: Map<string, string>;
}

/**
 * Drop the Windows extended-length prefix (`\\?\C:\x` → `C:\x`, `\\?\UNC\host\share` → `\\host\share`),
 * so prefixed and plain spellings of one path agree. Other device paths (`\\?\Volume{…}\x`) have no plain
 * spelling and stay as they are. Identity off Windows, where the prefix means nothing.
 */
export function stripWindowsExtendedLengthPrefix(inputPath: string): string {
	if (process.platform !== "win32" || !inputPath.startsWith("\\\\?\\")) return inputPath;
	const rest = inputPath.slice(4);
	if (/^[a-z]:/i.test(rest)) return rest;
	return /^unc\\/i.test(rest) ? `\\\\${rest.slice(4)}` : inputPath;
}

export function resolveEquivalentPath(inputPath: string, options?: EquivalentPathOptions): string {
	const resolvedPath = path.resolve(stripWindowsExtendedLengthPrefix(inputPath));
	if (options?.throughMissing) return resolveThroughMissing(resolvedPath, options.cache);
	try {
		return canonicalPath(resolvedPath);
	} catch {
		return resolvedPath;
	}
}

/** `realpathSync` plus Windows 8.3 expansion, which `realpathSync` leaves in place; throws on a missing path. */
function canonicalPath(resolvedPath: string): string {
	return expandWindowsLongPath(fs.realpathSync(resolvedPath));
}

/** Resolve a missing path through its deepest existing ancestor, keeping the missing suffix. */
function resolveThroughMissing(resolvedPath: string, cache: Map<string, string> | undefined): string {
	let result = cache?.get(resolvedPath);
	if (result !== undefined) return result;
	try {
		result = canonicalPath(resolvedPath);
	} catch {
		const parent = path.dirname(resolvedPath);
		// Only an existing path can be expanded, so the missing leaf joins after its ancestor's expansion.
		result =
			parent === resolvedPath
				? resolvedPath
				: path.join(resolveThroughMissing(parent, cache), path.basename(resolvedPath));
	}
	cache?.set(resolvedPath, result);
	return result;
}

function comparablePath(inputPath: string, options?: EquivalentPathOptions): string {
	const resolvedPath = resolveEquivalentPath(inputPath, options);
	return process.platform === "win32" ? resolvedPath.toLowerCase() : resolvedPath;
}

export function normalizePathForComparison(inputPath: string): string {
	return comparablePath(inputPath);
}

/**
 * Compare paths already normalized by {@link normalizePathForComparison}.
 *
 * Returns the relative path (an empty string when the paths are equal), or
 * `null` when the candidate is outside the root. Callers classifying one
 * candidate against several static roots can normalize each side once and
 * reuse the public helpers' containment semantics without repeating realpath
 * work.
 *
 * The comparison itself is lexical: it never resolves symlinks. Callers that
 * want a purely lexical check may pass `path.resolve()`d paths instead, as long
 * as both sides are prepared the same way.
 */
export function relativePathWithinNormalizedRoot(normalizedRoot: string, normalizedCandidate: string): string | null {
	const relative = path.relative(normalizedRoot, normalizedCandidate);
	// `..name` is a child; only a `..` segment leaves the root.
	if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
	return relative;
}

/**
 * Lexical containment: `candidate` is `root` itself or below it. Symlinks are not resolved; the
 * comparison is `path.relative`'s, so it follows the platform (case-insensitive on Windows).
 * Callers resolve or normalize both sides first. Use {@link pathIsWithin} to compare through
 * symlinks.
 */
export function pathIsWithinLexical(root: string, candidate: string): boolean {
	return relativePathWithinNormalizedRoot(root, candidate) !== null;
}

/** `options` apply to `candidate` only. */
export function pathIsWithin(root: string, candidate: string, options?: EquivalentPathOptions): boolean {
	const normalizedRoot = normalizePathForComparison(root);
	const normalizedCandidate = comparablePath(candidate, options);
	return relativePathWithinNormalizedRoot(normalizedRoot, normalizedCandidate) !== null;
}

export function relativePathWithinRoot(root: string, candidate: string): string | null {
	const normalizedRoot = normalizePathForComparison(root);
	const normalizedCandidate = normalizePathForComparison(candidate);
	return relativePathWithinNormalizedRoot(normalizedRoot, normalizedCandidate) || null;
}

let projectDir: string | undefined;

/** Get the project directory. */
export function getProjectDir(): string {
	if (projectDir === undefined) {
		let cwd: string | undefined;
		try {
			cwd = process.cwd();
		} catch {
			const candidates = [process.env.PWD, os.homedir(), os.tmpdir()];
			first(candidates, candidate => {
				if (!candidate || !path.isAbsolute(candidate)) return;
				try {
					process.chdir(candidate);
					cwd = candidate;
					return BREAK;
				} catch {}
			});
			if (cwd === undefined) {
				throw new Error("Unable to determine an accessible working directory");
			}
		}
		// Normalize outside the fallback: a native-addon failure is not an inaccessible cwd,
		// and must surface as itself instead of relocating the process.
		projectDir = standardizeProjectPath(cwd);
	}
	return projectDir;
}

/** Set the project directory. Only the main thread may change the process's OS cwd. */
export function setProjectDir(dir: string): void {
	const resolved = standardizeProjectPath(path.resolve(dir));
	if (isMainThread) process.chdir(resolved);
	projectDir = resolved;
}

/** Reset the cached project directory (test seam). */
export function __resetProjectDirCacheForTests(): void {
	projectDir = undefined;
}

/** Whether a path is absent or not a directory; `strict` propagates non-missing stat failures. */
export async function directoryIsMissing(dir: string, options?: { strict?: boolean }): Promise<boolean> {
	try {
		return !(await fs.promises.stat(dir)).isDirectory();
	} catch (error) {
		if (isEnoent(error) || isEnotdir(error)) return true;
		if (options?.strict) throw error;
		return false;
	}
}

/** Whether a path is an existing directory; `strict` propagates non-missing stat failures. */
export async function directoryExists(dir: string, options?: { strict?: boolean }): Promise<boolean> {
	try {
		return (await fs.promises.stat(dir)).isDirectory();
	} catch (error) {
		if (options?.strict && !isEnoent(error) && !isEnotdir(error)) throw error;
		return false;
	}
}

/**
 * Whether `dir` both exists and can be entered. POSIX `stat` succeeds for a
 * directory whose own search/execute permission is denied (it only needs
 * +x on the parent chain), so existence alone does not imply `chdir` works.
 * Callers that adopt a directory as a working directory must check this
 * rather than {@link directoryExists} alone.
 */
export async function directoryIsEnterable(dir: string): Promise<boolean> {
	try {
		const [stats] = await Promise.all([fs.promises.stat(dir), fs.promises.access(dir, fs.constants.X_OK)]);
		return stats.isDirectory();
	} catch {
		return false;
	}
}

/** Whether `dir` is enterable, synchronous variant. See {@link directoryIsEnterable}. */
export function directoryIsEnterableSync(dir: string): boolean {
	try {
		fs.accessSync(dir, fs.constants.X_OK);
		return fs.statSync(dir).isDirectory();
	} catch {
		return false;
	}
}

/**
 * `dir` (default: the project directory) when it is enterable, otherwise the
 * project directory, otherwise the home directory. Used by spawns that must
 * preserve directory-relative behavior when healthy but still start after the
 * directory was removed (e.g. a deleted worktree).
 */
export function getSafeProjectCwd(dir?: string): string {
	if (dir !== undefined && directoryIsEnterableSync(dir)) return dir;
	try {
		const projectDir = getProjectDir();
		if (directoryIsEnterableSync(projectDir)) return projectDir;
	} catch {}
	return os.homedir();
}

/** The home config dir name, decided once per home so a directory created later cannot switch roots. */
let homeConfigDir: { home: string; name: string } | undefined;

/**
 * The home config dir name when no override is set, governed by the layout marker: the current
 * name once a valid {@link LAYOUT_FILE_NAME} marker exists in the current root; the legacy name
 * while no valid marker exists and a legacy root is present (migration pending — mere existence
 * of the current root does not flip resolution); the current name otherwise. A marker written by
 * a newer build is a hard stop, never a silent downgrade.
 */
function resolveHomeConfigDirName(home: string): string {
	const currentRoot = path.join(home, CONFIG_DIR_NAME);
	const layout = readContinuumLayout(currentRoot);
	if (layout.status === "valid") return CONFIG_DIR_NAME;
	if (layout.status === "newer") throw newerLayoutError(currentRoot, layout.layoutVersion);
	return fs.existsSync(path.join(home, LEGACY_CONFIG_DIR_NAME)) ? LEGACY_CONFIG_DIR_NAME : CONFIG_DIR_NAME;
}

/** Get the config directory name relative to home (the CONTINUUM_CONFIG_DIR override, else the marker-governed home name). */
export function getConfigDirName(): string {
	const override = process.env.CONTINUUM_CONFIG_DIR;
	if (override) return override;
	const home = os.homedir();
	if (homeConfigDir?.home !== home) homeConfigDir = { home, name: resolveHomeConfigDirName(home) };
	return homeConfigDir.name;
}

// =============================================================================
// Layout migration — staged copy from the legacy config root
// =============================================================================

/** The layout version this build writes and understands. */
export const LAYOUT_VERSION = 1;
/** Completion marker file at the config root; its valid presence is what flips resolution to the current root. */
export const LAYOUT_FILE_NAME = "layout.json";
/** Append-only migration log kept inside the new root. */
export const MIGRATION_LOG_FILE_NAME = "migration.log";
/** Staging directory prefix inside the new root (suffixed with the migrating process id); a copy lands here first and is never read as live state. */
export const MIGRATION_STAGING_DIR_NAME = ".staging";
/** The migration lock's name inside the new root; the lock implementation appends `.lock`. */
export const MIGRATION_LOCK_NAME = "migration";

/**
 * Top-level legacy sublocations that are never copied: `wt/` because the worktree commands are
 * retired (owner ruling, 2026-12-29), `run/` because it is the live daemon's sockets, tokens,
 * claim files and caches, which a new daemon recreates and must not adopt from a running one.
 */
const UNCOPIED_SUBDIRS: Readonly<Record<string, string>> = {
	wt: "retired location: wt/ present in the legacy root; not copied (worktree commands retired, owner ruling 2026-12-29)",
	run: "runtime location: run/ present in the legacy root; not copied (daemon state is recreated)",
};
/** Files whose owner only appends, so a copy taken while they grow is a valid prefix. */
const APPEND_ONLY_FILE = /\.(?:jsonl|log)$/;
/** Candidate SQLite stores; the file header decides. */
const DATABASE_FILE = /\.(?:db|sqlite|sqlite3)$/;
const DATABASE_SIDECARS = ["-wal", "-shm", "-journal"];
/** Chromium's single-instance locks name a live process; carried over they would lock the profile. */
const BROWSER_LOCK_FILE = /^Singleton(?:Cookie|Lock|Socket)$/;

/** The completion marker written at the config root when a layout is in place. */
export interface ContinuumLayout {
	readonly layoutVersion: number;
	/** Absolute legacy root the tree was copied from, or `null` when there was no legacy root. */
	readonly migratedFrom: string | null;
	readonly completedAt: string;
	/** Files found in the legacy source tree (0 for a fresh layout or an empty legacy root). */
	readonly sourceFileCount: number;
}

/** Outcome of reading a {@link ContinuumLayout} marker. */
export type ContinuumLayoutRead =
	| { readonly status: "valid"; readonly layout: ContinuumLayout }
	| { readonly status: "absent" }
	| { readonly status: "invalid"; readonly reason: string }
	| { readonly status: "newer"; readonly layoutVersion: number };

function newerLayoutError(configRoot: string, layoutVersion: number): Error {
	return new Error(
		`Continuum layout version ${layoutVersion} at ${path.join(configRoot, LAYOUT_FILE_NAME)} is newer than this build supports (${LAYOUT_VERSION}). Upgrade Continuum; refusing to run against a layout it does not understand.`,
	);
}

/** Read and validate the layout marker at `configRoot`. A newer layout version is reported, never accepted. */
export function readContinuumLayout(configRoot: string): ContinuumLayoutRead {
	let raw: string;
	try {
		raw = fs.readFileSync(path.join(configRoot, LAYOUT_FILE_NAME), "utf8");
	} catch (error) {
		return isEnoent(error) || isEnotdir(error)
			? { status: "absent" }
			: { status: "invalid", reason: `unreadable (${(error as Error).message})` };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { status: "invalid", reason: "not JSON" };
	}
	if (typeof parsed !== "object" || parsed === null) return { status: "invalid", reason: "not an object" };
	const record = parsed as Record<string, unknown>;
	const version = record.layoutVersion;
	if (typeof version !== "number" || !Number.isInteger(version)) {
		return { status: "invalid", reason: "layoutVersion is not an integer" };
	}
	if (version > LAYOUT_VERSION) return { status: "newer", layoutVersion: version };
	if (version !== LAYOUT_VERSION) return { status: "invalid", reason: `unsupported layoutVersion ${version}` };
	const migratedFrom = record.migratedFrom;
	if (migratedFrom !== null && typeof migratedFrom !== "string") {
		return { status: "invalid", reason: "migratedFrom is not a string or null" };
	}
	const completedAt = record.completedAt;
	if (typeof completedAt !== "string" || completedAt.length === 0) {
		return { status: "invalid", reason: "completedAt is not a non-empty string" };
	}
	const sourceFileCount = record.sourceFileCount;
	if (typeof sourceFileCount !== "number" || !Number.isInteger(sourceFileCount) || sourceFileCount < 0) {
		return { status: "invalid", reason: "sourceFileCount is not a non-negative integer" };
	}
	return {
		status: "valid",
		layout: { layoutVersion: version, migratedFrom, completedAt, sourceFileCount },
	};
}

/**
 * Named state sublocations (REGISTER class B3) whose relative names carry over unchanged in the
 * new root. One missing from the legacy tree is created empty in the new root and logged as
 * absent-in-legacy. `wt/` is deliberately absent; see {@link UNCOPIED_SUBDIRS}.
 */
export const KNOWN_LAYOUT_SUBDIRS: readonly string[] = [
	"agent",
	"profiles",
	"logs",
	"plugins",
	"cache",
	"reports",
	"debug",
	"update",
	"security",
	"autoresearch",
	"remote",
	"ssh-control",
	"remote-host",
	"python-env",
	"ghidra",
	"antigravity-cli",
	"puppeteer",
	"browser-relay",
	"browser-profiles",
	"webcache",
	"run",
	path.join("agent", "sessions"),
	path.join("agent", "blobs"),
	path.join("agent", "themes"),
	path.join("agent", "commands"),
	path.join("agent", "prompts"),
	path.join("agent", "skills"),
	path.join("agent", "modules"),
	path.join("agent", "memories"),
	path.join("agent", "terminal-sessions"),
	path.join("agent", "custom-session-files"),
	path.join("agent", "perf"),
	path.join("agent", "cache"),
];

type LayoutEntryKind = "directory" | "file" | "symlink" | "other";

interface LayoutTreeEntry {
	readonly relativePath: string;
	readonly size: number;
	readonly kind: LayoutEntryKind;
	/** Symlink entries only: the target the link is recreated with in the new root. */
	readonly linkTarget?: string;
	/** Symlink entries only: whether the link resolves to a directory (Windows link type). */
	readonly linksToDirectory?: boolean;
}

/** Collect every entry under `root` (recursive; a symlinked directory is an entry, never descended into). `prune` drops a subtree by relative path before it is recorded or descended into. */
function collectTreeEntries(
	root: string,
	relative: string,
	out: LayoutTreeEntry[],
	prune?: (relativePath: string) => boolean,
): void {
	let names: fs.Dirent[];
	try {
		names = fs.readdirSync(path.join(root, relative), { withFileTypes: true });
	} catch (error) {
		// A directory its owner removed mid-walk is simply no longer part of the tree.
		if (relative && isEnoent(error)) return;
		throw error;
	}
	each(names, entry => {
		const child = relative ? path.join(relative, entry.name) : entry.name;
		if (prune?.(child)) return;
		const stat = fs.lstatSync(path.join(root, child), { throwIfNoEntry: false });
		if (!stat) return;
		if (stat.isDirectory()) {
			out.push({ relativePath: child, size: 0, kind: "directory" });
			collectTreeEntries(root, child, out, prune);
		} else if (stat.isSymbolicLink()) {
			out.push({ relativePath: child, size: stat.size, kind: "symlink" });
		} else if (stat.isFile()) {
			out.push({ relativePath: child, size: stat.size, kind: "file" });
		} else {
			out.push({ relativePath: child, size: stat.size, kind: "other" });
		}
	});
}

function treeEntries(root: string, prune?: (relativePath: string) => boolean): LayoutTreeEntry[] {
	const out: LayoutTreeEntry[] = [];
	collectTreeEntries(root, "", out, prune);
	return out;
}

/**
 * The first component of `relative` under `root` that is itself a symlink, if any. Promotion
 * never writes through one: a symlinked directory planted in a pre-created new root must not
 * redirect migrated files outside the config root.
 */
function firstSymlinkedComponent(root: string, relative: string): string | undefined {
	const segments = relative.split(path.sep);
	return first(segments, (_segment, index) => {
		const prefix = segments.slice(0, index + 1).join(path.sep);
		const stat = fs.lstatSync(path.join(root, prefix), { throwIfNoEntry: false });
		return stat?.isSymbolicLink() ? prefix : undefined;
	});
}

/** Remove the staging area without ever following a planted symlink at its own path. */
function clearStaging(staging: string): void {
	const stat = fs.lstatSync(staging, { throwIfNoEntry: false });
	if (!stat) return;
	if (stat.isSymbolicLink() || !stat.isDirectory()) {
		fs.unlinkSync(staging);
		return;
	}
	fs.rmSync(staging, { recursive: true, force: true });
}

/**
 * Remove staging areas left by finished attempts (an unsuffixed one, or a per-process one
 * whose process is gone). A live process's staging is left alone: concurrent first launches
 * stage independently and reconcile at promotion, where identical verified contents make a
 * lost race a duplicate write of the same bytes, never a corruption.
 */
function sweepStaleStaging(configRoot: string, log: (message: string) => void): void {
	each(fs.readdirSync(configRoot), name => {
		if (name !== MIGRATION_STAGING_DIR_NAME && !name.startsWith(`${MIGRATION_STAGING_DIR_NAME}-`)) return;
		if (name !== MIGRATION_STAGING_DIR_NAME) {
			const pid = Number(name.slice(MIGRATION_STAGING_DIR_NAME.length + 1));
			if (Number.isInteger(pid) && pid > 0) {
				let alive = false;
				try {
					process.kill(pid, 0);
					alive = true;
				} catch {}
				if (alive) return;
			}
		}
		clearStaging(path.join(configRoot, name));
		log(`cleared stale staging area: ${name}`);
	});
}

function isDirectory(target: string): boolean {
	return fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

/** SHA-256 of a file's first `length` bytes, read in 1 MiB chunks so a multi-GB legacy file never loads whole into memory. */
function hashFileContents(file: string, length?: number): string {
	const hash = createHash("sha256");
	const fd = fs.openSync(file, "r");
	try {
		const size = Math.min(fs.fstatSync(fd).size, length ?? Number.MAX_SAFE_INTEGER);
		const buffer = Buffer.allocUnsafe(1024 * 1024);
		iterate(
			0,
			offset => offset < size,
			offset => offset + buffer.length,
			offset => {
				const read = fs.readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
				hash.update(buffer.subarray(0, read));
			},
		);
	} finally {
		fs.closeSync(fd);
	}
	return hash.digest("hex");
}

function writeLayoutMarker(configRoot: string, migratedFrom: string | null, sourceFileCount: number): ContinuumLayout {
	const layout: ContinuumLayout = {
		layoutVersion: LAYOUT_VERSION,
		migratedFrom,
		completedAt: new Date().toISOString(),
		sourceFileCount,
	};
	const pending = path.join(configRoot, `${LAYOUT_FILE_NAME}.tmp-${process.pid}`);
	// The pending path is predictable, so a planted symlink there is unlinked first and
	// the write is exclusive: the marker never lands outside the config root.
	if (fs.lstatSync(pending, { throwIfNoEntry: false })) fs.unlinkSync(pending);
	fs.writeFileSync(pending, `${JSON.stringify(layout, null, 2)}\n`, { flag: "wx" });
	fs.renameSync(pending, path.join(configRoot, LAYOUT_FILE_NAME));
	return layout;
}

function appendMigrationLog(configRoot: string, lines: readonly string[]): void {
	fs.mkdirSync(configRoot, { recursive: true });
	const logPath = path.join(configRoot, MIGRATION_LOG_FILE_NAME);
	// A planted symlink at the log path is unlinked, never followed: the log is the
	// migration's own record and only ever lands inside the config root.
	if (fs.lstatSync(logPath, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(logPath);
	fs.appendFileSync(logPath, `${lines.join("\n")}\n`);
}

/** Create each known sublocation under `configRoot`; returns the ones absent from `legacyRelatives`. */
function ensureKnownSubdirs(
	configRoot: string,
	legacyRelatives: ReadonlySet<string> | undefined,
	log: (message: string) => void,
): string[] {
	const absent: string[] = [];
	each(KNOWN_LAYOUT_SUBDIRS, subdir => {
		const linked = firstSymlinkedComponent(configRoot, subdir);
		if (linked !== undefined) {
			log(`symlinked sublocation: ${linked} is a symlink in the new root; not created or followed`);
			return;
		}
		fs.mkdirSync(path.join(configRoot, subdir), { recursive: true });
		if (legacyRelatives && !legacyRelatives.has(subdir)) {
			absent.push(subdir);
			log(`absent-in-legacy: ${subdir} (created empty)`);
		}
	});
	return absent;
}

function isSqliteDatabase(file: string): boolean {
	const header = Buffer.alloc(16);
	let fd: number | undefined;
	try {
		fd = fs.openSync(file, "r");
		fs.readSync(fd, header, 0, header.length, 0);
	} catch {
		return false;
	} finally {
		if (fd !== undefined) fs.closeSync(fd);
	}
	return header.toString("latin1") === "SQLite format 3\0";
}

/** Copy one classified entry into staging; `false` when its owner removed it first. */
function stageEntry(source: string, staged: string, entry: LayoutTreeEntry): boolean {
	fs.mkdirSync(path.dirname(staged), { recursive: true });
	if (entry.linkTarget !== undefined) {
		try {
			fs.symlinkSync(entry.linkTarget, staged, entry.linksToDirectory ? "junction" : "file");
		} catch (error) {
			// Windows without the symlink privilege: a file link degrades to its contents.
			if (entry.linksToDirectory) throw error;
			fs.cpSync(source, staged, { dereference: true });
		}
		return true;
	}
	try {
		fs.cpSync(source, staged, { force: true });
		return true;
	} catch (error) {
		if (isEnoent(error) && !fs.lstatSync(source, { throwIfNoEntry: false })) return false;
		throw error;
	}
}

/**
 * Whether the staged copy matches its live source. A source removed since the copy keeps the
 * staged bytes; an append-only source may have grown past them; anything else must match.
 */
function stagedMatches(source: string, staged: string, scannedSize: number, hashed: boolean): boolean {
	try {
		const current = fs.statSync(source).size;
		const copied = fs.statSync(staged).size;
		const sizeMatches = APPEND_ONLY_FILE.test(source)
			? copied >= scannedSize && copied <= current
			: copied === current;
		if (!sizeMatches) return false;
		return !hashed || hashFileContents(source, copied) === hashFileContents(staged);
	} catch (error) {
		if (isEnoent(error) && fs.existsSync(staged)) return true;
		throw error;
	}
}

/** An exclusive lease on the migration, held for the duration of one attempt. */
export interface ContinuumMigrationLease {
	release(): void;
}

/** Options for {@link ensureContinuumLayoutMigration}; the defaults resolve the real home layout. */
export interface ContinuumLayoutMigrationOptions {
	readonly home?: string;
	readonly configRoot?: string;
	readonly legacyRoot?: string;
	/** Take the cross-process lease for `lockTarget`; `null` while another process holds it. */
	readonly acquireLease?: (lockTarget: string) => ContinuumMigrationLease | null;
	/** Write a transactionally consistent copy of a live SQLite store to `target`; throwing falls back to a file copy. */
	readonly snapshotDatabase?: (source: string, target: string) => void;
	/** Called once, before a copy that can take minutes. */
	readonly onCopyStart?: (legacyRoot: string, configRoot: string) => void;
}

/** What one migration attempt did. An `aborted` result leaves resolution on the legacy root. */
export interface ContinuumLayoutMigrationResult {
	readonly status: "already-migrated" | "migrated" | "fresh" | "aborted" | "skipped" | "busy";
	readonly configRoot: string;
	readonly legacyRoot: string;
	readonly sourceFileCount: number;
	/** Legacy files actually promoted into the new root (conflicts excluded). */
	readonly copiedFileCount: number;
	/** Relative paths kept from the pre-existing new root instead of the legacy copy. */
	readonly conflicts: readonly string[];
	/** Known sublocations the legacy tree did not have, created empty. */
	readonly absentInLegacy: readonly string[];
	/** Legacy entries deliberately not copied: special files, browser lock links, dangling links and links into uncopied locations. */
	readonly skipped: readonly string[];
	readonly error?: string;
}

function defaultConfigRootForHome(home: string): string {
	const override = process.env.CONTINUUM_CONFIG_DIR;
	return override ? resolveConfigRootPath(home, override) : path.join(home, CONFIG_DIR_NAME);
}

/**
 * Run the staged-copy layout migration between the legacy root (`~/.omp`) and the current root
 * (`~/.continuum`), unless a valid marker already exists (a no-op then). With `acquireLease`,
 * only one process migrates at a time; the others report `busy` and stay on the legacy root.
 *
 * The legacy tree is copied into `<new root>/.staging`, verified against the live legacy files
 * (file count, per-file sizes, spot content hashes; an append-only file may have grown since,
 * and a live SQLite store is snapshotted instead), then promoted file by file: a file the new
 * root already has is never overwritten or deleted — the collision is logged as a conflict and
 * the new root's copy wins. Only then is the {@link LAYOUT_FILE_NAME} marker written. A failure
 * at any stage (an unreadable legacy file, a promotion clash, a failed marker write) aborts:
 * staging is discarded, no marker is written, resolution keeps falling back to the legacy
 * root, and the failure lands in the migration log. The legacy tree is only ever read, never
 * written. `wt/` and `run/` are not copied (see {@link UNCOPIED_SUBDIRS}). Symlinks are
 * recreated, never followed during promotion: one pointing inside the legacy tree points at the
 * same place in the new root, one pointing outside keeps its target, so linked hooks, skills and
 * plugins keep working. Promotion never writes through a symlink in the new root, and special
 * files are skipped — each is logged.
 */
export function ensureContinuumLayoutMigration(
	options: ContinuumLayoutMigrationOptions = {},
): ContinuumLayoutMigrationResult {
	const home = options.home ?? os.homedir();
	const configRoot = options.configRoot ?? defaultConfigRootForHome(home);
	const legacyRoot = options.legacyRoot ?? path.join(home, LEGACY_CONFIG_DIR_NAME);
	const base: Omit<ContinuumLayoutMigrationResult, "status" | "sourceFileCount"> = {
		configRoot,
		legacyRoot,
		copiedFileCount: 0,
		conflicts: [],
		absentInLegacy: [],
		skipped: [],
	};
	if (configRoot === legacyRoot) return { ...base, status: "skipped", sourceFileCount: 0 };

	const lines: string[] = [];
	const log = (message: string): void => {
		lines.push(`${new Date().toISOString()} ${message}`);
	};
	const flushLog = (): void => {
		try {
			appendMigrationLog(configRoot, lines);
		} catch {
			// The result object still carries the outcome when even the log cannot be written.
		}
	};
	const settle = (): void => {
		// A completed migration flips home resolution in this process too: drop the cached
		// name. Compared through resolveEquivalentPath, so a home reached via a symlink
		// (macOS /tmp, a symlinked home) still matches the root the migration wrote to.
		const defaultRoot = path.join(os.homedir(), CONFIG_DIR_NAME);
		let same = configRoot === defaultRoot;
		if (!same) {
			try {
				same = resolveEquivalentPath(configRoot) === resolveEquivalentPath(defaultRoot);
			} catch {
				same = false;
			}
		}
		if (same) homeConfigDir = undefined;
	};

	const settled = (): ContinuumLayoutMigrationResult | undefined => {
		const current = readContinuumLayout(configRoot);
		if (current.status === "newer") throw newerLayoutError(configRoot, current.layoutVersion);
		if (current.status !== "valid") return undefined;
		return { ...base, status: "already-migrated", sourceFileCount: current.layout.sourceFileCount };
	};
	const done = settled();
	if (done) return done;

	let lease: ContinuumMigrationLease | null | undefined;
	if (options.acquireLease) {
		try {
			fs.mkdirSync(configRoot, { recursive: true });
			lease = options.acquireLease(path.join(configRoot, MIGRATION_LOCK_NAME));
		} catch (error) {
			log(`migration lease unavailable (${(error as Error).message}); migrating without it`);
		}
		if (lease === null) return { ...base, status: "busy", sourceFileCount: 0 };
	}
	try {
		// Another process may have finished between the first read and the lease.
		return settled() ?? migrateLegacyTree(options, { base, configRoot, legacyRoot, log, flushLog, settle, lines });
	} finally {
		lease?.release();
	}
}

interface MigrationContext {
	readonly base: Omit<ContinuumLayoutMigrationResult, "status" | "sourceFileCount">;
	readonly configRoot: string;
	readonly legacyRoot: string;
	readonly log: (message: string) => void;
	readonly flushLog: () => void;
	readonly settle: () => void;
	readonly lines: readonly string[];
}

/** One migration attempt, run under the lease when there is one. */
function migrateLegacyTree(
	options: ContinuumLayoutMigrationOptions,
	{ base, configRoot, legacyRoot, log, flushLog, settle }: MigrationContext,
): ContinuumLayoutMigrationResult {
	const existing = readContinuumLayout(configRoot);
	if (existing.status === "invalid") {
		log(`existing ${LAYOUT_FILE_NAME} is invalid (${existing.reason}); treating the root as not migrated`);
	}

	if (!isDirectory(legacyRoot)) {
		// No legacy state: fresh layout, marker with no source.
		try {
			fs.mkdirSync(configRoot, { recursive: true });
			let preExisting = 0;
			try {
				preExisting = treeEntries(configRoot).filter(
					entry =>
						entry.kind === "file" &&
						entry.relativePath !== MIGRATION_LOG_FILE_NAME &&
						entry.relativePath !== `${MIGRATION_LOCK_NAME}.lock` &&
						!entry.relativePath.startsWith(`${LAYOUT_FILE_NAME}.tmp-`) &&
						!entry.relativePath.split(path.sep)[0]?.startsWith(MIGRATION_STAGING_DIR_NAME),
				).length;
			} catch {
				// A pre-created root whose scan fails still gets its fresh layout; the
				// count is advisory and reported as 0.
			}
			ensureKnownSubdirs(configRoot, undefined, log);
			const layout = writeLayoutMarker(configRoot, null, 0);
			log(
				`fresh layout: no legacy root at ${legacyRoot}; marker written (migratedFrom=null, sourceFileCount=0, pre-existing files=${preExisting}, completedAt=${layout.completedAt})`,
			);
			flushLog();
			settle();
			return { ...base, status: "fresh", sourceFileCount: 0 };
		} catch (error) {
			log(`fresh layout aborted: ${(error as Error).message}; no marker written`);
			flushLog();
			return { ...base, status: "aborted", sourceFileCount: 0, error: (error as Error).message };
		}
	}

	log(`migration started: legacy root ${legacyRoot} -> config root ${configRoot}`);
	// Uncopied locations are pruned during the walk itself: not migrated and not even
	// scanned — they stay in the legacy root, untouched.
	const pruned = new Set<string>();
	let collected: LayoutTreeEntry[];
	try {
		collected = treeEntries(legacyRoot, relative => {
			if (!Object.hasOwn(UNCOPIED_SUBDIRS, relative)) return false;
			pruned.add(relative);
			return true;
		});
	} catch (error) {
		log(`migration aborted: legacy tree unreadable (${(error as Error).message}); continuing on the legacy root`);
		flushLog();
		return { ...base, status: "aborted", sourceFileCount: 0, error: (error as Error).message };
	}
	each(pruned, subdir => log(UNCOPIED_SUBDIRS[subdir] as string));
	// Classify what may be copied. Special files (FIFOs, sockets, devices) are never copied:
	// reading one back during verification could block forever. A symlink is recreated with a
	// target that means the same from the new root; browser locks, dangling links and links
	// into uncopied locations are skipped.
	const skipped: string[] = [];
	const classified: LayoutTreeEntry[] = [];
	const skip = (relativePath: string, reason: string): void => {
		skipped.push(relativePath);
		log(`skipped ${reason}: ${relativePath}`);
	};
	each(collected, entry => {
		if (entry.kind === "other") {
			skip(entry.relativePath, "special file");
			return;
		}
		if (entry.kind !== "symlink") {
			classified.push(entry);
			return;
		}
		if (BROWSER_LOCK_FILE.test(path.basename(entry.relativePath))) {
			skip(entry.relativePath, "browser lock link");
			return;
		}
		let resolved: string;
		let target: fs.Stats;
		let realRoot: string;
		try {
			resolved = fs.realpathSync(path.join(legacyRoot, entry.relativePath));
			target = fs.statSync(resolved);
			realRoot = fs.realpathSync(legacyRoot);
		} catch {
			skip(entry.relativePath, "dangling symlink");
			return;
		}
		if (!target.isFile() && !target.isDirectory()) {
			skip(entry.relativePath, "symlink to a special file");
			return;
		}
		const inside =
			relativePathWithinNormalizedRoot(
				normalizePathForComparison(realRoot),
				normalizePathForComparison(resolved),
			) !== null;
		let linkTarget = resolved;
		if (inside) {
			const within = path.relative(realRoot, resolved);
			if (Object.hasOwn(UNCOPIED_SUBDIRS, within.split(path.sep)[0] as string)) {
				skip(entry.relativePath, "symlink into an uncopied location");
				return;
			}
			const from = path.dirname(path.join(configRoot, entry.relativePath));
			linkTarget = path.relative(from, path.join(configRoot, within)) || ".";
		}
		log(`symlink recreated: ${entry.relativePath} -> ${linkTarget}`);
		classified.push({ ...entry, linkTarget, linksToDirectory: target.isDirectory() });
	});
	let files = classified.filter(entry => entry.kind === "file");
	const legacyRelatives = new Set(classified.map(entry => entry.relativePath));

	if (classified.every(entry => entry.kind === "directory")) {
		// Empty legacy root: skip the copy, write a fresh layout that records the source.
		try {
			fs.mkdirSync(configRoot, { recursive: true });
			const absentInLegacy = ensureKnownSubdirs(configRoot, legacyRelatives, log);
			const layout = writeLayoutMarker(configRoot, legacyRoot, 0);
			log(
				`empty legacy root: marker written (migratedFrom=${legacyRoot}, sourceFileCount=0, completedAt=${layout.completedAt})`,
			);
			flushLog();
			settle();
			return { ...base, status: "migrated", sourceFileCount: 0, absentInLegacy, skipped };
		} catch (error) {
			log(`migration aborted: ${(error as Error).message}; continuing on the legacy root, no marker written`);
			flushLog();
			return { ...base, status: "aborted", sourceFileCount: 0, skipped, error: (error as Error).message };
		}
	}

	options.onCopyStart?.(legacyRoot, configRoot);
	// Staging is per-process, so two first launches in parallel never share a copy area;
	// areas left by interrupted attempts are swept and the copy restarts cleanly. Staging
	// is never read as live state.
	const staging = path.join(configRoot, `${MIGRATION_STAGING_DIR_NAME}-${process.pid}`);
	try {
		fs.mkdirSync(configRoot, { recursive: true });
		sweepStaleStaging(configRoot, log);
		// Anything already at this process's own staging path is planted or stale (this
		// process has not created it yet): remove it rather than copy through it.
		clearStaging(staging);
		fs.mkdirSync(staging, { recursive: true });
		const gone = new Set<string>();
		const snapshots = new Set<string>();
		// Live databases go first: a snapshot replaces the store and its sidecars, which
		// copied file by file could belong to different moments.
		const { snapshotDatabase } = options;
		if (snapshotDatabase) {
			each(files, entry => {
				if (!DATABASE_FILE.test(entry.relativePath)) return;
				const source = path.join(legacyRoot, entry.relativePath);
				if (!isSqliteDatabase(source)) return;
				const staged = path.join(staging, entry.relativePath);
				fs.mkdirSync(path.dirname(staged), { recursive: true });
				try {
					snapshotDatabase(source, staged);
					snapshots.add(entry.relativePath);
				} catch (error) {
					fs.rmSync(staged, { force: true });
					log(`database snapshot failed: ${entry.relativePath} (${(error as Error).message}); copying the file`);
				}
			});
		}
		const sidecars = new Set(
			[...snapshots].flatMap(database => DATABASE_SIDECARS.map(suffix => `${database}${suffix}`)),
		);
		each(classified, entry => {
			const staged = path.join(staging, entry.relativePath);
			if (entry.kind === "directory") {
				fs.mkdirSync(staged, { recursive: true });
				return;
			}
			if (snapshots.has(entry.relativePath) || sidecars.has(entry.relativePath)) return;
			if (!stageEntry(path.join(legacyRoot, entry.relativePath), staged, entry)) {
				gone.add(entry.relativePath);
				log(`removed by its owner during the copy: ${entry.relativePath}`);
			}
		});
		const absent = (entry: LayoutTreeEntry): boolean =>
			gone.has(entry.relativePath) || sidecars.has(entry.relativePath);
		files = files.filter(entry => !absent(entry));
		// Verification: the staged tree must match the live legacy files — file count,
		// per-file sizes, and a spot check of content hashes spread across the whole tree —
		// before anything is promoted. A file that changed under the copy is copied once more.
		const sampleStep = Math.max(1, Math.floor(files.length / 64));
		each(files, (entry, index) => {
			if (snapshots.has(entry.relativePath)) return;
			const source = path.join(legacyRoot, entry.relativePath);
			const staged = path.join(staging, entry.relativePath);
			const hashed = index % sampleStep === 0;
			if (stagedMatches(source, staged, entry.size, hashed)) return;
			const size = fs.statSync(source, { throwIfNoEntry: false })?.size ?? entry.size;
			stageEntry(source, staged, entry);
			if (!stagedMatches(source, staged, size, hashed)) {
				throw new Error(`verification failed: ${entry.relativePath} keeps changing or did not copy intact`);
			}
		});
		const stagedCount = treeEntries(staging).filter(entry => entry.kind === "file").length;
		const linkedCopies = classified.filter(
			entry =>
				entry.linkTarget !== undefined &&
				fs.lstatSync(path.join(staging, entry.relativePath), { throwIfNoEntry: false })?.isFile(),
		).length;
		if (stagedCount - linkedCopies !== files.length) {
			throw new Error(`verification failed: staged ${stagedCount} files, legacy has ${files.length}`);
		}
		log(`staged copy verified: ${files.length} files (${snapshots.size} database snapshots)`);
		const kept = classified.filter(entry => !absent(entry));
		classified.length = 0;
		classified.push(...kept);
	} catch (error) {
		try {
			clearStaging(staging);
		} catch {}
		log(`migration aborted: ${(error as Error).message}; continuing on the legacy root, no marker written`);
		flushLog();
		return { ...base, status: "aborted", sourceFileCount: files.length, skipped, error: (error as Error).message };
	}

	// Promotion is inside the abort contract too: a failure here (a type clash with a
	// pre-existing entry, a permission error, a failed marker write) returns `aborted`
	// instead of crashing the caller. Files already promoted stay in place — they are
	// inert while no marker exists, because resolution keeps falling back to legacy —
	// and the next launch re-runs the merge over them as conflicts.
	const conflicts: string[] = [];
	let copiedFileCount = 0;
	let absentInLegacy: string[] = [];
	try {
		// Where the new root keeps its own database, the legacy sidecars must not land beside it.
		const orphaned = new Set(
			classified
				.filter(entry => entry.kind === "file" && DATABASE_FILE.test(entry.relativePath))
				.filter(entry => fs.existsSync(path.join(configRoot, entry.relativePath)))
				.flatMap(entry => DATABASE_SIDECARS.map(suffix => `${entry.relativePath}${suffix}`)),
		);
		each(classified, entry => {
			if (orphaned.has(entry.relativePath)) {
				conflicts.push(entry.relativePath);
				log(`conflict: ${entry.relativePath} belongs to a database the new root already has; not promoted`);
				return;
			}
			const target = path.join(configRoot, entry.relativePath);
			const linked = firstSymlinkedComponent(configRoot, entry.relativePath);
			if (linked !== undefined) {
				conflicts.push(entry.relativePath);
				log(
					`conflict: ${entry.relativePath} sits at or under symlinked ${linked} in the new root; not promoted through it`,
				);
				return;
			}
			const existing = fs.lstatSync(target, { throwIfNoEntry: false });
			if (entry.kind === "directory") {
				if (existing && !existing.isDirectory()) {
					throw new Error(
						`type clash at ${entry.relativePath}: the legacy tree has a directory but the new root has a non-directory`,
					);
				}
				fs.mkdirSync(target, { recursive: true });
				return;
			}
			if (entry.relativePath === LAYOUT_FILE_NAME || entry.relativePath === MIGRATION_LOG_FILE_NAME) {
				log(`skipped legacy ${entry.relativePath}: superseded by the migration's own record`);
				return;
			}
			if (existing && entry.linkTarget !== undefined) {
				conflicts.push(entry.relativePath);
				log(`conflict: ${entry.relativePath} already exists in the new root; kept the new root's copy`);
				return;
			}
			if (existing) {
				// A same-kind collision is a merge conflict (the new root's copy wins). A
				// kind clash is not: keeping a directory where the legacy tree has a file
				// would let the marker certify a tree that silently lost that file, so
				// the migration aborts instead and legacy stays live.
				if (existing.isDirectory()) {
					throw new Error(
						`type clash at ${entry.relativePath}: the legacy tree has a file but the new root has a directory`,
					);
				}
				conflicts.push(entry.relativePath);
				log(`conflict: ${entry.relativePath} already exists in the new root; kept the new root's copy`);
				return;
			}
			fs.mkdirSync(path.dirname(target), { recursive: true });
			fs.renameSync(path.join(staging, entry.relativePath), target);
			if (entry.kind === "file") copiedFileCount += 1;
		});
		clearStaging(staging);
		absentInLegacy = ensureKnownSubdirs(configRoot, legacyRelatives, log);
		const layout = writeLayoutMarker(configRoot, legacyRoot, files.length);
		log(
			`migration complete: copied ${copiedFileCount} of ${files.length} files, ${conflicts.length} conflicts, ${absentInLegacy.length} sublocations absent-in-legacy, ${skipped.length} skipped; marker written (completedAt=${layout.completedAt})`,
		);
	} catch (error) {
		try {
			clearStaging(staging);
		} catch {}
		log(
			`migration aborted during promotion: ${(error as Error).message}; no marker written, continuing on the legacy root`,
		);
		flushLog();
		return {
			...base,
			status: "aborted",
			sourceFileCount: files.length,
			copiedFileCount,
			conflicts,
			skipped,
			error: (error as Error).message,
		};
	}
	flushLog();
	settle();
	return {
		...base,
		status: "migrated",
		sourceFileCount: files.length,
		copiedFileCount,
		conflicts,
		absentInLegacy,
		skipped,
	};
}

let layoutMigrationAttempted = false;

/**
 * Startup seam: run {@link ensureContinuumLayoutMigration} at most once per process, on the
 * main thread, never under `bun test` (suites opt in by calling the migration directly), and
 * never when a `CONTINUUM_CONFIG_DIR` override relocates the root to a non-default name — an
 * explicitly relocated root is operator-managed. Wired from the coding-agent CLI entry
 * (`runCli`, process entry only, after profile bootstrap and worker dispatch): the utils env
 * loader is imported by library and test contexts where a synchronous tree copy at import
 * time would be a side effect out of proportion to the import.
 */
export function runLayoutMigrationOnce(
	options: ContinuumLayoutMigrationOptions = {},
): ContinuumLayoutMigrationResult | undefined {
	if (layoutMigrationAttempted) return undefined;
	layoutMigrationAttempted = true;
	if (!isMainThread || isBunTestRuntime()) return undefined;
	// An override that resolves to the default root (the bare name, or an absolute path
	// naming it) still migrates; only a root genuinely relocated elsewhere is skipped.
	const override = process.env.CONTINUUM_CONFIG_DIR;
	if (override && resolveConfigRootPath(os.homedir(), override) !== path.join(os.homedir(), CONFIG_DIR_NAME)) {
		return undefined;
	}
	return ensureContinuumLayoutMigration(options);
}

/** Test-only: re-arm {@link runLayoutMigrationOnce}. */
export function __resetLayoutMigrationForTests(): void {
	layoutMigrationAttempted = false;
}

// =============================================================================
// DirResolver — cached, XDG-aware path resolution
// =============================================================================

type XdgCategory = "data" | "state" | "cache";

const WORKTREES_SUBDIR = "wt";
const REMOTE_SUBDIR = "remote";

/**
 * Resolves and caches all continuum directory paths. On Linux, when XDG environment
 * variables are set, paths are redirected under $XDG_*_HOME/continuum/. A new
 * instance is created whenever the agent directory changes, which naturally
 * invalidates all cached paths.
 */
class DirResolver {
	readonly configRoot: string;
	readonly agentDir: string;

	// Per-category base dirs. Without XDG, all three equal configRoot / agentDir.
	// With XDG on Linux, they point to $XDG_*_HOME/continuum/.
	readonly rootDirs: Readonly<Record<XdgCategory, string>>;
	readonly #agentDirs: Record<XdgCategory, string>;
	readonly baseRootDirs: Readonly<Record<XdgCategory, string>>;

	// Memoized subdirectory paths, keyed by category first: one subdir string resolves to a different base per category.
	readonly #rootCache: Record<XdgCategory | "config", Map<string, string>> = {
		config: new Map(),
		data: new Map(),
		state: new Map(),
		cache: new Map(),
	};
	readonly #agentCache: Record<XdgCategory | "config", Map<string, string>> = {
		config: new Map(),
		data: new Map(),
		state: new Map(),
		cache: new Map(),
	};

	constructor(options: { agentDirOverride?: string; profile?: string } = {}) {
		const profile = normalizeProfileName(options.profile);
		this.configRoot = getProfileConfigRoot(profile);

		const defaultAgent = path.join(this.configRoot, "agent");
		const agentDirOverride = profile ? undefined : options.agentDirOverride;
		this.agentDir = agentDirOverride ? path.resolve(agentDirOverride) : defaultAgent;
		const isDefault = this.agentDir === defaultAgent;

		// XDG is a Linux convention. On supported platforms, default profile state
		// resolves under $XDG_*_HOME/continuum once `continuum config init-xdg` has migrated
		// the user's data. Named profiles follow a stricter rule: the XDG choice
		// is keyed on the profile-specific XDG path, never the base app root.
		//
		// Why: if we consulted the base app root for named profiles too, the same
		// profile could resolve to `~/.continuum/profiles/<name>` on first activation
		// (when no $XDG_*_HOME/continuum exists yet) and then silently move to
		// `$XDG_*_HOME/continuum/profiles/<name>` the moment the base appeared, orphaning
		// the earlier state. Pinning on the profile path means a profile's location
		// is decided at first activation and stays put until the user explicitly
		// migrates it (e.g. by mkdir'ing the XDG profile dir).
		let xdgData: string | undefined;
		let xdgState: string | undefined;
		let xdgCache: string | undefined;
		const xdgPlatform = process.platform === "linux" || process.platform === "darwin";
		if (xdgPlatform && isDefault) {
			const resolveIf = (envVar: string) => {
				const value = process.env[envVar];
				if (!value) return undefined;
				try {
					const appRoot = resolveStorageRoot(value);
					if (profile) {
						const profilePath = path.join(appRoot, "profiles", profile);
						if (fs.existsSync(profilePath)) return profilePath;
						return undefined;
					}
					return fs.existsSync(appRoot) ? appRoot : undefined;
				} catch {}
				return undefined;
			};
			xdgData = resolveIf("XDG_DATA_HOME");
			xdgState = resolveIf("XDG_STATE_HOME");
			xdgCache = resolveIf("XDG_CACHE_HOME");
		}

		// XDG choice for machine-global paths (daemon scopes shared by every
		// process): keyed only on the base app root, independent of both the
		// profile and any agent-dir override, so every continuum process on the machine
		// agrees on one location. These hold process-scoped runtime state
		// (sockets, tokens), so there is no migration to protect.
		const resolveBase = (envVar: string) => {
			if (!xdgPlatform) return undefined;
			const value = process.env[envVar];
			if (!value) return undefined;
			try {
				const appRoot = resolveStorageRoot(value);
				return fs.existsSync(appRoot) ? appRoot : undefined;
			} catch {}
			return undefined;
		};

		this.rootDirs = {
			data: xdgData ?? this.configRoot,
			state: xdgState ?? this.configRoot,
			cache: xdgCache ?? this.configRoot,
		};
		// XDG flattens the agent/ prefix: ~/.continuum/agent/sessions → $XDG_DATA_HOME/continuum/sessions
		this.#agentDirs = {
			data: xdgData ?? this.agentDir,
			state: xdgState ?? this.agentDir,
			cache: xdgCache ?? this.agentDir,
		};
		const baseRoot = getBaseConfigRoot();
		this.baseRootDirs = {
			data: resolveBase("XDG_DATA_HOME") ?? baseRoot,
			state: resolveBase("XDG_STATE_HOME") ?? baseRoot,
			cache: resolveBase("XDG_CACHE_HOME") ?? baseRoot,
		};
	}

	/** Profile-independent config-root subdirectory, with optional XDG override. Shared across profiles. */
	baseRootSubdir(subdir: string, xdg?: XdgCategory): string {
		return path.join(xdg ? this.baseRootDirs[xdg] : getBaseConfigRoot(), subdir);
	}

	/** Config-root subdirectory, with optional XDG override. */
	rootSubdir(subdir: string, xdg?: XdgCategory): string {
		const cache = this.#rootCache[xdg ?? "config"];
		const cached = cache.get(subdir);
		if (cached) return cached;
		const base = xdg ? this.rootDirs[xdg] : this.configRoot;
		const result = path.join(base, subdir);
		cache.set(subdir, result);
		return result;
	}

	/** Agent subdirectory, with optional XDG override. */
	agentSubdir(userAgentDir: string | undefined, subdir: string, xdg?: XdgCategory): string {
		if (!userAgentDir || userAgentDir === this.agentDir) {
			const cache = this.#agentCache[xdg ?? "config"];
			const cached = cache.get(subdir);
			if (cached) return cached;
			const base = xdg ? this.#agentDirs[xdg] : this.agentDir;
			const result = path.join(base, subdir);
			cache.set(subdir, result);
			return result;
		}
		return path.join(userAgentDir, subdir);
	}
}

/**
 * Decide which `CONTINUUM_CODING_AGENT_DIR` value to capture as the pre-profile
 * baseline. A value equal to a profile's derived agent dir is profile-derived
 * (propagated by a parent's `setProfile`), so it must NOT be snapshotted as the
 * default-mode baseline — otherwise default mode would resolve to the profile's
 * agent dir. The profile source can be the active profile or a lower-priority
 * `PI_PROFILE` that was bypassed because `CONTINUUM_PROFILE` explicitly selected the (rename:keep)
 * default profile. Returns `undefined` in those cases so reset falls back to the
 * standard `~/.continuum/agent`.
 */
function resolvePreProfileAgentDir(
	profile: string | undefined,
	agentDirEnv: string | undefined,
	profileAgentDirSource: string | undefined = profile,
): string | undefined {
	return isProfileDerivedAgentDir(profile ?? profileAgentDirSource, agentDirEnv) ? undefined : agentDirEnv;
}

let activeProfile = readProfileFromEnvSafe();

/**
 * Resolve the agent-dir override for the current `activeProfile` from the live
 * environment. A named profile derives its own agent dir (no override); default
 * mode honors a non-profile `CONTINUUM_CODING_AGENT_DIR` (see
 * {@link resolvePreProfileAgentDir}). Shared by the module-load resolver and
 * {@link refreshDirsFromEnv} so both apply identical logic.
 */
function resolveActiveAgentDirOverride(): string | undefined {
	return activeProfile
		? undefined
		: resolvePreProfileAgentDir(undefined, process.env.CONTINUUM_CODING_AGENT_DIR, readPiProfileFromEnvSafe());
}

let dirs = new DirResolver({
	agentDirOverride: resolveActiveAgentDirOverride(),
	profile: activeProfile,
});
/** The agent dir this process resolves without an override: under `bun test`, the developer's own. */
const DEFAULT_AGENT_DIR = path.join(getProfileConfigRoot(activeProfile), "agent");

/**
 * True in a `bun test` process still on the developer's real agent dir: no test chose another
 * ({@link setAgentDir}), or one restored it, which re-exports the real dir as `CONTINUUM_CODING_AGENT_DIR`.
 * Writers of persistent agent state (history and transcript indexes, the custom-session registry)
 * skip their default stores then, so suites never leave rows or markers in the user's own state.
 */
export function isTestOnRealAgentDir(): boolean {
	return isBunTestRuntime() && dirs.agentDir === DEFAULT_AGENT_DIR;
}
/**
 * Snapshot of `CONTINUUM_CODING_AGENT_DIR` from before the first named-profile
 * activation. Reset paths restore this value (or its absence) instead of
 * unconditionally deleting the env var. Without the snapshot, a process started
 * with `CONTINUUM_CODING_AGENT_DIR=/custom` then `setProfile("work")` then
 * `setProfile(undefined)` would silently lose `/custom` and fall back to
 * `~/.continuum/agent`. Captured at module load — ignoring a profile-derived value
 * inherited from a parent's `setProfile` (see {@link resolvePreProfileAgentDir})
 * — and refreshed on `setAgentDir`, since that call is the user explicitly
 * redefining the baseline.
 */
let preProfileAgentDirEnv: string | undefined = resolvePreProfileAgentDir(
	activeProfile,
	process.env.CONTINUUM_CODING_AGENT_DIR,
	activeProfile ?? readPiProfileFromEnvSafe(),
);
// Anchor home for the resolver. Captured at module load to stay stable across
// test mocks of `os.homedir()`. `getPluginsDir(home)` compares against this so
// production callers (`home === RESOLVER_HOME`) hit the XDG-aware resolver while
// tests passing a temp HOME short-circuit to a deterministic path.
const RESOLVER_HOME = os.homedir();

/**
 * Rebuild the dirs resolver from the current environment, reusing the profile
 * resolved at module load. Directory-affecting keys (XDG_*_HOME and, in default
 * mode, `CONTINUUM_CODING_AGENT_DIR`) loaded from a profile/agent `.env` only reach
 * `process.env` *after* this module froze the resolver at import time, so
 * `env.ts` calls this once after applying its `.env` files. The agent `.env`
 * location derives from the profile name + home before this runs, so the
 * rebuild re-reads only the directory vars, never the profile selection. The
 * `preProfileAgentDirEnv` snapshot is intentionally left untouched.
 */
export function refreshDirsFromEnv(): void {
	dirs = new DirResolver({
		agentDirOverride: resolveActiveAgentDirOverride(),
		profile: activeProfile,
	});
}

// =============================================================================
// Root directories
// =============================================================================

/** Get the config root directory (~/.continuum). */
export function getConfigRootDir(): string {
	return dirs.configRoot;
}

/** Continuum-owned state locations and the checkout bases intentionally hosted within them. */
export function getManagedFileChangeRoots(): { stateRoots: string[]; workRoots: string[] } {
	const base = getBaseConfigRoot();
	const stateRoots = new Set([base, dirs.configRoot, dirs.agentDir]);
	each(["data", "state", "cache"] as const, category => {
		stateRoots.add(dirs.rootDirs[category]);
		stateRoots.add(dirs.baseRootDirs[category]);
	});
	// A named profile can coexist with a relocated default agent in this process.
	if (preProfileAgentDirEnv) stateRoots.add(path.resolve(preProfileAgentDirEnv));

	// Legacy and XDG layouts can coexist after migration. Keep managed checkouts
	// visible in either, but don't treat a state/cache root as a checkout base.
	const workRoots = new Set([getWorktreesDir(), getRemoteDir()]);
	each(new Set([base, dirs.configRoot, dirs.baseRootDirs.data, dirs.rootDirs.data]), root => {
		workRoots.add(path.join(root, WORKTREES_SUBDIR));
		workRoots.add(path.join(root, REMOTE_SUBDIR));
	});
	each(stateRoots, root => {
		workRoots.delete(root);
	});
	return { stateRoots: [...stateRoots], workRoots: [...workRoots] };
}

/** Set the coding agent directory. Creates a fresh resolver, invalidating all cached paths. */
export function setAgentDir(dir: string): void {
	activeProfile = undefined;
	dirs = new DirResolver({ agentDirOverride: dir });
	process.env.CONTINUUM_CODING_AGENT_DIR = dir;
	process.env.PI_CODING_AGENT_DIR = dir; // rename:keep
	preProfileAgentDirEnv = dir;
	each(PROFILE_ENV_KEYS, key => {
		delete process.env[key];
	});
}

/**
 * Test-only: reset the pre-profile `CONTINUUM_CODING_AGENT_DIR` snapshot to whatever
 * the current environment looks like. Cross-suite test pollution can otherwise
 * leak a stale snapshot through `setAgentDir` and corrupt `setProfile(undefined)`
 * restore semantics. Production code MUST NOT call this — the snapshot's
 * lifecycle is owned by `setAgentDir` / `setProfile` and a runtime caller has
 * no business clearing it.
 */
export function __resetProfileSnapshotForTests(): void {
	preProfileAgentDirEnv = resolvePreProfileAgentDir(
		activeProfile,
		process.env.CONTINUUM_CODING_AGENT_DIR,
		activeProfile ?? readPiProfileFromEnvSafe(),
	);
}

/**
 * Test-only: rebuild profile + directory state from the current process env.
 * Production code keeps the module-load profile stable; tests that mutate
 * `setAgentDir`/`setProfile` need an exact restore point after they put env vars
 * back.
 */
export function __resetDirsFromEnvForTests(): void {
	activeProfile = readProfileFromEnvSafe();
	__resetProfileSnapshotForTests();
	refreshDirsFromEnv();
}

/** `process.env` keys {@link setAgentDir} and {@link setProfile} write. */
const AGENT_DIR_ENV_KEYS = [...CODING_AGENT_DIR_ENV_KEYS, ...PROFILE_ENV_KEYS] as const;

/**
 * Test-only: capture the profile + directory state — the active profile, the
 * resolver, the pre-profile `CONTINUUM_CODING_AGENT_DIR` snapshot, and the
 * {@link AGENT_DIR_ENV_KEYS} env values — and return a
 * function that puts exactly that state back (an absent env value stays
 * absent). Unlike {@link __resetDirsFromEnvForTests}, the restore derives
 * nothing from the environment: the env cannot tell the active profile from an
 * `CONTINUUM_PROFILE` written after module load, and it does not hold the pre-profile
 * agent dir `setProfile(undefined)` returns to. Production code MUST NOT call
 * this.
 */
export function __saveDirsForTests(): () => void {
	const savedProfile = activeProfile;
	const savedDirs = dirs;
	const savedPreProfileAgentDirEnv = preProfileAgentDirEnv;
	const savedEnv = AGENT_DIR_ENV_KEYS.map(key => [key, process.env[key]] as const);
	return () => {
		activeProfile = savedProfile;
		dirs = savedDirs;
		preProfileAgentDirEnv = savedPreProfileAgentDirEnv;
		each(savedEnv, ([key, value]) => {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		});
	};
}

/** Activate a named profile. Passing undefined or "default" returns to the default profile. */
export function setProfile(profile: string | undefined): void {
	const next = normalizeProfileName(profile);
	if (next && !activeProfile) {
		// First activation of a named profile in this process: snapshot the
		// current CONTINUUM_CODING_AGENT_DIR so a later reset can restore the user's
		// explicit override. Subsequent profile switches keep the original
		// snapshot — the "pre-profile" baseline is the state before profiles
		// entered the picture, not the state between two activations.
		preProfileAgentDirEnv = resolvePreProfileAgentDir(
			undefined,
			process.env.CONTINUUM_CODING_AGENT_DIR,
			readPiProfileFromEnvSafe(),
		);
	}
	activeProfile = next;
	if (activeProfile) {
		dirs = new DirResolver({ profile: activeProfile });
		process.env.CONTINUUM_PROFILE = activeProfile;
		// The lower-priority hint readPiProfileFromEnvSafe uses in a child that selects the default profile.
		process.env.PI_PROFILE = activeProfile; // rename:keep
		process.env.CONTINUUM_CODING_AGENT_DIR = dirs.agentDir;
		process.env.PI_CODING_AGENT_DIR = dirs.agentDir; // rename:keep
	} else {
		each(PROFILE_ENV_KEYS, key => {
			delete process.env[key];
		});
		if (preProfileAgentDirEnv === undefined) {
			each(CODING_AGENT_DIR_ENV_KEYS, key => {
				delete process.env[key];
			});
		} else {
			process.env.CONTINUUM_CODING_AGENT_DIR = preProfileAgentDirEnv;
			process.env.PI_CODING_AGENT_DIR = preProfileAgentDirEnv; // rename:keep
		}
		dirs = new DirResolver({ agentDirOverride: preProfileAgentDirEnv });
	}
}

/** Get the active named profile. Undefined means the default profile. */
export function getActiveProfile(): string | undefined {
	return activeProfile;
}

/**
 * The named profile whose config root holds `filePath` (`~/.continuum/profiles/<name>/…`); undefined for the
 * default profile's files, paths outside the config root, and directory names that are no valid profile.
 */
export function profileOwningPath(filePath: string): string | undefined {
	const relative = path.relative(path.join(getBaseConfigRoot(), "profiles"), path.resolve(filePath));
	if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
	const segments = relative.split(path.sep);
	if (segments.length < 2) return undefined;
	try {
		return normalizeProfileName(segments[0]);
	} catch {
		return undefined;
	}
}

/** Resolve the config root that backs a profile without activating it. */
export function getProfileRootDir(profile: string | undefined): string {
	return getProfileConfigRoot(normalizeProfileName(profile));
}
/** Get the agent config directory (~/.continuum/agent). */
export function getAgentDir(): string {
	return dirs.agentDir;
}

/** Get the project-local config directory: see {@link resolveConfigDirName}. */
export function getProjectAgentDir(cwd: string = getProjectDir()): string {
	return path.join(cwd, resolveConfigDirName(cwd));
}

// =============================================================================
// Config-root subdirectories (~/.continuum/*)
// =============================================================================

/** Get the reports directory (~/.continuum/reports). */
export function getReportsDir(): string {
	return dirs.rootSubdir("reports", "state");
}

/** Get the debug signal directory (~/.continuum/debug): `continuum debug` request and result files, keyed by pid. */
export function getDebugSignalDir(): string {
	return dirs.rootSubdir("debug", "state");
}

/**
 * Get the self-update state directory (~/.continuum/update): the background
 * auto-update's status file and worker log, and the lock that keeps two
 * installs (`continuum update`, auto-update) from running at once.
 */
export function getUpdateStateDir(): string {
	return dirs.rootSubdir("update", "state");
}

/**
 * Return a per-user directory (`<tmpdir>/<prefix>-<uid>`) under the OS temp dir
 * so `bun test` state never collides across accounts sharing `/tmp`.
 */
export function getTestTempDir(prefix: string): string {
	const uid = typeof process.getuid === "function" ? process.getuid() : os.userInfo().username;
	return path.join(os.tmpdir(), `${prefix}-${uid}`);
}

/**
 * Get the logs directory (~/.continuum/logs). `bun test` processes get
 * `<tmpdir>/continuum-test-logs-<uid>` instead, so suites never write into the
 * developer's real logs; the uid suffix
 * keeps users of a shared `/tmp` from owning each other's directory.
 */
export function getLogsDir(): string {
	if (isBunTestRuntime()) {
		return getTestTempDir("continuum-test-logs");
	}
	return dirs.rootSubdir("logs", "state");
}

/**
 * Local-timezone `YYYY-MM-DD` day key (zero-padded), formatted exactly like
 * the rotating log sink's file naming: log files are named `continuum.<day>.<pid>.log`
 * with the LOCAL day, not the UTC day `toISOString()` yields. Anything that
 * computes "today's" log path or matches same-day log files by name must use
 * this key, or between local midnight and UTC midnight it points at files that
 * do not exist (e.g. 00:00–08:00 in UTC+8).
 */
export function localDay(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Get this process's dated log path (~/.continuum/logs/continuum.YYYY-MM-DD.PID.log, local-day named like the rotating sink). */
export function getLogPath(date = new Date(), pid = process.pid): string {
	return path.join(getLogsDir(), `${STORAGE_NAME}.${localDay(date)}.${pid}.log`);
}

/**
 * Get the plugins directory (~/.continuum/plugins or its XDG equivalent).
 *
 * No-arg form (production callers) goes through the XDG-aware DirResolver so
 * reads and writes always agree. The optional `home` parameter is for test
 * isolation: when it differs from `os.homedir()` it short-circuits the resolver
 * and returns `<home>/<configDir>/plugins` so tests with a temp HOME get a
 * deterministic path. Passing `os.homedir()` explicitly is identical to the
 * no-arg form — XDG semantics are preserved.
 */
export function getPluginsDir(home?: string): string {
	if (home !== undefined && home !== RESOLVER_HOME) {
		return path.join(resolveConfigRootPath(home, getConfigDirName()), "plugins");
	}
	return dirs.rootSubdir("plugins", "data");
}

/** Where npm installs packages (~/.continuum/plugins/node_modules). */
export function getPluginsNodeModules(home?: string): string {
	return path.join(getPluginsDir(home), "node_modules");
}

/** Plugin manifest (~/.continuum/plugins/package.json). */
export function getPluginsPackageJson(home?: string): string {
	return path.join(getPluginsDir(home), "package.json");
}

/** Plugin lock file (~/.continuum/plugins/omp-plugins.lock.json). */ // rename:keep
export function getPluginsLockfile(home?: string): string {
	return path.join(getPluginsDir(home), "omp-plugins.lock.json"); // rename:keep
}

/** Get the remote mount directory (~/.continuum/remote). */
export function getRemoteDir(): string {
	return dirs.rootSubdir(REMOTE_SUBDIR, "data");
}

/**
 * Expand a leading `~` and require an absolute result. Returns `undefined` for
 * empty/whitespace input or a path that is still relative after expansion.
 *
 * Worktree bases and the natives directory are process-global: a worktree base
 * is consumed by both creation (PR checkout, task isolation) and cleanup
 * (`continuum worktree`), and every launch extracts or loads the native addon from
 * the same natives directory. A relative value would resolve against whatever
 * cwd happened to launch `continuum`, so those readers could disagree — we refuse it
 * rather than silently bind it to cwd.
 */
function resolveAbsoluteDir(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	if (!trimmed) return undefined;
	let p = trimmed;
	if (p === "~") p = os.homedir();
	else if (p.startsWith("~/") || p.startsWith("~\\")) p = os.homedir() + p.slice(1);
	return path.isAbsolute(p) ? path.normalize(p) : undefined;
}

let worktreesDirOverride: string | undefined;

/**
 * Relocate the base directory for agent-managed worktrees (PR checkouts, task
 * isolation, and `continuum worktree` cleanup all read the same base). Driven by the
 * `worktree.base` setting in coding-agent; pass `undefined`/empty to clear and
 * fall back to `CONTINUUM_WORKTREE_DIR` or the `~/.continuum/wt` default.
 *
 * `~` is expanded and a relative path is rejected (see {@link resolveAbsoluteDir}).
 * Returns the absolute path that took effect, or `undefined` if the input was
 * cleared or rejected — callers can warn on a non-empty input that returns
 * `undefined`.
 */
export function setWorktreesDir(dir: string | undefined): string | undefined {
	worktreesDirOverride = resolveAbsoluteDir(dir);
	return worktreesDirOverride;
}

/**
 * Get the agent-managed worktrees directory. Resolution order: the
 * `CONTINUUM_WORKTREE_DIR` env var, then the {@link setWorktreesDir} override (the
 * `worktree.base` setting), then the `~/.continuum/wt` default. The env var and the
 * override are both `~`-expanded and must be absolute; a relative value is
 * ignored and resolution falls through.
 */
export function getWorktreesDir(): string {
	return (
		resolveAbsoluteDir(process.env.CONTINUUM_WORKTREE_DIR) ??
		worktreesDirOverride ??
		dirs.rootSubdir(WORKTREES_SUBDIR, "data")
	);
}

/** Get the SSH control socket directory (~/.continuum/ssh-control). */
export function getSshControlDir(): string {
	return dirs.rootSubdir("ssh-control", "state");
}

/** Get the remote host info directory (~/.continuum/remote-host). */
export function getRemoteHostDir(): string {
	return dirs.rootSubdir("remote-host", "data");
}

/** Get the managed Python venv directory (~/.continuum/python-env). */
export function getPythonEnvDir(): string {
	return dirs.rootSubdir("python-env", "data");
}

/** Get managed Ghidra installs, JDK, PyGhidra venv and Gradle cache (~/.continuum/ghidra). */
export function getGhidraDir(): string {
	return dirs.rootSubdir("ghidra", "data");
}

/** Get the shared Python gateway state directory (~/.continuum/agent/python-gateway; XDG default: $XDG_STATE_HOME/continuum/python-gateway). */
export function getPythonGatewayDir(): string {
	return dirs.agentSubdir(undefined, "python-gateway", "state");
}

/** Get the managed Antigravity CLI directory (~/.continuum/antigravity-cli): the `agy` binary and its isolated state. */
export function getAntigravityCliDir(): string {
	return dirs.rootSubdir("antigravity-cli", "data");
}

/** Get the puppeteer sandbox directory (~/.continuum/puppeteer). */
export function getPuppeteerDir(): string {
	return dirs.rootSubdir("puppeteer", "cache");
}

/**
 * Get where the WebKit browser engine's host executable is installed: `ABHost` (`ABHost.exe` on Windows)
 * in the ABKit engine directory `~/.o2/lib/abkit`. The location is shared with Tern, so it is outside continuum's
 * own directories.
 */
export function getWebKitHostPath(platform: NodeJS.Platform = process.platform): string {
	return path.join(os.homedir(), ".o2", "lib", "abkit", platform === "win32" ? "ABHost.exe" : "ABHost");
}

/** Get the browser relay extension install directory (~/.continuum/browser-relay). */
export function getBrowserRelayDir(): string {
	return dirs.rootSubdir("browser-relay", "data");
}

/** Get the install registry shared by every continuum profile and browser. */
export function getBrowserRelayInstallRegistryFile(): string {
	return dirs.baseRootSubdir(path.join("browser-relay", "installs.json"));
}

/** Get the profile root for Chromium browsers the browser tool spawns via `app.path` (~/.continuum/browser-profiles). */
export function getBrowserProfilesDir(): string {
	return dirs.rootSubdir("browser-profiles", "state");
}

/** Get DOCS_RS cache directory () */
export function getDocsRsCacheDir(): string {
	return dirs.rootSubdir("webcache", "cache");
}

/** Get the auto-QA grievances SQLite database path (~/.continuum/autoqa.db; XDG: $XDG_DATA_HOME/continuum/autoqa.db). */
export function getAutoQaDbPath(): string {
	return dirs.rootSubdir("autoqa.db", "data");
}
/**
 * Stable 7-character hex digest of an absolute filesystem path.
 *
 * Used to pack the project identity into a single short fs-safe segment
 * (e.g. PR-checkout and task-isolation worktree dirs under `~/.continuum/wt/`).
 * Bun.hash is non-cryptographic — collision space is ~2^28, which is fine
 * for naming a handful of repos on a single machine. Same input on the
 * same Bun runtime yields the same output.
 */
export function hashPath(absPath: string): string {
	return Bun.hash(path.resolve(absPath)).toString(16).padStart(16, "0").slice(-7);
}

/** Get the path to a single worktree directory (~/.continuum/wt/<segment>). */
export function getWorktreeDir(segment: string): string {
	return path.join(getWorktreesDir(), segment);
}

/**
 * Get the GitHub view cache database path (~/.continuum/cache/github-cache.db).
 * Honors the `CONTINUUM_GITHUB_CACHE_DB` env var when set so tests can isolate the
 * cache file without touching the rest of the config root.
 */
export function getGithubCacheDbPath(): string {
	const override = process.env.CONTINUUM_GITHUB_CACHE_DB;
	if (override) return override;
	return dirs.rootSubdir(path.join("cache", "github-cache.db"), "cache");
}
/**
 * Get the conventional commit inference cache database path (~/.continuum/cache/commit-inference.db).
 * Honors `CONTINUUM_COMMIT_CACHE_DB` so tests and operators can isolate the cache.
 */
export function getCommitCacheDbPath(): string {
	const override = process.env.CONTINUUM_COMMIT_CACHE_DB;
	if (override) return override;
	return dirs.rootSubdir(path.join("cache", "commit-inference.db"), "cache");
}

/**
 * Get the judgment answer cache database path (~/.continuum/cache/judgment-cache.db).
 * Honors `CONTINUUM_JUDGMENT_CACHE_DB` so tests and operators can isolate the cache.
 */
export function getJudgmentCacheDbPath(): string {
	const override = process.env.CONTINUUM_JUDGMENT_CACHE_DB;
	if (override) return override;
	return dirs.rootSubdir(path.join("cache", "judgment-cache.db"), "cache");
}

/** Get the legacy Pi extension parse cache database path. */
export function getLegacyPiExtensionCacheDbPath(): string {
	return dirs.rootSubdir(path.join("cache", "legacy-pi-extension-cache.db"), "cache");
}

/**
 * Get the encrypted auth-broker snapshot cache path (~/.continuum/cache/auth-broker-snapshot.enc).
 * Honors the `CONTINUUM_AUTH_BROKER_SNAPSHOT_CACHE` env var when set so tests and
 * operators can isolate or relocate the cache file.
 */
export function getAuthBrokerSnapshotCachePath(): string {
	const override = process.env.CONTINUUM_AUTH_BROKER_SNAPSHOT_CACHE;
	if (override) return override;
	return dirs.rootSubdir(path.join("cache", "auth-broker-snapshot.enc"), "cache");
}

/**
 * Get the cached OpenAI Codex client version record
 * (~/.continuum/agent/codex-client-version.json; XDG default: $XDG_CACHE_HOME/continuum/codex-client-version.json).
 * It is a refetchable cache, not config, so it belongs under the cache dir.
 */
export function getCodexClientVersionPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "codex-client-version.json", "cache");
}

/** Get the commit-author avatar cache directory (~/.continuum/cache/avatars). */
export function getAvatarCacheDir(): string {
	return dirs.rootSubdir(path.join("cache", "avatars"), "cache");
}

/** Get the directory holding the `bun` stub a compiled continuum appends to its JS eval kernel's PATH (~/.continuum/cache/bun-stub). */
export function getBunStubDir(): string {
	return dirs.rootSubdir(path.join("cache", "bun-stub"), "cache");
}

/** Get the local FastEmbed model cache directory (~/.continuum/cache/fastembed). */
export function getFastembedCacheDir(): string {
	return dirs.rootSubdir(path.join("cache", "fastembed"), "cache");
}

/** Get the on-demand fastembed runtime install root (~/.continuum/cache/fastembed-runtime). */
export function getFastembedRuntimeDir(): string {
	return dirs.rootSubdir(path.join("cache", "fastembed-runtime"), "cache");
}

/**
 * Get the directory the native addon loads downloaded tree-sitter wasm grammars
 * from (`<natives dir>/grammars`, ~/.continuum/natives/grammars). The natives loader
 * configures the addon with the same path.
 */
export function getNativeGrammarsDir(): string {
	return path.join(getNativesDir(), "grammars");
}

/** Get the natives directory. CONTINUUM_NATIVES_DIR overrides the usual cache root; relative values are ignored. */
export function getNativesDir(): string {
	return resolveAbsoluteDir(process.env.CONTINUUM_NATIVES_DIR) ?? dirs.rootSubdir("natives", "cache");
}

/** Get the stats database path (~/.continuum/stats.db). */
export function getStatsDbPath(): string {
	return dirs.rootSubdir("stats.db", "data");
}

/** Get the autoresearch state directory (~/.continuum/autoresearch). */
export function getAutoresearchDir(): string {
	return dirs.rootSubdir("autoresearch", "state");
}

/** Get the per-project autoresearch state directory (~/.continuum/autoresearch/<encoded-project>). */
export function getAutoresearchProjectDir(encodedProject: string): string {
	return path.join(getAutoresearchDir(), encodedProject);
}

/** Get the per-project autoresearch SQLite database path (~/.continuum/autoresearch/<encoded-project>.db). */
export function getAutoresearchDbPath(encodedProject: string): string {
	return path.join(getAutoresearchDir(), `${encodedProject}.db`);
}

/** Get the per-run artifact directory (~/.continuum/autoresearch/<encoded-project>/runs/<runId>). */
export function getAutoresearchRunDir(encodedProject: string, runId: number): string {
	return path.join(getAutoresearchProjectDir(encodedProject), "runs", String(runId).padStart(4, "0"));
}

/** Get the security-analysis state directory (~/.continuum/security). */
export function getSecurityDir(): string {
	return dirs.rootSubdir("security", "state");
}

/** Get one project's security-analysis state directory (~/.continuum/security/<project-key>). */
export function getSecurityProjectDir(projectKey: string): string {
	return path.join(getSecurityDir(), projectKey);
}

// =============================================================================
// Agent subdirectories (~/.continuum/agent/*)
// =============================================================================

/** Get the path to agent.db (SQLite database for settings and auth storage). */
export function getAgentDbPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "agent.db", "data");
}

/** Get the last-seen-changelog-version marker file (~/.continuum/agent/last-changelog-version). */
export function getLastChangelogVersionPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "last-changelog-version", "state");
}

/** Get the acknowledged-changed-defaults state file (~/.continuum/agent/seen-defaults.json). */
export function getSeenDefaultsPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "seen-defaults.json", "state");
}

/**
 * Get the foreign config review marker (~/.continuum/agent/foreign-config-reviewed; XDG default:
 * $XDG_STATE_HOME/continuum/foreign-config-reviewed). Copies a legacy agent-dir marker to the XDG
 * path on first resolve, so a review answered before enabling XDG is not asked again.
 */
export function getForeignConfigReviewedPath(agentDir?: string): string {
	const marker = dirs.agentSubdir(agentDir, "foreign-config-reviewed", "state");
	adoptLegacyFile(path.join(agentDir ?? dirs.agentDir, "foreign-config-reviewed"), marker);
	return marker;
}

/** Get the path to history.db (SQLite database for session history). */
export function getHistoryDbPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "history.db", "data");
}

/** Get the path to transcripts.db (full-text index of session transcripts). */
export function getTranscriptIndexDbPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "transcripts.db", "data");
}

/**
 * Get the CPU sampling directory (~/.continuum/agent/perf; XDG default: $XDG_STATE_HOME/continuum/perf): the
 * per-process sampling WALs `dev.perfSampling` writes and the `perf.db` the daemon drains them into.
 */
export function getPerfDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "perf", "state");
}

/** Get the path to models.db (model cache database). */
export function getModelDbPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "models.db", "data");
}

/**
 * Get the agent cache root (~/.continuum/agent/cache; XDG default: $XDG_CACHE_HOME/continuum/cache).
 * Regenerable per-agent files go under a feature-named subdirectory of it.
 */
export function getAgentCacheDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "cache", "cache");
}

/** Get the models catalog copy kept between sessions (~/.continuum/agent/cache/models-catalog.bin; XDG default: $XDG_CACHE_HOME/continuum/cache/models-catalog.bin). */
export function getModelCatalogCachePath(agentDir?: string): string {
	return path.join(getAgentCacheDir(agentDir), "models-catalog.bin");
}

/** Get the tiny title model cache directory (~/.continuum/agent/cache/tiny-models; XDG default: $XDG_CACHE_HOME/continuum/cache/tiny-models). */
export function getTinyModelsCacheDir(agentDir?: string): string {
	return path.join(getAgentCacheDir(agentDir), "tiny-models");
}

/** Get the document conversion cache directory (~/.continuum/agent/cache/document-conversions; XDG default: $XDG_CACHE_HOME/continuum/cache/document-conversions). */
export function getDocumentConversionCacheDir(agentDir?: string): string {
	return path.join(getAgentCacheDir(agentDir), "document-conversions");
}
/** Get the composer speculative cache database (~/.continuum/agent/cache/composer.db; XDG default: $XDG_CACHE_HOME/continuum/cache/composer.db). */
export function getComposerCacheDbPath(agentDir?: string): string {
	return path.join(getAgentCacheDir(agentDir), "composer.db");
}

/** Get the parsed task-agent cache (~/.continuum/agent/cache/task-agents.bin; XDG default: $XDG_CACHE_HOME/continuum/cache/task-agents.bin). */
export function getTaskAgentsCachePath(agentDir?: string): string {
	return path.join(getAgentCacheDir(agentDir), "task-agents.bin");
}

/** Get the skill descriptions database (~/.continuum/agent/skill-descriptions.db; XDG default: $XDG_DATA_HOME/continuum/skill-descriptions.db). */
export function getSkillDescriptionsDbPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "skill-descriptions.db", "data");
}
/** Get the text-predict engine state directory (~/.continuum/agent/predict/<method>; XDG default: $XDG_DATA_HOME/continuum/predict/<method>). Adopts legacy engine state on first XDG resolution. */
export function getPredictStateDir(agentDir: string | undefined, method: string): string {
	const subdir = path.join("predict", method);
	const stateDir = dirs.agentSubdir(agentDir, subdir, "data");
	adoptLegacyDir(path.join(agentDir ?? dirs.agentDir, subdir), stateDir);
	return stateDir;
}

/** Get the sessions directory (~/.continuum/agent/sessions). */
export function getSessionsDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "sessions", "data");
}

/** Get the content-addressed blob store directory (~/.continuum/agent/blobs). */
export function getBlobsDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "blobs", "data");
}

/** Get the custom themes directory (~/.continuum/agent/themes). */
export function getCustomThemesDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "themes");
}

/** Get the slash commands directory (~/.continuum/agent/commands). */
export function getCommandsDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "commands");
}

/** Get the prompts directory (~/.continuum/agent/prompts). */
export function getPromptsDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "prompts");
}

/** Get the user-level Python modules directory (~/.continuum/agent/modules). */
export function getAgentModulesDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "modules");
}

/** Get the memories directory (~/.continuum/agent/memories). */
export function getMemoriesDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "memories", "state");
}

/** Get the terminal sessions directory (~/.continuum/agent/terminal-sessions). */
export function getTerminalSessionsDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "terminal-sessions", "state");
}

/**
 * Get the persistent registry of custom session files
 * (~/.continuum/agent/custom-session-files). Each `--session-dir`/`--session`
 * transcript is recorded here as one marker file so storage GC can scan its
 * exact path after its terminal breadcrumb is overwritten by a later session.
 */
export function getCustomSessionFilesDir(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "custom-session-files", "state");
}

/** Get the crash log path (~/.continuum/agent/continuum-crash.log). */
export function getCrashLogPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, "continuum-crash.log", "state");
}

/** Get the debug log path (~/.continuum/agent/continuum-debug.log). */
export function getDebugLogPath(agentDir?: string): string {
	return dirs.agentSubdir(agentDir, `${STORAGE_NAME}-debug.log`, "state");
}

/**
 * Best-effort one-time copy of a legacy config-root file to its redirected XDG
 * location. Existing installs that enable XDG after the file was created keep
 * their data (e.g. a placeholder key whose loss would break deobfuscation of
 * persisted transcripts). The legacy file is left in place for older continuum
 * versions sharing the profile.
 */
function adoptLegacyFile(legacyPath: string, targetPath: string): void {
	if (targetPath === legacyPath) return;
	try {
		if (fs.existsSync(targetPath) || !fs.existsSync(legacyPath)) return;
		fs.mkdirSync(path.dirname(targetPath), { recursive: true });
		fs.copyFileSync(legacyPath, targetPath, fs.constants.COPYFILE_EXCL);
	} catch {
		// Opportunistic: a copy race or unwritable XDG dir falls back to a fresh
		// file at the new path — the pre-adoption behavior.
	}
}

/**
 * Best-effort one-time copy of a legacy directory to its redirected XDG
 * location, so learned state survives enabling XDG. The copy is staged next to
 * the target and renamed into place, so a reader never sees a partial tree and
 * a concurrent adopter cannot clobber a finished one. The legacy directory is
 * left in place for older continuum versions sharing the profile.
 */
function adoptLegacyDir(legacyPath: string, targetPath: string): void {
	if (targetPath === legacyPath) return;
	const staging = `${targetPath}.adopt-${process.pid}`;
	try {
		if (fs.existsSync(targetPath) || !fs.statSync(legacyPath, { throwIfNoEntry: false })?.isDirectory()) return;
		fs.mkdirSync(path.dirname(targetPath), { recursive: true });
		fs.rmSync(staging, { recursive: true, force: true });
		fs.cpSync(legacyPath, staging, { recursive: true });
		fs.renameSync(staging, targetPath);
	} catch {
		// Opportunistic: a lost race or unwritable XDG dir falls back to fresh
		// state at the new path — the pre-adoption behavior.
		fs.rmSync(staging, { recursive: true, force: true });
	}
}

/** Get the secret placeholder key path (~/.continuum/agent/secret-placeholder.key; XDG default: $XDG_STATE_HOME/continuum/secret-placeholder.key). Adopts a legacy key on first XDG resolution. */
export function getSecretPlaceholderKeyPath(): string {
	const keyPath = dirs.agentSubdir(undefined, "secret-placeholder.key", "state");
	adoptLegacyFile(path.join(dirs.agentDir, "secret-placeholder.key"), keyPath);
	return keyPath;
}

/** Runtime directory of the single per-user continuum daemon (~/.continuum/run/daemon; XDG default: $XDG_STATE_HOME/continuum/run/daemon). Shared across profiles; holds its socket, token, sqlite store and unit logs. */
export function getDaemonDir(): string {
	return dirs.baseRootSubdir(path.join("run", "daemon"), "state");
}

/** Get the per-project runtime directory (~/.continuum/run/daemons/<hash>; XDG default: $XDG_STATE_HOME/continuum/run/daemons/<hash>). */
export function getDaemonRuntimeDir(projectDir: string): string {
	const key = Bun.hash.wyhash(path.resolve(projectDir)).toString(16).padStart(16, "0");
	return path.join(dirs.rootSubdir(path.join("run", "daemons"), "state"), key);
}

/** Get the marketplaces registry path (~/.continuum/marketplaces.json; XDG default: $XDG_DATA_HOME/continuum/marketplaces.json). Adopts a legacy registry on first XDG resolution. */
export function getMarketplacesRegistryPath(): string {
	const registryPath = dirs.rootSubdir("marketplaces.json", "data");
	adoptLegacyFile(path.join(dirs.configRoot, "marketplaces.json"), registryPath);
	return registryPath;
}

// =============================================================================
// Project subdirectories (.continuum/*)
// =============================================================================

/** Get the project-level Python modules directory (.continuum/modules). */
export function getProjectModulesDir(cwd: string = getProjectDir()): string {
	return path.join(getProjectAgentDir(cwd), "modules");
}

/** Get the project-level prompts directory (.continuum/prompts). */
export function getProjectPromptsDir(cwd: string = getProjectDir()): string {
	return path.join(getProjectAgentDir(cwd), "prompts");
}

/** Get the project-level plugin overrides path (.continuum/plugin-overrides.json). */
export function getProjectPluginOverridesPath(cwd: string = getProjectDir()): string {
	return path.join(getProjectAgentDir(cwd), "plugin-overrides.json");
}

// =============================================================================
// MCP config paths
// =============================================================================

/** Get the primary MCP config file path (first candidate). */
export function getMCPConfigPath(scope: "user" | "project", cwd: string = getProjectDir()): string {
	if (scope === "user") {
		return path.join(getAgentDir(), "mcp.json");
	}
	return path.join(getProjectAgentDir(cwd), "mcp.json");
}

/** Get the SSH config file path. */
export function getSSHConfigPath(scope: "user" | "project", cwd: string = getProjectDir()): string {
	if (scope === "user") {
		return path.join(getAgentDir(), "ssh.json");
	}
	return path.join(getProjectAgentDir(cwd), "ssh.json");
}

// =============================================================================
// Install identity
// =============================================================================

let cachedInstallId: string | null = null;

const INSTALL_ID_FILE = "install-id";
/**
 * Application label for usage attribution (`CONTINUUM_APP_NAME`), defaulting to
 * `continuum`. Embedders that drive continuum programmatically (robomp, CI bots, …) set
 * the env var so broker-side per-client burn tracking can answer "what did
 * app X use" instead of folding everything into one install-wide bucket.
 */
export function getAppName(): string {
	const value = process.env.CONTINUUM_APP_NAME?.trim();
	return value ? value : "continuum";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Persistent per-install UUID stored at `~/.continuum/install-id`.
 *
 * Generated lazily on first call and persisted with `O_CREAT|O_EXCL` so
 * concurrent first-call races don't clobber each other (loser re-reads the
 * winner's id). Survives independently of agent state: deleting
 * `~/.continuum/agent/` does not regenerate it. Server-side dedup for grievance
 * pushes (and similar telemetry) keys on this id.
 *
 * Anchored to the base config root (`~/.continuum/install-id`) regardless of the
 * active profile: install identity is per-install, not per-profile, so every
 * profile shares one id and the global cache stays correct no matter the
 * profile / `getInstallId` call order.
 */
export function getInstallId(): string {
	if (cachedInstallId) return cachedInstallId;
	const filePath = path.join(getBaseConfigRoot(), INSTALL_ID_FILE);

	let observedInvalid = false;
	try {
		const existing = fs.readFileSync(filePath, "utf8").trim();
		if (UUID_RE.test(existing)) {
			cachedInstallId = existing;
			return existing;
		}
		// File present but unparseable — fall through and overwrite below.
		observedInvalid = existing.length > 0;
	} catch {}

	const next = crypto.randomUUID();
	try {
		fs.mkdirSync(path.dirname(filePath), { recursive: true });
		// If we already saw garbage in the file, unlink first so O_EXCL doesn't
		// trip on it. Ignored if the unlink races against another writer.
		if (observedInvalid) {
			try {
				fs.unlinkSync(filePath);
			} catch {}
		}
		const fd = fs.openSync(filePath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
		try {
			fs.writeSync(fd, `${next}\n`);
		} finally {
			fs.closeSync(fd);
		}
	} catch (err) {
		// Lost the create race — re-read whatever the winner wrote.
		if ((err as NodeJS.ErrnoException).code === "EEXIST") {
			try {
				const existing = fs.readFileSync(filePath, "utf8").trim();
				if (UUID_RE.test(existing)) {
					cachedInstallId = existing;
					return existing;
				}
			} catch {}
		}
		// Any other failure: keep the generated id in-memory so the rest of
		// this process has a stable value; future processes will retry.
	}

	cachedInstallId = next;
	return next;
}

/** Test-only: clear cached install id. Never call from production code. */
export function __resetInstallIdCacheForTests(): void {
	cachedInstallId = null;
}
