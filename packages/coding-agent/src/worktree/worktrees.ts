/** Read-only recognition of the checkouts of one repository: linked Git worktrees and ovnfs checkouts. */
import * as path from "node:path";
import * as vcs from "@swcstudio/continuum-natives/vcs";
import { logger, pathIsWithin, resolveEquivalentPath } from "@swcstudio/continuum-utils";
import { Settings } from "../config/settings";
import { ovnfsCommand } from "../task/settings";
import type { WorktreeLocation } from "./backend";
import { ovnfsLocations } from "./ovnfs";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

async function sessionCheckouts(cwd: string, settings?: Settings): Promise<WorktreeLocation[]> {
	try {
		return await ovnfsLocations(ovnfsCommand(settings ?? (await Settings.current) ?? undefined));
	} catch (error) {
		logger.warn("ovnfs worktree lookup failed", { cwd, error });
		return [];
	}
}

function enclosing(cwd: string, locations: WorktreeLocation[]): WorktreeLocation | undefined {
	let found: WorktreeLocation | undefined;
	each(locations, location => {
		if (
			!location.removed &&
			pathIsWithin(location.root, cwd) &&
			(!found || location.root.length > found.root.length)
		) {
			found = location;
		}
	});
	return found;
}

function originalRoot(cwd: string, locations: WorktreeLocation[]): string {
	const visited = new Set<string>();
	{
		const spin = (budget: number): Break | undefined => {
			if (visited.has(cwd)) return BREAK;
			visited.add(cwd);
			const entry = enclosing(cwd, locations);
			if (!entry) return BREAK;
			cwd = entry.source;

			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	return cwd;
}

/** Find the primary checkout behind a Git worktree or ovnfs checkout, if `cwd` is in one. */
export async function worktreeOrigin(cwd: string, settings?: Settings): Promise<string | undefined> {
	const repo = vcs.git(cwd);
	if (!repo) return undefined;
	const linked = repo.linkedWorktree();
	if (linked) return linked.primaryRoot;
	const normalized = resolveEquivalentPath(cwd);
	const locations = await sessionCheckouts(normalized, settings);
	if (!enclosing(normalized, locations)) return undefined;
	const source = originalRoot(normalized, locations);
	return vcs.git(source)?.primaryRoot() ?? source;
}

/** All checkout roots in the current repository family, even removed ovnfs roots with session history. */
export async function worktreeFamily(
	cwd: string,
	settings?: Settings,
): Promise<
	| {
			primary: string;
			prefix: string;
			locations: WorktreeLocation[];
	  }
	| undefined
> {
	const repo = vcs.git(cwd);
	if (!repo) return undefined;
	const normalized = resolveEquivalentPath(cwd);
	const ovnfs = await sessionCheckouts(normalized, settings);
	const containing = enclosing(normalized, ovnfs);
	const origin = originalRoot(containing?.source ?? normalized, ovnfs);
	const primary = vcs.git(origin)?.primaryRoot() ?? origin;
	const canonical = resolveEquivalentPath(primary);
	const prefix = containing ? path.relative(containing.root, normalized) : repo.prefixOf(cwd);
	if (prefix == null) return undefined;
	const primaryRepo = vcs.git(primary);
	const source = primaryRepo?.primaryRoot() ?? primary;
	const git = ((await primaryRepo?.worktrees()) ?? []).map(worktree => ({ root: worktree.path, source }));
	const siblings = ovnfs.filter(location => {
		const source = originalRoot(location.source, ovnfs);
		return resolveEquivalentPath(vcs.git(source)?.primaryRoot() ?? source) === canonical;
	});
	return { primary, prefix, locations: [...git, ...siblings] };
}
