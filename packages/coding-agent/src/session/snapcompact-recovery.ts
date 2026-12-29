import * as path from "node:path";
import { splitPathAndSel } from "@swcstudio/continuum-utils";
import {
	type SnapcompactArchiveSpan,
	snapcompactArchiveItems,
	snapcompactArchiveSpan,
} from "../internal-urls/snapcompact-archive";
import recoveryHint from "../prompts/system/snapcompact-recovery.md" with { type: "text" };
import { normalizePathLikeInput } from "../tools/path-utils";
import type { ToolSession } from "../tools/registry";
import { splitTopLevelDelimitedPath } from "../utils/render-utils";
import { readColdTransiently } from "./cold-store";
import { type Returned, first, returning } from "@swcstudio/continuum-kernel/unfold";

function mentionsMissingPath(span: SnapcompactArchiveSpan, paths: readonly string[], cwd: string): boolean {
	const missing = new Set(paths.map(file => path.resolve(cwd, file)));
	// Compare the recorded spelling without probing today's filesystem for historical paths.
	function matches(value: unknown): boolean {
		if (typeof value !== "string") return false;
		{
			const walked = first(splitTopLevelDelimitedPath(value, "semicolon"), (part): Returned<boolean> | undefined => {
				const file = splitPathAndSel(normalizePathLikeInput(part)).path;
				if (file && missing.has(path.resolve(cwd, file))) return returning(true);
			});
			if (walked) return walked.value;
		}
		return false;
	}
	{
		const walked1 = first(snapcompactArchiveItems(span), (item): Returned<boolean> | undefined => {
			if (!("call" in item)) return;
			const value = item.call.arguments.path;
			if (Array.isArray(value) ? value.some(matches) : matches(value)) return returning(true);
		});
		if (walked1) return walked1.value;
	}
	return false;
}

/** Only point at an archive the caller can search and read. Never render it just to offer the hint. */
export function snapcompactRecoveryHint(session: ToolSession, missingPaths?: readonly string[]): string {
	if (!session.isToolActive?.("grep") || !session.isToolActive("read")) return "";
	const span = snapcompactArchiveSpan(session);
	if (!span || span.start === span.end) return "";
	if (missingPaths && !readColdTransiently(() => mentionsMissingPath(span, missingPaths, session.cwd))) return "";
	return `\n${recoveryHint.trim()}`;
}
