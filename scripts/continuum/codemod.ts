#!/usr/bin/env bun
/**
 * Rewrites loop statements in TypeScript sources into `@swcstudio/continuum-kernel`
 * calls. Run it after merging upstream, then format and typecheck.
 *
 *   bun scripts/continuum/codemod.ts [--dry-run] [path or glob ...]
 *
 * Loops it cannot rewrite without changing behaviour (generators, labels,
 * `do…while` with `continue`, loop bindings captured by closures, awaiting loops
 * followed by a claim or reset of what they waited for) are listed for a hand
 * rewrite and left unchanged.
 */
import * as path from "node:path";
import { unfold } from "@swcstudio/continuum-kernel/unfold";
import { ts } from "ts-morph";

const ROOT = path.resolve(import.meta.dir, "../..");
/** Iterations one recursive step runs before returning to `unfold`, so V8, without tail calls, stays shallow. */
const SPIN = 64;
const KERNEL = "@swcstudio/continuum-kernel/unfold";
const DEFAULT_GLOB = "packages/*/src/**/*.{ts,tsx}";
/** Generated sources, and code serialized into pages, where an import would not exist. */
export const EXCLUDED =
	/(^|\/)(node_modules|dist|target|devin-gen)\/|\.d\.ts$|\.generated\.|agent_pb\.ts$|-proto\.ts$|^packages\/continuum\/|^packages\/coding-agent\/src\/tools\/browser\//;

interface Ctx {
	/** Emitting inside a generated callback: `return` must travel out as a value. */
	readonly inCallback: boolean;
	/** Whether an unlabelled `break` belongs to a rewritten loop. */
	readonly breaks: boolean;
	/** Whether an unlabelled `continue` belongs to a rewritten loop. */
	readonly continues: boolean;
	/** What a rewritten `continue` runs instead of a bare `return`. */
	readonly again?: string;
}

const TOP: Ctx = { inCallback: false, breaks: false, continues: false };

interface Facts {
	returns: boolean;
	breaks: boolean;
	continues: boolean;
	awaits: boolean;
	/** A `for…of`/`for…in` binding pattern awaits: a callback parameter cannot. */
	bindingAwaits: boolean;
	yields: boolean;
	labels: boolean;
}

interface Edit {
	readonly file: string;
	readonly source: ts.SourceFile;
	readonly text: string;
	readonly used: Set<string>;
	readonly types: Set<string>;
	readonly declared: Set<string>;
	/** Names this rewrite introduced. */
	readonly names: Set<string>;
	readonly manual: string[];
	converted: number;
	counter: number;
}

function isLoop(node: ts.Node): node is ts.IterationStatement {
	return (
		ts.isForStatement(node) ||
		ts.isForOfStatement(node) ||
		ts.isForInStatement(node) ||
		ts.isWhileStatement(node) ||
		ts.isDoStatement(node)
	);
}

/** The local name a kernel export is imported under (aliased when the file declares it). */
function local(edit: Edit, name: string): string {
	if (!edit.declared.has(name)) return name;
	// The first free alias, the same for every reference.
	let alias = `${name}Kernel`;
	let suffix = 1;
	unfold(() => {
		if (!edit.declared.has(alias)) return true;
		alias = `${name}Kernel${++suffix}`;
	});
	return alias;
}

function use(edit: Edit, name: string): string {
	edit.used.add(name);
	return local(edit, name);
}

function useType(edit: Edit, name: string): string {
	edit.types.add(name);
	return local(edit, name);
}

/** A name no declaration in the file uses. */
function fresh(edit: Edit, base: string): string {
	let name = base;
	let suffix = 1;
	unfold(() => {
		if (!edit.declared.has(name) && !edit.names.has(name)) return true;
		name = `${base}${++suffix}`;
	});
	edit.names.add(name);
	return name;
}

function lineOf(edit: Edit, node: ts.Node): number {
	return edit.source.getLineAndCharacterOfPosition(node.getStart(edit.source)).line + 1;
}

function leading(edit: Edit, node: ts.Node): string {
	return edit.text.slice(node.pos, node.getStart(edit.source));
}

function textOf(edit: Edit, node: ts.Node): string {
	return node.getText(edit.source);
}

/** Every node under `node`, in order, without entering subtrees for which `enter` is false. */
function walk(node: ts.Node, visit: (child: ts.Node) => boolean): void {
	node.forEachChild(child => {
		if (visit(child)) walk(child, visit);
	});
}

/** Whether evaluating `node` itself awaits, not merely a function it creates. */
function evaluatesAwait(node: ts.Node): boolean {
	let found = ts.isAwaitExpression(node);
	walk(node, child => {
		found ||= ts.isAwaitExpression(child);
		return !found && !ts.isFunctionLike(child);
	});
	return found;
}

function declaredNames(source: ts.SourceFile): Set<string> {
	const names = new Set<string>();
	walk(source, node => {
		const name = (node as ts.NamedDeclaration).name;
		if (name && ts.isIdentifier(name) && !ts.isPropertyAccessExpression(node) && !ts.isPropertyAssignment(node)) {
			if (!ts.isImportSpecifier(node) || !isKernelImport(node.parent.parent.parent)) names.add(name.text);
		}
		return true;
	});
	return names;
}

function isKernelImport(node: ts.Node): boolean {
	return (
		ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === KERNEL
	);
}

/** What a loop body (and its header) does that a callback cannot do natively. */
function analyze(loop: ts.IterationStatement): Facts {
	const facts: Facts = {
		returns: false,
		breaks: false,
		continues: false,
		awaits: false,
		bindingAwaits: false,
		yields: false,
		labels: ts.isLabeledStatement(loop.parent),
	};
	const inner = new Set<string>();
	const scan = (node: ts.Node, nestedLoop: boolean, nestedSwitch: boolean): void => {
		if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
		if (ts.isReturnStatement(node)) facts.returns = true;
		if (ts.isLabeledStatement(node)) inner.add(node.label.text);
		if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
			if (node.label) {
				if (!inner.has(node.label.text)) facts.labels = true;
			} else if (ts.isBreakStatement(node)) {
				if (!nestedLoop && !nestedSwitch) facts.breaks = true;
			} else if (!nestedLoop) facts.continues = true;
		}
		if (ts.isAwaitExpression(node)) facts.awaits = true;
		if (ts.isForOfStatement(node) && node.awaitModifier) facts.awaits = true;
		if (ts.isYieldExpression(node)) facts.yields = true;
		node.forEachChild(child => scan(child, nestedLoop || isLoop(node), nestedSwitch || ts.isSwitchStatement(node)));
	};
	if (ts.isForOfStatement(loop) || ts.isForInStatement(loop)) {
		scan(loop.initializer, false, false);
		facts.bindingAwaits = facts.awaits && ts.isVariableDeclarationList(loop.initializer);
	}
	scan(loop.statement, false, false);
	const header: (ts.Node | undefined)[] = ts.isForStatement(loop)
		? [loop.condition, loop.incrementor]
		: ts.isWhileStatement(loop) || ts.isDoStatement(loop)
			? [loop.expression]
			: [];
	header.forEach(node => {
		if (node) scan(node, false, false);
	});
	if (ts.isForOfStatement(loop) && loop.awaitModifier) facts.awaits = true;
	return facts;
}

/** Whether a function under `body` reads one of `names`, so a loop binding needs a fresh copy per turn. */
function capturedByClosure(body: ts.Node, names: ReadonlySet<string>): boolean {
	let captured = false;
	const visit = (node: ts.Node, inFunction: boolean): void => {
		if (captured) return;
		if (inFunction && ts.isIdentifier(node) && names.has(node.text) && !ts.isPropertyAccessExpression(node.parent)) {
			captured = true;
			return;
		}
		if (inFunction && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
			if (names.has(node.expression.text)) captured = true;
		}
		node.forEachChild(child => visit(child, inFunction || ts.isFunctionLike(node)));
	};
	visit(body, false);
	return captured;
}

/**
 * Whether a self-call emitted inside `body` would run later turns inside this
 * turn's `try` or `using` scope. Such a loop is walked without recursion.
 */
function holdsTurn(body: ts.Statement): boolean {
	let held = false;
	const scan = (node: ts.Node, inTry: boolean, inLoop: boolean): void => {
		if (held || ts.isFunctionLike(node) || ts.isClassLike(node)) return;
		if (ts.isContinueStatement(node) && !node.label && inTry && !inLoop) held = true;
		if (ts.isVariableDeclarationList(node) && node.flags & ts.NodeFlags.Using) held = true;
		node.forEachChild(child => scan(child, inTry || ts.isTryStatement(node), inLoop || isLoop(node)));
	};
	scan(body, false, false);
	return held;
}

/** Names declared directly in a loop body. */
function bodyDeclarations(body: ts.Statement): Set<string> {
	const names = new Set<string>();
	const statements = ts.isBlock(body) ? body.statements : [body];
	statements.forEach(statement => {
		if (ts.isVariableStatement(statement)) {
			statement.declarationList.declarations.forEach(declaration => {
				walk(declaration.name.parent, node => {
					if (ts.isIdentifier(node)) names.add(node.text);
					return node !== declaration.initializer;
				});
			});
		} else if (ts.isFunctionDeclaration(statement) && statement.name) names.add(statement.name.text);
		else if (ts.isClassDeclaration(statement) && statement.name) names.add(statement.name.text);
	});
	return names;
}

function mentions(node: ts.Node, names: ReadonlySet<string>): boolean {
	if (ts.isIdentifier(node) && names.has(node.text)) return true;
	return node.forEachChild(child => (mentions(child, names) ? true : undefined)) === true;
}

function deletes(node: ts.Node): boolean {
	return ts.isDeleteExpression(node) || node.forEachChild(child => (deletes(child) ? true : undefined)) === true;
}

/** Whether `loop`'s header holds a loop of its own, which is copied as written rather than rewritten. */
function loopInHeader(loop: ts.IterationStatement): boolean {
	const contains = (node: ts.Node): boolean =>
		isLoop(node) || node.forEachChild(child => (contains(child) ? true : undefined)) === true;
	const header = ts.isForStatement(loop)
		? [loop.initializer, loop.condition, loop.incrementor]
		: ts.isWhileStatement(loop) || ts.isDoStatement(loop)
			? [loop.expression]
			: [];
	return header.some(node => node !== undefined && contains(node));
}

/** Whether an assignment to `target`, plain or destructuring, rebinds `name`. */
function rebinds(target: ts.Node, name: string): boolean {
	if (ts.isIdentifier(target)) return target.text === name;
	if (ts.isShorthandPropertyAssignment(target)) return target.name.text === name;
	if (ts.isPropertyAssignment(target)) return rebinds(target.initializer, name);
	if (ts.isBinaryExpression(target)) return rebinds(target.left, name);
	if (ts.isArrayLiteralExpression(target)) return target.elements.some(element => rebinds(element, name));
	if (ts.isObjectLiteralExpression(target)) return target.properties.some(property => rebinds(property, name));
	if (
		ts.isSpreadElement(target) ||
		ts.isSpreadAssignment(target) ||
		ts.isParenthesizedExpression(target) ||
		ts.isNonNullExpression(target)
	) {
		return rebinds(target.expression, name);
	}
	return false;
}

/** Whether `name` is assigned anywhere under `body`, outside the `dropped` subtree. */
function assigns(body: ts.Node, name: string, dropped?: ts.Node): boolean {
	let assigned = false;
	walk(body, node => {
		if (node === dropped) return false;
		const target =
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
			node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
				? node.left
				: (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
					  (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
					? node.operand
					: (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
						  !ts.isVariableDeclarationList(node.initializer)
						? node.initializer
						: undefined;
		if (target && rebinds(target, name)) assigned = true;
		return !assigned;
	});
	return assigned;
}

/** Whether `node` reads the binding `name`, as opposed to naming a member like it. */
function references(node: ts.Node, name: string): boolean {
	if (ts.isIdentifier(node)) {
		if (node.text !== name) return false;
		const parent = node.parent;
		if (ts.isBindingElement(parent)) return parent.propertyName !== node;
		if (ts.isQualifiedName(parent)) return parent.right !== node;
		const member =
			ts.isPropertyAccessExpression(parent) ||
			ts.isPropertyAssignment(parent) ||
			ts.isPropertyDeclaration(parent) ||
			ts.isPropertySignature(parent) ||
			ts.isMethodDeclaration(parent);
		return !member || parent.name !== node;
	}
	return node.forEachChild(child => (references(child, name) ? true : undefined)) === true;
}

function boundNames(name: ts.BindingName): string[] {
	if (ts.isIdentifier(name)) return [name.text];
	return name.elements.flatMap(element => (ts.isBindingElement(element) ? boundNames(element.name) : []));
}

/** A `for` initializer as statements: `let` declarations the loop never reassigns become `const`. */
function initializerStatements(
	edit: Edit,
	loop: ts.ForStatement,
	initializer: ts.ForInitializer,
	dropped: ts.Expression | undefined,
): string {
	if (!ts.isVariableDeclarationList(initializer) || !(initializer.flags & ts.NodeFlags.Let)) {
		return `${textOf(edit, initializer)};`;
	}
	const groups: { readonly keyword: string; readonly declarations: string[] }[] = [];
	initializer.declarations.forEach(declaration => {
		const constant =
			declaration.initializer !== undefined &&
			!boundNames(declaration.name).some(name => assigns(loop, name, dropped));
		const keyword = constant ? "const" : "let";
		const last = groups.at(-1);
		if (last?.keyword === keyword) last.declarations.push(textOf(edit, declaration));
		else groups.push({ keyword, declarations: [textOf(edit, declaration)] });
	});
	return groups.map(group => `${group.keyword} ${group.declarations.join(", ")};`).join("\n");
}

/** The type a walk callback's `returning(...)` must produce, from the enclosing function's signature. */
function returnAnnotation(edit: Edit, loop: ts.Node): string | undefined {
	const owner = ts.findAncestor(loop.parent, ts.isFunctionLike);
	if (!owner || !("type" in owner) || !owner.type) return undefined;
	let type = owner.type as ts.TypeNode;
	if (ts.isTypePredicateNode(type)) return type.assertsModifier ? undefined : "boolean";
	const asynchronous = ts.canHaveModifiers(owner)
		? ts.getModifiers(owner)?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword)
		: false;
	const generator = "asteriskToken" in owner && owner.asteriskToken !== undefined;
	if (generator) {
		if (!ts.isTypeReferenceNode(type) || (type.typeArguments?.length ?? 0) < 2) return undefined;
		type = type.typeArguments![1]!;
	} else if (asynchronous) {
		if (!ts.isTypeReferenceNode(type) || textOf(edit, type.typeName) !== "Promise" || !type.typeArguments?.[0]) {
			return undefined;
		}
		type = type.typeArguments[0];
	}
	if (
		type.kind === ts.SyntaxKind.VoidKeyword ||
		type.kind === ts.SyntaxKind.NeverKeyword ||
		type.kind === ts.SyntaxKind.UndefinedKeyword
	) {
		return undefined;
	}
	return textOf(edit, type);
}

function negate(edit: Edit, condition: ts.Expression): string {
	if (ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken) {
		return textOf(edit, condition.operand);
	}
	return ts.isIdentifier(condition) || ts.isPropertyAccessExpression(condition) || ts.isCallExpression(condition)
		? `!${textOf(edit, condition)}`
		: `!(${textOf(edit, condition)})`;
}

/** Source of `node`, with every descendant loop and loop jump rewritten for `ctx`. */
function emit(edit: Edit, node: ts.Node, ctx: Ctx): string {
	if (isLoop(node)) return leading(edit, node) + emitLoop(edit, node, ctx);
	if (ts.isReturnStatement(node) && ctx.inCallback) {
		const value = node.expression ? emit(edit, node.expression, ctx).trimStart() : "undefined";
		return `${leading(edit, node)}return ${use(edit, "returning")}(${value});`;
	}
	if (ts.isBreakStatement(node) && !node.label && ctx.breaks) {
		return `${leading(edit, node)}return ${use(edit, "BREAK")};`;
	}
	if (ts.isContinueStatement(node) && !node.label && ctx.continues) {
		return `${leading(edit, node)}${ctx.again ?? "return;"}`;
	}
	let inner = ctx;
	if (ts.isFunctionLike(node) || ts.isClassLike(node)) inner = TOP;
	else if (ts.isSwitchStatement(node)) inner = { ...ctx, breaks: false };
	return splice(edit, node, inner);
}

function splice(edit: Edit, node: ts.Node, ctx: Ctx): string {
	let out = "";
	let cursor = node.pos;
	node.forEachChild(child => {
		if (child.pos < cursor || child.end > node.end) return;
		out += edit.text.slice(cursor, child.pos) + emit(edit, child, ctx);
		cursor = child.end;
	});
	return out + edit.text.slice(cursor, node.end);
}

/** The statements of a loop body, rewritten for `ctx`, without the surrounding braces. */
function statementsOf(edit: Edit, body: ts.Statement, ctx: Ctx): string {
	const emitted = emit(edit, body, ctx);
	if (!ts.isBlock(body)) return ts.isEmptyStatement(body) ? "" : emitted;
	// The brace's own offset: a comment before it may hold a `{` of its own.
	const open = body.getStart(edit.source) - body.pos;
	return emitted.slice(open + 1, emitted.lastIndexOf("}"));
}

interface Callback {
	readonly params: string;
	readonly body: string;
}

function callback(edit: Edit, facts: Facts, annotation: string | undefined, part: Callback): string {
	const type =
		facts.returns && annotation !== undefined
			? `: ${useType(edit, "Returned")}<${annotation}>${facts.breaks ? ` | ${useType(edit, "Break")}` : ""} | undefined`
			: "";
	const signature = `${facts.awaits ? "async " : ""}(${part.params})${facts.awaits && type ? `: Promise<${type.slice(2)}>` : type}`;
	return `${signature} => {${part.body}\n}`;
}

/** The statements that leave the enclosing function or loop once the walk `call` has finished. */
function conclude(edit: Edit, ctx: Ctx, facts: Facts, call: string, completes: boolean): string {
	if (!facts.returns) return `${call};`;
	const carry = (result: string): string => {
		if (ctx.inCallback) return result;
		return result.startsWith("await ") ? `(${result}).value` : `${result}.value`;
	};
	// A forever walk without `break` ends only by returning.
	if (!completes) return `return ${carry(call)};`;
	let name = `walked${edit.counter++ || ""}`;
	if (edit.declared.has(name)) name = fresh(edit, `${name}Result`);
	const test = facts.breaks ? `${name} !== undefined && ${name} !== ${use(edit, "BREAK")}` : name;
	return `{\nconst ${name} = ${call};\nif (${test}) return ${carry(name)};\n}`;
}

function manual(edit: Edit, loop: ts.IterationStatement, ctx: Ctx, reason: string): string {
	edit.manual.push(`${edit.file}:${lineOf(edit, loop)} ${reason}`);
	const inner = splice(edit, loop, { ...ctx, breaks: false, continues: false, again: undefined });
	return inner.slice(leading(edit, loop).length);
}

/** Whether `node` marks something idle, as a drain does after its last check (`this.#busy = false`). */
function marksIdle(edit: Edit, node: ts.Node): boolean {
	let found = false;
	walk(node.parent ?? node, child => {
		if (child !== node && child.pos < node.pos) return false;
		if (ts.isBinaryExpression(child) && child.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
			const value = textOf(edit, child.right);
			const target = textOf(edit, child.left);
			found ||=
				value === "false" ||
				((value === "null" || value === "undefined") &&
					/busy|ing\b|active|scheduled|inflight|lock|promise|loop|pump/i.test(target));
		}
		return !found && !ts.isFunctionLike(child);
	});
	return found;
}

/** The statements, or `switch` clauses, that `node` runs in order. */
function sequenceOf(node: ts.Node): ts.NodeArray<ts.Node> | undefined {
	if (ts.isCaseBlock(node)) return node.clauses;
	if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node) || ts.isCaseOrDefaultClause(node)) {
		return node.statements;
	}
	return undefined;
}

/**
 * Whether `test` holds for code that runs after `loop` in its function: the statement following it or an enclosing
 * block (`test` reads the later siblings too), or a `finally` around it.
 */
function followedBy(loop: ts.IterationStatement, test: (next: ts.Node) => boolean): boolean {
	let current: ts.Node = loop;
	let found = false;
	unfold(() => {
		const parent: ts.Node | undefined = current.parent;
		if (!parent || ts.isFunctionLike(current)) return true;
		const sequence = sequenceOf(parent);
		const next = sequence?.[sequence.indexOf(current) + 1];
		if ((next && test(next)) || (ts.isTryStatement(parent) && parent.finallyBlock && test(parent.finallyBlock))) {
			found = true;
			return true;
		}
		current = parent;
	});
	return found;
}

const MUTATORS = /^(add|clear|delete|pop|push|set|shift|splice|unshift)$/;

/** The state an expression names, so `q.items.length`, `q.items!` and `q.items` are one. */
function statePath(edit: Edit, node: ts.Expression): string {
	if (ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node)) return statePath(edit, node.expression);
	if (ts.isElementAccessExpression(node)) return statePath(edit, node.expression);
	if (ts.isPropertyAccessExpression(node)) {
		const owner = statePath(edit, node.expression);
		return node.name.text === "length" || node.name.text === "size" ? owner : `${owner}.${node.name.text}`;
	}
	return textOf(edit, node);
}

/** The variable a property or element chain starts at. */
function rootName(node: ts.Node): string | undefined {
	if (ts.isIdentifier(node)) return node.text;
	return ts.isPropertyAccessExpression(node) ||
		ts.isElementAccessExpression(node) ||
		ts.isNonNullExpression(node) ||
		ts.isParenthesizedExpression(node)
		? rootName(node.expression)
		: undefined;
}

/**
 * The state an exit check reads: the loop's test or iterable and the tests that `break`. A bare variable the function
 * declares itself is left out, since nothing else can interleave with it, but one the loop body declares stands for
 * what its initializer reads (`const pending = this.#starting.get(id); if (!pending) break;`).
 */
function checkedState(edit: Edit, loop: ts.IterationStatement): string[] {
	const checks: ts.Expression[] = [];
	if (ts.isForStatement(loop)) {
		if (loop.condition) checks.push(loop.condition);
	} else if (
		ts.isWhileStatement(loop) ||
		ts.isDoStatement(loop) ||
		ts.isForInStatement(loop) ||
		ts.isForOfStatement(loop)
	) {
		checks.push(loop.expression);
	}
	walk(loop.statement, node => {
		if (ts.isIfStatement(node) && (ts.isBreakStatement(node.thenStatement) || breaksOut(node.thenStatement))) {
			checks.push(node.expression);
		}
		return !ts.isFunctionLike(node) && !isLoop(node);
	});
	const owner = ts.findAncestor(loop.parent, ts.isFunctionLike);
	const own = new Set<string>();
	if (owner) {
		walk(owner, node => {
			if (ts.isVariableDeclaration(node)) boundNames(node.name).forEach(name => own.add(name));
			return !ts.isFunctionLike(node);
		});
	}
	const held = new Map<string, ts.Expression>();
	walk(loop.statement, node => {
		if (ts.isVariableDeclaration(node) && node.initializer) {
			const { initializer } = node;
			boundNames(node.name).forEach(name => held.set(name, initializer));
		}
		return !ts.isFunctionLike(node);
	});
	const state: string[] = [];
	const read = (node: ts.Node): void => {
		const root = rootName(node);
		const source = root === undefined ? undefined : held.get(root);
		if (source) {
			// Once each, which also ends a self-referring initializer.
			held.delete(root!);
			read(source);
		}
		if (ts.isCallExpression(node)) {
			// `queue.some(…)` reads `queue`.
			const callee = node.expression;
			if (ts.isPropertyAccessExpression(callee)) read(callee.expression);
			node.arguments.forEach(read);
			return;
		}
		if (ts.isPropertyAccessExpression(node) || (ts.isIdentifier(node) && !own.has(node.text))) {
			state.push(statePath(edit, node));
			return;
		}
		node.forEachChild(read);
	};
	checks.forEach(read);
	return state;
}

/** The expression `node` writes to: an assignment, `++`/`--`, `delete` or a mutating method call. */
function written(node: ts.Node): ts.Expression | undefined {
	if (
		ts.isBinaryExpression(node) &&
		node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
		node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
	) {
		return node.left;
	}
	if (
		(ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
		(node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
	) {
		return node.operand;
	}
	if (ts.isDeleteExpression(node)) return node.expression;
	if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
	return MUTATORS.test(node.expression.name.text) ? node.expression.expression : undefined;
}

/**
 * An async loop followed by a claim or reset of what its exit check read (`while (busy) await busy; busy = claim()`,
 * `for (const p of pending) await p; pending = []`): a walk resumes microtasks after the last check, so another
 * caller can pass the same check, or add work, in the gap.
 */
function claimsAfter(edit: Edit, loop: ts.IterationStatement): boolean {
	const state = checkedState(edit, loop);
	if (state.length === 0) return false;
	const overlaps = (path: string): boolean =>
		state.some(read => read === path || read.startsWith(`${path}.`) || path.startsWith(`${read}.`));
	const writes = (node: ts.Node): boolean => {
		const target = written(node);
		if (target && overlaps(statePath(edit, target))) return true;
		return !ts.isFunctionLike(node) && node.forEachChild(child => (writes(child) ? true : undefined)) === true;
	};
	return followedBy(loop, next => {
		const sequence = next.parent && sequenceOf(next.parent);
		return sequence ? sequence.slice(sequence.indexOf(next)).some(writes) : writes(next);
	});
}

/** Whether evaluating `node` again, or first, changes nothing: no call, await, construction or write. */
function sideEffectFree(node: ts.Node): boolean {
	if (
		ts.isCallExpression(node) ||
		ts.isNewExpression(node) ||
		ts.isAwaitExpression(node) ||
		ts.isTaggedTemplateExpression(node) ||
		written(node) !== undefined
	) {
		return false;
	}
	return node.forEachChild(child => (sideEffectFree(child) ? undefined : true)) !== true;
}

/**
 * `walk`, entered only when `condition` holds, so an awaiting loop that never turns still runs what follows it in the
 * same turn. Unchanged when testing the condition twice could be observed.
 */
function guarded(edit: Edit, condition: ts.Expression, walk: string): string {
	return sideEffectFree(condition) ? wrap(`if (${textOf(edit, condition)}) ${walk}`) : walk;
}

/** Whether a `var` declared by the loop would be read by its function after the loop. */
function declaresVar(loop: ts.IterationStatement): boolean {
	let found = false;
	const visit = (node: ts.Node): boolean => {
		if (ts.isVariableDeclarationList(node) && !(node.flags & ts.NodeFlags.BlockScoped)) found = true;
		return !found && !ts.isFunctionLike(node);
	};
	walk(loop, visit);
	return found;
}

/** Whether an unlabelled `break` under `node` leaves `node` itself. */
function breaksOut(node: ts.Node): boolean {
	let found = false;
	walk(node, child => {
		if (ts.isBreakStatement(child) && !child.label) found = true;
		return !found && !isLoop(child) && !ts.isSwitchStatement(child) && !ts.isFunctionLike(child);
	});
	return found;
}

/** Whether control never falls off the end of `node`, so code after its rewrite would be dead. */
function alwaysJumps(node: ts.Statement): boolean {
	if (
		ts.isReturnStatement(node) ||
		ts.isBreakStatement(node) ||
		ts.isContinueStatement(node) ||
		ts.isThrowStatement(node)
	) {
		return true;
	}
	if (ts.isBlock(node)) return node.statements.some(alwaysJumps);
	if (ts.isIfStatement(node)) {
		return node.elseStatement !== undefined && alwaysJumps(node.thenStatement) && alwaysJumps(node.elseStatement);
	}
	if (ts.isTryStatement(node)) {
		if (node.finallyBlock && alwaysJumps(node.finallyBlock)) return true;
		return alwaysJumps(node.tryBlock) && (!node.catchClause || alwaysJumps(node.catchClause.block));
	}
	if (ts.isSwitchStatement(node)) {
		const { clauses } = node.caseBlock;
		// Without a `break`, every clause falls through to the last one.
		return (
			clauses.some(ts.isDefaultClause) && !breaksOut(node.caseBlock) && clauses.at(-1)!.statements.some(alwaysJumps)
		);
	}
	// A loop with no condition and no `break` is rewritten as `return walk(…)` when it returns.
	const forever = ts.isForStatement(node)
		? node.condition === undefined
		: (ts.isWhileStatement(node) || ts.isDoStatement(node)) && node.expression.kind === ts.SyntaxKind.TrueKeyword;
	if (!forever) return false;
	const facts = analyze(node as ts.IterationStatement);
	return facts.returns && !facts.breaks;
}

/** Scopes the statements a rewritten loop declares, as the loop did. */
function wrap(statements: string): string {
	return `{\n${statements}\n}`;
}

function spinType(edit: Edit, facts: Facts, annotation: string | undefined, breaks: boolean): string | undefined {
	const parts: string[] = [];
	if (facts.returns) {
		if (annotation === undefined) return undefined;
		parts.push(`${useType(edit, "Returned")}<${annotation}>`);
	}
	if (breaks) parts.push(useType(edit, "Break"));
	return [...parts, "undefined"].join(" | ");
}

interface Step {
	readonly params: string;
	readonly initial: string;
	readonly body: string;
}

/** A step bounded by `budget`, which one that never recurses does not take. */
function budgeted(budget: string, body: string): Step {
	const recurses = body.includes("\u0000");
	return { params: recurses ? `${budget}: number` : "", initial: recurses ? `${SPIN}` : "", body };
}

/**
 * The loop as a recursive step run by `unfold`: a monomorphic recursion per site, which JavaScriptCore runs as
 * tail calls and V8 as at most {@link SPIN} frames.
 */
function spin(edit: Edit, ctx: Ctx, facts: Facts, type: string, completes: boolean, step: Step): string {
	const name = fresh(edit, "spin");
	const call = `${use(edit, "unfold")}${facts.returns || completes ? "" : "<never>"}(() => ${name}(${step.initial}))`;
	const declaration = `const ${name} = (${step.params}): ${type} => {${step.body}\n};`;
	const rewritten = step.body.includes("\u0000") ? declaration.replaceAll("\u0000", name) : declaration;
	return `${rewritten}\n${facts.returns ? conclude(edit, ctx, facts, call, completes) : `${call};`}`;
}

function emitLoop(edit: Edit, loop: ts.IterationStatement, ctx: Ctx): string {
	const facts = analyze(loop);
	if (ts.isForOfStatement(loop) && facts.yields && !facts.returns) {
		const delegated = delegation(edit, loop, ctx);
		if (delegated) return delegated;
	}
	if (declaresVar(loop)) return manual(edit, loop, ctx, "declares a function-scoped var");
	if (loopInHeader(loop)) return manual(edit, loop, ctx, "has a loop inside its header");
	if (facts.yields) return manual(edit, loop, ctx, "yields");
	// `for…in` skips a key deleted before it is reached; a walk over the keys taken up front does not.
	if (ts.isForInStatement(loop) && deletes(loop.statement)) return manual(edit, loop, ctx, "deletes during for…in");
	// A walk marks idle microtasks after its last check, so a producer in that gap would never restart the drain.
	if (facts.awaits && followedBy(loop, next => marksIdle(edit, next))) {
		return manual(edit, loop, ctx, "marks itself idle; use drain()");
	}
	if (facts.awaits && claimsAfter(edit, loop)) {
		return manual(edit, loop, ctx, "claims or resets what its exit check reads; rewrite by hand");
	}
	if (facts.labels) return manual(edit, loop, ctx, "uses labels");
	const asynchronous = facts.awaits ? "await " : "";
	const inside: Ctx = { inCallback: true, breaks: true, continues: true };
	const annotation = returnAnnotation(edit, loop);
	const suffix = facts.awaits ? "Async" : "";

	if (ts.isForOfStatement(loop) || ts.isForInStatement(loop)) {
		const initializer = loop.initializer;
		let params: string;
		let prefix = "";
		if (ts.isVariableDeclarationList(initializer)) {
			if (initializer.flags & ts.NodeFlags.Using) return manual(edit, loop, ctx, "disposes its binding");
			if (facts.bindingAwaits) return manual(edit, loop, ctx, "awaits in its binding");
			const declaration = initializer.declarations[0]!;
			const unread = ts.isIdentifier(declaration.name) && !references(loop.statement, declaration.name.text);
			params = unread
				? ""
				: textOf(edit, declaration.name) + (declaration.type ? `: ${textOf(edit, declaration.type)}` : "");
		} else {
			params = fresh(edit, "walkedItem");
			const assignment = `${textOf(edit, initializer)} = ${params}`;
			// A statement opening with `{` would parse as a block.
			prefix = assignment.startsWith("{") ? `\n(${assignment});` : `\n${assignment};`;
		}
		const expression = emit(edit, loop.expression, ctx).trim();
		const items = ts.isForInStatement(loop) ? `${use(edit, "forInKeys")}(${expression})` : expression;
		const forAwait = ts.isForOfStatement(loop) && loop.awaitModifier !== undefined;
		const earlyExit = facts.returns || facts.breaks;
		const walker = forAwait ? "forAwait" : earlyExit ? `first${suffix}` : `each${suffix}`;
		let statements = statementsOf(edit, loop.statement, inside);
		// The binding is a parameter here, so a body that redeclares one of its names needs its own scope.
		if (params && ts.isVariableDeclarationList(initializer)) {
			const declared = bodyDeclarations(loop.statement);
			if (boundNames(initializer.declarations[0]!.name).some(name => declared.has(name))) {
				statements = `\n{${statements}\n}`;
			}
		}
		const body = callback(edit, facts, annotation, { params, body: prefix + statements });
		edit.converted++;
		const call = `${asynchronous}${use(edit, walker)}(${items}, ${body})`;
		return conclude(edit, ctx, facts, call, true);
	}

	if (ts.isForStatement(loop)) return emitFor(edit, loop, ctx, facts, annotation);

	const condition = (loop as ts.WhileStatement | ts.DoStatement).expression;
	const atEnd = ts.isDoStatement(loop);
	if (atEnd && facts.continues) return manual(edit, loop, ctx, "do…while with continue");
	const forever = condition.kind === ts.SyntaxKind.TrueKeyword;
	const jumps = alwaysJumps(loop.statement);
	// A condition checked after a body that always jumps is never reached.
	const exits = !forever && !(atEnd && jumps);
	const stops: Facts = { ...facts, breaks: facts.breaks || exits };
	const type = facts.awaits || holdsTurn(loop.statement) ? undefined : spinType(edit, stops, annotation, stops.breaks);
	const budget = type === undefined ? "" : fresh(edit, "budget");
	// "\u0000" stands for the recursive step's name, chosen when the step is assembled.
	const again = `return ${budget} === 0 ? undefined : \u0000(${budget} - 1);`;
	let statements = statementsOf(edit, loop.statement, type === undefined ? inside : { ...inside, again });
	if (exits && mentions(condition, bodyDeclarations(loop.statement))) statements = `\n{${statements}\n}`;
	const guard = !exits ? "" : `\nif (${negate(edit, condition)}) return ${use(edit, "BREAK")};`;
	const combined = atEnd ? statements + guard : guard + statements;
	edit.converted++;
	// The walk stops by `break` or by the condition, both as BREAK.
	if (type !== undefined) {
		const body = `${combined}${jumps ? "" : `\n${again}`}`;
		return wrap(spin(edit, ctx, stops, type, stops.breaks, budgeted(budget, body)));
	}
	const generic = !facts.returns && !stops.breaks ? "<never>" : "";
	const call = `${asynchronous}${use(edit, `unfold${suffix}`)}${generic}(${callback(edit, stops, annotation, { params: "", body: combined })})`;
	const walked = facts.returns ? conclude(edit, ctx, stops, call, stops.breaks) : `${call};`;
	return facts.awaits && exits && !atEnd ? guarded(edit, condition, walked) : walked;
}

function emitFor(edit: Edit, loop: ts.ForStatement, ctx: Ctx, facts: Facts, annotation: string | undefined): string {
	const { initializer, condition, incrementor, statement } = loop;
	const inside: Ctx = { inCallback: true, breaks: true, continues: true };
	const suffix = facts.awaits ? "Async" : "";
	const asynchronous = facts.awaits ? "await " : "";
	const counter = condition ? counterOf(edit, loop) : undefined;
	// `continue` runs the header from inside the body's scope, where a redeclared name would hide it.
	const declaredInBody = bodyDeclarations(statement);
	const hidden = [condition, incrementor].some(node => node && mentions(node, declaredInBody));
	if (facts.continues && (hidden || (counter && declaredInBody.has(counter.name)))) {
		return manual(edit, loop, ctx, "redeclares a name its header uses and continues");
	}
	if (counter) {
		const test = textOf(edit, condition!);
		if (facts.awaits || holdsTurn(statement)) {
			edit.converted++;
			let statements = statementsOf(edit, statement, inside);
			// The counter is a parameter here, so a body that redeclares its name needs its own scope.
			if (bodyDeclarations(statement).has(counter.name)) statements = `\n{${statements}\n}`;
			const visit = callback(edit, facts, annotation, {
				params: references(statement, counter.name) ? counter.param : "",
				body: statements,
			});
			// A literal seed would pin the counter to its literal type.
			const reads = references(condition!, counter.name);
			const tested = reads ? counter.name : "()";
			// An awaiting walk is entered only when its first test passes, which needs the seed named first.
			const guard = facts.awaits && sideEffectFree(condition!) && sideEffectFree(initializer!);
			const seed = guard && reads ? counter.name : counter.seed;
			const call = `${asynchronous}${use(edit, `iterate${suffix}`)}(${seed} as ${counter.type}, ${tested} => ${test}, ${counter.name} => ${counter.next}, ${visit})`;
			const walked = conclude(edit, ctx, facts, call, true);
			if (!guard) return walked;
			const entered = guarded(edit, condition!, walked);
			return reads ? wrap(`const ${counter.param} = ${counter.seed};\n${entered}`) : entered;
		}
		const stops: Facts = { ...facts, breaks: true };
		const type = spinType(edit, stops, annotation, true);
		if (type !== undefined) {
			edit.converted++;
			const budget = fresh(edit, "budget");
			const cursor = fresh(edit, "cursor");
			const advance = `if (${budget} === 0) {\n${cursor} = ${counter.next};\nreturn;\n}\nreturn \u0000(${counter.next}, ${budget} - 1);`;
			// The counter is a parameter, so each turn has its own binding, as in `for (let …)`.
			let statements = statementsOf(edit, statement, { ...inside, again: `{\n${advance}\n}` });
			// The counter is a parameter and the header runs in the body's function, so a body that redeclares the
			// counter or a header name needs its own scope.
			if (hidden || declaredInBody.has(counter.name)) statements = `\n{${statements}\n}`;
			const tail = alwaysJumps(statement) ? "" : `\n${advance}`;
			const body = `\nif (${negate(edit, condition!)}) return ${use(edit, "BREAK")};${statements}${tail}`;
			// A body that never takes another turn needs neither the budget nor the cursor.
			if (!body.includes("\u0000")) {
				const read = references(condition!, counter.name) || references(statement, counter.name);
				const params = read ? counter.param : `_${counter.param}`;
				// The seed is passed inside unfold's synchronous arrow, so an awaiting one is evaluated first.
				const awaiting = initializer !== undefined && evaluatesAwait(initializer);
				const walkOnce = spin(edit, ctx, stops, type, true, {
					params,
					initial: awaiting ? cursor : counter.seed,
					body,
				});
				return wrap(awaiting ? `const ${cursor} = ${counter.seed};\n${walkOnce}` : walkOnce);
			}
			const walk = spin(edit, ctx, stops, type, true, {
				params: `${counter.param}, ${budget}: number`,
				initial: `${cursor}, ${SPIN}`,
				body,
			});
			return wrap(`let ${cursor} = ${counter.seed};\n${walk}`);
		}
	}
	const bindings = new Set<string>();
	if (initializer && ts.isVariableDeclarationList(initializer)) {
		walk(initializer, node => {
			if (ts.isVariableDeclaration(node)) {
				walk(node, part => {
					if (ts.isIdentifier(part)) bindings.add(part.text);
					return part !== node.initializer && part !== node.type;
				});
			}
			return true;
		});
		if (capturedByClosure(statement, bindings)) return manual(edit, loop, ctx, "closures capture the loop binding");
	}
	const update = incrementor ? `${textOf(edit, incrementor)};` : "";
	const stops: Facts = { ...facts, breaks: facts.breaks || condition !== undefined };
	const held = holdsTurn(statement);
	const type = facts.awaits || held ? undefined : spinType(edit, stops, annotation, stops.breaks);
	const budget = type === undefined ? "" : fresh(edit, "budget");
	const recurse = `return ${budget} === 0 ? undefined : \u0000(${budget} - 1);`;
	// An update after a body that always jumps would be dead code.
	const jumps = alwaysJumps(statement);
	// Under a `try` or `using`, the update runs at the start of the next turn, after the scope has closed.
	const started = held && update && (facts.continues || !jumps) ? fresh(edit, "started") : undefined;
	const again =
		type === undefined
			? update && !started
				? `{\n${update}\nreturn;\n}`
				: undefined
			: update
				? `{\n${update}\n${recurse}\n}`
				: recurse;
	let statements = statementsOf(edit, statement, { ...inside, again });
	const declared = bodyDeclarations(statement);
	if ((condition && mentions(condition, declared)) || (incrementor && mentions(incrementor, declared))) {
		statements = `\n{${statements}\n}`;
	}
	const advance = started ? `\nif (${started}) ${update}\nelse ${started} = true;` : "";
	const guard = advance + (condition ? `\nif (${negate(edit, condition)}) return ${use(edit, "BREAK")};` : "");
	edit.converted++;
	let walkStatement: string;
	if (type !== undefined) {
		const tail = jumps ? "" : `${update ? `\n${update}` : ""}\n${recurse}`;
		walkStatement = spin(edit, ctx, stops, type, stops.breaks, budgeted(budget, `${guard}${statements}${tail}`));
	} else {
		const generic = !facts.returns && !stops.breaks ? "<never>" : "";
		const body = callback(edit, stops, annotation, {
			params: "",
			body: `${guard}${statements}${update && !jumps && !started ? `\n${update}` : ""}`,
		});
		const call = `${asynchronous}${use(edit, `unfold${suffix}`)}${generic}(${body})`;
		walkStatement = facts.returns ? conclude(edit, ctx, stops, call, stops.breaks) : `${call};`;
		if (facts.awaits && condition) walkStatement = guarded(edit, condition, walkStatement);
		// Outside the guard: a `let` cannot be the body of an `if`.
		if (started) walkStatement = `let ${started} = false;\n${walkStatement}`;
	}
	if (!initializer) return wrap(walkStatement);
	const dropped = jumps && !facts.continues ? incrementor : undefined;
	return `{\n${initializerStatements(edit, loop, initializer, dropped)}\n${walkStatement}\n}`;
}

interface Counter {
	readonly name: string;
	readonly type: string;
	readonly param: string;
	readonly seed: string;
	readonly next: string;
}

/** Whether `node` shows a bigint: a literal, a `bigint` annotation or a `BigInt(…)` call. */
function mentionsBigInt(node: ts.Node): boolean {
	if (node.kind === ts.SyntaxKind.BigIntLiteral || node.kind === ts.SyntaxKind.BigIntKeyword) return true;
	if (ts.isIdentifier(node) && node.text === "BigInt") return true;
	return node.forEachChild(child => (mentionsBigInt(child) ? true : undefined)) === true;
}

/** Whether `node` can only be a number: a literal, a `.length`, a `Math` call, or arithmetic on one. */
function isNumber(node: ts.Expression): boolean {
	if (ts.isNumericLiteral(node)) return true;
	if (ts.isParenthesizedExpression(node)) return isNumber(node.expression);
	if (ts.isPrefixUnaryExpression(node)) {
		return node.operator === ts.SyntaxKind.MinusToken && isNumber(node.operand);
	}
	if (ts.isPropertyAccessExpression(node)) return node.name.text === "length" || node.name.text === "size";
	if (ts.isCallExpression(node)) {
		const callee = node.expression;
		if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression)) return false;
		return callee.expression.text === "Math";
	}
	if (!ts.isBinaryExpression(node)) return false;
	const operator = node.operatorToken.kind;
	// `+` also joins strings, so both sides must be numbers; the others reject a mixed bigint.
	if (operator === ts.SyntaxKind.PlusToken) return isNumber(node.left) && isNumber(node.right);
	const arithmetic = [ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.SlashToken];
	return arithmetic.includes(operator) && (isNumber(node.left) || isNumber(node.right));
}

/** `for (let i = a; …; i++)` with a numeric counter the body never assigns. */
function counterOf(edit: Edit, loop: ts.ForStatement): Counter | undefined {
	const { initializer, incrementor } = loop;
	if (!initializer || !incrementor || !ts.isVariableDeclarationList(initializer)) return undefined;
	if (initializer.declarations.length !== 1 || !(initializer.flags & ts.NodeFlags.BlockScoped)) return undefined;
	const declaration = initializer.declarations[0]!;
	if (!ts.isIdentifier(declaration.name) || !declaration.initializer) return undefined;
	const name = declaration.name.text;
	// `i + 1` is a type error on a bigint; the general rewrite keeps the update as written.
	if ([declaration, incrementor, loop.condition].some(node => node && mentionsBigInt(node))) return undefined;
	let next: string | undefined;
	if (
		(ts.isPrefixUnaryExpression(incrementor) || ts.isPostfixUnaryExpression(incrementor)) &&
		ts.isIdentifier(incrementor.operand) &&
		incrementor.operand.text === name
	) {
		if (incrementor.operator === ts.SyntaxKind.PlusPlusToken) next = `${name} + 1`;
		if (incrementor.operator === ts.SyntaxKind.MinusMinusToken) next = `${name} - 1`;
	} else if (
		ts.isBinaryExpression(incrementor) &&
		ts.isIdentifier(incrementor.left) &&
		incrementor.left.text === name &&
		(ts.isNumericLiteral(incrementor.right) || ts.isPropertyAccessExpression(incrementor.right))
	) {
		if (incrementor.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) {
			next = `${name} + ${textOf(edit, incrementor.right)}`;
		}
		if (incrementor.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken) {
			next = `${name} - ${textOf(edit, incrementor.right)}`;
		}
	}
	if (!next || assigns(loop.statement, name)) return undefined;
	// An unannotated seed of unknown type may be a bigint, which `i + 1` cannot advance.
	if (!declaration.type && !isNumber(declaration.initializer)) return undefined;
	const type = declaration.type ? textOf(edit, declaration.type) : "number";
	return {
		name,
		type,
		param: `${name}: ${type}`,
		seed: textOf(edit, declaration.initializer),
		next,
	};
}

/** `for (const x of xs) yield x;` becomes `yield* relay(xs);`, which keeps the loop's generator protocol. */
function delegation(edit: Edit, loop: ts.ForOfStatement, ctx: Ctx): string | undefined {
	const body = ts.isBlock(loop.statement) ? loop.statement.statements : [loop.statement];
	const only = body.length === 1 ? body[0] : undefined;
	const initializer = loop.initializer;
	if (!only || !ts.isExpressionStatement(only) || !ts.isVariableDeclarationList(initializer)) return undefined;
	// `yield*` would neither dispose a `using` binding nor keep a `var` in the enclosing function.
	if (initializer.flags & ts.NodeFlags.Using || !(initializer.flags & ts.NodeFlags.BlockScoped)) return undefined;
	const expression = only.expression;
	const name = initializer.declarations[0]?.name;
	if (!ts.isYieldExpression(expression) || expression.asteriskToken || !expression.expression) return undefined;
	if (!name || !ts.isIdentifier(name) || !ts.isIdentifier(expression.expression)) return undefined;
	if (expression.expression.text !== name.text) return undefined;
	edit.converted++;
	const relay = use(edit, loop.awaitModifier ? "relayAsync" : "relay");
	return `yield* ${relay}(${emit(edit, loop.expression, ctx).trim()});`;
}

interface Specifier {
	readonly name: string;
	readonly as: string;
	readonly type: boolean;
}

/** The kernel import: the specifiers it `already` had, as written, joined with the rewrite's names. */
function importLine(edit: Edit, already: readonly Specifier[] = []): string {
	const specifiers = new Map<string, Specifier>();
	const add = (specifier: Specifier): void => {
		const key = `${specifier.name} ${specifier.as}`;
		const type = specifier.type && (specifiers.get(key)?.type ?? true);
		specifiers.set(key, { ...specifier, type });
	};
	already.forEach(add);
	edit.types.forEach(name => add({ name, as: local(edit, name), type: true }));
	edit.used.forEach(name => add({ name, as: local(edit, name), type: false }));
	const order = (a: Specifier, b: Specifier): number =>
		Number(b.type) - Number(a.type) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
	const text = [...specifiers.values()]
		.sort(order)
		.map(({ name, as, type }) => `${type ? "type " : ""}${name}${as === name ? "" : ` as ${as}`}`);
	return `import { ${text.join(", ")} } from "${KERNEL}";`;
}

/** `output` with the kernel imports merged into the file's import block. */
function withImports(edit: Edit, output: string): string {
	if (edit.used.size === 0 && edit.types.size === 0) return output;
	const parsed = ts.createSourceFile(edit.file, output, ts.ScriptTarget.Latest, true);
	const imports = parsed.statements.filter(ts.isImportDeclaration);
	const existing = imports.find(isKernelImport);
	const clause = existing?.importClause;
	if (existing && clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
		const already = clause.namedBindings.elements.map(element => ({
			name: (element.propertyName ?? element.name).text,
			as: element.name.text,
			type: clause.isTypeOnly || element.isTypeOnly,
		}));
		return output.slice(0, existing.getStart(parsed)) + importLine(edit, already) + output.slice(existing.end);
	}
	const anchor = imports.at(-1);
	if (anchor) return `${output.slice(0, anchor.end)}\n${importLine(edit)}${output.slice(anchor.end)}`;
	const first = parsed.statements[0];
	const at = first ? first.getStart(parsed) : output.length;
	return `${output.slice(0, at)}${importLine(edit)}\n\n${output.slice(at)}`;
}

export interface Result {
	readonly output: string;
	readonly converted: number;
	readonly manual: readonly string[];
}

/** Rewrites every loop in one source text. */
export function transform(file: string, text: string): Result {
	const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
	const edit: Edit = {
		file,
		source,
		text,
		used: new Set(),
		types: new Set(),
		declared: declaredNames(source),
		names: new Set(),
		manual: [],
		converted: 0,
		counter: 0,
	};
	const body = emit(edit, source, TOP);
	const output = edit.converted > 0 ? withImports(edit, text.slice(0, source.pos) + body) : text;
	return { output, converted: edit.converted, manual: edit.manual };
}

async function main(args: readonly string[]): Promise<void> {
	const dryRun = args.includes("--dry-run");
	const patterns = args.filter(arg => !arg.startsWith("--"));
	const files = new Set<string>();
	await Promise.all(
		(patterns.length > 0 ? patterns : [DEFAULT_GLOB]).map(async pattern => {
			const relative = path.relative(ROOT, path.resolve(pattern)) || ".";
			if (!pattern.includes("*") && (await Bun.file(path.join(ROOT, relative)).exists())) {
				files.add(relative);
				return;
			}
			const glob = new Bun.Glob(pattern.includes("*") ? relative : `${relative}/**/*.{ts,tsx}`);
			(await Array.fromAsync(glob.scan({ cwd: ROOT }))).forEach(file => files.add(file));
		}),
	);
	let converted = 0;
	const manual: string[] = [];
	const changed: string[] = [];
	await Promise.all(
		[...files]
			.filter(file => !EXCLUDED.test(file))
			.sort()
			.map(async file => {
				const absolute = path.join(ROOT, file);
				const text = await Bun.file(absolute).text();
				if (!/\b(for|while|do)\b/.test(text)) return;
				const result = transform(file, text);
				manual.push(...result.manual);
				converted += result.converted;
				if (result.output === text) return;
				changed.push(file);
				if (!dryRun) await Bun.write(absolute, result.output);
				else if (patterns.length > 0) process.stdout.write(`--- ${file}\n${result.output}\n`);
			}),
	);
	process.stderr.write(
		`${dryRun ? "would convert" : "converted"} ${converted} loops in ${changed.length} files; ${manual.length} need a hand rewrite\n`,
	);
	if (manual.length > 0) process.stderr.write(`${manual.sort().join("\n")}\n`);
}

if (import.meta.main) await main(process.argv.slice(2));
