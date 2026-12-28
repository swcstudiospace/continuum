import { describe, expect, it } from "bun:test";
import { rustLoops, scriptLoops } from "./check-no-loops";

describe("loop gate", () => {
	it("finds every TypeScript loop statement and nothing that only looks like one", () => {
		const source = [
			'const text = "for (;;) {}"; // while (true)',
			"for (const a of b) {}",
			"for await (const a of b) {}",
			"while (x) {}",
			"do {} while (x);",
			"items.forEach(forItem);",
		].join("\n");
		expect(scriptLoops("a.ts", source).map(loop => [loop.line, loop.kind])).toEqual([
			[2, "for…of"],
			[3, "for await"],
			[4, "while"],
			[5, "do…while"],
		]);
	});

	it("counts Rust loops but not impl headers, higher-ranked bounds, strings or comments", () => {
		const source = [
			"impl Display for Thing {}",
			"fn f<F: for<'a> Fn(&'a str)>() {}",
			'let s = r#"loop { while }"#; // for x in y',
			"/* loop /* nested while */ for a in b */",
			"let quote = '\"';",
			"for item in items.iter() {}",
			"'outer: loop { break 'outer; }",
			"while let Some(x) = it.next() {}",
			"#[cfg(test)]",
			"mod tests { fn t() { for i in 0..1 {} } }",
		].join("\n");
		expect(rustLoops("a.rs", source).map(loop => [loop.line, loop.kind])).toEqual([
			[6, "for"],
			[7, "loop"],
			[8, "while"],
		]);
	});
});
