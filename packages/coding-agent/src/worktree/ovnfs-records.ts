import * as fs from "node:fs/promises";
import * as path from "node:path";
import { getWorktreeDir, isEnoent, isRecord } from "@swcstudio/continuum-utils";
import type { OvnfsCheckout } from "./backend";

/** Metadata directory, in the isolation base, of ovnfs checkouts earlier releases moved sessions into. */
const OVNFS_RECORD_DIR = ".ovnfs";

/** The source-to-checkout relationship outlives the checkout for session resumption. */
export interface OvnfsRecord extends OvnfsCheckout {
	root: string;
	source: string;
	removed?: boolean;
}

/** Read checkout provenance, including entries whose mount or source has disappeared. */
export async function readOvnfsRecords(): Promise<OvnfsRecord[]> {
	const recordsDir = getWorktreeDir(OVNFS_RECORD_DIR);
	let names: string[];
	try {
		names = await fs.readdir(recordsDir);
	} catch (err) {
		if (isEnoent(err)) return [];
		throw err;
	}
	const records = await Promise.all(
		names
			.filter(name => name.endsWith(".json"))
			.map(async name => {
				const value: unknown = await Bun.file(path.join(recordsDir, name)).json();
				if (
					!isRecord(value) ||
					typeof value.command !== "string" ||
					typeof value.checkout !== "string" ||
					typeof value.created !== "string" ||
					typeof value.root !== "string" ||
					typeof value.source !== "string" ||
					!path.isAbsolute(value.root) ||
					!path.isAbsolute(value.source)
				)
					throw new Error(`Invalid ovnfs worktree record: ${name}`);
				const { command, checkout, created, root, source } = value;
				return { command, checkout, created, root, source, removed: value.removed === true };
			}),
	);
	return records;
}
