/**
 * Lock-file handling for the split-commit workflow.
 *
 * The commit agent hides these machine-generated files from analysis so the
 * model does not waste tokens on them and does not treat them as evidence for
 * commit boundaries. That leaves them staged but unseen: without deterministic
 * post-plan placement the split validator rejects the plan with
 * `Split commit plan missing staged files: <lockfile>`, and the executor
 * (`git stage.reset` -> per-group `stage.hunks`) would silently drop the file
 * if the validator were skipped. See issue #4632.
 */

import type { SplitCommitPlan } from "./state";
import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/**
 * Lock file basename -> ordered sibling manifests. Order matters: the first
 * manifest present in a commit group's changes wins.
 */
export const LOCK_FILE_MANIFESTS: Readonly<Record<string, readonly string[]>> = {
	"Cargo.lock": ["Cargo.toml"],
	"package-lock.json": ["package.json"],
	"yarn.lock": ["package.json"],
	"pnpm-lock.yaml": ["package.json"],
	"bun.lock": ["package.json"],
	"bun.lockb": ["package.json"],
	"go.sum": ["go.mod"],
	"poetry.lock": ["pyproject.toml"],
	"Pipfile.lock": ["Pipfile"],
	"uv.lock": ["pyproject.toml"],
	"composer.lock": ["composer.json"],
	"Gemfile.lock": ["Gemfile"],
	"flake.lock": ["flake.nix"],
	"pubspec.lock": ["pubspec.yaml"],
	"Podfile.lock": ["Podfile"],
	"mix.lock": ["mix.exs"],
	"gradle.lockfile": ["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"],
};

/**
 * Lock-file basenames the commit agent excludes from `git_overview` output and
 * from split-commit validation. Derived from {@link LOCK_FILE_MANIFESTS} so a
 * single edit keeps both the analysis filter and the post-plan pairing in sync.
 */
export const EXCLUDED_LOCK_FILES: ReadonlySet<string> = new Set(Object.keys(LOCK_FILE_MANIFESTS));

/**
 * Attach staged lock files the model never saw to the split plan.
 *
 * Placement precedence per lock file:
 *   1. commit group that touches a sibling manifest (same directory)
 *   2. commit group that touches a manifest in any directory
 *   3. last commit group (fallback)
 *
 * Mutates {@link plan} in place. No-ops on an empty plan, on lock files
 * already present in some commit group, and on staged files that are not
 * recognized lock files.
 */
export function assignLockFilesToPlan(plan: SplitCommitPlan, stagedFiles: readonly string[]): void {
	if (plan.commits.length === 0) return;

	const planned = new Set(plan.commits.flatMap(commit => commit.changes.map(change => change.path)));
	const orphanedLockFiles: string[] = [];
	each(stagedFiles, file => {
		if (planned.has(file)) return;
		const parts = file.split("/");
		const basename = parts[parts.length - 1];
		if (EXCLUDED_LOCK_FILES.has(basename)) orphanedLockFiles.push(file);
	});
	if (orphanedLockFiles.length === 0) return;

	each(orphanedLockFiles, lockFile => {
		const parts = lockFile.split("/");
		const basename = parts[parts.length - 1];
		const dir = parts.slice(0, -1).join("/");
		const manifests = LOCK_FILE_MANIFESTS[basename] ?? [];
		const targetIndex = findManifestCommitIndex(plan, dir, manifests);
		plan.commits[targetIndex].changes.push({ path: lockFile, kind: "all" });
		planned.add(lockFile);
	});
}

function findManifestCommitIndex(plan: SplitCommitPlan, lockDir: string, manifests: readonly string[]): number {
	// Prefer a manifest in the same directory as the lock file — the strongest
	// semantic signal (e.g. workspace-crate `Cargo.toml` next to `Cargo.lock`).
	{
		const walked2 = first(manifests, (manifestName): Returned<number> | undefined => {
			{
				let cursor = 0;
				const spin = (i: number, budget: number): Returned<number> | Break | undefined => {
					if (!(i < plan.commits.length)) return BREAK;
					{
						const walked = first(plan.commits[i].changes, (change): Returned<number> | undefined => {
							const parts = change.path.split("/");
							const basename = parts[parts.length - 1];
							const dir = parts.slice(0, -1).join("/");
							if (basename === manifestName && dir === lockDir) return returning(i);
						});
						if (walked) return walked;
					}

					if (budget === 0) {
						cursor = i + 1;
						return;
					}
					return spin(i + 1, budget - 1);
				};
				{
					const walked1 = unfold(() => spin(cursor, 64));
					if (walked1 !== undefined && walked1 !== BREAK) return walked1;
				}
			}
		});
		if (walked2) return walked2.value;
	}
	// Fall back to any matching manifest — a monorepo may lock at repo root
	// while the manifest sits under a subpath.
	{
		const walked5 = first(manifests, (manifestName): Returned<number> | undefined => {
			{
				let cursor2 = 0;
				const spin2 = (i: number, budget2: number): Returned<number> | Break | undefined => {
					if (!(i < plan.commits.length)) return BREAK;
					{
						const walked3 = first(plan.commits[i].changes, (change): Returned<number> | undefined => {
							const parts = change.path.split("/");
							if (parts[parts.length - 1] === manifestName) return returning(i);
						});
						if (walked3) return walked3;
					}

					if (budget2 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin2(i + 1, budget2 - 1);
				};
				{
					const walked4 = unfold(() => spin2(cursor2, 64));
					if (walked4 !== undefined && walked4 !== BREAK) return walked4;
				}
			}
		});
		if (walked5) return walked5.value;
	}
	// Nothing matched: attach to the last commit so the file still ships.
	return plan.commits.length - 1;
}
