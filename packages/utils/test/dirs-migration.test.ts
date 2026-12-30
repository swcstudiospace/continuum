import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { getBaseConfigRoot, LAYOUT_FILE_NAME, readContinuumLayout } from "@swcstudio/continuum-utils/dirs";
import {
	__resetLayoutMigrationForTests,
	ensureContinuumLayoutMigration,
	MIGRATION_JOURNAL_FILE_NAME,
	MIGRATION_LOG_FILE_NAME,
	MIGRATION_STAGING_DIR_NAME,
	runLayoutMigrationOnce,
} from "@swcstudio/continuum-utils/layout-migration";
import { snapshotSqliteDatabase } from "@swcstudio/continuum-utils/sqlite-snapshot";
import { saveEnv } from "./helpers/Uutils2";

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

describe("layout migration", () => {
	let home = "";
	let configRoot = "";
	let legacyRoot = "";
	let restoreEnv: () => void;

	beforeEach(() => {
		restoreEnv = saveEnv("CONTINUUM_CONFIG_DIR", "PI_CONFIG_DIR", "OMP_CONFIG_DIR");
		delete process.env.CONTINUUM_CONFIG_DIR;
		delete process.env.PI_CONFIG_DIR;
		delete process.env.OMP_CONFIG_DIR;
		home = fs.mkdtempSync(path.join(os.tmpdir(), "continuum-migration-"));
		configRoot = path.join(home, ".continuum");
		legacyRoot = path.join(home, ".omp");
	});

	afterEach(() => {
		restoreEnv();
		fs.rmSync(home, { recursive: true, force: true });
	});

	function seedLegacyFile(relative: string, contents: string): void {
		const target = path.join(legacyRoot, relative);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, contents);
	}

	function readMarker(): {
		migratedFrom: string | null;
		sourceFileCount: number;
		layoutVersion: number;
	} {
		return JSON.parse(fs.readFileSync(path.join(configRoot, LAYOUT_FILE_NAME), "utf8"));
	}

	function readLog(): string {
		return fs.readFileSync(path.join(configRoot, MIGRATION_LOG_FILE_NAME), "utf8");
	}

	it("copies the legacy tree through staging, writes the marker, and is a no-op on the second run", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		seedLegacyFile(path.join("agent", "sessions", "one.json"), "{}\n");
		// `agent/memories` is a known sublocation the legacy tree does not have.

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.sourceFileCount).toBe(2);
		expect(result.copiedFileCount).toBe(2);
		expect(result.absentInLegacy).toContain(path.join("agent", "memories"));

		expect(fs.readFileSync(path.join(configRoot, "config.yml"), "utf8")).toBe("legacy config\n");
		expect(fs.readFileSync(path.join(configRoot, "agent", "sessions", "one.json"), "utf8")).toBe("{}\n");
		expect(fs.existsSync(path.join(configRoot, "agent", "memories"))).toBe(true);
		expect(fs.existsSync(path.join(configRoot, MIGRATION_STAGING_DIR_NAME))).toBe(false);

		const marker = readMarker();
		expect(marker.layoutVersion).toBe(1);
		expect(marker.migratedFrom).toBe(legacyRoot);
		expect(marker.sourceFileCount).toBe(2);
		const read = readContinuumLayout(configRoot);
		expect(read.status).toBe("valid");

		const log = readLog();
		expect(log).toContain("absent-in-legacy");
		expect(log).toContain("migration complete");

		const again = ensureContinuumLayoutMigration({ home });
		expect(again.status).toBe("already-migrated");
		expect(again.sourceFileCount).toBe(2);
		expect(readMarker()).toEqual(marker);
	});

	it("writes a fresh layout with a zero-count marker for an empty legacy root", () => {
		fs.mkdirSync(legacyRoot, { recursive: true });

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.sourceFileCount).toBe(0);
		const marker = readMarker();
		expect(marker.migratedFrom).toBe(legacyRoot);
		expect(marker.sourceFileCount).toBe(0);
		expect(fs.existsSync(path.join(configRoot, "agent", "sessions"))).toBe(true);
		expect(readLog()).toContain("empty legacy root");
	});

	it("creates a fresh layout with migratedFrom null when no legacy root exists", () => {
		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("fresh");
		const marker = readMarker();
		expect(marker.migratedFrom).toBeNull();
		expect(marker.sourceFileCount).toBe(0);
		expect(readLog()).toContain("fresh layout");
	});

	it("merges into a marker-less pre-created root without overwriting its files", () => {
		seedLegacyFile(path.join("agent", "config.yml"), "legacy\n");
		seedLegacyFile(path.join("agent", "only-legacy.txt"), "from legacy\n");
		const preExisting = path.join(configRoot, "agent", "config.yml");
		fs.mkdirSync(path.dirname(preExisting), { recursive: true });
		fs.writeFileSync(preExisting, "already here\n");
		fs.writeFileSync(path.join(configRoot, "keep.txt"), "keep me\n");

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.conflicts).toEqual([path.join("agent", "config.yml")]);
		expect(result.copiedFileCount).toBe(1);
		expect(fs.readFileSync(preExisting, "utf8")).toBe("already here\n");
		expect(fs.readFileSync(path.join(configRoot, "keep.txt"), "utf8")).toBe("keep me\n");
		expect(fs.readFileSync(path.join(configRoot, "agent", "only-legacy.txt"), "utf8")).toBe("from legacy\n");
		expect(readLog()).toContain("conflict");
	});

	it("leaves the retired wt/ tree in the legacy root and logs it as retired", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		seedLegacyFile(path.join("wt", "checkout", "file.txt"), "worktree state\n");

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.sourceFileCount).toBe(1);
		expect(fs.existsSync(path.join(configRoot, "wt"))).toBe(false);
		expect(fs.readFileSync(path.join(legacyRoot, "wt", "checkout", "file.txt"), "utf8")).toBe("worktree state\n");
		expect(readLog()).toContain("retired location: wt/");
	});

	it("restarts cleanly when an interrupted attempt left staging behind", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		const staging = path.join(configRoot, MIGRATION_STAGING_DIR_NAME);
		fs.mkdirSync(staging, { recursive: true });
		fs.writeFileSync(path.join(staging, "junk.txt"), "partial copy\n");

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(fs.existsSync(staging)).toBe(false);
		expect(fs.existsSync(path.join(configRoot, "junk.txt"))).toBe(false);
		expect(readContinuumLayout(configRoot).status).toBe("valid");
	});

	it.skipIf(typeof process.getuid === "function" && process.getuid() === 0)(
		"aborts on an unreadable legacy file and writes no marker",
		() => {
			seedLegacyFile("config.yml", "legacy config\n");
			const unreadable = path.join(legacyRoot, "agent", "secret.txt");
			seedLegacyFile(path.join("agent", "secret.txt"), "secret\n");
			fs.chmodSync(unreadable, 0o000);
			try {
				const result = ensureContinuumLayoutMigration({ home });
				expect(result.status).toBe("aborted");
				expect(result.error).toBeTruthy();
				expect(fs.existsSync(path.join(configRoot, LAYOUT_FILE_NAME))).toBe(false);
				expect(fs.existsSync(path.join(configRoot, MIGRATION_STAGING_DIR_NAME))).toBe(false);
				expect(readLog()).toContain("migration aborted");
				// The legacy tree is untouched and still the resolution fallback.
				expect(fs.existsSync(path.join(legacyRoot, "config.yml"))).toBe(true);
			} finally {
				fs.chmodSync(unreadable, 0o644);
			}
		},
	);

	it("recreates symlinks so they mean the same from the new root", () => {
		seedLegacyFile(path.join("agent", "real.txt"), "real contents\n");
		fs.symlinkSync(path.join(legacyRoot, "agent", "real.txt"), path.join(legacyRoot, "agent", "link-in.txt"));
		const outside = path.join(home, "outside.ts");
		fs.writeFileSync(outside, "linked hook\n");
		fs.symlinkSync(outside, path.join(legacyRoot, "agent", "link-out.ts"));
		fs.symlinkSync(path.join(legacyRoot, "agent"), path.join(legacyRoot, "agent", "link-dir"));

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.sourceFileCount).toBe(1);
		const linkIn = path.join(configRoot, "agent", "link-in.txt");
		expect(fs.readlinkSync(linkIn)).toBe("real.txt");
		expect(fs.readFileSync(linkIn, "utf8")).toBe("real contents\n");
		expect(fs.readlinkSync(path.join(configRoot, "agent", "link-out.ts"))).toBe(fs.realpathSync(outside));
		expect(fs.realpathSync(path.join(configRoot, "agent", "link-dir"))).toBe(
			fs.realpathSync(path.join(configRoot, "agent")),
		);
		expect(readLog()).toContain("symlink recreated");
	});

	it("skips dangling links, browser lock links and links into uncopied locations", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		seedLegacyFile(path.join("run", "daemon", "daemon.sock-info"), "live\n");
		fs.symlinkSync(path.join(home, "nowhere"), path.join(legacyRoot, "dangling"));
		fs.symlinkSync(path.join(home, ".omp", "config.yml"), path.join(legacyRoot, "SingletonLock"));
		fs.symlinkSync(path.join(legacyRoot, "run", "daemon"), path.join(legacyRoot, "into-run"));

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect([...result.skipped].sort()).toEqual(["SingletonLock", "dangling", "into-run"]);
		expect(fs.existsSync(path.join(configRoot, "run", "daemon"))).toBe(false);
		expect(fs.existsSync(path.join(configRoot, "run"))).toBe(true);
		expect(readLog()).toContain("runtime location: run/");
	});

	it("survives files that change or vanish between the scan and the copy", () => {
		const session = path.join("agent", "sessions", "live.jsonl");
		seedLegacyFile(session, '{"a":1}\n');
		seedLegacyFile("config.yml", "before\n");
		seedLegacyFile(path.join("agent", "launch.claim"), "1234\n");

		const result = ensureContinuumLayoutMigration({
			home,
			onCopyStart: () => {
				fs.appendFileSync(path.join(legacyRoot, session), '{"a":2}\n');
				fs.writeFileSync(path.join(legacyRoot, "config.yml"), "rewritten while copying\n");
				fs.rmSync(path.join(legacyRoot, "agent", "launch.claim"));
			},
		});
		expect(result.status).toBe("migrated");
		expect(fs.readFileSync(path.join(configRoot, session), "utf8")).toBe('{"a":1}\n{"a":2}\n');
		expect(fs.readFileSync(path.join(configRoot, "config.yml"), "utf8")).toBe("rewritten while copying\n");
		expect(fs.existsSync(path.join(configRoot, "agent", "launch.claim"))).toBe(false);
		expect(readLog()).toContain("removed by its owner during the copy");
	});

	it("snapshots a live SQLite store instead of copying it with its write-ahead log", () => {
		const store = path.join(legacyRoot, "agent", "agent.db");
		fs.mkdirSync(path.dirname(store), { recursive: true });
		const live = new Database(store);
		try {
			live.run("PRAGMA journal_mode = WAL");
			live.run("CREATE TABLE auth (provider TEXT)");
			live.run("INSERT INTO auth VALUES ('anthropic')");
			expect(fs.existsSync(`${store}-wal`)).toBe(true);

			const result = ensureContinuumLayoutMigration({ home, snapshotDatabase: snapshotSqliteDatabase });
			expect(result.status).toBe("migrated");
		} finally {
			live.close();
		}
		const copy = path.join(configRoot, "agent", "agent.db");
		expect(fs.existsSync(`${copy}-wal`)).toBe(false);
		const migrated = new Database(copy, { readonly: true });
		try {
			expect(migrated.query("SELECT provider FROM auth").all()).toEqual([{ provider: "anthropic" }]);
		} finally {
			migrated.close();
		}
		expect(readLog()).toContain("1 database snapshots");
	});

	it("never lands legacy sidecars beside a database the new root already has", () => {
		seedLegacyFile(path.join("agent", "agent.db"), "legacy store");
		seedLegacyFile(path.join("agent", "agent.db-wal"), "legacy wal");
		fs.mkdirSync(path.join(configRoot, "agent"), { recursive: true });
		fs.writeFileSync(path.join(configRoot, "agent", "agent.db"), "current store");

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(fs.existsSync(path.join(configRoot, "agent", "agent.db-wal"))).toBe(false);
		expect(result.conflicts).toContain(path.join("agent", "agent.db-wal"));
	});

	it("copies what appears while the bulk copy runs", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		let ran = false;
		const result = ensureContinuumLayoutMigration({
			home,
			onCopyStart: () => {
				ran = true;
				seedLegacyFile(path.join("agent", "sessions", "new.jsonl"), "{}\n");
			},
		});
		expect(ran).toBe(true);
		expect(result.status).toBe("migrated");
		expect(fs.readFileSync(path.join(configRoot, "agent", "sessions", "new.jsonl"), "utf8")).toBe("{}\n");
	});

	it("snapshots a store that carries no database suffix", () => {
		const store = path.join(legacyRoot, "agent", "Cookies");
		fs.mkdirSync(path.dirname(store), { recursive: true });
		const live = new Database(store);
		live.run("PRAGMA journal_mode = WAL");
		live.run("CREATE TABLE c (v TEXT)");
		live.run("INSERT INTO c VALUES ('kept')");
		fs.chmodSync(store, 0o600);
		try {
			expect(ensureContinuumLayoutMigration({ home }).status).toBe("migrated");
		} finally {
			live.close();
		}
		const copy = path.join(configRoot, "agent", "Cookies");
		expect(fs.existsSync(`${copy}-wal`)).toBe(false);
		expect(fs.statSync(copy).mode & 0o777).toBe(0o600);
		const migrated = new Database(copy, { readonly: true });
		expect(migrated.query("SELECT v FROM c").all()).toEqual([{ v: "kept" }]);
		migrated.close();
	});

	it("aborts rather than copy a live store whose snapshot keeps failing", () => {
		seedLegacyFile(path.join("agent", "agent.db"), "SQLite format 3\0pages");
		let attempts = 0;
		const result = ensureContinuumLayoutMigration({
			home,
			snapshotDatabase: () => {
				attempts++;
				throw Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" });
			},
		});
		expect(result.status).toBe("aborted");
		expect(result.error).toContain("database snapshot failed");
		expect(attempts).toBe(3);
		expect(fs.existsSync(path.join(configRoot, LAYOUT_FILE_NAME))).toBe(false);
		expect(fs.existsSync(path.join(configRoot, "agent", "agent.db"))).toBe(false);
	});

	it("copies an already damaged store, or a browser profile's, as a file", () => {
		seedLegacyFile(path.join("agent", "broken.db"), "SQLite format 3\0garbage");
		seedLegacyFile(path.join("browser-profiles", "p", "History"), "SQLite format 3\0held");
		const result = ensureContinuumLayoutMigration({
			home,
			snapshotDatabase: source => {
				const code = source.endsWith("broken.db") ? "SQLITE_CORRUPT" : "SQLITE_BUSY";
				throw Object.assign(new Error(code), { code });
			},
		});
		expect(result.status).toBe("migrated");
		expect(fs.readFileSync(path.join(configRoot, "agent", "broken.db"), "utf8")).toContain("garbage");
		expect(fs.readFileSync(path.join(configRoot, "browser-profiles", "p", "History"), "utf8")).toContain("held");
		expect(readLog()).toContain("database copied as a file");
	});

	it("takes back what an unfinished attempt promoted before copying again", () => {
		seedLegacyFile(path.join("agent", "token"), "token-2");
		fs.mkdirSync(path.join(configRoot, "agent"), { recursive: true });
		fs.writeFileSync(path.join(configRoot, "agent", "token"), "token-1");
		fs.writeFileSync(path.join(configRoot, MIGRATION_JOURNAL_FILE_NAME), `${path.join("agent", "token")}\n`);

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.conflicts).toEqual([]);
		expect(fs.readFileSync(path.join(configRoot, "agent", "token"), "utf8")).toBe("token-2");
		expect(fs.existsSync(path.join(configRoot, MIGRATION_JOURNAL_FILE_NAME))).toBe(false);
	});

	it("keeps the earlier attempt's log when it takes a promotion back", () => {
		seedLegacyFile(path.join("agent", "token"), "token\n");
		seedLegacyFile(MIGRATION_LOG_FILE_NAME, "legacy log\n");
		seedLegacyFile(path.join("agent", "sessions", "one.json"), "{}\n");
		const clash = path.join(configRoot, "agent", "sessions");
		fs.mkdirSync(path.dirname(clash), { recursive: true });
		fs.writeFileSync(clash, "not a directory\n");
		expect(ensureContinuumLayoutMigration({ home }).status).toBe("aborted");

		fs.rmSync(clash);
		expect(ensureContinuumLayoutMigration({ home }).status).toBe("migrated");
		expect(readLog()).toContain("aborted during promotion");
		expect(readLog()).not.toContain("legacy log");
	});

	it("sets aside a sidecar left in the new root without its database", () => {
		seedLegacyFile(path.join("agent", "agent.db"), "legacy store");
		fs.mkdirSync(path.join(configRoot, "agent"), { recursive: true });
		fs.writeFileSync(path.join(configRoot, "agent", "agent.db-wal"), "stale wal");

		expect(ensureContinuumLayoutMigration({ home }).status).toBe("migrated");
		expect(fs.existsSync(path.join(configRoot, "agent", "agent.db-wal"))).toBe(false);
		expect(fs.existsSync(path.join(configRoot, "agent", "agent.db-wal.orphaned"))).toBe(true);
	});

	it("keeps an outside link's literal target and lets it replace an empty directory", () => {
		const release = path.join(home, "releases", "v1");
		fs.mkdirSync(release, { recursive: true });
		const current = path.join(home, "current");
		fs.symlinkSync(release, current);
		seedLegacyFile("config.yml", "x\n");
		fs.mkdirSync(path.join(legacyRoot, "agent"), { recursive: true });
		fs.symlinkSync(current, path.join(legacyRoot, "agent", "sessions"));
		fs.mkdirSync(path.join(configRoot, "agent", "sessions"), { recursive: true });

		expect(ensureContinuumLayoutMigration({ home }).status).toBe("migrated");
		expect(fs.readlinkSync(path.join(configRoot, "agent", "sessions"))).toBe(current);
	});

	it("stays on the legacy root while another process holds the migration lease", () => {
		seedLegacyFile("config.yml", "legacy config\n");

		const busy = ensureContinuumLayoutMigration({ home, acquireLease: () => null });
		expect(busy.status).toBe("busy");
		expect(fs.existsSync(path.join(configRoot, LAYOUT_FILE_NAME))).toBe(false);

		let released = 0;
		const result = ensureContinuumLayoutMigration({ home, acquireLease: () => ({ release: () => released++ }) });
		expect(result.status).toBe("migrated");
		expect(released).toBe(1);
	});

	it("skips special files instead of copying or reading them", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		fs.mkdirSync(path.join(legacyRoot, "agent"), { recursive: true });
		const fifo = path.join(legacyRoot, "agent", "pipe");
		const made = Bun.spawnSync(["mkfifo", fifo]);
		if (made.exitCode !== 0) return; // mkfifo unavailable on this platform

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.skipped).toContain(path.join("agent", "pipe"));
		expect(fs.existsSync(path.join(configRoot, "agent", "pipe"))).toBe(false);
		expect(readLog()).toContain("skipped special file");
	});

	it("never promotes through a symlinked directory planted in the new root", () => {
		seedLegacyFile(path.join("agent", "config.yml"), "legacy\n");
		const outsideDir = path.join(home, "outside-dir");
		fs.mkdirSync(outsideDir, { recursive: true });
		fs.mkdirSync(configRoot, { recursive: true });
		fs.symlinkSync(outsideDir, path.join(configRoot, "agent"), "dir");

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("migrated");
		expect(result.conflicts).toContain(path.join("agent", "config.yml"));
		expect(fs.existsSync(path.join(outsideDir, "config.yml"))).toBe(false);
		expect(readLog()).toContain("not promoted through it");
	});

	it("aborts without a marker when promotion hits a type clash in the new root", () => {
		seedLegacyFile(path.join("agent", "sessions", "one.json"), "{}\n");
		// A regular file sits where the migration needs the `agent/sessions` directory.
		fs.mkdirSync(path.join(configRoot, "agent"), { recursive: true });
		fs.writeFileSync(path.join(configRoot, "agent", "sessions"), "not a directory\n");

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("aborted");
		expect(result.error).toBeTruthy();
		expect(fs.existsSync(path.join(configRoot, LAYOUT_FILE_NAME))).toBe(false);
		expect(fs.existsSync(path.join(configRoot, MIGRATION_STAGING_DIR_NAME))).toBe(false);
		expect(readLog()).toContain("aborted during promotion");
	});

	it("aborts without a marker when a legacy file meets a directory in the new root", () => {
		seedLegacyFile(path.join("agent", "config.yml"), "legacy\n");
		fs.mkdirSync(path.join(configRoot, "agent", "config.yml"), { recursive: true });

		const result = ensureContinuumLayoutMigration({ home });
		expect(result.status).toBe("aborted");
		expect(result.error).toContain("type clash");
		expect(fs.existsSync(path.join(configRoot, LAYOUT_FILE_NAME))).toBe(false);
		expect(readLog()).toContain("aborted during promotion");
	});

	it("does not run automatically under the test runtime; suites opt in explicitly", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		__resetLayoutMigrationForTests();
		expect(runLayoutMigrationOnce({ home })).toBeUndefined();
		expect(fs.existsSync(path.join(configRoot, LAYOUT_FILE_NAME))).toBe(false);
	});

	it("does not burn its one shot on a relocated-root call (F-42)", () => {
		seedLegacyFile("config.yml", "legacy config\n");
		// Run in a fresh non-test process: the test-runtime guard would mask the
		// once-flag in-process. The first call hits the relocated-root guard; the
		// second, with the override cleared, must still migrate.
		const migrationUrl = JSON.stringify(
			pathToFileURL(path.join(import.meta.dir, "..", "src", "layout-migration.ts")).href,
		);
		const relocated = path.join(home, "relocated-root");
		const script = [
			`const migration = await import(${migrationUrl});`,
			`process.env.CONTINUUM_CONFIG_DIR = ${JSON.stringify(relocated)};`,
			`const first = migration.runLayoutMigrationOnce({ home: ${JSON.stringify(home)} });`,
			`delete process.env.CONTINUUM_CONFIG_DIR;`,
			`const second = migration.runLayoutMigrationOnce({ home: ${JSON.stringify(home)} });`,
			`process.stdout.write(JSON.stringify({ first: first ?? null, status: second?.status ?? null }));`,
		].join("\n");
		const child = Bun.spawnSync([process.execPath, "--no-env-file", "--eval", script], {
			cwd: home,
			env: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home },
		});
		if (child.exitCode !== 0) throw new Error(child.stderr.toString());
		const outcome = JSON.parse(child.stdout.toString()) as { first: unknown; status: string | null };
		expect(outcome.first).toBeNull();
		expect(outcome.status).toBe("migrated");
		expect(fs.existsSync(path.join(configRoot, LAYOUT_FILE_NAME))).toBe(true);
		expect(readMarker().migratedFrom).toBe(legacyRoot);
	});
});

describe("marker-governed home resolution", () => {
	const report = `process.stdout.write(JSON.stringify(dirs.getConfigRootDir()));`;

	function tempHome(): string {
		return fs.mkdtempSync(path.join(os.tmpdir(), "continuum-marker-home-"));
	}

	it("resolves the legacy root while both roots exist and no marker is written", () => {
		const home = tempHome();
		try {
			fs.mkdirSync(path.join(home, ".omp"), { recursive: true });
			fs.mkdirSync(path.join(home, ".continuum"), { recursive: true });
			const root = probe(home, {}, report) as string;
			expect(path.basename(root)).toBe(".omp");
		} finally {
			fs.rmSync(home, { recursive: true, force: true });
		}
	});

	it("hard-stops with a clear message on a marker from a newer layout version", () => {
		const home = tempHome();
		try {
			const current = path.join(home, ".continuum");
			fs.mkdirSync(current, { recursive: true });
			fs.writeFileSync(
				path.join(current, LAYOUT_FILE_NAME),
				JSON.stringify({
					layoutVersion: 99,
					migratedFrom: null,
					completedAt: new Date().toISOString(),
					sourceFileCount: 0,
				}),
			);
			expect(() => probe(home, {}, report)).toThrow("newer than this build supports");
		} finally {
			fs.rmSync(home, { recursive: true, force: true });
		}
	});

	it("resolves the current root once a valid marker exists", () => {
		const home = tempHome();
		try {
			fs.mkdirSync(path.join(home, ".omp"), { recursive: true });
			const current = path.join(home, ".continuum");
			fs.mkdirSync(current, { recursive: true });
			fs.writeFileSync(
				path.join(current, LAYOUT_FILE_NAME),
				JSON.stringify({
					layoutVersion: 1,
					migratedFrom: path.join(home, ".omp"),
					completedAt: new Date().toISOString(),
					sourceFileCount: 0,
				}),
			);
			const root = probe(home, {}, report) as string;
			expect(path.basename(root)).toBe(".continuum");
		} finally {
			fs.rmSync(home, { recursive: true, force: true });
		}
	});
});

describe("config dir override paths", () => {
	let restoreEnv: () => void;

	afterEach(() => {
		restoreEnv();
	});

	it("honours an absolute CONTINUUM_CONFIG_DIR as-is instead of nesting it under home", () => {
		restoreEnv = saveEnv("CONTINUUM_CONFIG_DIR");
		const absolute = path.join(os.tmpdir(), "continuum-absolute-config");
		process.env.CONTINUUM_CONFIG_DIR = absolute;
		expect(getBaseConfigRoot()).toBe(path.resolve(absolute));
	});

	it("joins a bare CONTINUUM_CONFIG_DIR name onto home", () => {
		restoreEnv = saveEnv("CONTINUUM_CONFIG_DIR");
		process.env.CONTINUUM_CONFIG_DIR = ".alternate";
		expect(getBaseConfigRoot()).toBe(path.join(os.homedir(), ".alternate"));
	});

	it("honours an absolute legacy PI_CONFIG_DIR as-is in a fresh process", () => {
		const home = fs.mkdtempSync(path.join(os.tmpdir(), "continuum-abs-override-"));
		try {
			const absolute = path.join(home, "elsewhere", "config");
			const root = probe(
				home,
				{ PI_CONFIG_DIR: absolute },
				`process.stdout.write(JSON.stringify(dirs.getConfigRootDir()));`,
			) as string;
			expect(root).toBe(path.resolve(absolute));
		} finally {
			fs.rmSync(home, { recursive: true, force: true });
		}
	});
});
