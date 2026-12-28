/**
 * Generators written as their step: a stream is a state machine that `next`
 * advances, not a suspended loop. Memory and stack stay constant however long
 * the sequence runs.
 */
import { unfold, unfoldAsync } from "./unfold";

/** A step yields `{ done: false, value }`, finishes with `{ done: true, value }`, or returns `undefined` to run again. */
export type Step<T, R> = () => IteratorResult<T, R> | undefined;
export type AsyncStep<T, R> = () => IteratorResult<T, R> | undefined | PromiseLike<IteratorResult<T, R> | undefined>;

/** A yielded value. */
export function emit<T>(value: T): IteratorYieldResult<T> {
	return { done: false, value };
}

/** The end of a sequence, with the generator's return value. */
export function end(): IteratorReturnResult<void>;
export function end<R>(value: R): IteratorReturnResult<R>;
export function end<R>(value?: R): IteratorReturnResult<R> {
	return { done: true, value: value as R };
}

class Steps<T, R> {
	#finished = false;
	#running = false;
	readonly #step: Step<T, R>;
	readonly #dispose: (() => void) | undefined;

	constructor(step: Step<T, R>, dispose: (() => void) | undefined) {
		this.#step = step;
		this.#dispose = dispose;
	}

	#finish(): void {
		if (this.#finished) return;
		this.#finished = true;
		this.#dispose?.();
	}

	/** Marks the generator executing; like a native one, it refuses reentry from its own step or `dispose`. */
	#enter(): void {
		if (this.#running) throw new TypeError("Generator is already running");
		this.#running = true;
	}

	#close(): void {
		this.#enter();
		try {
			this.#finish();
		} finally {
			this.#running = false;
		}
	}

	next(): IteratorResult<T, R> {
		this.#enter();
		if (this.#finished) {
			this.#running = false;
			return end(undefined as R);
		}
		try {
			const result = unfold(this.#step);
			if (result.done) this.#finish();
			return result;
		} catch (error) {
			this.#finish();
			throw error;
		} finally {
			this.#running = false;
		}
	}

	return(value: R): IteratorReturnResult<R> {
		this.#close();
		return { done: true, value };
	}

	throw(error: unknown): never {
		this.#close();
		throw error;
	}

	[Symbol.iterator](): this {
		return this;
	}
}
// Sharing %IteratorPrototype% keeps iterator helpers working, as on any generator.
Object.setPrototypeOf(Steps.prototype, Object.getPrototypeOf(Object.getPrototypeOf([].values())));

/**
 * A synchronous generator. `dispose` runs once when the sequence ends, throws or
 * is closed early, like a `finally` around a generator's loop.
 */
export function generate<T, R = void>(step: Step<T, R>, dispose?: () => void): Generator<T, R, undefined> {
	return new Steps(step, dispose) as unknown as Generator<T, R, undefined>;
}

/** Lazily expands each item, one at a time: a lazy `map`, `filter` or `flatMap` over any iterable. */
export function flatMapLazy<T, R>(
	items: Iterable<T>,
	expand: (item: T, index: number) => Iterable<R>,
): Generator<R, void, undefined> {
	let outer: Iterator<T> | undefined;
	let inner: Iterator<R> | undefined;
	let index = 0;
	return generate<R>(
		() => {
			if (inner) {
				const next = inner.next();
				if (!next.done) return emit(next.value);
				inner = undefined;
				return undefined;
			}
			outer ??= items[Symbol.iterator]();
			const next = outer.next();
			if (next.done) return end();
			inner = expand(next.value, index++)[Symbol.iterator]();
			return undefined;
		},
		() => {
			try {
				inner?.return?.();
			} finally {
				outer?.return?.();
			}
		},
	);
}

function isThenable<V>(value: unknown): value is PromiseLike<V> {
	return typeof (value as PromiseLike<V> | undefined)?.then === "function";
}

/**
 * The per-item path of a stream costs what a native async generator costs: an
 * idle `next()` calls the step at once, a synchronous result is returned resolved
 * and an asynchronous one through a single `then`. Calls made while one is in
 * flight queue behind it, as on a generator.
 */
class AsyncSteps<T, R> {
	#finished = false;
	#busy = false;
	/** Calls waiting for the one in flight. */
	readonly #waiting: (() => void)[] = [];
	readonly #step: AsyncStep<T, R>;
	readonly #dispose: (() => unknown) | undefined;

	constructor(step: AsyncStep<T, R>, dispose: (() => unknown) | undefined) {
		this.#step = step;
		this.#dispose = dispose;
	}

	async #finish(): Promise<void> {
		if (this.#finished) return;
		this.#finished = true;
		await this.#dispose?.();
	}

	/** Frees the generator, handing it to the next waiting call first so none jumps the queue. */
	#release(): void {
		const waiter = this.#waiting.shift();
		if (waiter) queueMicrotask(waiter);
		else this.#busy = false;
	}

	#later<V>(task: () => Promise<V>): Promise<V> {
		const { promise, resolve, reject } = Promise.withResolvers<V>();
		this.#waiting.push(() => void task().then(resolve, reject));
		return promise;
	}

	/** A result on its way to the caller: the generator is free before the caller sees it. */
	#deliver(result: IteratorResult<T, R>): IteratorResult<T, R> | Promise<IteratorResult<T, R>> {
		if (result.done && !this.#finished) {
			return this.#finish()
				.finally(() => this.#release())
				.then(() => result);
		}
		this.#release();
		return result;
	}

	#fail = (error: unknown): Promise<never> =>
		this.#finish()
			.finally(() => this.#release())
			.then(() => {
				throw error;
			});

	/** After an asynchronous step: a silent one continues in constant memory. */
	#resume = (result: IteratorResult<T, R> | undefined): IteratorResult<T, R> | Promise<IteratorResult<T, R>> =>
		result === undefined
			? unfoldAsync<IteratorResult<T, R>>(this.#step).then(this.#resume, this.#fail)
			: this.#deliver(result);

	/** Steps until a result, with the generator marked busy. */
	#advance(): Promise<IteratorResult<T, R>> {
		if (this.#finished) return Promise.resolve(this.#deliver(end(undefined as R)));
		let outcome: IteratorResult<T, R> | PromiseLike<IteratorResult<T, R> | undefined>;
		try {
			outcome = unfold<IteratorResult<T, R> | PromiseLike<IteratorResult<T, R> | undefined>>(this.#step);
		} catch (error) {
			return this.#fail(error);
		}
		if (isThenable<IteratorResult<T, R> | undefined>(outcome)) {
			return outcome.then(this.#resume, this.#fail) as Promise<IteratorResult<T, R>>;
		}
		return Promise.resolve(this.#deliver(outcome));
	}

	/** Runs `task` now, or after the calls already in flight. */
	#call<V>(task: () => Promise<V>): Promise<V> {
		if (this.#busy) return this.#later(task);
		this.#busy = true;
		return task();
	}

	next(): Promise<IteratorResult<T, R>> {
		if (this.#busy) return this.#later(() => this.#advance());
		this.#busy = true;
		return this.#advance();
	}

	return(value: R): Promise<IteratorResult<T, R>> {
		return this.#call(async () => {
			try {
				await this.#finish();
				return { done: true as const, value: await value };
			} finally {
				this.#release();
			}
		});
	}

	throw(error: unknown): Promise<IteratorResult<T, R>> {
		return this.#call(() => this.#fail(error));
	}

	[Symbol.asyncIterator](): this {
		return this;
	}
}
// Sharing %AsyncIteratorPrototype%, two links above an async generator's own prototype, keeps any iterator
// helpers on it working too.
Object.setPrototypeOf(
	AsyncSteps.prototype,
	Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf((async function* () {})()))),
);

/** An asynchronous {@link generate}; each step starts after the previous `next` settled. */
export function generateAsync<T, R = void>(
	step: AsyncStep<T, R>,
	dispose?: () => unknown,
): AsyncGenerator<T, R, undefined> {
	return new AsyncSteps(step, dispose) as unknown as AsyncGenerator<T, R, undefined>;
}
