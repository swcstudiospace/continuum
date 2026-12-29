/**
 * What the CLI entry runs before any store opens: the layout migration with the native file
 * lock, kept apart so {@link ./layout-migration} loads without the native addon.
 */
import { tryAcquireFileLock } from "./file-lock";
import { type ContinuumLayoutMigrationResult, runLayoutMigrationOnce } from "./layout-migration";

/** Run the once-per-process layout migration, reporting on stderr what the user would otherwise see as a stall. */
export function runStartupLayoutMigration(): ContinuumLayoutMigrationResult | undefined {
	const result = runLayoutMigrationOnce({
		acquireLease: tryAcquireFileLock,
		onCopyStart: (legacyRoot, configRoot) => {
			process.stderr.write(
				`continuum: first run, copying ${legacyRoot} into ${configRoot}. This happens once and can take a few minutes.\n`,
			);
		},
	});
	if (result?.status === "busy") {
		process.stderr.write(
			`continuum: another process is copying ${result.legacyRoot}; this run stays on it. Anything written there now may not be carried over.\n`,
		);
	}
	return result;
}
