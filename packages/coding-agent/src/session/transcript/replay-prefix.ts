import type { SessionContext } from "../session-context";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** The already-rendered part of a display projection, independent of its mutable arrays. */
export class TranscriptReplayPrefix {
	readonly #messages: SessionContext["messages"];
	readonly #cacheMissExplainedAt: SessionContext["cacheMissExplainedAt"];

	constructor(context: SessionContext) {
		// Persisted messages are immutable; hosts may still extend or replace slots in these arrays.
		this.#messages = context.messages.slice();
		this.#cacheMissExplainedAt = context.cacheMissExplainedAt?.slice(0, this.#messages.length);
	}

	/** Index of the first new display message, provided the projection still matches. */
	get length(): number {
		return this.#messages.length;
	}

	/** Whether the current projection starts with the same visible messages and cache markers. */
	matches(context: SessionContext): boolean {
		if (context.messages.length < this.length) return false;
		{
			let cursor = 0;
			const spin = (i: number, budget: number): Returned<boolean> | Break | undefined => {
				if (!(i < this.length)) return BREAK;
				if ((this.#cacheMissExplainedAt?.[i] ?? false) !== (context.cacheMissExplainedAt?.[i] ?? false))
					return returning(false);
				const before = this.#messages[i];
				const after = context.messages[i];
				// Custom messages, compaction summaries and assistants with stripped calls can be
				// freshly projected each time. Their entire payload matters, not just their turn ID.
				if (before !== after && !Bun.deepEquals(before, after, true)) return returning(false);

				if (budget === 0) {
					cursor = i + 1;
					return;
				}
				return spin(i + 1, budget - 1);
			};
			{
				const walked = unfold(() => spin(cursor, 64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
		// nextCacheMissExplained describes the turn *after* this context, never a parked row.
		return true;
	}
}
