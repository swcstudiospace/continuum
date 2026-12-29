import * as fs from "node:fs";
import * as path from "node:path";
import type { ChangelogBoundary } from "../../commit/types";
import { type Returned, eachAsync, returning, unfoldAsync } from "@swcstudio/continuum-kernel/unfold";

const CHANGELOG_NAME = "CHANGELOG.md";

export async function detectChangelogBoundaries(cwd: string, stagedFiles: string[]): Promise<ChangelogBoundary[]> {
	const boundaries = new Map<string, string[]>();
	await eachAsync(stagedFiles, async file => {
		if (file.toLowerCase().endsWith("changelog.md")) return;
		const changelogPath = await findNearestChangelog(cwd, file);
		if (!changelogPath) return;
		const list = boundaries.get(changelogPath) ?? [];
		list.push(file);
		boundaries.set(changelogPath, list);
	});

	return Array.from(boundaries.entries()).map(([changelogPath, files]) => ({
		changelogPath,
		files,
	}));
}

async function findNearestChangelog(cwd: string, filePath: string): Promise<string | null> {
	let current = path.resolve(cwd, path.dirname(filePath));
	const root = path.resolve(cwd);
	return (
		await unfoldAsync(async (): Promise<Returned<string | null> | undefined> => {
			const candidate = path.resolve(current, CHANGELOG_NAME);
			try {
				await fs.promises.access(candidate);
				return returning(candidate);
			} catch {
				// not found, continue traversal
			}
			if (current === root) return returning(null);
			const parent = path.dirname(current);
			if (parent === current) return returning(null);
			current = parent;
		})
	).value;
}
