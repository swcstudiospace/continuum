/**
 * Shared helpers for /mcp and /ssh command controllers.
 *
 * Captures argument parsing, source grouping, and chat-message rendering that
 * was duplicated between mcp-command-controller and ssh-command-controller.
 * Intentionally kept narrow: subcommand routing, help text, success/error
 * wording, and add-flow logic stay in the per-controller files because they
 * diverge in workflow.
 */
import type { SourceMeta } from "../../capability/types";
import { shortenPath } from "../../utils/render-utils";
import type { InteractiveModeContext } from "../types";
import { ruledTextView } from "./command-views";
import { each } from "@swcstudio/continuum-kernel/unfold";

export type ScopeValue = "project" | "user";

export type ScopeFlagResult = { ok: true; scope: ScopeValue } | { ok: false; error: string };

/**
 * Validate the value following a `--scope` flag.
 */
export function readScopeFlag(value: string | undefined): ScopeFlagResult {
	if (!value || (value !== "project" && value !== "user")) {
		return { ok: false, error: "Invalid --scope value. Use project or user." };
	}
	return { ok: true, scope: value };
}

/**
 * Group capability-loaded items by their source provider+path, yielding each
 * group with a display-ready `shortPath`.
 */
export function* groupBySource<T>(
	items: Iterable<T>,
	getSource: (item: T) => SourceMeta,
): Iterable<{ providerName: string; shortPath: string; items: T[] }> {
	const groups = new Map<string, T[]>();
	each(items, item => {
		const src = getSource(item);
		const key = `${src.providerName}|${src.path}`;
		let group = groups.get(key);
		if (!group) {
			group = [];
			groups.set(key, group);
		}
		group.push(item);
	});
	yield* Array.from(groups, ([key, grouped]) => {
		const sepIdx = key.indexOf("|");
		return {
			providerName: key.slice(0, sepIdx),
			shortPath: shortenPath(key.slice(sepIdx + 1)),
			items: grouped,
		};
	});
}

/** Show command output between two rules (deferred while a turn streams). */
export function showCommandMessage(ctx: InteractiveModeContext, text: string): void {
	ctx.presentCommandOutput(() => ruledTextView(text));
}
