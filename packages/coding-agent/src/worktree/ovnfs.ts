import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vcs from "@swcstudio/continuum-natives/vcs";
import { hashPath, isEnoent, logger, resolveEquivalentPath } from "@swcstudio/continuum-utils";
import { checkoutStem } from "../ovnfs/checkouts";
import { callSocket } from "../ovnfs/client";
import { runningDaemon } from "../ovnfs/daemon";
import type { WorktreeLocation } from "./backend";
import { type OvnfsRecord, readOvnfsRecords } from "./ovnfs-records";
import { eachAsync } from "@swcstudio/continuum-kernel/unfold";

interface Checkout {
	name: string;
	path: string;
	source: string;
	created: string;
}

interface InventoryEntry {
	record: OvnfsRecord;
	state: "live" | "offline" | "removed";
}

function checkoutName(branch: string, primary: string): string {
	return `${checkoutStem(branch, 56) || "wt"}-${hashPath(primary)}`;
}

async function checkoutRepo(root: string) {
	try {
		await fs.stat(path.join(root, ".git"));
	} catch (err) {
		if (isEnoent(err)) return null;
		throw err;
	}
	return vcs.requireGit(root);
}

async function getCheckouts(socket: string): Promise<Checkout[]> {
	const reply = await callSocket<{ checkouts: Checkout[] | null }>(socket, "ls", {}, AbortSignal.timeout(3000));
	return reply.checkouts ?? [];
}

async function inventory(command: string | undefined): Promise<InventoryEntry[]> {
	const records = await readOvnfsRecords();
	const commands = new Set(records.filter(record => !record.removed).map(record => record.command));
	if (command) commands.add(command);
	const running = new Map<string, Checkout[]>();
	await Promise.all(
		[...commands].map(async executable => {
			try {
				const daemon = await runningDaemon(executable);
				if (daemon) running.set(executable, await getCheckouts(daemon.socket));
			} catch (error) {
				logger.debug("ovnfs worktree discovery unavailable", { executable, error });
			}
		}),
	);
	const occupied = new Set<string>();
	const available = new Map<string, OvnfsRecord>();
	const entries: InventoryEntry[] = records.map(record => {
		const checkouts = running.get(record.command);
		const live =
			!record.removed && checkouts?.find(item => item.name === record.checkout && item.created === record.created);
		if (live) available.set(resolveEquivalentPath(live.path), record);
		return { record, state: live ? "live" : record.removed || checkouts ? "removed" : "offline" };
	});
	// Before provenance records, session checkouts used this exact name for the checked-out branch.
	// Do not classify unrelated checkouts or task isolation by a hash suffix alone.
	await eachAsync(running, async ([executable, checkouts]) => {
		await eachAsync(checkouts, async item => {
			const root = resolveEquivalentPath(item.path);
			occupied.add(root);
			if (available.has(root) || !item.created || !/-[a-f0-9]{7}$/.test(item.name)) return;
			const source = resolveEquivalentPath(item.source);
			const primary = vcs.git(source)?.primaryRoot() ?? source;
			if (!item.name.endsWith(`-${hashPath(primary)}`)) return;
			const branch = await (await checkoutRepo(root))?.currentBranch();
			if (!branch || item.name !== checkoutName(branch, primary)) return;
			const record = { command: executable, checkout: item.name, created: item.created, root, source };
			available.set(root, record);
			entries.push({ record, state: "live" });
		});
	});
	return entries.filter(({ record, state }) => state === "live" || !occupied.has(record.root));
}

/** Locations of the ovnfs checkouts sessions lived in; discovery also uses previously recorded executables. */
export async function ovnfsLocations(command?: string): Promise<WorktreeLocation[]> {
	return (await inventory(command)).map(({ record, state }) => ({
		root: record.root,
		source: record.source,
		offline: state === "offline",
		removed: state === "removed",
	}));
}
