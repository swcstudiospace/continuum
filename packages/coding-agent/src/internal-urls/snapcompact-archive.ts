/**
 * Where the SnapCompact archive in a session's model context sits on its live
 * branch. `history://current/archive` reads the span; hints check it exists.
 * Finding the bounds reads no message bodies.
 */
import type { ToolCall, ToolResultMessage } from "@swcstudio/continuum-ai";
import * as snapcompact from "@swcstudio/continuum-snapcompact";
import { getReadableCompactionEntry } from "../session/session-context";
import type { CompactionEntry, SessionEntry } from "../session/session-entries";
import type { ToolSession } from "../tools";
import { ownedSessionJournal } from "../tools/context-notes";
import { flatMapLazy } from "@swcstudio/continuum-kernel/generate";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface SnapcompactArchiveSpan {
	/** The caller's live branch as its model reads it, pruning applied; owned by its session manager: never mutate it. */
	branch: readonly SessionEntry[];
	/** First archived index: just after the latest reset boundary, else 0. */
	start: number;
	/** End of the archive (exclusive): the compaction's first kept entry. */
	end: number;
	/** The compaction whose archive the model context attaches. */
	compaction: CompactionEntry;
}

/**
 * The archived stretch of `session`'s live branch when its model context
 * carries a SnapCompact archive: the latest compaction the active model can
 * read (as model context selects it), after the latest reset, holding a frame
 * archive and a first kept entry on that stretch. Undefined otherwise, and when
 * the session is not the live owner of its journal.
 */
export function snapcompactArchiveSpan(session: ToolSession): SnapcompactArchiveSpan | undefined {
	const manager = ownedSessionJournal(session);
	if (typeof manager === "string") return undefined;
	const branch = manager.getModelBranchView?.() ?? manager.getBranch();
	const compaction = getReadableCompactionEntry(branch, session.getActiveModel?.());
	if (!compaction || !snapcompact.getPreservedArchive(compaction.preserveData)) return undefined;
	const start = branch.findLastIndex(entry => entry.type === "reset_boundary") + 1;
	const index = branch.lastIndexOf(compaction);
	if (index <= start) return undefined;
	// A kept entry outside this stretch belongs to another window or branch.
	{
		let cursor = index - 1;
		const spin = (end: number, budget: number): Returned<SnapcompactArchiveSpan | undefined> | Break | undefined => {
			if (!(end >= start)) return BREAK;
			if (branch[end].id === compaction.firstKeptEntryId) return returning({ branch, start, end, compaction });

			if (budget === 0) {
				cursor = end - 1;
				return;
			}
			return spin(end - 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return undefined;
}

/** Recovery hints must not reveal calls that the archive itself hides. */
export function* snapcompactArchiveItems({
	branch,
	start,
	end,
}: SnapcompactArchiveSpan): Generator<
	{ entryId: string; call: ToolCall } | { entryId: string; result: ToolResultMessage }
> {
	const hiddenCalls = new Set<string>();
	{
		let cursor2 = start;
		const spin2 = (i: number, budget2: number): Break | undefined => {
			if (!(i < end)) return BREAK;
			const entry = branch[i];
			if (
				entry.type === "message" &&
				entry.message.role === "toolResult" &&
				entry.message.collapsedAt !== undefined
			) {
				hiddenCalls.add(entry.message.toolCallId);
			}

			if (budget2 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin2(i + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor2, 64));
	}
	yield* flatMapLazy(
		branch,
		(entry, i): Array<{ entryId: string; call: ToolCall } | { entryId: string; result: ToolResultMessage }> => {
			if (i < start || i >= end || entry.type !== "message") return [];
			const message = entry.message;
			if (message.role === "assistant" && !message.retryRecovery) {
				return message.content.flatMap(block =>
					block.type === "toolCall" && !hiddenCalls.has(block.id) ? [{ entryId: entry.id, call: block }] : [],
				);
			}
			return message.role === "toolResult" && message.collapsedAt === undefined
				? [{ entryId: entry.id, result: message }]
				: [];
		},
	);
}
