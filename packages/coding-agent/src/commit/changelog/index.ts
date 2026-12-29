import * as path from "node:path";
import type { ThinkingLevel } from "@swcstudio/continuum-agent-core";
import type { Api, ApiKey, Model } from "@swcstudio/continuum-ai";
import * as vcs from "@swcstudio/continuum-natives/vcs";
import { logger } from "@swcstudio/continuum-utils";
import { CHANGELOG_CATEGORIES } from "../../commit/types";
import { renderStat } from "../utils";
import { detectChangelogBoundaries } from "./detect";
import { generateChangelogEntries } from "./generate";
import { parseUnreleasedSection } from "./parse";
import { each, eachAsync } from "@swcstudio/continuum-kernel/unfold";

const CHANGELOG_SECTIONS = CHANGELOG_CATEGORIES;

const DEFAULT_MAX_DIFF_CHARS = 120_000;

export interface ChangelogFlowInput {
	cwd: string;
	model: Model<Api>;
	apiKey: ApiKey;
	thinkingLevel?: ThinkingLevel;
	stagedFiles: string[];
	dryRun: boolean;
	maxDiffChars?: number;
	onProgress?: (message: string) => void;
}

export interface ChangelogProposalInput {
	cwd: string;
	proposals: Array<{
		path: string;
		entries: Record<string, string[]>;
		deletions?: Record<string, string[]>;
	}>;
	dryRun: boolean;
	onProgress?: (message: string) => void;
}

/**
 * Update CHANGELOG.md entries for staged changes.
 */
export async function runChangelogFlow({
	cwd,
	model,
	apiKey,
	thinkingLevel,
	stagedFiles,
	dryRun,
	maxDiffChars,
	onProgress,
}: ChangelogFlowInput): Promise<string[]> {
	if (stagedFiles.length === 0) return [];
	const repo = vcs.requireGit(cwd);
	onProgress?.("Detecting changelog boundaries...");
	const boundaries = await detectChangelogBoundaries(cwd, stagedFiles);
	if (boundaries.length === 0) return [];

	const sessionId = Bun.randomUUIDv7();
	const updated: string[] = [];
	await eachAsync(boundaries, async boundary => {
		onProgress?.(`Generating entries for ${boundary.changelogPath}…`);
		const diff = await repo.diffText({ cached: true, files: boundary.files });
		if (!diff.trim()) return;
		const stat = renderStat(await repo.numstat({ cached: true, files: boundary.files }));
		const diffForPrompt = truncateDiff(diff, maxDiffChars ?? DEFAULT_MAX_DIFF_CHARS);
		const changelogContent = await Bun.file(boundary.changelogPath).text();
		let unreleased: { startLine: number; endLine: number; entries: Record<string, string[]> };
		try {
			unreleased = parseUnreleasedSection(changelogContent);
		} catch (error) {
			logger.warn("commit changelog parse skipped", { path: boundary.changelogPath, error: String(error) });
			return;
		}
		const existingEntries = formatExistingEntries(unreleased.entries);
		const isPackageChangelog = path.resolve(boundary.changelogPath) !== path.resolve(cwd, "CHANGELOG.md");
		const generated = await generateChangelogEntries({
			model,
			apiKey,
			sessionId,
			thinkingLevel,
			changelogPath: boundary.changelogPath,
			isPackageChangelog,
			existingEntries: existingEntries || undefined,
			stat,
			diff: diffForPrompt,
		});
		if (Object.keys(generated.entries).length === 0) return;

		const updatedContent = applyChangelogEntries(changelogContent, unreleased, generated.entries);
		if (!dryRun) {
			await Bun.write(boundary.changelogPath, updatedContent);
			await repo.stageFiles([path.relative(cwd, boundary.changelogPath)]);
		}
		updated.push(boundary.changelogPath);
	});

	return updated;
}

/**
 * Apply changelog entries provided by the commit agent.
 */
export async function applyChangelogProposals({
	cwd,
	proposals,
	dryRun,
	onProgress,
}: ChangelogProposalInput): Promise<string[]> {
	const repo = vcs.requireGit(cwd);
	const updated: string[] = [];
	await eachAsync(proposals, async proposal => {
		if (
			Object.keys(proposal.entries).length === 0 &&
			(!proposal.deletions || Object.keys(proposal.deletions).length === 0)
		)
			return;
		onProgress?.(`Applying entries for ${proposal.path}…`);
		const exists = await Bun.file(proposal.path).exists();
		if (!exists) {
			logger.warn("commit changelog path missing", { path: proposal.path });
			return;
		}
		const changelogContent = await Bun.file(proposal.path).text();
		let unreleased: { startLine: number; endLine: number; entries: Record<string, string[]> };
		try {
			unreleased = parseUnreleasedSection(changelogContent);
		} catch (error) {
			logger.warn("commit changelog parse skipped", { path: proposal.path, error: String(error) });
			return;
		}
		const normalized = normalizeEntries(proposal.entries);
		const normalizedDeletions = proposal.deletions ? normalizeEntries(proposal.deletions) : undefined;
		if (Object.keys(normalized).length === 0 && !normalizedDeletions) return;
		const updatedContent = applyChangelogEntries(changelogContent, unreleased, normalized, normalizedDeletions);
		if (!dryRun) {
			await Bun.write(proposal.path, updatedContent);
			await repo.stageFiles([path.relative(cwd, proposal.path)]);
		}
		updated.push(proposal.path);
	});

	return updated;
}

function truncateDiff(diff: string, maxChars: number): string {
	if (diff.length <= maxChars) return diff;
	return `${diff.slice(0, maxChars)}\n[…${diff.length - maxChars}ch elided…]`;
}

function formatExistingEntries(entries: Record<string, string[]>): string {
	const lines: string[] = [];
	each(CHANGELOG_SECTIONS, section => {
		const values = entries[section] ?? [];
		if (values.length === 0) return;
		lines.push(`${section}:`);
		each(values, value => {
			lines.push(`- ${value}`);
		});
	});
	return lines.join("\n");
}

function applyChangelogEntries(
	content: string,
	unreleased: { startLine: number; endLine: number; entries: Record<string, string[]> },
	entries: Record<string, string[]>,
	deletions?: Record<string, string[]>,
): string {
	const lines = content.split("\n");
	const before = lines.slice(0, unreleased.startLine + 1);
	const after = lines.slice(unreleased.endLine);

	let base = unreleased.entries;
	if (deletions) {
		base = applyDeletions(base, deletions);
	}
	const merged = mergeEntries(base, entries);
	const sectionLines = renderUnreleasedSections(merged);
	return [...before, ...sectionLines, ...after].join("\n");
}

function applyDeletions(
	existing: Record<string, string[]>,
	deletions: Record<string, string[]>,
): Record<string, string[]> {
	const result: Record<string, string[]> = {};
	each(Object.entries(existing), ([section, items]) => {
		const toDelete = new Set((deletions[section] ?? []).map(d => d.toLowerCase()));
		const filtered = items.filter(item => !toDelete.has(item.toLowerCase()));
		if (filtered.length > 0) {
			result[section] = filtered;
		}
	});
	return result;
}

function mergeEntries(
	existing: Record<string, string[]>,
	incoming: Record<string, string[]>,
): Record<string, string[]> {
	const merged: Record<string, string[]> = { ...existing };
	each(Object.entries(incoming), ([section, items]) => {
		const current = merged[section] ?? [];
		const lower = new Set(current.map(item => item.toLowerCase()));
		each(items, item => {
			if (!lower.has(item.toLowerCase())) {
				current.push(item);
			}
		});
		merged[section] = current;
	});
	return merged;
}

function renderUnreleasedSections(entries: Record<string, string[]>): string[] {
	const lines: string[] = [""];
	each(CHANGELOG_SECTIONS, section => {
		const items = entries[section] ?? [];
		if (items.length === 0) return;
		lines.push(`### ${section}`);
		each(items, item => {
			lines.push(`- ${item}`);
		});
		lines.push("");
	});
	if (lines[lines.length - 1] === "") {
		lines.pop();
	}
	return lines;
}

function normalizeEntries(entries: Record<string, string[]>): Record<string, string[]> {
	const result: Record<string, string[]> = {};
	each(Object.entries(entries), ([section, items]) => {
		const trimmed = items.map(item => item.trim().replace(/\.$/, "")).filter(item => item.length > 0);
		if (trimmed.length === 0) return;
		result[section] = Array.from(new Set(trimmed.map(item => item.trim())));
	});
	return result;
}
