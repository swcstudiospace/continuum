import { isExcludedFromContext, isSyntheticToolResultMessage } from "@swcstudio/continuum-agent-core";
import { extractFileOpsFromMessage } from "@swcstudio/continuum-agent-core/compaction";
import type { AssistantMessage, ToolResultMessage } from "@swcstudio/continuum-ai";
import { computeFileLists, createFileOps } from "@swcstudio/continuum-snapcompact";
import { operatorTitleText } from "../messages";
import type { SessionEntry } from "../session-entries";
import type { SessionManager } from "../session-manager";
import { contentToText } from "../session-history-format";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/**
 * Saves the local handoff of a branch as a session artifact without calling a model.
 * @param entries Branch entries to summarize.
 * @param cwd Working directory the brief resolves paths against.
 * @param manager Session manager that stores the artifact.
 * @returns The saved brief's path, or undefined when the branch has no recorded task.
 */
export async function saveLocalHandoff(
	entries: readonly SessionEntry[],
	cwd: string,
	manager: SessionManager,
): Promise<string | undefined> {
	const brief = localHandoff(entries, cwd);
	if (!brief) return undefined;
	const id = await manager.saveArtifact(brief);
	const file = id && (await manager.getArtifactPath(id));
	if (!file) throw new Error("Could not save the local handoff; the session has not been changed.");
	return file;
}

/** Reviewable local handoff for a fresh session. Reports observed outcomes, not inferred filesystem state. */
export function localHandoff(entries: readonly SessionEntry[], cwd: string): string | undefined {
	const requests: string[] = [];
	const assistantMessages: AssistantMessage[] = [];
	const toolResults = new Map<string, ToolResultMessage>();
	const activity = new Map<
		string,
		{ calls: number; ok: number; errors: number; notExecuted: number; unknown: number }
	>();
	const tally = (name: string) => {
		let record = activity.get(name);
		if (!record) {
			record = { calls: 0, ok: 0, errors: 0, notExecuted: 0, unknown: 0 };
			activity.set(name, record);
		}
		return record;
	};
	let delegatedTask: string | undefined;
	let imagesToReattach = 0;
	const start = entries.findLastIndex(e => e.type === "reset_boundary") + 1;
	{
		let cursor = start;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < entries.length)) return BREAK;
			const entry = entries[i];
			if (entry.type === "session_init") delegatedTask = entry.task;
			if (entry.type !== "message" || isExcludedFromContext(entry.message)) {
				if (budget === 0) {
					cursor = i + 1;
					return;
				}
				return spin(i + 1, budget - 1);
			}
			const message = entry.message;
			if (message.role === "user" || message.role === "custom") {
				const text =
					message.role === "user" && message.attribution === undefined
						? contentToText(message.content)
						: operatorTitleText(message);
				if (text) requests.push(text);
				if (message.role === "user" && message.attribution !== "agent" && Array.isArray(message.content)) {
					each(message.content, part => {
						if (part.type === "image") imagesToReattach++;
					});
				}
			} else if (message.role === "assistant") {
				assistantMessages.push(message);
				each(message.content, block => {
					if (block.type === "toolCall") tally(block.name).calls++;
				});
			} else if (message.role === "toolResult") {
				toolResults.set(message.toolCallId, message);
				const count = tally(message.toolName);
				if (isSyntheticToolResultMessage(message)) {
					if (message.details?.executed === false) count.notExecuted++;
					else count.unknown++;
				} else if (message.isError) count.errors++;
				else count.ok++;
			}

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	if (delegatedTask && !requests.includes(delegatedTask)) requests.unshift(delegatedTask);
	if (!requests.length && !imagesToReattach) return undefined;
	const files = createFileOps();
	each(assistantMessages, message => {
		extractFileOpsFromMessage(message, files, toolResults);
	});
	const { readFiles, modifiedFiles } = computeFileLists(files);
	return JSON.stringify(
		{
			cwd,
			requests,
			imagesToReattach,
			pathsNamedByCalls: { read: readFiles, writeOrEdit: modifiedFiles },
			toolActivity: Object.fromEntries(activity),
		},
		null,
		2,
	);
}
