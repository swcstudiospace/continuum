#!/usr/bin/env bun
/**
 * After the loop codemod, TypeScript can no longer carry narrowing from before a
 * walk into its callback. The code runs as before, so this adds the assertions
 * the checker asks for: non-null `!`, definite assignment `let x!: T`, and the
 * widening `as Enum` on a counter the callback reassigns.
 *
 *   bun run check:types 2>&1 | cat > errors.txt   # plain `file(line,col): error TSn: …` lines
 *   bun scripts/continuum/fix-narrowing.ts <base-dir> errors.txt
 */
import * as path from "node:path";
import { each, unfold } from "@swcstudio/continuum-kernel/unfold";
import { ts } from "ts-morph";

const ROOT = path.resolve(import.meta.dir, "../..");
const DIAGNOSTIC = /^(\S[^(\n]*)\((\d+),(\d+)\): error (TS\d+): ([^\n]*)/gm;
/** Codes where the expression at the error may only need `!`. */
const NULLISH = new Set(["TS18047", "TS18048", "TS18049", "TS2531", "TS2532", "TS2533", "TS2722"]);

interface Diagnostic {
	readonly file: string;
	readonly line: number;
	readonly column: number;
	readonly code: string;
	readonly message: string;
}

interface Insertion {
	readonly at: number;
	readonly text: string;
}

function program(files: string[]): ts.Program {
	const config = ts.readConfigFile(path.join(ROOT, "packages/tsconfig.workspace.json"), ts.sys.readFile);
	const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.join(ROOT, "packages"));
	const options: ts.CompilerOptions = { ...parsed.options, noEmit: true, skipLibCheck: true };
	// ts-morph's compiler ships no lib declarations; the workspace's TypeScript does.
	const libDirectory = path.join(ROOT, `node_modules/@typescript/typescript-${process.platform}-${process.arch}/lib`);
	const host = ts.createCompilerHost(options);
	host.getDefaultLibLocation = () => libDirectory;
	host.getDefaultLibFileName = settings => path.join(libDirectory, ts.getDefaultLibFileName(settings));
	return ts.createProgram(files, options, host);
}

/** Whether an identifier names a property or declaration rather than reading a value. */
function isName(node: ts.Node): boolean {
	const parent = node.parent;
	return (
		(ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent)) &&
		parent.name === node
	);
}

/** Expressions starting exactly at `position`, outermost first. */
function expressionsAt(source: ts.SourceFile, position: number): ts.Expression[] {
	const found: ts.Expression[] = [];
	const visit = (node: ts.Node): void => {
		if (position < node.getStart(source) || position >= node.end) return;
		if (node.getStart(source) === position && ts.isExpression(node) && !isName(node)) found.push(node);
		node.forEachChild(visit);
	};
	visit(source);
	return found;
}

function isNullish(checker: ts.TypeChecker, node: ts.Expression): boolean {
	const type = checker.getTypeAtLocation(node);
	const parts = type.isUnion() ? type.types : [type];
	return parts.some(part => (part.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0);
}

/** The variable declaration an identifier refers to. */
function declarationOf(checker: ts.TypeChecker, node: ts.Node): ts.VariableDeclaration | undefined {
	const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
	return declaration && ts.isVariableDeclaration(declaration) ? declaration : undefined;
}

function identifierNamed(source: ts.SourceFile, position: number, name: string): ts.Identifier | undefined {
	return expressionsAt(source, position).find(
		(node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name,
	);
}

/** The edits one diagnostic asks for, or none when it needs a hand fix. */
function fixesFor(checker: ts.TypeChecker, source: ts.SourceFile, diagnostic: Diagnostic): Insertion[] {
	const position = source.getPositionOfLineAndCharacter(diagnostic.line - 1, diagnostic.column - 1);
	const { code, message } = diagnostic;
	const assertAfter = (node: ts.Node): Insertion[] => [{ at: node.end, text: "!" }];
	if (NULLISH.has(code)) {
		const target = expressionsAt(source, position).findLast(node => isNullish(checker, node));
		return target ? assertAfter(target) : [];
	}
	if ((code === "TS2345" || code === "TS2322") && /\b(undefined|null)\b/.test(message)) {
		const target = expressionsAt(source, position).find(node => isNullish(checker, node));
		return target && !ts.isBinaryExpression(target) ? assertAfter(target) : [];
	}
	if (code === "TS2454") {
		const name = /Variable '([^']+)'/.exec(message)?.[1];
		const use = name ? identifierNamed(source, position, name) : undefined;
		const declaration = use ? declarationOf(checker, use) : undefined;
		if (!declaration?.type || declaration.exclamationToken) return [];
		return [{ at: declaration.name.end, text: "!" }];
	}
	if (code === "TS2367" || code === "TS2678") {
		const enumName = /types '([A-Za-z_$][\w$]*)\.[\w$]+' and '\1\./.exec(message)?.[1];
		if (!enumName) return [];
		const left = expressionsAt(source, position).find(ts.isBinaryExpression)?.left;
		const declaration = left ? declarationOf(checker, left) : undefined;
		const initializer = declaration?.initializer;
		if (!initializer || declaration.type || ts.isAsExpression(initializer)) return [];
		return [{ at: initializer.end, text: ` as ${enumName}` }];
	}
	return [];
}

function diagnosticsIn(report: string, base: string): Diagnostic[] {
	return [...report.matchAll(DIAGNOSTIC)].map(([, file, line, column, code, message]) => ({
		file: path.resolve(base, file!),
		line: Number(line),
		column: Number(column),
		code: code!,
		message: message!,
	}));
}

async function main(base: string, report: string): Promise<void> {
	const diagnostics = diagnosticsIn(await Bun.file(report).text(), path.resolve(base));
	const files = [...new Set(diagnostics.map(diagnostic => diagnostic.file))];
	const project = program(files);
	const checker = project.getTypeChecker();
	const insertions = new Map<string, Map<number, string>>();
	const unfixed: string[] = [];
	each(diagnostics, diagnostic => {
		const source = project.getSourceFile(diagnostic.file);
		const fixes = source ? fixesFor(checker, source, diagnostic) : [];
		if (fixes.length === 0) {
			unfixed.push(
				`${path.relative(ROOT, diagnostic.file)}(${diagnostic.line},${diagnostic.column}): ${diagnostic.code} ${diagnostic.message}`,
			);
			return;
		}
		const planned = insertions.get(diagnostic.file) ?? new Map<number, string>();
		each(fixes, fix => void planned.set(fix.at, fix.text));
		insertions.set(diagnostic.file, planned);
	});
	let applied = 0;
	await Promise.all(
		[...insertions].map(async ([file, planned]) => {
			let text = await Bun.file(file).text();
			// Back to front, so earlier offsets stay valid.
			const ordered = [...planned].toSorted((a, b) => b[0] - a[0]);
			let index = 0;
			unfold(() => {
				if (index >= ordered.length) return true;
				const [at, insert] = ordered[index++]!;
				if (text.startsWith(insert, at)) return;
				text = `${text.slice(0, at)}${insert}${text.slice(at)}`;
				applied++;
			});
			await Bun.write(file, text);
		}),
	);
	process.stderr.write(`added ${applied} assertions; ${unfixed.length} errors need a hand fix\n`);
	process.stdout.write(unfixed.map(line => `${line}\n`).join(""));
}

const [base, report] = process.argv.slice(2);
if (!base || !report) {
	process.stderr.write("usage: fix-narrowing.ts <base-dir> <plain-tsc-output>\n");
	process.exit(2);
}
await main(base, report);
