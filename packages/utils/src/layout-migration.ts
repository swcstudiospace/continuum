/**
 * The startup wiring of the `~/.omp` → `~/.continuum` layout migration: the parts that need
 * SQLite and the native file lock, kept out of {@link ./dirs} so path resolution stays light.
 */
import { type ContinuumLayoutMigrationResult, runLayoutMigrationOnce } from "./dirs";
import { tryAcquireFileLock } from "./file-lock";
import { snapshotSqliteDatabase } from "./sqlite-snapshot";

/** Run the once-per-process layout migration the CLI entry performs before any store opens. */
export function runStartupLayoutMigration(): ContinuumLayoutMigrationResult | undefined {
	return runLayoutMigrationOnce({
		acquireLease: tryAcquireFileLock,
		snapshotDatabase: snapshotSqliteDatabase,
		onCopyStart: (legacyRoot, configRoot) => {
			process.stderr.write(
				`continuum: first run, copying ${legacyRoot} into ${configRoot}. This happens once and can take a few minutes.\n`,
			);
		},
	});
}
