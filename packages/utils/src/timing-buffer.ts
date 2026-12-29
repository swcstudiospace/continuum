/** Observed wall-clock intervals from the optional Bun development preload, in performance.now() milliseconds. */
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export interface ModuleLoadEvent {
	path: string;
	readStart: number;
	readEnd: number;
	/** First instrumented statement through completion, including top-level await. Not CPU time. */
	bodyStart: number;
	bodyEnd: number;
}

export function timingModeIncludes(option: "full" | "modules" | "x"): boolean {
	const value = process.env.CONTINUUM_TIMING;
	if (!value) return false;
	if (value === option) return true;
	let start = 0;
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Returned<boolean> | Break | undefined => {
			if (!(i <= value.length)) return BREAK;
			const code = i === value.length ? 44 : value.charCodeAt(i);
			const separator = code === 44 || code === 58 || code === 59 || code === 43 || code <= 32;
			if (!separator) {
				if (budget === 0) {
					cursor = i + 1;
					return;
				}
				return spin(i + 1, budget - 1);
			}
			if (i > start && value.slice(start, i) === option) return returning(true);
			start = i + 1;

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
	return false;
}

/** Set only by the optional startup preload. Ending ordinary timing needs no plugin import. */
export const STOP_MODULE_LOAD_TIMING = Symbol.for("continuum.stopModuleLoadTiming");

export function stopModuleLoadTiming(): void {
	(globalThis as { [STOP_MODULE_LOAD_TIMING]?: () => void })[STOP_MODULE_LOAD_TIMING]?.();
}

const KEY = Symbol.for("continuum.moduleLoadBuffer");
type Store = { [KEY]?: ModuleLoadEvent[] };

/** Keep the same queue across drains: the preload holds a reference to it. */
export function moduleLoadBuffer(): ModuleLoadEvent[] {
	return ((globalThis as Store)[KEY] ??= []);
}

export function drainModuleLoadEvents(): ModuleLoadEvent[] {
	return (globalThis as Store)[KEY]?.splice(0) ?? [];
}
