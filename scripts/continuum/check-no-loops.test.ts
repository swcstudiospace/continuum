import { describe, expect, it } from "bun:test";
import { rustLoops, scriptLoops, testModulePaths } from "./check-no-loops";

describe("loop gate", () => {
	it("finds every TypeScript loop statement and nothing that only looks like one", () => {
		const source = [
			'const text = "wait for (a) while"; // while (true)',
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

	it("finds loops in code carried by literals at their line in the file", () => {
		const source = [
			"const page = `",
			"\tconst items = ${JSON.stringify(items)};",
			"\tfor (const item of items) {}",
			"`;",
			'const nested = `run("while (n) { n--; }")`;',
			'const lines = ["for (let i = 0; i < n; i += 1) {", "}"];',
			'const python = "import os\\nfor name in os.listdir():\\n    print(name)";',
		].join("\n");
		expect(scriptLoops("a.ts", source).map(loop => [loop.line, loop.kind])).toEqual([
			[3, "for…of"],
			[5, "while"],
			[6, "for"],
			[7, "for"],
		]);
	});

	it("leaves prose and generated program text alone", () => {
		const prose = [
			'const a = "wait for (a) response while (loading)";',
			"const b = `while (true) is banned; search for (files in the repo), then do {this}`;",
			'const c = "For each item, while you wait: nothing";',
		].join("\n");
		expect(scriptLoops("a.ts", prose)).toEqual([]);
		const generator = 'const body = "for (let i = 0; i < n; i++) {}";\nfor (;;) {}';
		expect(scriptLoops("packages/omptype/src/compile.ts", generator).map(loop => loop.line)).toEqual([2]);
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

	it("finds Rust loops whose binding pattern destructures a struct or a generic path", () => {
		const source = [
			"for Foo { a, b } in items {}",
			"for Wrapper::<u8>(byte) in bytes {}",
			"for (key, Entry { value, .. })",
			"    in map {}",
		].join("\n");
		expect(rustLoops("a.rs", source).map(loop => [loop.line, loop.kind])).toEqual([
			[1, "for"],
			[2, "for"],
			[3, "for"],
		]);
	});

	it("tells impl headers and higher-ranked binders from loops", () => {
		const source = [
			"impl<'a, T: Into<Vec<u8>>> From<T> for Wrapper<'a, [u8; 4]> {",
			"    fn f(&self) -> impl Iterator<Item = u8> { for b in self.0 {} }",
			"}",
			"unsafe impl<F, const N: usize> Send",
			"    for Holder<F, { N + 1 }>",
			"where",
			"    F: for<'a> Fn(&'a str) -> u8,",
			"{",
			"}",
			"#[rustfmt::skip] impl Drop for Guard {}",
			"macro_rules! upcast { ($($from:ident),*) => {$(",
			"    impl From<Id<shape::$from>> for Id<shape::Arg> {}",
			")*}; }",
		].join("\n");
		expect(rustLoops("a.rs", source).map(loop => [loop.line, loop.kind])).toEqual([[2, "for"]]);
	});

	it("skips only the item each cfg(test) annotates", () => {
		const source = [
			"    #[cfg(test)]",
			"    #[allow(dead_code)]",
			"    mod tests {",
			"        fn t() { if x { loop {} } }",
			"    }",
			"fn real() { while x {} }",
			"#[cfg(test)]",
			"fn helper<A, B>() where A: Copy, B: Copy { for i in 0..1 {} }",
			"#[cfg(test)]",
			"use std::{fs, io};",
			"struct S { #[cfg(test)] hook: u8 }",
			"fn after() { loop {} }",
		].join("\n");
		expect(rustLoops("a.rs", source).map(loop => [loop.line, loop.kind])).toEqual([
			[6, "while"],
			[12, "loop"],
		]);
	});

	it("reads a quote char literal after punctuation as one literal", () => {
		const source = [`out.push('"');`, 'let s = "loop {}";', "for x in y {}"].join("\n");
		expect(rustLoops("a.rs", source).map(loop => [loop.line, loop.kind])).toEqual([[3, "for"]]);
	});

	it("skips items that only exist in test builds and no others", () => {
		const source = [
			"#[cfg(all(test, unix))]",
			"mod tests { fn t() { loop {} } }",
			'#[cfg(any(test, all(target_os = "linux", test)))] fn a() { loop {} }',
			'#[cfg(any(target_os = "windows", test))] fn b() { loop {} }',
			"#[cfg(not(test))] fn c() { while x {} }",
			"#[cfg(any())] fn d() { while x {} }",
			'#[cfg(feature = "test")] fn e() { while x {} }',
			'#[tokio::test(flavor = "multi_thread")]',
			"#[ignore]",
			"async fn f() { for i in 0..1 {} }",
			"#[bench] fn g(b: &mut Bencher) { for i in 0..1 {} }",
		].join("\n");
		expect(rustLoops("a.rs", source).map(loop => loop.line)).toEqual([4, 5, 6, 7]);
	});

	it("names the files of out-of-line test-only modules", () => {
		const source = [
			"#[cfg(test)]",
			"pub(crate) mod suites;",
			"#[cfg(all(test, unix))]",
			'#[path = "viz/semantic_tests.rs"]',
			"mod semantic_tests;",
			'#[cfg(any(target_os = "windows", test))] mod win32;',
			"#[cfg(test)] use std::fs;",
			"mod real;",
			"// #[cfg(test)] mod commented;",
		].join("\n");
		expect(testModulePaths("crates/a/src/trace.rs", source)).toEqual([
			"crates/a/src/trace/suites.rs",
			"crates/a/src/trace/suites/",
			"crates/a/src/viz/semantic_tests.rs",
		]);
		// `mod.rs`, `lib.rs` and integration test roots declare siblings.
		const tests = "#[cfg(test)]\nmod suites;";
		expect(testModulePaths("crates/a/src/trace/mod.rs", tests)).toEqual([
			"crates/a/src/trace/suites.rs",
			"crates/a/src/trace/suites/",
		]);
		expect(testModulePaths("crates/a/tests/vfs.rs", tests)).toEqual([
			"crates/a/tests/suites.rs",
			"crates/a/tests/suites/",
		]);
		expect(testModulePaths("crates/a/src/shell/tests/session.rs", tests)).toEqual([
			"crates/a/src/shell/tests/session/suites.rs",
			"crates/a/src/shell/tests/session/suites/",
		]);
	});
});
