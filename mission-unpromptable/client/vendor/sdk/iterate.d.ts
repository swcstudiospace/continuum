/** An attempt's answer for "not yet": run it again. */
export declare const AGAIN: unique symbol;
/** A pull's answer for "no more values". */
export declare const DONE: unique symbol;
/**
 * Run `attempt` until it answers something other than `AGAIN`. Each attempt
 * settles one shared promise or starts the next, so nothing is kept per
 * attempt however long it goes on.
 */
export declare function until<T>(attempt: () => Promise<T | typeof AGAIN>): Promise<T>;
/**
 * An async iterator over `pull`, with an async generator's contract: nothing
 * runs before the first `next()`, calls take their turn, and `release` runs
 * once, when a pull answers `DONE` or throws, or on `return()`.
 */
export declare function pullIterator<T>(pull: () => Promise<T | typeof DONE>, release: () => Promise<unknown>): AsyncIterableIterator<T, void, undefined> & {
    return(): Promise<IteratorResult<T, void>>;
};
