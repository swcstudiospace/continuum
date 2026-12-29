import { describe, expect, it } from "bun:test";
import {
	BREAK,
	drain,
	each,
	eachAsync,
	first,
	firstAsync,
	forInKeys,
	forAwait,
	iterate,
	iterateAsync,
	unfold,
	unfoldAsync,
} from "@swcstudio/continuum-kernel/unfold";

/** A generator that records whether it was closed. */
function* numbers(count: number, closed: { value: boolean }): Generator<number> {
	try {
		yield* Array.from({ length: count }, (_, i) => i);
	} finally {
		closed.value = true;
	}
}

describe("unfold", () => {
	it("runs a million steps without growing the stack", () => {
		let steps = 0;
		expect(unfold(() => (++steps === 1_000_000 ? "done" : undefined))).toBe("done");
		expect(steps).toBe(1_000_000);
	});

	it("keeps recursion through walks as deep as a loop would allow", () => {
		const depth = (node: number): number => {
			let deepest = node;
			each([node - 1], child => {
				if (child >= 0) deepest = Math.min(deepest, depth(child));
			});
			return deepest;
		};
		expect(depth(2_000)).toBe(0);
	});

	it("walks trees 5,000 levels deep through nested each, first and iterate", () => {
		const viaEach = (level: number): number => {
			let bottom = level;
			each([level - 1], child => {
				if (child >= 0) bottom = viaEach(child);
			});
			return bottom;
		};
		const viaFirst = (level: number): number | undefined =>
			first([level - 1], child => (child < 0 ? level : viaFirst(child)));
		const viaIterate = (level: number): number | undefined =>
			iterate(
				0,
				index => index < 1,
				index => index + 1,
				() => (level === 0 ? 0 : viaIterate(level - 1)),
			);
		expect(viaEach(5_000)).toBe(0);
		expect(viaFirst(5_000)).toBe(0);
		expect(viaIterate(5_000)).toBe(0);
	});

	it("walks async trees 5,000 levels deep", async () => {
		const depth = async (level: number): Promise<number> => {
			let bottom = level;
			await eachAsync([level - 1], async child => {
				if (child >= 0) bottom = await depth(child);
			});
			return bottom;
		};
		expect(await depth(5_000)).toBe(0);
	});

	it("propagates the step's error", () => {
		expect(() =>
			unfold(() => {
				throw new Error("boom");
			}),
		).toThrow("boom");
	});
});

describe("first", () => {
	it("visits items appended to an array during the walk, like for…of", () => {
		const queue = [1];
		const seen: number[] = [];
		each(queue, value => {
			seen.push(value);
			if (value < 4) queue.push(value + 1);
		});
		expect(seen).toEqual([1, 2, 3, 4]);
		// What the visitor returns never stops an `each`, not even on an appended item.
		const growing = [1];
		each(growing, value => (value < 4 ? growing.push(value + 1) : 0));
		expect(growing).toEqual([1, 2, 3, 4]);
	});

	it("visits the holes of a sparse array, like for…of", () => {
		// Holes are the subject.
		// oxlint-disable-next-line no-sparse-arrays
		const sparse: (number | undefined)[] = [, 1, ,];
		const loop: [number, number | undefined][] = [];
		for (const item of sparse) loop.push([loop.length, item]);
		const viaFirst: [number, number | undefined][] = [];
		first(sparse, (item, index) => {
			viaFirst.push([index, item]);
		});
		const viaEach: [number, number | undefined][] = [];
		each(sparse, (item, index) => {
			viaEach.push([index, item]);
		});
		expect(loop.map(([index]) => index)).toEqual([0, 1, 2]);
		expect(viaFirst).toEqual(loop);
		expect(viaEach).toEqual(loop);
	});

	it("returns the first defined visit result and closes the iterator", () => {
		const closed = { value: false };
		const found = first(numbers(10, closed), value => (value === 3 ? `at ${value}` : undefined));
		expect(found).toBe("at 3");
		expect(closed.value).toBe(true);
	});

	it("lets the visitor stop with BREAK", () => {
		const seen: number[] = [];
		const result = first([1, 2, 3], value => {
			seen.push(value);
			return value === 2 ? BREAK : undefined;
		});
		expect(result).toBe(BREAK);
		expect(seen).toEqual([1, 2]);
	});

	it("closes the iterator when the visitor throws", () => {
		const closed = { value: false };
		expect(() =>
			first(numbers(5, closed), () => {
				throw new Error("visit failed");
			}),
		).toThrow("visit failed");
		expect(closed.value).toBe(true);
	});

	it("walks sets and map entries in insertion order", () => {
		const seen: string[] = [];
		each(new Set(["b", "a"]), value => seen.push(value));
		each(new Map([["k", 1]]), ([key, value]) => seen.push(`${key}=${value}`));
		expect(seen).toEqual(["b", "a", "k=1"]);
	});
});

describe("iterate", () => {
	it("gives each iteration its own binding and stops on a visit result", () => {
		const captured: (() => number)[] = [];
		const found = iterate(
			0,
			i => i < 10,
			i => i + 1,
			i => {
				captured.push(() => i);
				return i === 2 ? "stop" : undefined;
			},
		);
		expect(found).toBe("stop");
		expect(captured.map(read => read())).toEqual([0, 1, 2]);
	});

	it("follows links until the test fails, awaiting each visit", async () => {
		type Node = { readonly id: number; readonly next?: Node };
		const list: Node = { id: 1, next: { id: 2, next: { id: 3 } } };
		const seen: number[] = [];
		await iterateAsync<Node | undefined, never>(
			list,
			Boolean,
			node => node?.next,
			async node => {
				await Promise.resolve();
				seen.push(node!.id);
			},
		);
		expect(seen).toEqual([1, 2, 3]);
	});
});

describe("forInKeys", () => {
	it("matches for…in for plain objects and inherited enumerable keys", () => {
		class Base {
			shared = 1;
		}
		const proto = { inherited: true };
		const child = Object.create(proto) as Record<string, unknown>;
		child.own = 1;
		expect(forInKeys(child)).toEqual(["own", "inherited"]);
		expect(forInKeys({ b: 1, a: 2 })).toEqual(["b", "a"]);
		expect(forInKeys(new Base())).toEqual(["shared"]);
		expect(forInKeys(null)).toEqual([]);
	});
});

describe("drain", () => {
	it("releases before anything can observe that it stopped looking for work", async () => {
		const queue = [1, 2];
		const seen: number[] = [];
		const busyAfterLastCheck: boolean[] = [];
		let busy = true;
		await drain(
			() => {
				const more = queue.length > 0;
				if (!more) queueMicrotask(() => busyAfterLastCheck.push(busy));
				return more;
			},
			async () => {
				await Promise.resolve();
				seen.push(queue.shift()!);
			},
			() => {
				busy = false;
			},
		);
		expect(seen).toEqual([1, 2]);
		expect(busyAfterLastCheck).toEqual([false]);
	});

	it("releases exactly once when a step fails or stops early", async () => {
		let releases = 0;
		await expect(
			drain(
				() => true,
				async () => {
					throw new Error("write failed");
				},
				() => releases++,
			),
		).rejects.toThrow("write failed");
		expect(releases).toBe(1);
		expect(
			await drain(
				() => true,
				() => "stop",
				() => releases++,
			),
		).toBe("stop");
		expect(releases).toBe(2);
	});
});

/** Microtask turns until `done` settles. */
function turns(done: Promise<unknown>): Promise<number> {
	let settled = false;
	void done.finally(() => {
		settled = true;
	});
	const count = async (seen: number): Promise<number> => {
		if (settled) return seen;
		await Promise.resolve();
		return count(seen + 1);
	};
	return count(0);
}

async function* three(): AsyncGenerator<number> {
	yield 1;
	yield 2;
	yield 3;
}

describe("asynchronous walks", () => {
	it("costs no more microtask turns per item than the loop it replaces", async () => {
		const native = async (): Promise<void> => {
			for await (const _ of three()) {
			}
		};
		const awaiting = async (): Promise<void> => {
			for (const _ of [1, 2, 3]) await Promise.resolve();
		};
		expect(await turns(forAwait(three(), () => {}))).toBeLessThanOrEqual(await turns(native()));
		expect(await turns(eachAsync([1, 2, 3], () => Promise.resolve()))).toBeLessThanOrEqual(await turns(awaiting()));
	});

	it("rejects when a test or update of iterateAsync throws", async () => {
		await expect(
			iterateAsync(
				0,
				() => {
					throw new Error("test failed");
				},
				i => i,
				() => {},
			),
		).rejects.toThrow("test failed");
		await expect(
			iterateAsync(
				0,
				i => i < 2,
				() => {
					throw new Error("update failed");
				},
				async () => {},
			),
		).rejects.toThrow("update failed");
	});

	it("runs each await only after the previous one settled", async () => {
		const log: string[] = [];
		await eachAsync([1, 2], async value => {
			log.push(`start ${value}`);
			await Promise.resolve();
			log.push(`end ${value}`);
		});
		expect(log).toEqual(["start 1", "end 1", "start 2", "end 2"]);
	});

	it("stops at the first result and closes the iterator", async () => {
		const closed = { value: false };
		expect(await firstAsync(numbers(10, closed), async value => (value === 2 ? value : undefined))).toBe(2);
		expect(closed.value).toBe(true);
	});

	it("closes an async generator when its consumer throws", async () => {
		let closed = false;
		async function* source(): AsyncGenerator<number> {
			try {
				yield 1;
				yield 2;
			} finally {
				closed = true;
			}
		}
		await expect(
			forAwait(source(), () => {
				throw new Error("stop");
			}),
		).rejects.toThrow("stop");
		expect(closed).toBe(true);
	});

	it("awaits the values of a sync iterable, as for await does", async () => {
		const seen: number[] = [];
		await forAwait([Promise.resolve(1), 2], value => {
			seen.push(value);
		});
		expect(seen).toEqual([1, 2]);
	});

	it("rejects when a step rejects, after running a hundred thousand steps", async () => {
		let steps = 0;
		await expect(
			unfoldAsync(async () => {
				if (++steps === 100_000) throw new Error("late");
				return undefined;
			}),
		).rejects.toThrow("late");
	});
});
