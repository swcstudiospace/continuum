#!/usr/bin/env bun
/**
 * The Continuum loop gate. Fails when first-party source has more loop
 * statements than `loop-baseline.json` allows, naming each file and line.
 * The baseline only ratchets down.
 *
 *   bun scripts/continuum/check-no-loops.ts            # check
 *   bun scripts/continuum/check-no-loops.ts --update   # lower the baseline to today's counts
 *
 * Tests, fixtures (the metaharness task repositories included), benches,
 * research experiments, generated code and vendored code are not source.
 */
import * as path from "node:path";
import { each, first, unfold } from "@oh-my-pi/pi-continuum/unfold";
import { ts } from "ts-morph";

const ROOT = path.resolve(import.meta.dir, "../..");
const BASELINE = path.join(import.meta.dir, "loop-baseline.json");
const SOURCES = [
	"packages/*/src/**/*.{ts,tsx,mts,cts,js,mjs,cjs,rs,py}",
	"packages/*/scripts/**/*.{ts,tsx,mts,cts,mjs,js}",
	"packages/*/*.{ts,tsx,mts,cts,mjs,js}",
	"packages/browser-relay/extension/**/*.{ts,tsx,js}",
	"packages/natives/native/**/*.{js,mjs,cjs}",
	"packages/metaharness/{adapters,agent}/**/*.{ts,py}",
	"scripts/**/*.{ts,tsx,mts,cts,mjs,js,py}",
	"crates/*/src/**/*.rs",
	"crates/*/{tools,scripts}/**/*.{ts,py}",
	"sdk/**/src/**/*.{ts,rs,py}",
	"site/{src,scripts}/**/*.{ts,tsx,js}",
	"infra/**/*.py",
	"bazel/**/*.py",
	".omp/{tools,skills}/**/*.{ts,js,py}",
];
const NOT_SOURCE =
	/(^|\/)(node_modules|dist|build|target|vendor|devin-gen|test|tests|__tests__|fixtures|bench|benches|benchmarks|testkit|research)\/|^site\/src\/gen\/|^packages\/metaharness\/adapters\/scope\/tasks\/|^crates\/natives\/tools\/cache\/|\.d\.ts$|\.generated\.|\.(test|spec|bench)\.[cm]?[jt]sx?$|agent_pb\.ts$|-proto\.ts$|(^|\/)tests?\.rs$/;

/** Whether the gate counts loops in the repository-relative `file`. */
export function isSource(file: string): boolean {
	return !NOT_SOURCE.test(file) && SOURCES.some(pattern => new Bun.Glob(pattern).match(file));
}

export interface Loop {
	readonly file: string;
	readonly line: number;
	readonly kind: string;
}

/** Loop statements in TypeScript or JavaScript, by syntax tree. */
export function scriptLoops(file: string, text: string): Loop[] {
	if (!/\b(for|while|do)\b/.test(text)) return [];
	const kind = /\.[cm]?jsx?$/.test(file)
		? ts.ScriptKind.JSX
		: file.endsWith(".tsx")
			? ts.ScriptKind.TSX
			: ts.ScriptKind.TS;
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
	const loops: Loop[] = [];
	const visit = (node: ts.Node): void => {
		const name = ts.isForStatement(node)
			? "for"
			: ts.isForOfStatement(node)
				? node.awaitModifier
					? "for await"
					: "for…of"
				: ts.isForInStatement(node)
					? "for…in"
					: ts.isWhileStatement(node)
						? "while"
						: ts.isDoStatement(node)
							? "do…while"
							: undefined;
		if (name) {
			loops.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, kind: name });
		}
		node.forEachChild(visit);
	};
	visit(source);
	return loops;
}

/** Rust comments, strings, chars and lifetimes, blanked so only code is scanned. Line breaks are kept. */
function rustCode(text: string): string {
	const literal =
		/\/\/[^\n]*|\/\*|\b(?:br|cr|r)(#*)"[\s\S]*?"\1|\b[bc]?"(?:\\[\s\S]|[^"\\])*"|"(?:\\[\s\S]|[^"\\])*"|(?:\bb)?'(?:\\(?:u\{[0-9a-fA-F]+\}|x[0-9a-fA-F]{2}|.)|[^'\\\n])'/g;
	const blank = (span: string): string => span.replace(/[^\n]/g, " ");
	let code = "";
	let cursor = 0;
	unfold(() => {
		literal.lastIndex = cursor;
		const match = literal.exec(text);
		if (!match) {
			code += text.slice(cursor);
			return true;
		}
		code += text.slice(cursor, match.index);
		let end = match.index + match[0].length;
		if (match[0] === "/*") {
			// Block comments nest.
			let depth = 1;
			const nesting = /\/\*|\*\//g;
			nesting.lastIndex = end;
			unfold(() => {
				const next = nesting.exec(text);
				if (!next) {
					end = text.length;
					return true;
				}
				depth += next[0] === "/*" ? 1 : -1;
				end = next.index + 2;
				return depth === 0 ? true : undefined;
			});
		}
		code += blank(text.slice(match.index, end));
		cursor = end;
		return undefined;
	});
	return code;
}

/** Half-open range of blanked Rust code. */
type Span = readonly [start: number, end: number];

/** Where the header of the `impl` at `from` ends: its body brace, outside any generics or const braces. */
function implHeaderEnd(code: string, from: number): number {
	const tokens = /->|[()[\]<>{};]/g;
	tokens.lastIndex = from;
	let depth = 0;
	return unfold(() => {
		const match = tokens.exec(code);
		if (!match) return code.length;
		const token = match[0];
		if (token === "->") return undefined;
		if (depth === 0 && (token === "{" || token === ";")) return match.index;
		if ("([<{".includes(token)) depth++;
		else if (token !== ";") depth--;
		return undefined;
	});
}

/** Where the item (field, arm or statement) annotated by the attribute ending at `from` ends. */
function annotatedEnd(code: string, from: number): number {
	const tokens = /[()[\]{};,]/g;
	tokens.lastIndex = from;
	let depth = 0;
	return unfold(() => {
		const match = tokens.exec(code);
		if (!match) return code.length;
		const token = match[0];
		if (token === "(" || token === "[" || token === "{") {
			depth++;
		} else if (token === ";") {
			if (depth === 0) return tokens.lastIndex;
		} else if (token === ",") {
			// Generic and `where` lists of items have commas outside every bracket.
			if (
				depth === 0 &&
				!/\b(?:fn|impl|struct|enum|union|trait|type|let|static|const)\b/.test(code.slice(from, match.index))
			)
				return tokens.lastIndex;
		} else {
			// An unopened closer belongs to the enclosing block.
			if (depth === 0) return match.index;
			depth--;
			if (depth === 0 && token === "}") {
				const continued = /\s*(?:else\b|>)/y;
				continued.lastIndex = tokens.lastIndex;
				if (!continued.test(code)) return tokens.lastIndex;
			}
		}
		return undefined;
	});
}

/** Where the bracket opened at `open` closes, exclusive. */
function bracketEnd(code: string, open: number): number {
	const tokens = /[[\]]/g;
	tokens.lastIndex = open;
	let depth = 0;
	return unfold(() => {
		const match = tokens.exec(code);
		if (!match) return code.length;
		depth += match[0] === "[" ? 1 : -1;
		return depth === 0 ? tokens.lastIndex : undefined;
	});
}

/** The top-level arguments of an `all(…)` or `any(…)` list. */
function predicates(list: string): string[] {
	const args = [""];
	let depth = 0;
	each(list.split(/([(),])/), token => {
		if (token === "," && depth === 0) {
			args.push("");
			return;
		}
		if (token === "(") depth++;
		else if (token === ")") depth--;
		args[args.length - 1] += token;
	});
	return args.filter(arg => arg.trim() !== "");
}

/** Whether a `cfg` predicate can only hold in a test build. */
function testOnly(predicate: string): boolean {
	const text = predicate.trim();
	if (text === "test") return true;
	const list = /^(all|any)\s*\(([\s\S]*)\)$/.exec(text);
	if (!list) return false;
	const args = predicates(list[2]!);
	return list[1] === "all" ? args.some(testOnly) : args.length > 0 && args.every(testOnly);
}

interface Attribute {
	readonly start: number;
	readonly end: number;
	/** Blanked text between the brackets. */
	readonly body: string;
	/** Whether the annotated item cannot exist in a non-test build. */
	readonly test: boolean;
}

/** Outer attributes of blanked Rust code, in order. */
function attributes(code: string): Attribute[] {
	return Array.from(code.matchAll(/#\s*\[/g), match => {
		const open = match.index + match[0].length - 1;
		const end = bracketEnd(code, open);
		const body = code.slice(open + 1, end - 1);
		const cfg = /^\s*cfg\s*\(([\s\S]*)\)\s*$/.exec(body);
		const test = cfg
			? predicates(cfg[1]!).some(testOnly)
			: /^\s*(?:::\s*)?(?:\w+\s*::\s*)*(?:test|bench)\s*(?:$|\()/.test(body);
		return { start: match.index, end, body, test };
	});
}

/**
 * Files, and directories ending in `/`, of the out-of-line test-only modules
 * that the Rust source `file` declares.
 */
export function testModulePaths(file: string, text: string): string[] {
	if (!/\bmod\s+(?:r#)?\w+\s*;/.test(text)) return [];
	const code = rustCode(text);
	const declaration = /\s*(?:pub\s*(?:\([^)]*\)\s*)?)?mod\s+(?:r#)?(\w+)\s*;/y;
	const dir = path.posix.dirname(file);
	const stem = path.posix.basename(file, ".rs");
	// `mod x;` names a sibling in `mod.rs` and in a crate root, else a child of the file's stem.
	const root =
		stem === "mod" ||
		stem === "lib" ||
		stem === "main" ||
		/(^|\/)src\/bin$/.test(dir) ||
		(!/(^|\/)src\//.test(dir) && /(^|\/)(tests|benches|examples)$/.test(dir));
	const base = root ? dir : path.posix.join(dir, stem);
	const paths: string[] = [];
	// State of the run of adjacent attributes on one item.
	let previous = -1;
	let test = false;
	let target: string | undefined;
	each(attributes(code), attribute => {
		if (previous < 0 || code.slice(previous, attribute.start).trim() !== "") {
			test = false;
			target = undefined;
		}
		previous = attribute.end;
		test ||= attribute.test;
		if (/^\s*path\s*=/.test(attribute.body)) {
			target = /"([^"]*)"/.exec(text.slice(attribute.start, attribute.end))?.[1];
		}
		declaration.lastIndex = attribute.end;
		const name = declaration.exec(code)?.[1];
		if (!name || !test) return;
		if (target !== undefined) {
			paths.push(path.posix.join(dir, target));
			return;
		}
		const module = path.posix.join(base, name);
		paths.push(`${module}.rs`, `${module}/`);
	});
	return paths;
}

/** Whether `file` belongs to one of the out-of-line test-only modules {@link testModulePaths} named. */
export function isTestOnlyModule(file: string, modules: readonly string[]): boolean {
	return modules.some(module => (module.endsWith("/") ? file.startsWith(module) : file === module));
}

/**
 * Loop statements in Rust outside test-only items: `for`, `while`, `loop`
 * (the `for` of an `impl … for` header or a `for<'a>` binder is not a loop).
 */
export function rustLoops(file: string, text: string): Loop[] {
	const code = rustCode(text);
	const skipped: Span[] = [];
	each(attributes(code), attribute => {
		if (attribute.test) skipped.push([attribute.start, annotatedEnd(code, attribute.end)]);
	});
	// `impl` in item position; `impl Trait` in a type follows none of these.
	each(code.matchAll(/(?<=(?:^|[;{}\]*]|\$\(|\bunsafe|\bdefault|\bconst)\s*)impl\b/g), match => {
		skipped.push([match.index, implHeaderEnd(code, match.index + match[0].length)]);
	});
	const pattern = /(?<![#$'.])\b(while|loop(?=\s*\{)|for(?!\s*<))\b/g;
	const loops: Loop[] = [];
	let line = 1;
	let counted = 0;
	each(code.matchAll(pattern), match => {
		if (skipped.some(([start, end]) => match.index >= start && match.index < end)) return;
		line += code.slice(counted, match.index).split("\n").length - 1;
		counted = match.index;
		loops.push({ file, line, kind: match[1]! });
	});
	return loops;
}

const PYTHON_COUNTER = `
import ast, json, sys
def loops(path):
    with open(path, encoding="utf-8", errors="replace") as handle:
        tree = ast.parse(handle.read(), path)
    kinds = (ast.For, ast.AsyncFor, ast.While)
    return [[path, node.lineno, type(node).__name__] for node in ast.walk(tree) if isinstance(node, kinds)]
print(json.dumps(sum(map(loops, sys.argv[1:]), [])))
`;

/** Loop statements in the Python files at `files`, relative to the repository or absolute. */
export async function pythonLoops(files: readonly string[]): Promise<Loop[]> {
	if (files.length === 0) return [];
	const child = Bun.spawn(["python3", "-I", "-c", PYTHON_COUNTER, ...files], {
		cwd: ROOT,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	if ((await child.exited) !== 0) throw new Error(`python loop count failed: ${error.slice(0, 2000)}`);
	return (JSON.parse(out) as [string, number, string][]).map(([file, line, kind]) => ({ file, line, kind }));
}

async function sourceFiles(): Promise<string[]> {
	const found = new Set<string>();
	await Promise.all(
		SOURCES.map(async pattern => {
			const files = await Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: ROOT, dot: true }));
			each(files, file => {
				if (!NOT_SOURCE.test(file)) found.add(file);
			});
		}),
	);
	return [...found].sort();
}

/** Every loop statement in first-party source, in file order. */
export async function loopsInRepository(): Promise<Loop[]> {
	const files = await sourceFiles();
	const [sources, python] = await Promise.all([
		Promise.all(
			files
				.filter(file => !file.endsWith(".py"))
				.map(async file => [file, await Bun.file(path.join(ROOT, file)).text()] as const),
		),
		pythonLoops(files.filter(file => file.endsWith(".py"))),
	]);
	const testModules = sources.flatMap(([file, text]) => (file.endsWith(".rs") ? testModulePaths(file, text) : []));
	const syntax = sources.flatMap(([file, text]) => {
		if (!file.endsWith(".rs")) return scriptLoops(file, text);
		return isTestOnlyModule(file, testModules) ? [] : rustLoops(file, text);
	});
	return [...syntax, ...python].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

function language(file: string): "rust" | "python" | "typescript" {
	return file.endsWith(".rs") ? "rust" : file.endsWith(".py") ? "python" : "typescript";
}

async function main(update: boolean): Promise<number> {
	const loops = await loopsInRepository();
	const counts = new Map<string, number>();
	each(loops, loop => counts.set(loop.file, (counts.get(loop.file) ?? 0) + 1));
	const baselineFile = Bun.file(BASELINE);
	const baseline: Record<string, number> = (await baselineFile.exists()) ? await baselineFile.json() : {};
	const over = [...counts].filter(([file, count]) => count > (baseline[file] ?? 0));
	const totals = { typescript: 0, rust: 0, python: 0 };
	each(loops, loop => totals[language(loop.file)]++);
	process.stdout.write(
		`loops: ${totals.typescript} TypeScript/JavaScript, ${totals.rust} Rust, ${totals.python} Python\n`,
	);
	if (over.length > 0 && !update) {
		each(over, ([file, count]) => {
			process.stdout.write(`${file}: ${count} loops, ${baseline[file] ?? 0} allowed\n`);
			let shown = 0;
			first(loops, loop => {
				if (loop.file !== file) return undefined;
				process.stdout.write(`  ${loop.file}:${loop.line}: ${loop.kind}\n`);
				return ++shown >= 20 ? true : undefined;
			});
		});
		process.stdout.write("Use @oh-my-pi/pi-continuum (unfold, first, drive, generate) instead of a loop.\n");
		return 1;
	}
	const stale = Object.entries(baseline).filter(([file, allowed]) => (counts.get(file) ?? 0) < allowed);
	if (update) {
		const firstBaseline = !(await baselineFile.exists());
		if (over.length > 0 && !firstBaseline) {
			process.stdout.write(`refusing to raise the baseline for ${over.map(([file]) => file).join(", ")}\n`);
			return 1;
		}
		await Bun.write(BASELINE, `${JSON.stringify(Object.fromEntries([...counts].sort()), null, "\t")}\n`);
		process.stdout.write(`baseline updated: ${counts.size} files\n`);
	} else if (stale.length > 0) {
		process.stdout.write(`${stale.length} files are below their baseline; run with --update to ratchet it down\n`);
	}
	return 0;
}

if (import.meta.main) process.exit(await main(process.argv.includes("--update")));
