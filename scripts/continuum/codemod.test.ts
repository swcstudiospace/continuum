import { afterAll, describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { transform } from "./codemod";

/**
 * Every supported loop shape, each observable through `log`: order, early exit,
 * `break`/`continue`/`return` targets, appended elements, per-turn bindings,
 * `await` sequencing and generator delegation.
 */
const PROGRAM = `
export function forOfAppend(log: string[]): void {
	const queue = [1];
	for (const item of queue) {
		if (item === 2) continue;
		log.push("q" + item);
		if (item < 4) queue.push(item + 1);
	}
}
export function findAndReturn(log: string[], wanted: number): string {
	for (const n of new Set([1, 2, 3])) {
		for (const m of [10, 20]) {
			if (m === 20) break;
			if (n === wanted) return "found " + n + "/" + m;
		}
		log.push("after " + n);
	}
	return "none";
}
export function breaksAndSwitch(log: string[]): void {
	for (let i = 0; i < 10; i++) {
		switch (i % 3) {
			case 0:
				log.push("zero " + i);
				break;
			default:
				if (i > 4) break;
				log.push("other " + i);
		}
		if (i === 7) break;
	}
}
export function countdown(log: string[]): number {
	let n = 5;
	while (n > 0) {
		n--;
		if (n === 3) continue;
		log.push("n" + n);
	}
	do {
		n += 2;
		log.push("d" + n);
	} while (n < 5);
	for (;;) {
		n++;
		if (n > 9) return n;
	}
}
export function linked(log: string[]): void {
	type Node = { id: number; next?: Node };
	for (let node: Node | undefined = { id: 1, next: { id: 2 } }; node; node = node.next) {
		log.push("node " + node.id);
	}
	for (let i = 0, j = 3; i < j; i++, j--) {
		if (i === 0) continue;
		log.push("ij " + i + j);
	}
}
export function guardedReturns(log: string[], limit: number): string {
	let n = 0;
	while (n < 3) {
		if (n === limit) return "while " + n;
		n++;
	}
	log.push("after while " + n);
	for (let i = 0, j = 0; i < 2; i++) {
		if (j === limit) return "for " + i;
		j += 5;
	}
	log.push("after for");
	return "done";
}
export function keys(log: string[]): void {
	const proto = { inherited: 1 };
	const value = Object.assign(Object.create(proto), { own: 2 });
	for (const key in value) log.push(key);
}
export async function polled(log: string[]): Promise<string> {
	let attempt = 0;
	while (true) {
		await Promise.resolve();
		if (++attempt === 3) return "attempt " + attempt;
		log.push("poll " + attempt);
	}
}
export async function sequenced(log: string[]): Promise<number | undefined> {
	for (const step of [1, 2, 3]) {
		log.push("start " + step);
		await Promise.resolve();
		log.push("end " + step);
		if (step === 2) return step;
	}
}
export async function streamed(log: string[]): Promise<void> {
	async function* source(): AsyncGenerator<number> {
		try {
			yield 1;
			yield 2;
		} finally {
			log.push("closed");
		}
	}
	for await (const value of source()) {
		log.push("got " + value);
		break;
	}
}
export function* delegated(): Generator<number> {
	for (const value of [3, 4]) yield value;
}
export function captured(log: string[]): void {
	const reads: (() => number)[] = [];
	for (let i = 0; i < 3; i++) reads.push(() => i);
	log.push(reads.map(read => read()).join(","));
}
`;

/** Shapes whose naive rewrite carries unreachable statements, unread parameters or a needless `let`. */
const LINT_SHAPES = `
export function retried(fail: number): string {
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			if (attempt < fail) throw new Error("no");
			return "ok " + attempt;
		} catch {
			return "caught " + attempt;
		}
	}
	return "never";
}
export function branched(limit: number): string {
	let attempt = 0;
	while (attempt < limit) {
		if (attempt > 0) return "later";
		else return "first";
	}
	do {
		return "did";
	} while (attempt < limit);
}
export function switched(kind: number): string {
	for (let a = 0, b = 2; a < b; a++) {
		switch (kind) {
			case 0:
				return "zero " + a;
			default:
				throw new Error("kind");
		}
	}
	return "empty";
}
export async function unread(log: string[]): Promise<void> {
	for (const turn of [1, 2]) log.push("tick");
	for (let turn = 0; turn < 2; turn++) {
		await Promise.resolve();
		log.push("tock");
	}
}
export function bounded(log: string[]): void {
	for (let x = 0, end = 3; x < end; x++) {
		if (x === 1) continue;
		log.push(x + "/" + end);
	}
}
`;

/** Continues from inside `try`, where a recursive next turn would run within this one. */
const TRIES = `
export function finalized(log: string[]): void {
	let n = 0;
	while (n < 3) {
		try {
			n++;
			log.push("body " + n);
			if (n < 3) continue;
		} finally {
			log.push("finally " + n);
		}
	}
	for (let i = 0; i < 3; i++) {
		try {
			if (i === 1) throw new Error("one");
			log.push("i " + i);
			continue;
		} catch {
			log.push("caught " + i);
		} finally {
			log.push("done " + i);
		}
	}
	for (let step = 0; step < 3; step = step + 1) {
		try {
			log.push("step " + step);
			continue;
		} finally {
			log.push("left " + step);
		}
	}
}
export function escaped(log: string[]): void {
	for (let i = 0; i < 3; i++) {
		try {
			if (i === 0) continue;
		} catch {
			log.push("caught by an earlier turn");
		}
		if (i === 2) throw new Error("late");
	}
}
export function redeclared(log: string[]): void {
	let key = "";
	for (key in { a: 1, b: 2 }) {
		const walkedItem = "item ";
		log.push(walkedItem + key);
	}
}
export function big(log: string[], start: bigint): void {
	for (let i = 0n; i < 3n; i++) log.push("big " + i);
	for (let i: bigint = start; i > 0; i--) log.push("down " + i);
}
`;

const RELAYS = `
export function* relayed(source: Iterable<number>): Generator<number, void, string> {
	for (const value of source) yield value;
}
export async function* streamed(source: AsyncIterable<number>): AsyncGenerator<number, void, string> {
	for await (const value of source) yield value;
}
`;

type Program = Record<string, (...args: never[]) => unknown>;

const modules = await fs.mkdtemp(path.join(os.tmpdir(), "codemod-"));
afterAll(() => fs.rm(modules, { recursive: true, force: true }));
const kernelPath = JSON.stringify(Bun.resolveSync("@swcstudio/continuum-kernel/unfold", import.meta.dir));
let loaded = 0;

/** Writes a program to a temporary module and imports it. */
async function load(source: string): Promise<Program> {
	const file = path.join(modules, `program${loaded++}.ts`);
	await Bun.write(file, source.replace('"@swcstudio/continuum-kernel/unfold"', kernelPath));
	// The module is generated while the test runs, so its path cannot be a static import.
	return (await import(file)) as Program;
}

/** What a caller sees driving a relaying generator with `next`, `throw` and `return`, and what its source sees. */
async function protocol(program: Program): Promise<unknown[]> {
	const log: unknown[] = [];
	function* source(): Generator<number, void, unknown> {
		try {
			log.push("received", yield 1);
			yield 2;
		} catch {
			log.push("source caught");
			yield 3;
		} finally {
			log.push("closed");
		}
	}
	async function* asyncSource(): AsyncGenerator<number, void, unknown> {
		yield* source();
	}
	type Relay = (items: unknown) => AsyncGenerator<number, void, string>;
	const drive = async (name: string, items: () => unknown): Promise<void> => {
		const relay = program[name] as unknown as Relay;
		const thrown = relay(items());
		log.push(await thrown.next(), await thrown.next("sent"));
		try {
			log.push(await thrown.throw(new Error("from caller")));
		} catch (error) {
			log.push((error as Error).message);
		}
		log.push(await thrown.next());
		const returned = relay(items());
		log.push(await returned.next(), await returned.return());
	};
	await drive("relayed", source);
	await drive("streamed", asyncSource);
	return log;
}

async function observe(program: Program): Promise<unknown[]> {
	const log: string[] = [];
	const run = <T>(name: string, ...args: unknown[]): T => (program[name] as (...a: unknown[]) => T)(...args);
	run("forOfAppend", log);
	const found = [run<string>("findAndReturn", log, 2), run<string>("findAndReturn", log, 9)];
	run("breaksAndSwitch", log);
	const guarded = [run<string>("guardedReturns", log, 1), run<string>("guardedReturns", log, 7)];
	const counted = run<number>("countdown", log);
	run("linked", log);
	run("keys", log);
	const awaited = [await run<Promise<string>>("polled", log), await run<Promise<number>>("sequenced", log)];
	await run("streamed", log);
	const delegated = [...run<Generator<number>>("delegated")];
	run("captured", log);
	return [log, found, guarded, counted, awaited, delegated];
}

describe("loop codemod", () => {
	const result = transform("fixture.ts", PROGRAM);

	it("leaves no loop behind except the ones it reports", () => {
		expect(result.manual).toEqual([]);
		expect(result.output).not.toMatch(/\b(for|while)\s*(await\s*)?\(|\bdo\s*\{/);
	});

	it("preserves behaviour for every loop shape", async () => {
		expect(await observe(await load(result.output))).toEqual(await observe(await load(PROGRAM)));
	});

	it("rewrites bodies that always jump, unread bindings and fixed bounds without dead code", async () => {
		const rewritten = transform("shapes.ts", LINT_SHAPES);
		const run = async (program: Program) => {
			const call = program as unknown as Record<string, (arg: unknown) => unknown>;
			const log: string[] = [];
			await call.unread!(log);
			call.bounded!(log);
			return [
				log,
				[0, 1].map(fail => call.retried!(fail)),
				[0, 1].map(limit => call.branched!(limit)),
				call.switched!(0),
			];
		};

		expect(rewritten.manual).toEqual([]);
		expect(await run(await load(rewritten.output))).toEqual(await run(await load(LINT_SHAPES)));
		// No update or recursion after a jump, no unread `turn`, and the bound that never moves is `const`.
		expect(rewritten.output).not.toMatch(/attempt\+\+|a\+\+|\(turn\)/);
		expect(rewritten.output).toContain("const end = 3;");
	});

	it("runs no later turn inside an earlier turn's try, and takes no name or numeric type the body owns", async () => {
		const rewritten = transform("tries.ts", TRIES);
		const run = async (program: Program) => {
			const call = program as unknown as Record<string, (log: string[], start?: bigint) => void>;
			const log: string[] = [];
			call.finalized!(log);
			expect(() => call.escaped!(log)).toThrow("late");
			call.redeclared!(log);
			call.big!(log, 2n);
			return log;
		};

		expect(rewritten.manual).toEqual([]);
		expect(await run(await load(rewritten.output))).toEqual(await run(await load(TRIES)));
	});

	it("scopes a body that redeclares the loop's binding or a name its header uses", async () => {
		const source = [
			"export function bound(log: string[], rows: string[]): void {",
			"\tfor (const row of rows) {",
			'\t\tconst row = "inner";',
			"\t\tlog.push(row);",
			"\t}",
			"}",
			"export function limited(log: string[]): void {",
			"\tconst limit = 3;",
			"\tfor (let i = 0; i < limit; i++) {",
			'\t\tconst limit = "limit ";',
			"\t\tlog.push(limit + i);",
			"\t}",
			"}",
			"export function stepped(log: string[]): void {",
			"\tconst step = 2;",
			"\tfor (let i = 0; i < 6; i += step) {",
			'\t\tconst step = "step ";',
			"\t\tlog.push(step + i);",
			"\t}",
			"}",
		].join("\n");
		const rewritten = transform("scopes.ts", source);
		const run = (program: Program) => {
			const call = program as unknown as Record<string, (log: string[], rows?: string[]) => void>;
			const log: string[] = [];
			call.bound!(log, ["a", "b"]);
			call.limited!(log);
			call.stepped!(log);
			return log;
		};

		expect(rewritten.manual).toEqual([]);
		expect(run(await load(rewritten.output))).toEqual(run(await load(source)));
	});

	it("delegates yielding loops without handing the source what the caller sends or throws", async () => {
		const rewritten = transform("relays.ts", RELAYS);
		expect(rewritten.manual).toEqual([]);
		expect(rewritten.converted).toBe(2);
		expect(await protocol(await load(rewritten.output))).toEqual(await protocol(await load(RELAYS)));
	});

	it("leaves drain loops for drain(), so no wakeup is lost between the last check and the reset", () => {
		const drain = [
			"async function pump(q: Q) {",
			"\ttry {",
			"\t\twhile (q.items.length) await write(q.items.shift());",
			"\t} finally {",
			"\t\tq.busy = false;",
			"\t}",
			"}",
		].join("\n");
		const result = transform("p.ts", drain);
		expect(result.manual).toEqual(["p.ts:3 marks itself idle; use drain()"]);
		expect(result.output).toBe(drain);
	});

	it("parenthesizes a destructuring assignment target, so the block still parses", async () => {
		const source = [
			"export function collect(log: string[]): void {",
			"\tlet id = 0;",
			"\tconst box = { last: 0 };",
			"\tfor ({ id } of [{ id: 1 }, { id: 2 }]) log.push(String(id));",
			"\tfor ({ id: box.last } of [{ id: 3 }]) log.push(String(box.last));",
			"\tfor ([id] of [[4]]) log.push(String(id));",
			"}",
		].join("\n");
		const rewritten = transform("patterns.ts", source);
		expect(rewritten.manual).toEqual([]);
		const log: string[] = [];
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as { collect(log: string[]): void };
		program.collect(log);
		expect(log).toEqual(["1", "2", "3", "4"]);
	});

	it("reports a binding pattern that awaits, which no callback parameter can", () => {
		const source = "async function f(xs: object[]) { for (const { x = await load() } of xs) log(x); }\n";
		const result = transform("b.ts", source);
		expect(result.manual).toEqual(["b.ts:1 awaits in its binding"]);
		expect(result.output).toBe(source);
	});

	it("awaits in an assignment pattern's default inside an async callback", async () => {
		const source = [
			"export async function fill(log: string[]): Promise<void> {",
			"\tlet x = '';",
			"\tfor ({ x = await Promise.resolve('d') } of [{}, { x: 'a' }]) log.push(x);",
			"}",
		].join("\n");
		const rewritten = transform("defaults.ts", source);
		expect(rewritten.manual).toEqual([]);
		const log: string[] = [];
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as { fill(log: string[]): Promise<void> };
		await program.fill(log);
		expect(log).toEqual(["d", "a"]);
	});

	it("awaits a counter's seed outside the synchronous step of a single-turn walk", async () => {
		const source = [
			"export async function firstFrom(rows: string[]): Promise<string[]> {",
			"\tconst seen: string[] = [];",
			"\tfor (let i = await Promise.resolve(1); i < rows.length; i++) {",
			"\t\tseen.push(rows[i]!);",
			"\t\tbreak;",
			"\t}",
			"\treturn seen;",
			"}",
		].join("\n");
		const rewritten = transform("seed.ts", source);
		expect(rewritten.manual).toEqual([]);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as { firstFrom(rows: string[]): Promise<string[]> };
		expect(await program.firstFrom(["a", "b", "c"])).toEqual(["b"]);
	});

	it("keeps the aliases of a kernel import it extends", async () => {
		const source = [
			'import { first as findFirst } from "@swcstudio/continuum-kernel/unfold";',
			"export function scan(rows: number[]): [number | undefined, number] {",
			"\tlet sum = 0;",
			"\tfor (const row of rows) sum += row;",
			"\treturn [findFirst(rows, row => (row > 1 ? row : undefined)), sum];",
			"}",
		].join("\n");
		const rewritten = transform("alias.ts", source);
		expect(rewritten.manual).toEqual([]);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as {
			scan(rows: number[]): [number | undefined, number];
		};
		expect(program.scan([1, 2, 3])).toEqual([2, 6]);
	});

	it("keeps a counter of unknown type as written, since it may be a bigint", async () => {
		const source = [
			"export function span(log: string[], start: bigint, end: bigint): void {",
			"\tfor (let i = start; i < end; i++) log.push(String(i));",
			"}",
		].join("\n");
		const rewritten = transform("span.ts", source);
		expect(rewritten.manual).toEqual([]);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as {
			span(log: string[], start: bigint, end: bigint): void;
		};
		const log: string[] = [];
		program.span(log, 1n, 4n);
		expect(log).toEqual(["1", "2", "3"]);
	});

	it("reports a loop inside another loop's header, and a header name a continuing body hides", () => {
		const header = "function f(xs: number[]) { for (let i = 0; i < count(() => { for (;;) {} }); i++) log(i); }\n";
		const hidden =
			"function g(n: number) { for (let i = 0; i < n; i++) { { const i = 9; if (i) continue; } const i = 1; } }\n";
		expect(transform("h.ts", header).manual).toEqual(["h.ts:1 has a loop inside its header"]);
		expect(transform("s.ts", hidden).manual).toEqual(["s.ts:1 redeclares a name its header uses and continues"]);
	});

	it("finds a loop body's brace past a comment that holds one", async () => {
		const source = [
			"export function count(log: number[]): void {",
			"\tlet n = 0;",
			"\tfor (; n < 3; ) /* { */ {",
			"\t\tlog.push(n++);",
			"\t}",
			"}",
		].join("\n");
		const rewritten = transform("brace.ts", source);
		expect(rewritten.manual).toEqual([]);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as { count(log: number[]): void };
		const log: number[] = [];
		program.count(log);
		expect(log).toEqual([0, 1, 2]);
	});

	it("keeps `using` disposal and `for…in` deletions, and picks free names", async () => {
		const disposing = "function* g(xs: Disposable[]) { for (using x of xs) yield x; }\n";
		expect(transform("u.ts", disposing).manual).toHaveLength(1);
		expect(transform("u.ts", disposing).output).toBe(disposing);
		const deleting = "function f(o: Record<string, number>) { for (const k in o) delete o[k + 'x']; }\n";
		expect(transform("d.ts", deleting).manual).toEqual(["d.ts:1 deletes during for…in"]);

		const source = [
			"export function find(rows: number[]): number {",
			"\tconst first = 1;",
			"\tconst firstKernel = 2;",
			"\tfor (const row of rows) {",
			"\t\tif (row > first + firstKernel) return row;",
			"\t}",
			"\treturn -1;",
			"}",
		].join("\n");
		const rewritten = transform("names.ts", source);
		expect(rewritten.manual).toEqual([]);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as { find(rows: number[]): number };
		expect(program.find([1, 3, 4, 5])).toBe(4);
	});

	it("lets only one waiter claim a slot, since a claim after an awaiting loop is left to hand", async () => {
		const source = [
			"let busy: Promise<void> | undefined;",
			"export async function claim(log: string[], name: string): Promise<void> {",
			"\twhile (busy) await busy;",
			"\tconst { promise, resolve } = Promise.withResolvers<void>();",
			"\tbusy = promise.then(() => {",
			"\t\tbusy = undefined;",
			"\t});",
			'\tlog.push("claim " + name);',
			"\tawait Promise.resolve();",
			"\tawait Promise.resolve();",
			'\tlog.push("release " + name);',
			"\tresolve();",
			"}",
		].join("\n");
		const rewritten = transform("claim.ts", source);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as {
			claim(log: string[], name: string): Promise<void>;
		};
		const log: string[] = [];
		await Promise.all([program.claim(log, "a"), program.claim(log, "b"), program.claim(log, "c")]);

		expect(log).toEqual(["claim a", "release a", "claim b", "release b", "claim c", "release c"]);
		expect(rewritten.manual).toEqual(["claim.ts:3 claims or resets what its exit check reads; rewrite by hand"]);
	});

	it("runs what follows an awaiting loop that never turns before yielding", async () => {
		const source = [
			"export async function flush(rows: string[], log: string[]): Promise<void> {",
			"\tlet sent = 0;",
			"\twhile (sent < rows.length) await Promise.resolve(sent++);",
			'\tlog.push("while");',
			"\tfor (let i = 0; i < rows.length; i++) await Promise.resolve(rows[i]);",
			'\tlog.push("counter");',
			"\tfor (let row = rows[0]; row; row = rows[++sent]) await Promise.resolve(row);",
			'\tlog.push("for");',
			"}",
		].join("\n");
		const rewritten = transform("flush.ts", source);
		expect(rewritten.manual).toEqual([]);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as {
			flush(rows: string[], log: string[]): Promise<void>;
		};
		const log: string[] = [];
		const done = program.flush([], log);
		expect(log).toEqual(["while", "counter", "for"]);
		await done;
	});

	it("guards an awaiting `for` whose update runs on the next turn, keeping its flag outside the guard", async () => {
		const source = [
			"export async function visit(rows: string[], log: string[]): Promise<void> {",
			"\tfor (let row = rows[0], n = 0; row; row = rows[++n]) {",
			"\t\ttry {",
			"\t\t\tawait Promise.resolve();",
			'\t\t\tif (row === "b") continue;',
			"\t\t\tlog.push(row);",
			"\t\t} finally {",
			'\t\t\tlog.push("-" + row);',
			"\t\t}",
			"\t}",
			'\tlog.push("done");',
			"}",
		].join("\n");
		const rewritten = transform("visit.ts", source);
		expect(rewritten.manual).toEqual([]);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as {
			visit(rows: string[], log: string[]): Promise<void>;
		};
		const none: string[] = [];
		const skipped = program.visit([], none);
		expect(none).toEqual(["done"]);
		await skipped;
		const log: string[] = [];
		await program.visit(["a", "b", "c"], log);
		expect(log).toEqual(["a", "-a", "-b", "c", "-c", "done"]);
	});

	it("lets one caller create when the exit check reads shared state through a loop-body local", async () => {
		const source = [
			"export class Units {",
			"\t#starting = new Map<string, Promise<void>>();",
			"\t#made = new Set<string>();",
			"\tasync open(id: string, log: string[]): Promise<void> {",
			"\t\tfor (;;) {",
			"\t\t\tconst inFlight = this.#starting.get(id);",
			"\t\t\tif (!inFlight) break;",
			"\t\t\tawait inFlight.catch(() => undefined);",
			"\t\t}",
			"\t\tif (this.#made.has(id)) return;",
			"\t\tconst creation = Promise.resolve().then(() => {",
			"\t\t\tthis.#made.add(id);",
			'\t\t\tlog.push("create " + id);',
			"\t\t});",
			"\t\tthis.#starting.set(id, creation);",
			"\t\ttry {",
			"\t\t\tawait creation;",
			"\t\t} finally {",
			"\t\t\tthis.#starting.delete(id);",
			"\t\t}",
			"\t}",
			"}",
		].join("\n");
		const rewritten = transform("units.ts", source);
		// The loaded module is the fixture above.
		const program = (await load(rewritten.output)) as unknown as {
			Units: new () => { open(id: string, log: string[]): Promise<void> };
		};
		const units = new program.Units();
		const log: string[] = [];
		await Promise.all([units.open("a", log), units.open("a", log)]);

		expect(log).toEqual(["create a"]);
		expect(rewritten.manual).toEqual(["units.ts:5 claims or resets what its exit check reads; rewrite by hand"]);
	});

	it("leaves a drain loop whose idle reset follows an enclosing block", () => {
		const nested = [
			"async function pump(q: Q, on: boolean) {",
			"\tif (on) {",
			"\t\twhile (q.items.length) await write(q.items.shift());",
			"\t}",
			"\tq.busy = false;",
			"}",
		].join("\n");
		const unbraced = [
			"async function pump(q: Q, mode: number) {",
			"\tswitch (mode) {",
			"\t\tcase 1:",
			"\t\t\tif (q) while (q.items.length) await write(q.items.shift());",
			"\t}",
			"\tq.busy = false;",
			"}",
		].join("\n");
		[nested, unbraced].forEach(source => {
			const result = transform("p.ts", source);
			expect(result.manual).toHaveLength(1);
			expect(result.output).toBe(source);
		});
	});

	it("reports loops it cannot rewrite and keeps them", () => {
		const generator = "function* g(xs: number[]) { for (const x of xs) { yield x * 2; } }\n";
		const labelled = "outer: for (const a of [1]) { for (const b of [2]) { continue outer; } }\n";
		const first = transform("g.ts", generator);
		expect(first.manual).toEqual(["g.ts:1 yields"]);
		expect(first.output).toBe(generator);
		// Both the labelled loop and the one jumping to it.
		expect(transform("l.ts", labelled).manual).toEqual(["l.ts:1 uses labels", "l.ts:1 uses labels"]);
	});
});
