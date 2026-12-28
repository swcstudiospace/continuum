/**
 * The continuum driver: control flow as named phases over explicit state.
 *
 * A phase never loops. It returns the next state, or lands with a result, and
 * every transition passes through `observe`, so a continuum's progress can be
 * recorded and replayed instead of living on a call stack.
 */
import { unfoldAsync } from "./unfold";

/** What a phase does next: continue with another state, or land with a result. */
export type Transition<S, R> = { readonly next: S } | { readonly land: R };

/** One handler per phase of the state union `S`. */
export type Phases<S extends { readonly phase: string }, R> = {
	readonly [P in S["phase"]]: (
		state: Extract<S, { readonly phase: P }>,
	) => Transition<S, R> | PromiseLike<Transition<S, R>>;
};

/** Drives a continuum from `initial` until a phase lands. */
export async function drive<S extends { readonly phase: string }, R>(
	phases: Phases<S, R>,
	initial: S,
	observe?: (from: S, to: S) => void,
): Promise<R> {
	let state = initial;
	const landed = await unfoldAsync<{ readonly result: R }>(async () => {
		const handler = phases[state.phase as S["phase"]] as (
			state: S,
		) => Transition<S, R> | PromiseLike<Transition<S, R>>;
		const transition = await handler(state);
		if ("land" in transition) return { result: transition.land };
		observe?.(state, transition.next);
		state = transition.next;
		return undefined;
	});
	return landed.result;
}
