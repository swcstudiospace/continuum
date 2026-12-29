/**
 * The layout migration: a staged copy of the legacy config root (`~/.omp`) into the current one
 * (`~/.continuum`), taken while other processes may still be writing the legacy tree. The marker
 * it writes is what flips resolution in {@link ./dirs}.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isMainThread } from "node:worker_threads";
import { each, first, iterate } from "@swcstudio/continuum-kernel/unfold";
import {
	CONFIG_DIR_NAME,
	type ContinuumLayout,
	LAYOUT_FILE_NAME,
	LAYOUT_VERSION,
	LEGACY_CONFIG_DIR_NAME,
	newerLayoutError,
	normalizePathForComparison,
	readContinuumLayout,
	relativePathWithinNormalizedRoot,
	resetHomeConfigDirCache,
	resolveConfigRootPath,
	resolveEquivalentPath,
} from "./dirs";
import { isEnoent } from "./fs-error";
import { snapshotSqliteDatabase } from "./sqlite-snapshot";
import { isBunTestRuntime } from "./test-runtime";

/** Append-only migration log kept inside the new root. */
export const MIGRATION_LOG_FILE_NAME = "migration.log";
/** Staging directory prefix inside the new root (suffixed with the migrating process id); a copy lands here first and is never read as live state. */
export const MIGRATION_STAGING_DIR_NAME = ".staging";
/** The migration lock's name inside the new root; the lock implementation appends `.lock`. */
export const MIGRATION_LOCK_NAME = "migration";
/** The paths a promotion is about to create, kept until the marker is written so a retry can take them back. */
export const MIGRATION_JOURNAL_FILE_NAME = "migration.promoted";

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
const DATABASE_SIDECARS = ["-wal", "-shm", "-journal"];
/** Chromium's single-instance locks name a live process; carried over they would lock the profile. */
const BROWSER_LOCK_FILE = /^Singleton(?:Cookie|Lock|Socket)$/;
/** Browser profiles are disposable and held exclusively by a running browser: copy what can be copied. */
const BROWSER_PROFILES_DIR = "browser-profiles";
const SNAPSHOT_ATTEMPTS = 3;
/** SQLite reports a store that was already broken before the copy with these. */
const DAMAGED_STORE_CODES = new Set(["SQLITE_CORRUPT", "SQLITE_NOTADB"]);

type LayoutEntryKind = "directory" | "file" | "symlink" | "other";

interface LayoutTreeEntry {
	readonly relativePath: string;
	readonly size: number;
	readonly mtimeMs: number;
	readonly mode: number;
	readonly kind: LayoutEntryKind;
	/** Symlink entries only: the target the link is recreated with in the new root. */
	readonly linkTarget?: string;
	/** Symlink entries only: whether the link resolves to a directory. */
	readonly linksToDirectory?: boolean;
}

interface LayoutScan {
	readonly entries: ReadonlyMap<string, LayoutTreeEntry>;
	readonly uncopied: ReadonlySet<string>;
	readonly skipped: ReadonlyMap<string, string>;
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
	/** Writes a consistent copy of a live SQLite store; the default uses `VACUUM INTO`. */
	readonly snapshotDatabase?: (source: string, target: string) => void;
	/** Called once, before a copy that can take minutes. */
	readonly onCopyStart?: (legacyRoot: string, configRoot: string) => void;
}

/** What one migration attempt did. An `aborted` or `busy` result leaves resolution on the legacy root. */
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

interface MigrationContext {
	readonly options: ContinuumLayoutMigrationOptions;
	readonly configRoot: string;
	readonly legacyRoot: string;
	readonly base: Omit<ContinuumLayoutMigrationResult, "status" | "sourceFileCount">;
	readonly log: (message: string) => void;
	readonly flushLog: () => void;
	readonly settle: () => void;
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

/** Remove one staged or promoted entry without ever following a symlink at its own path. */
function removeEntry(target: string): void {
	const stat = fs.lstatSync(target, { throwIfNoEntry: false });
	if (!stat) return;
	if (stat.isSymbolicLink() || !stat.isDirectory()) {
		fs.unlinkSync(target);
		return;
	}
	fs.rmSync(target, { recursive: true, force: true });
}

/**
 * Remove staging areas left by finished attempts (an unsuffixed one, or a per-process one
 * whose process is gone). A live process's staging is left alone.
 */
function sweepStaleStaging(configRoot: string, log: (message: string) => void): void {
	each(fs.readdirSync(configRoot), name => {
		if (name !== MIGRATION_STAGING_DIR_NAME && !name.startsWith(`${MIGRATION_STAGING_DIR_NAME}-`)) return;
		if (name !== MIGRATION_STAGING_DIR_NAME) {
			const pid = Number(name.slice(MIGRATION_STAGING_DIR_NAME.length + 1));
			if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
				let alive = false;
				try {
					process.kill(pid, 0);
					alive = true;
				} catch {}
				if (alive) return;
			}
		}
		removeEntry(path.join(configRoot, name));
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

/** Whether the file is a SQLite store, decided by its header: many stores carry no suffix. */
function isSqliteDatabase(file: string): boolean {
	const header = Buffer.alloc(16);
	let fd: number | undefined;
	try {
		fd = fs.openSync(file, "r");
		fs.readSync(fd, header, 0, header.length, 0);
	} catch (error) {
		if (isEnoent(error)) return false;
		throw error;
	} finally {
		if (fd !== undefined) fs.closeSync(fd);
	}
	return header.toString("latin1") === "SQLite format 3\0";
}

function sidecarBase(relativePath: string): string | undefined {
	const suffix = DATABASE_SIDECARS.find(candidate => relativePath.endsWith(candidate));
	return suffix && relativePath.slice(0, -suffix.length);
}

function collectTreeEntries(root: string, relative: string, out: LayoutTreeEntry[], uncopied: Set<string>): void {
	let names: string[];
	try {
		names = fs.readdirSync(path.join(root, relative));
	} catch (error) {
		// A directory its owner removed mid-walk is simply no longer part of the tree.
		if (relative && isEnoent(error)) return;
		throw error;
	}
	each(names, name => {
		const child = relative ? path.join(relative, name) : name;
		if (Object.hasOwn(UNCOPIED_SUBDIRS, child)) {
			uncopied.add(child);
			return;
		}
		const stat = fs.lstatSync(path.join(root, child), { throwIfNoEntry: false });
		if (!stat) return;
		const kind: LayoutEntryKind = stat.isDirectory()
			? "directory"
			: stat.isSymbolicLink()
				? "symlink"
				: stat.isFile()
					? "file"
					: "other";
		out.push({ relativePath: child, size: stat.size, mtimeMs: stat.mtimeMs, mode: stat.mode & 0o777, kind });
		if (kind === "directory") collectTreeEntries(root, child, out, uncopied);
	});
}

/** The regular files under a staged tree. */
function countFiles(root: string): number {
	const entries: LayoutTreeEntry[] = [];
	collectTreeEntries(root, "", entries, new Set());
	return entries.filter(entry => entry.kind === "file").length;
}

/** `inner` relative to `root` when it is inside it, else `undefined`. */
function within(root: string, inner: string): string | undefined {
	const inside = relativePathWithinNormalizedRoot(normalizePathForComparison(root), normalizePathForComparison(inner));
	return inside === null ? undefined : path.relative(root, inner);
}

/**
 * How a legacy symlink is recreated, or why it is not. A target inside the legacy tree becomes
 * the same place in the new root; one outside keeps its literal target, so an upgrade behind it
 * is still followed.
 */
function classifyLink({ legacyRoot, configRoot }: MigrationContext, entry: LayoutTreeEntry): LayoutTreeEntry | string {
	if (BROWSER_LOCK_FILE.test(path.basename(entry.relativePath))) return "browser lock link";
	const link = path.join(legacyRoot, entry.relativePath);
	let resolved: string;
	let target: fs.Stats;
	let literal: string;
	let realRoot: string;
	try {
		resolved = fs.realpathSync(link);
		target = fs.statSync(resolved);
		literal = path.resolve(path.dirname(link), fs.readlinkSync(link));
		realRoot = fs.realpathSync(legacyRoot);
	} catch {
		return "dangling symlink";
	}
	if (!target.isFile() && !target.isDirectory()) return "symlink to a special file";
	const inside = within(legacyRoot, literal) ?? within(realRoot, literal) ?? within(realRoot, resolved);
	let linkTarget = literal;
	if (inside !== undefined) {
		if (Object.hasOwn(UNCOPIED_SUBDIRS, inside.split(path.sep)[0] as string)) {
			return "symlink into an uncopied location";
		}
		const from = path.dirname(path.join(configRoot, entry.relativePath));
		const to = path.join(configRoot, inside);
		// A Windows junction holds an absolute target, resolved where the link is made: staging.
		const junction = process.platform === "win32" && target.isDirectory();
		linkTarget = junction ? to : path.relative(from, to) || ".";
	}
	return { ...entry, linkTarget, linksToDirectory: target.isDirectory() };
}

/**
 * Walk the legacy tree and classify what may be copied. Special files (FIFOs, sockets, devices)
 * are never copied: reading one back during verification could block forever.
 */
function scanLegacy(context: MigrationContext): LayoutScan {
	const collected: LayoutTreeEntry[] = [];
	const uncopied = new Set<string>();
	collectTreeEntries(context.legacyRoot, "", collected, uncopied);
	const entries = new Map<string, LayoutTreeEntry>();
	const skipped = new Map<string, string>();
	each(collected, entry => {
		const classified =
			entry.kind === "other" ? "special file" : entry.kind === "symlink" ? classifyLink(context, entry) : entry;
		if (typeof classified === "string") skipped.set(entry.relativePath, classified);
		else entries.set(entry.relativePath, classified);
	});
	return { entries, uncopied, skipped };
}

/** Copy one classified entry into staging; `false` when its owner removed it first. */
function stageEntry(source: string, staged: string, entry: LayoutTreeEntry): boolean {
	fs.mkdirSync(path.dirname(staged), { recursive: true });
	removeEntry(staged);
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
		fs.cpSync(source, staged);
	} catch (error) {
		if (!isEnoent(error)) throw error;
		if (!fs.lstatSync(source, { throwIfNoEntry: false })) return false;
		// Removed and recreated under the copy: take the new file.
		fs.cpSync(source, staged, { force: true });
	}
	return true;
}

/**
 * Snapshot one live store into staging. A store is never copied file by file while it may be
 * written, so a snapshot that keeps failing aborts the migration. Two kinds are copied as files
 * instead: a store SQLite already calls damaged, and a browser profile's (disposable, and held
 * exclusively by a running browser).
 */
function snapshotStore(
	context: MigrationContext,
	staging: string,
	entry: LayoutTreeEntry,
): "snapshot" | "copy" | "gone" {
	const source = path.join(context.legacyRoot, entry.relativePath);
	const staged = path.join(staging, entry.relativePath);
	const disposable = entry.relativePath.split(path.sep)[0] === BROWSER_PROFILES_DIR;
	const snapshot = context.options.snapshotDatabase ?? snapshotSqliteDatabase;
	fs.mkdirSync(path.dirname(staged), { recursive: true });
	let failure: (Error & { code?: string }) | undefined;
	const taken = first(Array.from({ length: disposable ? 1 : SNAPSHOT_ATTEMPTS }), () => {
		removeEntry(staged);
		try {
			snapshot(source, staged);
			fs.chmodSync(staged, entry.mode);
			return true;
		} catch (error) {
			failure = error as Error & { code?: string };
			return undefined;
		}
	});
	if (taken) return "snapshot";
	removeEntry(staged);
	if (!fs.existsSync(source)) return "gone";
	if (disposable || DAMAGED_STORE_CODES.has(failure?.code ?? "")) {
		context.log(`database copied as a file: ${entry.relativePath} (${failure?.message})`);
		return "copy";
	}
	throw new Error(`database snapshot failed: ${entry.relativePath} (${failure?.message})`);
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

/**
 * Fill `staging` from the legacy tree: a bulk copy, a catch-up pass over what appeared, changed
 * or vanished while it ran, database snapshots last so they are the freshest, then verification
 * against the live files. Returns the entries staging now holds.
 */
function stageLegacyTree(
	context: MigrationContext,
	staging: string,
	initial: LayoutScan,
): { entries: ReadonlyMap<string, LayoutTreeEntry>; snapshots: number } {
	const { legacyRoot, log } = context;
	const stores = new Set<string>();
	const gone = new Set<string>();
	const source = (entry: LayoutTreeEntry): string => path.join(legacyRoot, entry.relativePath);
	const staged = (entry: LayoutTreeEntry): string => path.join(staging, entry.relativePath);
	const noteStore = (entry: LayoutTreeEntry): void => {
		if (entry.kind === "file" && isSqliteDatabase(source(entry))) stores.add(entry.relativePath);
	};
	/** Stores and their sidecars wait for the snapshot pass. */
	const deferred = (entry: LayoutTreeEntry): boolean => {
		const base = sidecarBase(entry.relativePath);
		return stores.has(entry.relativePath) || (base !== undefined && stores.has(base));
	};
	const copy = (entry: LayoutTreeEntry): void => {
		if (entry.kind === "directory") {
			fs.mkdirSync(staged(entry), { recursive: true });
		} else if (!stageEntry(source(entry), staged(entry), entry)) {
			gone.add(entry.relativePath);
			log(`removed by its owner during the copy: ${entry.relativePath}`);
		}
	};

	each(initial.entries.values(), noteStore);
	each(initial.entries.values(), entry => {
		if (!deferred(entry)) copy(entry);
	});

	// Catch-up: processes on the legacy root kept working while the bulk copy ran.
	const latest = scanLegacy(context).entries;
	each(initial.entries.values(), entry => {
		if (latest.has(entry.relativePath)) return;
		removeEntry(staged(entry));
		if (!gone.has(entry.relativePath)) log(`removed by its owner during the copy: ${entry.relativePath}`);
	});
	gone.clear();
	const changed = [...latest.values()].filter(entry => {
		const before = initial.entries.get(entry.relativePath);
		if (before === undefined || before.kind !== entry.kind) return true;
		if (entry.kind === "directory") return false;
		return entry.linkTarget !== undefined
			? before.linkTarget !== entry.linkTarget
			: before.size !== entry.size || before.mtimeMs !== entry.mtimeMs;
	});
	// Stores first: a file that only now has a SQLite header must defer its sidecars too.
	each(changed, noteStore);
	each(changed, entry => {
		if (!deferred(entry)) copy(entry);
	});

	let snapshots = 0;
	const copiedAsFiles = new Set<string>();
	each(stores, relativePath => {
		const entry = latest.get(relativePath);
		if (!entry) return;
		const family = [relativePath, ...DATABASE_SIDECARS.map(suffix => `${relativePath}${suffix}`)];
		// Nothing staged earlier may sit beside the snapshot: a stale journal would be replayed onto it.
		each(family, member => removeEntry(path.join(staging, member)));
		const outcome = snapshotStore(context, staging, entry);
		each(family, member => {
			const sibling = latest.get(member);
			if (!sibling) return;
			if (outcome === "copy") {
				copiedAsFiles.add(member);
				copy(sibling);
			} else if (member !== relativePath || outcome === "gone") {
				gone.add(member);
			}
		});
		if (outcome === "snapshot") snapshots += 1;
	});

	const kept = new Map([...latest].filter(([relativePath]) => !gone.has(relativePath)));
	const plain = [...kept.values()].filter(
		entry => entry.kind === "file" && !stores.has(entry.relativePath) && !copiedAsFiles.has(entry.relativePath),
	);
	// Verification: per-file sizes against the live source, and a spot check of content hashes
	// spread across the whole tree. A file that changed under the copy is copied once more.
	const sampleStep = Math.max(1, Math.floor(plain.length / 64));
	each(plain, (entry, index) => {
		const hashed = index % sampleStep === 0;
		if (stagedMatches(source(entry), staged(entry), entry.size, hashed)) return;
		const size = fs.statSync(source(entry), { throwIfNoEntry: false })?.size ?? entry.size;
		if (!stageEntry(source(entry), staged(entry), entry)) {
			kept.delete(entry.relativePath);
			log(`removed by its owner during the copy: ${entry.relativePath}`);
			return;
		}
		if (!stagedMatches(source(entry), staged(entry), size, hashed)) {
			throw new Error(`verification failed: ${entry.relativePath} keeps changing or did not copy intact`);
		}
	});
	const files = [...kept.values()].filter(entry => entry.kind === "file").length;
	const degradedLinks = [...kept.values()].filter(
		entry => entry.linkTarget !== undefined && fs.lstatSync(staged(entry), { throwIfNoEntry: false })?.isFile(),
	).length;
	const stagedFiles = countFiles(staging) - degradedLinks;
	if (stagedFiles !== files) {
		throw new Error(`verification failed: staged ${stagedFiles} files, legacy has ${files}`);
	}
	// Directory modes last, so a read-only legacy directory never blocks its own copy.
	each(kept.values(), entry => {
		if (entry.kind === "directory") fs.chmodSync(staged(entry), entry.mode | 0o700);
	});
	log(`staged copy verified: ${files} files (${snapshots} database snapshots)`);
	return { entries: kept, snapshots };
}

/** Take back what an earlier attempt promoted before it died: the legacy tree has moved on since. */
function revertPartialPromotion(configRoot: string, log: (message: string) => void): void {
	const journal = path.join(configRoot, MIGRATION_JOURNAL_FILE_NAME);
	const stat = fs.lstatSync(journal, { throwIfNoEntry: false });
	if (!stat) return;
	const lines = stat.isFile() ? fs.readFileSync(journal, "utf8").split("\n") : [];
	let reverted = 0;
	each(lines, relativePath => {
		const target = path.resolve(configRoot, relativePath);
		if (!relativePath || within(configRoot, target) === undefined) return;
		if (firstSymlinkedComponent(configRoot, path.dirname(relativePath)) !== undefined) return;
		const existing = fs.lstatSync(target, { throwIfNoEntry: false });
		if (!existing || existing.isDirectory()) return;
		fs.unlinkSync(target);
		reverted += 1;
	});
	removeEntry(journal);
	log(`took back ${reverted} files promoted by an unfinished attempt`);
}

function ownRecord(relativePath: string): boolean {
	return relativePath === LAYOUT_FILE_NAME || relativePath === MIGRATION_LOG_FILE_NAME;
}

/**
 * Move staged entries into the new root. A file the new root already has is never overwritten:
 * the collision is logged and the new root's copy wins. A kind clash aborts instead, because
 * keeping it would let the marker certify a tree that silently lost state.
 */
function promote(
	context: MigrationContext,
	staging: string,
	entries: ReadonlyMap<string, LayoutTreeEntry>,
	conflicts: string[],
): number {
	const { configRoot, log } = context;
	const present = (relativePath: string): boolean => {
		try {
			return fs.lstatSync(path.join(configRoot, relativePath), { throwIfNoEntry: false }) !== undefined;
		} catch {
			// A parent that is not a directory: the walk below reports the clash.
			return false;
		}
	};
	// Where the new root keeps its own database, the legacy sidecars must not land beside it.
	const orphaned = new Set(
		[...entries.keys()].filter(relativePath => {
			const base = sidecarBase(relativePath);
			return base !== undefined && entries.get(base)?.kind === "file" && present(base);
		}),
	);
	// The marker and the log are the migration's own: an unfinished attempt never takes them back.
	const planned = [...entries.values()].filter(
		entry => entry.kind !== "directory" && !ownRecord(entry.relativePath) && !present(entry.relativePath),
	);
	const journal = path.join(configRoot, MIGRATION_JOURNAL_FILE_NAME);
	removeEntry(journal);
	fs.writeFileSync(journal, planned.map(entry => `${entry.relativePath}\n`).join(""), { flag: "wx" });

	let copiedFileCount = 0;
	each(entries.values(), entry => {
		const { relativePath } = entry;
		const target = path.join(configRoot, relativePath);
		const keep = (reason: string): void => {
			conflicts.push(relativePath);
			log(`conflict: ${relativePath} ${reason}`);
		};
		if (orphaned.has(relativePath)) return keep("belongs to a database the new root already has; not promoted");
		const linked = firstSymlinkedComponent(configRoot, relativePath);
		if (linked !== undefined) {
			return keep(`sits at or under symlinked ${linked} in the new root; not promoted through it`);
		}
		const existing = fs.lstatSync(target, { throwIfNoEntry: false });
		if (entry.kind === "directory") {
			if (existing && !existing.isDirectory()) {
				throw new Error(
					`type clash at ${relativePath}: the legacy tree has a directory but the new root has a non-directory`,
				);
			}
			fs.mkdirSync(target, { recursive: true });
			if (!existing) fs.chmodSync(target, entry.mode | 0o700);
			return;
		}
		if (ownRecord(relativePath)) {
			log(`skipped legacy ${relativePath}: superseded by the migration's own record`);
			return;
		}
		if (existing?.isDirectory()) {
			// An empty directory makes way for a legacy link to a directory; anything else is a clash.
			if (!entry.linksToDirectory || fs.readdirSync(target).length > 0) {
				throw new Error(
					`type clash at ${relativePath}: the legacy tree has a file or link but the new root has a directory`,
				);
			}
			fs.rmdirSync(target);
		} else if (existing) {
			return keep("already exists in the new root; kept the new root's copy");
		} else {
			// A sidecar with no database of its own would be replayed onto the one arriving.
			each(DATABASE_SIDECARS, suffix => {
				const stray = `${target}${suffix}`;
				if (entries.has(`${relativePath}${suffix}`) || !fs.existsSync(stray)) return;
				fs.renameSync(stray, `${stray}.orphaned`);
				log(`set aside ${relativePath}${suffix}: left in the new root without its database`);
			});
		}
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.renameSync(path.join(staging, relativePath), target);
		if (entry.kind === "file") copiedFileCount += 1;
	});
	return copiedFileCount;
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
	removeEntry(pending);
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
	legacyRelatives: ReadonlyMap<string, unknown> | undefined,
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

/** No legacy state: a fresh layout whose marker names no source. */
function writeFreshLayout({
	configRoot,
	legacyRoot,
	base,
	log,
	flushLog,
	settle,
}: MigrationContext): ContinuumLayoutMigrationResult {
	try {
		fs.mkdirSync(configRoot, { recursive: true });
		ensureKnownSubdirs(configRoot, undefined, log);
		const layout = writeLayoutMarker(configRoot, null, 0);
		log(
			`fresh layout: no legacy root at ${legacyRoot}; marker written (migratedFrom=null, sourceFileCount=0, completedAt=${layout.completedAt})`,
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

/** One migration attempt, run under the lease when there is one. */
function migrateLegacyTree(context: MigrationContext): ContinuumLayoutMigrationResult {
	const { options, configRoot, legacyRoot, base, log, flushLog, settle } = context;
	const existing = readContinuumLayout(configRoot);
	if (existing.status === "invalid") {
		log(`existing ${LAYOUT_FILE_NAME} is invalid (${existing.reason}); treating the root as not migrated`);
	}
	let skipped: string[] = [];
	let sourceFileCount = 0;
	let phase = "";
	const abort = (message: string, extra?: Partial<ContinuumLayoutMigrationResult>): ContinuumLayoutMigrationResult => {
		log(`migration aborted${phase}: ${message}; continuing on the legacy root, no marker written`);
		flushLog();
		return { ...base, status: "aborted", sourceFileCount, skipped, error: message, ...extra };
	};

	try {
		revertPartialPromotion(configRoot, log);
	} catch (error) {
		return abort((error as Error).message);
	}
	if (!isDirectory(legacyRoot)) return writeFreshLayout(context);

	log(`migration started: legacy root ${legacyRoot} -> config root ${configRoot}`);
	let scan: LayoutScan;
	try {
		scan = scanLegacy(context);
	} catch (error) {
		return abort(`legacy tree unreadable (${(error as Error).message})`);
	}
	// Uncopied locations are not even scanned: they stay in the legacy root, untouched.
	each(scan.uncopied, subdir => log(UNCOPIED_SUBDIRS[subdir] as string));
	each(scan.skipped, ([relativePath, reason]) => log(`skipped ${reason}: ${relativePath}`));
	each(scan.entries.values(), entry => {
		if (entry.linkTarget !== undefined) log(`symlink recreated: ${entry.relativePath} -> ${entry.linkTarget}`);
	});
	skipped = [...scan.skipped.keys()];
	sourceFileCount = [...scan.entries.values()].filter(entry => entry.kind === "file").length;

	if ([...scan.entries.values()].every(entry => entry.kind === "directory")) {
		// Empty legacy root: skip the copy, write a fresh layout that records the source.
		try {
			fs.mkdirSync(configRoot, { recursive: true });
			const absentInLegacy = ensureKnownSubdirs(configRoot, scan.entries, log);
			const layout = writeLayoutMarker(configRoot, legacyRoot, 0);
			log(
				`empty legacy root: marker written (migratedFrom=${legacyRoot}, sourceFileCount=0, completedAt=${layout.completedAt})`,
			);
			flushLog();
			settle();
			return { ...base, status: "migrated", sourceFileCount: 0, absentInLegacy, skipped };
		} catch (error) {
			return abort((error as Error).message);
		}
	}

	options.onCopyStart?.(legacyRoot, configRoot);
	// Staging is per-process and private: credentials pass through it.
	const staging = path.join(configRoot, `${MIGRATION_STAGING_DIR_NAME}-${process.pid}`);
	const conflicts: string[] = [];
	let copiedFileCount = 0;
	let absentInLegacy: string[] = [];
	try {
		fs.mkdirSync(configRoot, { recursive: true });
		if ((fs.statSync(legacyRoot).mode & 0o077) === 0) fs.chmodSync(configRoot, 0o700);
		sweepStaleStaging(configRoot, log);
		fs.mkdirSync(staging, { mode: 0o700 });
		const staged = stageLegacyTree(context, staging, scan);
		sourceFileCount = [...staged.entries.values()].filter(entry => entry.kind === "file").length;
		phase = " during promotion";
		copiedFileCount = promote(context, staging, staged.entries, conflicts);
		removeEntry(staging);
		absentInLegacy = ensureKnownSubdirs(configRoot, staged.entries, log);
		const layout = writeLayoutMarker(configRoot, legacyRoot, sourceFileCount);
		removeEntry(path.join(configRoot, MIGRATION_JOURNAL_FILE_NAME));
		log(
			`migration complete: copied ${copiedFileCount} of ${sourceFileCount} files, ${conflicts.length} conflicts, ${absentInLegacy.length} sublocations absent-in-legacy, ${skipped.length} skipped; marker written (completedAt=${layout.completedAt})`,
		);
	} catch (error) {
		try {
			removeEntry(staging);
		} catch {}
		return abort((error as Error).message, { conflicts, copiedFileCount });
	}
	flushLog();
	settle();
	return { ...base, status: "migrated", sourceFileCount, copiedFileCount, conflicts, absentInLegacy, skipped };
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
 * The legacy tree is copied into `<new root>/.staging-<pid>`, caught up with what changed
 * meanwhile, verified against the live files, then promoted: a file the new root already has is
 * never overwritten or deleted. Only then is the {@link LAYOUT_FILE_NAME} marker written. A
 * failure at any stage aborts: staging is discarded, no marker is written, resolution keeps
 * falling back to the legacy root, and the failure lands in the migration log. The legacy files
 * are never written (reading a SQLite store may create its `-wal` and `-shm` companions).
 * `wt/` and `run/` are not copied (see {@link UNCOPIED_SUBDIRS}). Symlinks are recreated, never
 * followed during promotion, so linked hooks, skills and plugins keep working.
 */
export function ensureContinuumLayoutMigration(
	options: ContinuumLayoutMigrationOptions = {},
): ContinuumLayoutMigrationResult {
	const home = options.home ?? os.homedir();
	const configRoot = options.configRoot ?? defaultConfigRootForHome(home);
	const legacyRoot = options.legacyRoot ?? path.join(home, LEGACY_CONFIG_DIR_NAME);
	const base: MigrationContext["base"] = {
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
		if (same) resetHomeConfigDirCache();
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
			// Never migrate unguarded: two copies into one root could interleave their promotions.
			log(`migration aborted: lease unavailable (${(error as Error).message}); continuing on the legacy root`);
			flushLog();
			return { ...base, status: "aborted", sourceFileCount: 0, error: (error as Error).message };
		}
		if (lease === null) return { ...base, status: "busy", sourceFileCount: 0 };
	}
	try {
		// Another process may have finished between the first read and the lease.
		return settled() ?? migrateLegacyTree({ options, configRoot, legacyRoot, base, log, flushLog, settle });
	} finally {
		lease?.release();
	}
}

let layoutMigrationAttempted = false;

/**
 * The once-per-process startup entry for {@link ensureContinuumLayoutMigration}. Skipped off
 * the main thread, under the test runtime (suites opt in by calling
 * {@link ensureContinuumLayoutMigration} directly), and when `CONTINUUM_CONFIG_DIR` points
 * anywhere but the default root: an explicitly relocated root is operator-managed. Wired from
 * the coding-agent CLI entry only: library and test contexts never copy a tree as a side effect.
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
