import { describe, expect, it } from "bun:test";
import { emit, end, flatMapLazy, generate, generateAsync } from "@swcstudio/continuum-kernel/generate";
import { first } from "@swcstudio/continuum-kernel/unfold";

describe("generate", () => {
	it("yields step by step, finishes with a return value and disposes once", () => {
		let n = 0;
		let disposed = 0;
		const sequence = generate<number, string>(
			() => (n < 3 ? emit(n++) : end("done")),
			() => void disposed++,
		);
		expect<unknown[]>([sequence.next(), sequence.next(), sequence.next(), sequence.next(), sequence.next()]).toEqual([
			{ done: false, value: 0 },
			{ done: false, value: 1 },
			{ done: false, value: 2 },
			{ done: true, value: "done" },
			{ done: true, value: undefined },
		]);
		expect(disposed).toBe(1);
	});

	it("disposes when the consumer stops early, as breaking out of for…of does", () => {
		let n = 0;
		let disposed = false;
		const sequence = generate<number>(
			() => emit(n++),
			() => void (disposed = true),
		);
		expect(first(sequence, value => (value === 2 ? value : undefined))).toBe(2);
		expect(disposed).toBe(true);
	});

	it("runs silent steps without growing the stack", () => {
		let n = 0;
		const sequence = generate<number>(() => (++n < 200_000 ? undefined : n === 200_000 ? emit(n) : end()));
		expect([...sequence]).toEqual([200_000]);
	});
});

describe("generate reentrancy", () => {
	it("refuses next, return and throw from its own step, as a native generator does", () => {
		const errors: unknown[] = [];
		const sequence: Generator<number> = generate<number>(() => {
			[() => sequence.next(), () => sequence.return(undefined), () => sequence.throw(new Error("x"))].forEach(
				call => {
					try {
						call();
					} catch (error) {
						errors.push(error);
					}
				},
			);
			return emit(1);
		});
		expect(sequence.next()).toEqual({ done: false, value: 1 });
		expect(errors.map(error => (error as Error).constructor)).toEqual([TypeError, TypeError, TypeError]);
		expect(sequence.return(undefined).done).toBe(true);
	});

	it("refuses reentry from dispose while closing", () => {
		const sequence: Generator<number> = generate<number>(
			() => emit(1),
			() => void sequence.next(),
		);
		expect(() => sequence.return(undefined)).toThrow(TypeError);
		expect(sequence.next()).toEqual({ done: true, value: undefined });
	});
});

describe("flatMapLazy", () => {
	it("closes the source even when closing the inner sequence throws", () => {
		let closed = false;
		function* source(): Generator<number> {
			try {
				yield 1;
			} finally {
				closed = true;
			}
		}
		const inner: Iterable<number> = {
			[Symbol.iterator]: () => ({
				next: () => ({ done: false as const, value: 2 }),
				return: () => {
					throw new Error("inner");
				},
			}),
		};
		const sequence = flatMapLazy(source(), () => inner);
		sequence.next();
		expect(() => sequence.return(undefined)).toThrow("inner");
		expect(closed).toBe(true);
	});

	it("expands lazily, filtering with empty results, and closes the source early", () => {
		let pulled = 0;
		let closed = false;
		function* source(): Generator<number> {
			try {
				yield ++pulled;
				yield ++pulled;
				yield ++pulled;
			} finally {
				closed = true;
			}
		}
		const sequence = flatMapLazy(source(), value => (value === 1 ? [] : [value, value * 10]));
		expect(first(sequence, value => value)).toBe(2);
		expect(pulled).toBe(2);
		expect(closed).toBe(true);
	});
});

describe("generateAsync", () => {
	it("serializes concurrent next calls and closes on return", async () => {
		let n = 0;
		let closed = false;
		const sequence = generateAsync<number>(
			async () => {
				await Promise.resolve();
				return emit(n++);
			},
			() => void (closed = true),
		);
		const [first, second] = await Promise.all([sequence.next(), sequence.next()]);
		expect([first.value, second.value]).toEqual([0, 1]);
		await sequence.return(undefined);
		expect(closed).toBe(true);
		expect(await sequence.next()).toEqual({ done: true, value: undefined });
	});

	it("runs an idle call at once, as a native async generator does, and queues a reentrant one", async () => {
		let pulled = 0;
		let reentrant: Promise<IteratorResult<number>> | undefined;
		const sequence = generateAsync<number>(async () => {
			const value = ++pulled;
			if (value === 1) reentrant = sequence.next();
			await Promise.resolve();
			return emit(value);
		});
		const first = sequence.next();
		expect(pulled).toBe(1);
		expect((await first).value).toBe(1);
		expect((await reentrant!).value).toBe(2);
		const third = sequence.next();
		expect(pulled).toBe(3);
		expect((await third).value).toBe(3);
	});

	it("adds no microtask to a synchronous step, as the per-token path needs", async () => {
		let n = 0;
		const sequence = generateAsync<number>(() => emit(n++));
		let resolved = false;
		void sequence.next().then(() => {
			resolved = true;
		});
		await Promise.resolve();
		expect(resolved).toBe(true);
	});

	it("runs a hundred thousand silent asynchronous steps without a promise chain", async () => {
		let n = 0;
		const sequence = generateAsync<number>(async () => (++n < 100_000 ? undefined : emit(n)));
		expect(await sequence.next()).toEqual({ done: false, value: 100_000 });
	});

	it("disposes and rejects when a step throws", async () => {
		let closed = false;
		const sequence = generateAsync<number>(
			() => {
				throw new Error("read failed");
			},
			() => void (closed = true),
		);
		await expect(sequence.next()).rejects.toThrow("read failed");
		expect(closed).toBe(true);
	});
});
