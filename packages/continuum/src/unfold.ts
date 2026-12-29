/**
 * Iteration without loop statements, for data traversal. Control flow that
 * drives, retries or waits belongs in `drive`.
 *
 * Stacks stay shallow in every engine, because callers recurse through these
 * walks: arrays are walked natively, and {@link unfold} adds a few frames for
 * a short walk and logarithmically many for a long one.
 */

/** A value returned from inside a walk, on its way out of the enclosing function. */
export interface Returned<T> {
	readonly value: T;
}

/** Wraps a value so a walk can carry an enclosing function's `return`, even of `undefined`. */
export function returning<T>(value: T): Returned<T> {
	return { value };
}

/** A step result that ends an iteration early without a value (`break`). */
export const BREAK: unique symbol = Symbol("continuum.break");
export type Break = typeof BREAK;

/** A walk that ran out of items, so it is told apart from a `BREAK` from the visitor. */
const END: unique symbol = Symbol("continuum.end");

/** 2^49 groups of eight steps cover 2^52 steps. */
const MAX_GROUPS = 2 ** 49;

type Visit<T, R> = (item: T, index: number) => R | undefined | void;
type AsyncVisit<T, R> = (item: T, index: number) => R | undefined | void | PromiseLike<R | undefined | void>;

/** Eight steps in one frame: the leaves of the walk. */
function group<R>(step: () => R | undefined | void): R | undefined | void {
	let value = step();
	if (value !== undefined) return value;
	value = step();
	if (value !== undefined) return value;
	value = step();
	if (value !== undefined) return value;
	value = step();
	if (value !== undefined) return value;
	value = step();
	if (value !== undefined) return value;
	value = step();
	if (value !== undefined) return value;
	value = step();
	if (value !== undefined) return value;
	return step();
}

function span<R>(step: () => R | undefined | void, groups: number): R | undefined | void {
	if (groups === 1) return group(step);
	const half = groups / 2;
	const value = span(step, half);
	return value !== undefined ? value : span(step, half);
}

/** Runs spans that double in size, so a short walk stays shallow. */
function widen<R>(step: () => R | undefined | void, groups: number): R {
	const value = span(step, groups);
	if (value !== undefined) return value as R;
	if (groups >= MAX_GROUPS) throw new RangeError("unfold: no result after 2^52 steps");
	return widen(step, groups * 2);
}

/** Calls `step` until it returns something other than `undefined`, and returns that. */
export function unfold<R>(step: () => R | undefined | void): R {
	// The first eight steps run in this frame, so a walk that recurses adds as few frames as it can.
	let value = step();
	if (value !== undefined) return value as R;
	value = step();
	if (value !== undefined) return value as R;
	value = step();
	if (value !== undefined) return value as R;
	value = step();
	if (value !== undefined) return value as R;
	value = step();
	if (value !== undefined) return value as R;
	value = step();
	if (value !== undefined) return value as R;
	value = step();
	if (value !== undefined) return value as R;
	value = step();
	return value !== undefined ? (value as R) : widen<R>(step, 1);
}

/** Visits what was appended to an array after its first `length` elements were walked. */
function walkAppended<T, R>(array: readonly T[], length: number, visit: Visit<T, R>): R | undefined {
	let index = length;
	const found = unfold<R | typeof END>(() => {
		if (index >= array.length) return END;
		const at = index++;
		return visit(array[at] as T, at);
	});
	return found === END ? undefined : found;
}

/** Closes an iterator after its consumer stopped early, keeping the consumer's error. */
function closeAfterThrow(iterator: Iterator<unknown>): void {
	try {
		iterator.return?.();
	} catch {
		// The visitor's error wins, as in `for…of`.
	}
}

/**
 * `for…of` with early exit: visits `items` in order until `visit` returns a value
 * other than `undefined`, and returns it. Arrays are read live, so items appended
 * during the walk are visited; other iterators are closed exactly when `for…of`
 * would close them.
 */
export function first<T, R>(items: Iterable<T>, visit: Visit<T, R>): R | undefined {
	if (Array.isArray(items)) {
		// Native `find` is inlined into the caller, as fast as `forEach`.
		const array = items as readonly T[];
		const length = array.length;
		let found: R | undefined | void;
		// Unlike `forEach` and `some`, `find` visits holes as `undefined`, as `for…of` does.
		array.find((item, index) => {
			// The array shrank: `for…of` would stop here.
			if (index >= array.length) return true;
			found = visit(item, index);
			return found !== undefined;
		});
		if (found !== undefined || array.length <= length) return found as R | undefined;
		return walkAppended(array, length, visit);
	}
	const iterator = items[Symbol.iterator]();
	let index = 0;
	const found = unfold<R | typeof END>(() => {
		const next = iterator.next();
		if (next.done) return END;
		let value: R | undefined | void;
		try {
			value = visit(next.value, index++);
		} catch (error) {
			closeAfterThrow(iterator);
			throw error;
		}
		if (value !== undefined) iterator.return?.();
		return value;
	});
	return found === END ? undefined : found;
}

/**
 * A C-style `for` with per-iteration bindings: visits `seed`, `next(seed)`, …
 * while `test` holds, until `visit` returns a value other than `undefined`.
 */
export function iterate<T, R>(
	seed: T,
	test: (value: T) => unknown,
	next: (value: T) => T,
	visit: (value: T) => R | undefined | void,
): R | undefined {
	let value = seed;
	const found = unfold<R | typeof END>(() => {
		if (!test(value)) return END;
		const result = visit(value);
		if (result === undefined) value = next(value);
		return result;
	});
	return found === END ? undefined : found;
}

/** {@link iterate} with `await` in the body, test or update. */
export function iterateAsync<T, R>(
	seed: T,
	test: (value: T) => unknown,
	next: (value: T) => T | PromiseLike<T>,
	visit: (value: T) => R | undefined | void | PromiseLike<R | undefined | void>,
): Promise<R | undefined> {
	const { promise, resolve, reject } = Promise.withResolvers<R | undefined>();
	let value = seed;
	const guard =
		<A>(task: (argument: A) => void) =>
		(argument: A): void => {
			try {
				task(argument);
			} catch (error) {
				reject(error);
			}
		};
	const run = guard((passed: unknown) => {
		if (!passed) resolve(undefined);
		// Awaiting the visit keeps the stack flat.
		else Promise.resolve(visit(value)).then(settle, reject);
	});
	const advance = guard((_: void) => {
		const passed = test(value);
		if (isThenable(passed)) passed.then(run, reject);
		else run(passed);
	});
	const move = guard((following: T) => {
		value = following;
		advance();
	});
	const settle = guard((result: R | undefined | void) => {
		if (result !== undefined) {
			resolve(result as R);
			return;
		}
		const following = next(value);
		if (isThenable<T>(following)) following.then(move, reject);
		else move(following);
	});
	advance();
	return promise;
}

/** `for…of` without early exit. */
export function each<T>(items: Iterable<T>, visit: (item: T, index: number) => void): void {
	if (Array.isArray(items)) {
		const array = items as readonly T[];
		const length = array.length;
		// `find` also visits holes, as `for…of` does.
		array.find((item, index) => {
			if (index >= array.length) return true;
			visit(item, index);
			return false;
		});
		if (array.length > length) {
			walkAppended(array, length, (item, index) => {
				visit(item, index);
			});
		}
		return;
	}
	first(items, (item, index) => {
		visit(item, index);
	});
}

/**
 * `yield* relay(items)` is `for (const item of items) yield item`: values sent
 * with `next` are ignored, `return` closes the source, and a `throw` closes it
 * and rethrows instead of reaching the source.
 */
export function relay<T>(items: Iterable<T>): IterableIterator<T, undefined> {
	const source = items[Symbol.iterator]();
	return {
		[Symbol.iterator]() {
			return this;
		},
		next(): IteratorResult<T, undefined> {
			const result = source.next();
			return result.done ? { done: true, value: undefined } : { done: false, value: result.value };
		},
		return(value?: undefined): IteratorResult<T, undefined> {
			source.return?.();
			return { done: true, value };
		},
		throw(error: unknown): IteratorResult<T, undefined> {
			closeAfterThrow(source);
			throw error;
		},
	};
}

/** {@link relay} for `for await (const item of items) yield item` in an async generator. */
export function relayAsync<T>(
	items: AsyncIterable<T> | Iterable<T | PromiseLike<T>>,
): AsyncIterableIterator<T, undefined> {
	const source =
		typeof (items as Partial<AsyncIterable<T>>)[Symbol.asyncIterator] === "function"
			? (items as AsyncIterable<T>)[Symbol.asyncIterator]()
			: (items as Iterable<T | PromiseLike<T>>)[Symbol.iterator]();
	return {
		[Symbol.asyncIterator]() {
			return this;
		},
		async next(): Promise<IteratorResult<T, undefined>> {
			const result = await source.next();
			if (result.done) return { done: true, value: undefined };
			try {
				return { done: false, value: await result.value };
			} catch (error) {
				await close(source, true);
				throw error;
			}
		},
		async return(value?: undefined): Promise<IteratorResult<T, undefined>> {
			await source.return?.();
			return { done: true, value };
		},
		async throw(error: unknown): Promise<IteratorResult<T, undefined>> {
			await close(source, true);
			throw error;
		},
	};
}

/**
 * Asynchronous {@link unfold}: the next step starts only after the previous one
 * settled. Constant stack and memory: no promise waits on the next iteration's.
 */
export function unfoldAsync<R>(step: () => R | undefined | void | PromiseLike<R | undefined | void>): Promise<R> {
	const { promise, resolve, reject } = Promise.withResolvers<R>();
	const advance = (): void => {
		let result: R | undefined | void | PromiseLike<R | undefined | void>;
		try {
			result = step();
		} catch (error) {
			reject(error);
			return;
		}
		Promise.resolve(result).then(value => {
			if (value === undefined) advance();
			else resolve(value as R);
		}, reject);
	};
	advance();
	return promise;
}

/**
 * `try { while (pending()) await step() } finally { release() }`, with `release`
 * run as soon as the drain stops looking for work: in the same turn as the check
 * that finds none, or when a step stops early (returns something other than
 * `undefined`) or fails. A producer can therefore never see the drain as busy
 * after it stopped looking, which would strand its item.
 */
export async function drain<R>(
	pending: () => unknown,
	step: () => R | undefined | void | PromiseLike<R | undefined | void>,
	release: () => void,
): Promise<R | undefined> {
	let released = false;
	const done = (): void => {
		if (released) return;
		released = true;
		release();
	};
	const settle = (value: R | undefined | void): R | undefined | void => {
		if (value !== undefined) done();
		return value;
	};
	const fail = (error: unknown): never => {
		done();
		throw error;
	};
	try {
		const result = await unfoldAsync<R | typeof END>(() => {
			if (!pending()) {
				done();
				return END;
			}
			let outcome: R | undefined | void | PromiseLike<R | undefined | void>;
			try {
				outcome = step();
			} catch (error) {
				return fail(error);
			}
			const later = outcome as PromiseLike<R | undefined | void> | undefined;
			return typeof later?.then === "function" ? later.then(settle, fail) : settle(outcome as R | undefined | void);
		});
		return result === END || result === BREAK ? undefined : result;
	} finally {
		done();
	}
}

function isThenable<V>(value: unknown): value is PromiseLike<V> {
	return typeof (value as PromiseLike<V> | undefined)?.then === "function";
}

/** Closes a (sync or async) iterator after its consumer stopped early. */
async function close(iterator: Iterator<unknown> | AsyncIterator<unknown>, failed: boolean): Promise<void> {
	try {
		await iterator.return?.();
	} catch (error) {
		if (!failed) throw error;
	}
}

interface AsyncWalk {
	/** `next()` results are awaited, as `for await` does for async iterators. */
	readonly asynchronous: boolean;
	/** Values are awaited, as `for await` does for sync iterables. */
	readonly awaitValues: boolean;
	/** Visit results do not stop the walk. */
	readonly ignore: boolean;
}

/**
 * The loop over an iterator with `await`: one `then` per awaited value and visit,
 * the visitor called at once, so each item costs what it costs in a loop.
 */
function walk<T, R>(
	iterator: Iterator<unknown> | AsyncIterator<unknown>,
	mode: AsyncWalk,
	visit: AsyncVisit<T, R>,
): Promise<R | undefined> {
	const { promise, resolve, reject } = Promise.withResolvers<R | undefined>();
	let index = 0;
	const abort = (error: unknown): void => {
		close(iterator, true).then(() => reject(error), reject);
	};
	const settle = (value: R | undefined | void): void => {
		if (value === undefined || mode.ignore) advance();
		else close(iterator, false).then(() => resolve(value as R), reject);
	};
	const run = (item: T): void => {
		let outcome: R | undefined | void | PromiseLike<R | undefined | void>;
		try {
			outcome = visit(item, index++);
		} catch (error) {
			abort(error);
			return;
		}
		if (isThenable<R | undefined | void>(outcome)) outcome.then(settle, abort);
		// Settling now is safe only when the next step is asynchronous; otherwise the stack would grow.
		else if (mode.asynchronous || mode.awaitValues) settle(outcome);
		else Promise.resolve(outcome).then(settle, abort);
	};
	const take = (next: IteratorResult<unknown>): void => {
		try {
			if (next.done) resolve(undefined);
			else if (mode.awaitValues) Promise.resolve(next.value as T | PromiseLike<T>).then(run, abort);
			else run(next.value as T);
		} catch (error) {
			reject(error);
		}
	};
	const advance = (): void => {
		let next: IteratorResult<unknown> | Promise<IteratorResult<unknown>>;
		try {
			next = iterator.next();
		} catch (error) {
			reject(error);
			return;
		}
		if (mode.asynchronous) Promise.resolve(next).then(take, reject);
		else take(next as IteratorResult<unknown>);
	};
	if (mode.asynchronous || mode.awaitValues) {
		advance();
		return promise;
	}
	// The first item is visited from this frame: recursion through walks starts there, so it adds fewer frames per level.
	let item: IteratorResult<unknown>;
	try {
		item = iterator.next() as IteratorResult<unknown>;
		if (item.done) {
			resolve(undefined);
			return promise;
		}
	} catch (error) {
		reject(error);
		return promise;
	}
	let outcome: R | undefined | void | PromiseLike<R | undefined | void>;
	try {
		outcome = visit(item.value as T, index++);
	} catch (error) {
		abort(error);
		return promise;
	}
	if (isThenable<R | undefined | void>(outcome)) outcome.then(settle, abort);
	else Promise.resolve(outcome).then(settle, abort);
	return promise;
}

const SYNC_WALK: AsyncWalk = { asynchronous: false, awaitValues: false, ignore: false };
const SYNC_EACH: AsyncWalk = { asynchronous: false, awaitValues: false, ignore: true };

/** `for…of` with `await` in the body and early exit, as {@link first}. */
export function firstAsync<T, R>(items: Iterable<T>, visit: AsyncVisit<T, R>): Promise<R | undefined> {
	try {
		return walk(items[Symbol.iterator](), SYNC_WALK, visit);
	} catch (error) {
		return Promise.reject(error);
	}
}

/** `for…of` with `await` in the body. */
export function eachAsync<T>(
	items: Iterable<T>,
	visit: (item: T, index: number) => void | PromiseLike<void>,
): Promise<void> {
	try {
		return walk(items[Symbol.iterator](), SYNC_EACH, visit) as Promise<void>;
	} catch (error) {
		return Promise.reject(error);
	}
}

/**
 * `for await…of` with early exit. A sync iterable's values are awaited, as
 * `for await` does.
 */
export function forAwait<T, R>(
	items: AsyncIterable<T> | Iterable<T | PromiseLike<T>>,
	visit: AsyncVisit<T, R>,
): Promise<R | undefined> {
	try {
		const asynchronous = typeof (items as Partial<AsyncIterable<T>>)[Symbol.asyncIterator] === "function";
		const iterator = asynchronous
			? (items as AsyncIterable<T>)[Symbol.asyncIterator]()
			: (items as Iterable<T | PromiseLike<T>>)[Symbol.iterator]();
		return walk(iterator, { asynchronous, awaitValues: !asynchronous, ignore: false }, visit);
	} catch (error) {
		return Promise.reject(error);
	}
}

/**
 * The keys `for…in` visits: enumerable string keys, own first, then inherited, in the same order. A snapshot: a
 * walk that deletes keys it has not reached must check them, since `for…in` would skip them.
 */
export function forInKeys(object: unknown): string[] {
	if (object === null || object === undefined) return [];
	const prototype: object | null = Object.getPrototypeOf(object);
	if (prototype === null || prototype === Object.prototype || prototype === Array.prototype)
		return Object.keys(object);
	const seen = new Set<string>();
	const keys: string[] = [];
	let current: unknown = object;
	unfold(() => {
		if (current === null) return BREAK;
		const owner = current as object;
		Object.getOwnPropertyNames(owner).forEach(key => {
			if (seen.has(key)) return;
			seen.add(key);
			if (Object.prototype.propertyIsEnumerable.call(owner, key)) keys.push(key);
		});
		current = Object.getPrototypeOf(owner);
		return undefined;
	});
	return keys;
}
