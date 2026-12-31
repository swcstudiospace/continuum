// Origin: superintelligence
/** An attempt's answer for "not yet": run it again. */
export const AGAIN: unique symbol = Symbol('again');
/** A pull's answer for "no more values". */
export const DONE: unique symbol = Symbol('done');

/**
 * Run `attempt` until it answers something other than `AGAIN`. Each attempt
 * settles one shared promise or starts the next, so nothing is kept per
 * attempt however long it goes on.
 */
export function until<T>(attempt: () => Promise<T | typeof AGAIN>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const step = (): void => {
			attempt().then((result) => {
				if (result === AGAIN) step();
				else resolve(result);
			}, reject);
		};
		step();
	});
}

/**
 * An async iterator over `pull`, with an async generator's contract: nothing
 * runs before the first `next()`, calls take their turn, and `release` runs
 * once, when a pull answers `DONE` or throws, or on `return()`.
 */
export function pullIterator<T>(
	pull: () => Promise<T | typeof DONE>,
	release: () => Promise<unknown>,
): AsyncIterableIterator<T, void, undefined> & {
	return(): Promise<IteratorResult<T, void>>;
} {
	const finished = { done: true, value: undefined } as const;
	let closed = false;
	let turn: Promise<unknown> = Promise.resolve();
	const inTurn = <R>(call: () => Promise<R>): Promise<R> => {
		const result = turn.then(call);
		turn = result.catch(() => undefined);
		return result;
	};
	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		await release();
	};
	return {
		next: () =>
			inTurn<IteratorResult<T, void>>(async () => {
				if (closed) return finished;
				let value: T | typeof DONE;
				try {
					value = await pull();
				} catch (error) {
					await close();
					throw error;
				}
				if (value !== DONE) return { done: false, value };
				await close();
				return finished;
			}),
		return: () =>
			inTurn(async () => {
				await close();
				return finished;
			}),
		[Symbol.asyncIterator]() {
			return this;
		},
	};
}
