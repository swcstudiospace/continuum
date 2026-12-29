/** Consistent copies of SQLite stores that another process may be writing. */
import { sqlite } from "./bun/builtin";

const SNAPSHOT_BUSY_TIMEOUT_MS = 5000;

/**
 * Write a transactionally consistent copy of the store at `source` to `target`, which must not
 * exist. The source is opened read-only, so a store another process is writing is never changed.
 */
export function snapshotSqliteDatabase(source: string, target: string): void {
	const database = new sqlite.Database(source, { readonly: true });
	try {
		database.run(`PRAGMA busy_timeout = ${SNAPSHOT_BUSY_TIMEOUT_MS}`);
		database.query("VACUUM INTO ?").run(target);
	} finally {
		database.close();
	}
}
