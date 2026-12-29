/** Cursor movement over a filtered option list where some rows are disabled (skipped by moves). */

/** The index `delta` enabled rows from `index` (`wrap`: past an edge to the other end); `index` when nothing moves. */
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export function menuMove(
	total: number,
	index: number,
	delta: number,
	disabled: (index: number) => boolean,
	wrap = false,
): number {
	if (total === 0 || delta === 0) return index;
	const direction = delta < 0 ? -1 : 1;
	let remaining = Math.max(1, Math.abs(Math.trunc(delta)));
	let at = index;
	{
		let cursor = 0;
		const spin = (attempts: number, budget: number): Break | undefined => {
			if (!(attempts < total && remaining > 0)) return BREAK;
			let next = at + direction;
			if (next < 0 || next >= total) {
				if (!wrap) return BREAK;
				next = direction > 0 ? 0 : total - 1;
			}
			if (next === at) return BREAK;
			at = next;
			if (!disabled(at)) remaining--;

			if (budget === 0) {
				cursor = attempts + 1;
				return;
			}
			return spin(attempts + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return at === index ? index : menuCoerce(total, at, direction, disabled);
}

/** `index` clamped into the list and moved to the nearest enabled row (`direction` first); -1 for an empty list. */
export function menuCoerce(
	total: number,
	index: number,
	direction: -1 | 1,
	disabled: (index: number) => boolean,
): number {
	if (total === 0) return -1;
	const clamped = Math.max(0, Math.min(Math.trunc(index), total - 1));
	if (!disabled(clamped)) return clamped;
	{
		let next = clamped + direction;
		const spin2 = (budget2: number): Returned<number> | Break | undefined => {
			if (!(next >= 0 && next < total)) return BREAK;
			if (!disabled(next)) return returning(next);
			next += direction;
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		{
			const walked = unfold(() => spin2(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	{
		let next = clamped - direction;
		const spin3 = (budget3: number): Returned<number> | Break | undefined => {
			if (!(next >= 0 && next < total)) return BREAK;
			if (!disabled(next)) return returning(next);
			next -= direction;
			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		{
			const walked1 = unfold(() => spin3(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return clamped;
}
