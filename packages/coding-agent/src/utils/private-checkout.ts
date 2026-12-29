/**
 * Second copies of a checkout that are repositories of their own: never registered with the source
 * repository, so `git worktree list` does not know them and deleting the folder is all the cleanup
 * they need. They borrow the source's objects through alternates (see `vcs.detachGitDir`).
 */
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { VcsGitRepo } from "@swcstudio/continuum-natives";
import * as vcs from "@swcstudio/continuum-natives/vcs";
import { isEnoent, isEnotdir } from "@swcstudio/continuum-utils";
import { mapWithConcurrencyLimit } from "../task/parallel";

const COPY_CONCURRENCY = 32;

/** Point `target/.git` at the source's git dir; {@link vcs.detachGitDir} then replaces it with a private one. */
async function linkGitDir(source: VcsGitRepo, target: string): Promise<void> {
	await Bun.write(path.join(target, ".git"), `gitdir: ${source.info().gitDir}\n`);
}

/** Copy one non-directory entry; false when the source is a directory. Special files are left out. */
async function copyEntry(from: string, to: string): Promise<boolean> {
	const stat = await fs.lstat(from);
	if (stat.isDirectory()) return false;
	if (stat.isFile()) {
		await fs.copyFile(from, to, constants.COPYFILE_FICLONE);
	} else if (stat.isSymbolicLink()) {
		const link = await fs.readlink(from);
		const directory = await fs.stat(from).then(
			target => target.isDirectory(),
			() => false,
		);
		await fs.symlink(link, to, directory ? "dir" : "file");
	}
	return true;
}

/**
 * Copy the working tree of the Git checkout at `sourceRoot` to `target`: tracked files as they are on
 * disk, untracked files that are not ignored, and the index, so `git status` reads the same in both.
 * Gitignored files stay behind.
 *
 * `target/.git` still names the source's git dir afterwards; the caller MUST run `vcs.detachGitDir` on
 * `target` before anything works in it.
 */
export async function copyWorkingTree(sourceRoot: string, target: string): Promise<void> {
	const repo = vcs.requireGit(sourceRoot);
	const [tracked, untracked] = await Promise.all([repo.lsFiles(false, false), repo.lsFiles(true, true)]);
	await fs.mkdir(target, { recursive: true });

	// A tracked path below a folder that is now a symlink or a file is deleted as Git sees it, so a
	// parent is created only where the source has a real directory.
	const parents = new Map<string, Promise<boolean>>([[".", Promise.resolve(true)]]);
	const ensureParent = (dir: string): Promise<boolean> => {
		const known = parents.get(dir);
		if (known) return known;
		const made = (async () => {
			if (!(await ensureParent(path.dirname(dir)))) return false;
			const stat = await fs.lstat(path.join(sourceRoot, dir));
			if (!stat.isDirectory()) return false;
			await fs.mkdir(path.join(target, dir), { recursive: true });
			return true;
		})();
		parents.set(dir, made);
		return made;
	};

	const nested = new Set(untracked);
	await mapWithConcurrencyLimit([...new Set([...tracked, ...untracked])], COPY_CONCURRENCY, async entry => {
		// `ls-files --others` lists a nested repository as its folder, with a trailing slash.
		const file = path.normalize(entry.endsWith("/") ? entry.slice(0, -1) : entry);
		const from = path.join(sourceRoot, file);
		const to = path.join(target, file);
		try {
			if (!(await ensureParent(path.dirname(file)))) return;
			if (await copyEntry(from, to)) return;
			// A tracked folder is a submodule, which isolation fills in itself.
			await fs.mkdir(to, { recursive: true });
			if (nested.has(entry)) await fs.cp(from, to, { recursive: true, verbatimSymlinks: true });
		} catch (error) {
			// Deleted in the working tree, or since it was listed.
			if (!isEnoent(error) && !isEnotdir(error)) throw error;
		}
	});
	await linkGitDir(repo, target);
}

/**
 * Check `revision` of the repository at `sourceRoot` out into the new folder `target`, with HEAD
 * detached at it. Neither the source's working tree nor its refs change.
 */
export async function checkoutRevisionCopy(
	sourceRoot: string,
	target: string,
	revision: string,
	signal?: AbortSignal,
): Promise<void> {
	const source = vcs.requireGit(sourceRoot);
	const commit = await source.resolveRef(revision, signal);
	if (!commit) throw new Error(`Revision not found: ${revision}`);
	await fs.mkdir(target, { recursive: true });
	await linkGitDir(source, target);
	const detached = await vcs.detachGitDir(target, source.info().commonDir, signal);
	if (detached !== "detached") throw new Error(`Could not separate ${target} from ${sourceRoot} (${detached})`);
	await Bun.write(path.join(target, ".git", "HEAD"), `${commit}\n`);
	await vcs.requireGit(target).reset("hard", commit, signal);
}
