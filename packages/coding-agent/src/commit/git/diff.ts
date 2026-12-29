import type { DiffHunk, FileDiff, FileHunks } from "../../commit/types";
import { parseGitDiffSectionPaths, splitPatchSections } from "../../utils/git-diff-paths";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

export function parseFileDiffs(diff: string): FileDiff[] {
	const sections: FileDiff[] = [];
	// Split on a line-start lookahead so each block keeps its terminating
	// newline(s) verbatim. Consuming the delimiter would drop the blank line
	// that terminates a `GIT binary patch` block, corrupting binary diffs on
	// rebuild (issue #8899).
	const parts = splitPatchSections(diff);
	{
		let cursor = 0;
		const spin = (index: number, budget: number): Break | undefined => {
			if (!(index < parts.length)) return BREAK;
			const part = parts[index];
			if (!part.trim()) {
				if (budget === 0) {
					cursor = index + 1;
					return;
				}
				return spin(index + 1, budget - 1);
			}
			const lines = part.split("\n");
			const { oldPath, newPath } = parseGitDiffSectionPaths(part);
			const filename = newPath ?? oldPath;
			if (!filename) {
				if (budget === 0) {
					cursor = index + 1;
					return;
				}
				return spin(index + 1, budget - 1);
			}
			const content = part;
			const isBinary = lines.some(line => line.startsWith("Binary files "));
			let additions = 0;
			let deletions = 0;
			each(lines, line => {
				if (line.startsWith("+++") || line.startsWith("---")) return;
				if (line.startsWith("+")) additions += 1;
				else if (line.startsWith("-")) deletions += 1;
			});
			sections.push({
				filename,
				content,
				additions,
				deletions,
				isBinary,
			});

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return sections;
}

export function parseDiffHunks(diff: string): FileHunks[] {
	const files = parseFileDiffs(diff);
	return files.map(file => parseFileHunks(file));
}

export function parseFileHunks(fileDiff: FileDiff): FileHunks {
	if (fileDiff.isBinary) {
		return { filename: fileDiff.filename, isBinary: true, hunks: [] };
	}

	const lines = fileDiff.content.split("\n");
	const hunks: DiffHunk[] = [];
	// Assigned inside the walk, which narrowing does not follow.
	let current = null as DiffHunk | null;
	let buffer: string[] = [];
	let index = 0;

	each(lines, line => {
		if (line.startsWith("@@")) {
			if (current) {
				current.content = buffer.join("\n");
				hunks.push(current);
			}
			const headerData = parseHunkHeader(line);
			current = {
				index,
				header: line,
				oldStart: headerData.oldStart,
				oldLines: headerData.oldLines,
				newStart: headerData.newStart,
				newLines: headerData.newLines,
				content: "",
			};
			buffer = [line];
			index += 1;
			return;
		}
		if (current) {
			buffer.push(line);
		}
	});

	if (current) {
		current.content = buffer.join("\n");
		hunks.push(current);
	}

	return {
		filename: fileDiff.filename,
		isBinary: fileDiff.isBinary,
		hunks,
	};
}

function parseHunkHeader(line: string): {
	oldStart: number;
	oldLines: number;
	newStart: number;
	newLines: number;
} {
	const match = line.match(/@@\s-([0-9]+)(?:,([0-9]+))?\s\+([0-9]+)(?:,([0-9]+))?\s@@/);
	if (!match) {
		return { oldStart: 0, oldLines: 0, newStart: 0, newLines: 0 };
	}
	const oldStart = Number.parseInt(match[1] ?? "0", 10);
	const oldLines = Number.parseInt(match[2] ?? "1", 10);
	const newStart = Number.parseInt(match[3] ?? "0", 10);
	const newLines = Number.parseInt(match[4] ?? "1", 10);
	return {
		oldStart: Number.isNaN(oldStart) ? 0 : oldStart,
		oldLines: Number.isNaN(oldLines) ? 0 : oldLines,
		newStart: Number.isNaN(newStart) ? 0 : newStart,
		newLines: Number.isNaN(newLines) ? 0 : newLines,
	};
}
