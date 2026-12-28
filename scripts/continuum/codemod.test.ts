import { describe, expect, it } from "bun:test";
import * as kernel from "@oh-my-pi/pi-continuum/unfold";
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

type Program = Record<string, (...args: never[]) => unknown>;

/** Compiles a program and binds the kernel names it imports. */
function load(source: string): Program {
	const imports = /^import \{ (.*) \} from "@oh-my-pi\/pi-continuum\/unfold";$/m.exec(source);
	const bindings = imports?.[1]!.split(", ").filter(specifier => !specifier.startsWith("type ")) ?? [];
	const names = bindings.map(specifier => specifier.split(" as ").at(-1)!);
	const values = bindings.map(specifier => kernel[specifier.split(" as ")[0] as keyof typeof kernel]);
	const body = new Bun.Transpiler({ loader: "ts" })
		.transformSync(source.replace(imports?.[0] ?? "", ""))
		.replaceAll(/^export /gm, "");
	const exported = [...source.matchAll(/export (?:async )?function\*? (\w+)/g)].map(match => match[1]!);
	return new Function(...names, `${body}\nreturn { ${exported.join(", ")} };`)(...values) as Program;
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
		expect(await observe(load(result.output))).toEqual(await observe(load(PROGRAM)));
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
		expect(await run(load(rewritten.output))).toEqual(await run(load(LINT_SHAPES)));
		// No update or recursion after a jump, no unread `turn`, and the bound that never moves is `const`.
		expect(rewritten.output).not.toMatch(/attempt\+\+|a\+\+|\(turn\)/);
		expect(rewritten.output).toContain("const end = 3;");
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
