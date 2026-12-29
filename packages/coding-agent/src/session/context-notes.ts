import { prompt } from "@swcstudio/continuum-utils";
import type { CustomEntry, SessionEntry } from "./session-entries";
import contextNotesPrompt from "../prompts/system/context-notes.md" with { type: "text" };
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export const CONTEXT_NOTES_ENTRY_TYPE = "experimental_context_notes";
export const MAX_CONTEXT_NOTES_BYTES = 16_384;

export interface ContextNotesEntry {
	version: 1;
	text: string;
}

export interface ContextNotesRevision {
	text: string;
	entryId: string;
}

function isContextNotesEntry(entry: SessionEntry): entry is CustomEntry<unknown> {
	return entry.type === "custom" && entry.customType === CONTEXT_NOTES_ENTRY_TYPE;
}

function isContextNotesData(data: unknown): data is ContextNotesEntry {
	if (data === null || typeof data !== "object") return false;
	const candidate = data as Record<string, unknown>;
	const keys = Object.keys(candidate);
	return (
		keys.length === 2 &&
		keys.includes("version") &&
		keys.includes("text") &&
		candidate.version === 1 &&
		typeof candidate.text === "string" &&
		Buffer.byteLength(candidate.text, "utf8") <= MAX_CONTEXT_NOTES_BYTES
	);
}

/**
 * Returns the latest valid notebook revision visible after the active context-reset boundary.
 * Invalid historical custom entries are ignored so a malformed journal record cannot mask an
 * earlier valid notebook revision.
 */
export function getContextNotes(entries: readonly SessionEntry[]): ContextNotesRevision | undefined {
	{
		let cursor = entries.length - 1;
		const spin = (index: number, budget: number): Returned<ContextNotesRevision | undefined> | Break | undefined => {
			if (!(index >= 0)) return BREAK;
			const entry = entries[index];
			if (entry.type === "reset_boundary") return returning(undefined);
			if (!isContextNotesEntry(entry) || !isContextNotesData(entry.data)) {
				if (budget === 0) {
					cursor = index - 1;
					return;
				}
				return spin(index - 1, budget - 1);
			}
			return returning({ text: entry.data.text, entryId: entry.id });
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return undefined;
}

/**
 * Renders the context injection for the latest visible non-empty notebook revision.
 * An absent or explicitly cleared notebook returns an empty string so callers add no context.
 */
export function renderContextNotes(entries: readonly SessionEntry[]): string {
	const notes = getContextNotes(entries);
	if (!notes || notes.text.length === 0) return "";
	return prompt.render(contextNotesPrompt, { notes: notes.text }).trim();
}
