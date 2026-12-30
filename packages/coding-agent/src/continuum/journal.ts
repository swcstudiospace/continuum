/** Where a session keeps its Cosmo graph: `custom` entries of the session file. */
import { Cosmo } from "@swcstudio/continuum-kernel/cosmo/index";
import { isTransitionRecord, type TransitionRecord } from "@swcstudio/continuum-kernel/cosmo/records";
import { logger } from "@swcstudio/continuum-utils";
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
const listeners = new WeakMap<ContinuumJournal, Set<(record: TransitionRecord) => void>>();

/** Hears each transition recorded in the journal's current session. Returns the removal. */
export function onTransition(journal: ContinuumJournal, listener: (record: TransitionRecord) => void): () => void {
	const set = listeners.get(journal) ?? new Set();
	set.add(listener);
	listeners.set(journal, set);
	return () => {
		set.delete(listener);
	};
}

/** A view that fails to draw must not turn a recorded transition into a refused one. */
function notify(journal: ContinuumJournal, record: TransitionRecord): void {
	listeners.get(journal)?.forEach(listener => {
		try {
			listener(record);
		} catch (error) {
			logger.warn("continuum transition listener failed", { error: String(error) });
		}
	});
}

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
				notify(journal, record);
			}
		},
		transitionRecords(journal.getEntries()),
	);
	graphs.set(journal, cosmo);
	return cosmo;
}
