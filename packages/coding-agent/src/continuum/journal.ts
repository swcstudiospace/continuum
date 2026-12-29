/** Where a session keeps its Cosmo graph: `custom` entries of the session file. */
import { Cosmo } from "@swcstudio/continuum-kernel/cosmo/index";
import { isTransitionRecord, type TransitionRecord } from "@swcstudio/continuum-kernel/cosmo/records";
import type { SessionEntry } from "../session/session-entries";
import type { SessionManager } from "../session/session-manager";

export const CONTINUUM_TRANSITION_CUSTOM_TYPE = "continuum.transition";

export type ContinuumJournal = Pick<SessionManager, "appendCustomEntry" | "getEntries" | "getSessionId">;

export function transitionRecords(entries: readonly SessionEntry[]): TransitionRecord[] {
	return entries.flatMap(entry =>
		entry.type === "custom" && entry.customType === CONTINUUM_TRANSITION_CUSTOM_TYPE && isTransitionRecord(entry.data)
			? [entry.data]
			: [],
	);
}

const graphs = new WeakMap<ContinuumJournal, Cosmo>();

/** The graph of the journal's current session. */
export function sessionCosmo(journal: ContinuumJournal): Cosmo {
	const sessionId = journal.getSessionId();
	const known = graphs.get(journal);
	if (known?.graph === sessionId) return known;
	const cosmo = new Cosmo(
		sessionId,
		record => {
			// A call that outlives a session switch must not write into the next session's file.
			if (journal.getSessionId() === sessionId) {
				journal.appendCustomEntry(CONTINUUM_TRANSITION_CUSTOM_TYPE, record);
			}
		},
		transitionRecords(journal.getEntries()),
	);
	graphs.set(journal, cosmo);
	return cosmo;
}
