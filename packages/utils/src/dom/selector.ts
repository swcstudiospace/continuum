import { type Document, type DocumentFragment, Element, Node } from "./core";
import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

interface AttributeTest {
	name: string;
	operator: string | undefined;
	value: string;
	ignoreCase: boolean;
}

type NthTest =
	| { kind: "odd" | "even" | "invalid" }
	| { kind: "index"; index: number }
	| { kind: "formula"; coefficient: number; offset: number };

interface PseudoTest {
	name: string;
	/** Compiled argument for `:not`, `:is`, `:where`. */
	list: SelectorList | null;
	nth: NthTest | null;
}

interface CompoundSelector {
	/** Lower-cased tag name, or null for any element. */
	tag: string | null;
	ids: string[];
	classes: string[];
	attributes: AttributeTest[];
	pseudos: PseudoTest[];
	/** Malformed or unsupported compounds never match. */
	invalid: boolean;
	/** Whether only `tag` (or nothing) constrains the compound. */
	bare: boolean;
}

interface ComplexSelector {
	compounds: CompoundSelector[];
	combinators: string[];
}

interface SelectorList {
	/** A bare `*` part matches every element. */
	universal: boolean;
	/** Bare tag parts, matched by `localName`. */
	tags: Set<string> | null;
	complexes: ComplexSelector[];
}

const SUPPORTED_PSEUDOS: Record<string, true> = {
	not: true,
	is: true,
	where: true,
	"first-child": true,
	"last-child": true,
	"only-child": true,
	empty: true,
	root: true,
	"nth-child": true,
	"first-of-type": true,
	"last-of-type": true,
};
const ATTRIBUTE_PATTERN =
	/^\s*([^\s~|^$*!=]+)\s*(?:(\^=|\$=|\*=|~=|\|=|=)\s*(?:(["'])(.*?)\3|([^\s]+))\s*([isIS])?)?\s*$/;
const IDENTIFIER_CHARACTER = /[a-zA-Z0-9_-]/;
const MAX_CACHED_SELECTORS = 512;
const compiledSelectors = new Map<string, SelectorList>();

function splitTopLevel(value: string, delimiter: string): string[] {
	const parts: string[] = [];
	let start = 0;
	let brackets = 0;
	let parentheses = 0;
	let quote = "";
	{
		let cursor = 0;
		const spin = (index: number, budget: number): Break | undefined => {
			if (!(index < value.length)) return BREAK;
			const character = value[index];
			if (quote) {
				if (character === quote && value[index - 1] !== "\\") quote = "";
				{
					if (budget === 0) {
						cursor = index + 1;
						return;
					}
					return spin(index + 1, budget - 1);
				}
			}
			if (character === '"' || character === "'") quote = character;
			else if (character === "[") brackets++;
			else if (character === "]") brackets--;
			else if (character === "(") parentheses++;
			else if (character === ")") parentheses--;
			else if (character === delimiter && brackets === 0 && parentheses === 0) {
				parts.push(value.slice(start, index).trim());
				start = index + 1;
			}

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	parts.push(value.slice(start).trim());
	return parts.filter(Boolean);
}

function splitComplex(selector: string): { simples: string[]; combinators: string[] } {
	const simples: string[] = [];
	const combinators: string[] = [];
	let current = "";
	let brackets = 0;
	let parentheses = 0;
	let quote = "";
	{
		let index = 0;
		const spin4 = (budget2: number): Break | undefined => {
			if (!(index < selector.length)) return BREAK;
			const character = selector[index];
			if (quote) {
				current += character;
				if (character === quote && selector[index - 1] !== "\\") quote = "";
				{
					index++;
					return budget2 === 0 ? undefined : spin4(budget2 - 1);
				}
			}
			if (character === '"' || character === "'") {
				quote = character;
				current += character;
				{
					index++;
					return budget2 === 0 ? undefined : spin4(budget2 - 1);
				}
			}
			if (character === "[") brackets++;
			else if (character === "]") brackets--;
			else if (character === "(") parentheses++;
			else if (character === ")") parentheses--;
			if (brackets || parentheses) {
				current += character;
				{
					index++;
					return budget2 === 0 ? undefined : spin4(budget2 - 1);
				}
			}
			if (character === ">" || character === "+" || character === "~") {
				if (current.trim()) simples.push(current.trim());
				current = "";
				combinators.push(character);
				{
					const spin2 = (budget3: number): Break | undefined => {
						if (!/\s/.test(selector[index + 1] ?? "")) return BREAK;
						index++;
						return budget3 === 0 ? undefined : spin2(budget3 - 1);
					};
					unfold(() => spin2(64));
				}
				{
					index++;
					return budget2 === 0 ? undefined : spin4(budget2 - 1);
				}
			}
			if (/\s/.test(character)) {
				{
					const spin3 = (budget4: number): Break | undefined => {
						if (!/\s/.test(selector[index + 1] ?? "")) return BREAK;
						index++;
						return budget4 === 0 ? undefined : spin3(budget4 - 1);
					};
					unfold(() => spin3(64));
				}
				const next = selector[index + 1];
				if (current.trim()) {
					simples.push(current.trim());
					current = "";
					if (next !== ">" && next !== "+" && next !== "~" && next !== undefined) combinators.push(" ");
				}
				{
					index++;
					return budget2 === 0 ? undefined : spin4(budget2 - 1);
				}
			}
			current += character;

			index++;
			return budget2 === 0 ? undefined : spin4(budget2 - 1);
		};
		unfold(() => spin4(64));
	}
	if (current.trim()) simples.push(current.trim());
	{
		const spin5 = (budget5: number): Break | undefined => {
			if (!(combinators.length >= simples.length)) return BREAK;
			combinators.pop();
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		unfold(() => spin5(64));
	}
	return { simples, combinators };
}

function readIdentifier(source: string, start: number): { value: string; end: number } {
	let value = "";
	let index = start;
	{
		const spin6 = (budget6: number): Break | undefined => {
			if (!(index < source.length)) return BREAK;
			const character = source[index];
			if (character === "\\" && index + 1 < source.length) {
				value += source[index + 1];
				index += 2;
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			}
			if (!IDENTIFIER_CHARACTER.test(character)) return BREAK;
			value += character;
			index++;

			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		unfold(() => spin6(64));
	}
	return { value, end: index };
}

function findClosing(source: string, start: number, opener: string, closer: string): number {
	let depth = 1;
	let quote = "";
	{
		let cursor2 = start + 1;
		const spin7 = (index: number, budget7: number): Returned<number> | Break | undefined => {
			if (!(index < source.length)) return BREAK;
			const character = source[index];
			if (quote) {
				if (character === quote && source[index - 1] !== "\\") quote = "";
			} else if (character === '"' || character === "'") quote = character;
			else if (character === opener) depth++;
			else if (character === closer && --depth === 0) return returning(index);

			if (budget7 === 0) {
				cursor2 = index + 1;
				return;
			}
			return spin7(index + 1, budget7 - 1);
		};
		{
			const walked = unfold(() => spin7(cursor2, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return source.length - 1;
}

function compileAttribute(expression: string): AttributeTest | null {
	const match = ATTRIBUTE_PATTERN.exec(expression);
	if (!match) return null;
	const [, name, operator, , quotedValue, bareValue, flag] = match;
	const ignoreCase = flag?.toLowerCase() === "i";
	const value = (quotedValue ?? bareValue ?? "").replace(/\\(.)/g, "$1");
	return { name, operator, value: ignoreCase ? value.toLowerCase() : value, ignoreCase };
}

function compileNth(expression: string): NthTest {
	const normalized = expression.trim().toLowerCase().replace(/\s+/g, "");
	if (normalized === "odd" || normalized === "even") return { kind: normalized };
	if (/^[+-]?\d+$/.test(normalized)) return { kind: "index", index: Number(normalized) };
	const match = /^([+-]?\d*)n([+-]\d+)?$/.exec(normalized);
	if (!match) return { kind: "invalid" };
	const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
	return { kind: "formula", coefficient, offset: Number(match[2] ?? 0) };
}

function compilePseudo(name: string, argument: string | undefined): PseudoTest | null {
	if (!SUPPORTED_PSEUDOS[name]) return null;
	if (name === "not" || name === "is" || name === "where") {
		return argument === undefined ? null : { name, list: compileSelector(argument), nth: null };
	}
	if (name === "nth-child") return argument === undefined ? null : { name, list: null, nth: compileNth(argument) };
	return { name, list: null, nth: null };
}

function compileCompound(selector: string): CompoundSelector {
	const compound: CompoundSelector = {
		tag: null,
		ids: [],
		classes: [],
		attributes: [],
		pseudos: [],
		invalid: false,
		bare: false,
	};
	let index = 0;
	if (selector[index] === "*") index++;
	else if (/[a-zA-Z_]/.test(selector[index] ?? "")) {
		const tag = readIdentifier(selector, index);
		compound.tag = tag.value.toLowerCase();
		index = tag.end;
	}
	{
		const spin8 = (budget8: number): Break | undefined => {
			if (!(index < selector.length)) return BREAK;
			const marker = selector[index];
			if (marker === "#" || marker === ".") {
				const identifier = readIdentifier(selector, index + 1);
				if (!identifier.value) {
					compound.invalid = true;
					return BREAK;
				}
				(marker === "#" ? compound.ids : compound.classes).push(identifier.value);
				index = identifier.end;
				return budget8 === 0 ? undefined : spin8(budget8 - 1);
			}
			if (marker === "[") {
				const end = findClosing(selector, index, "[", "]");
				const attribute = compileAttribute(selector.slice(index + 1, end));
				if (!attribute) {
					compound.invalid = true;
					return BREAK;
				}
				compound.attributes.push(attribute);
				index = end + 1;
				return budget8 === 0 ? undefined : spin8(budget8 - 1);
			}
			if (marker === ":") {
				const identifier = readIdentifier(selector, index + 1);
				let argument: string | undefined;
				index = identifier.end;
				if (selector[index] === "(") {
					const end = findClosing(selector, index, "(", ")");
					argument = selector.slice(index + 1, end);
					index = end + 1;
				}
				const pseudo = compilePseudo(identifier.value.toLowerCase(), argument);
				if (!pseudo) {
					compound.invalid = true;
					return BREAK;
				}
				compound.pseudos.push(pseudo);
				return budget8 === 0 ? undefined : spin8(budget8 - 1);
			}
			compound.invalid = true;
			return BREAK;
		};
		unfold(() => spin8(64));
	}
	compound.bare =
		!compound.invalid &&
		compound.ids.length === 0 &&
		compound.classes.length === 0 &&
		compound.attributes.length === 0 &&
		compound.pseudos.length === 0;
	return compound;
}

function compileSelector(selector: string): SelectorList {
	const cached = compiledSelectors.get(selector);
	if (cached) return cached;
	const list: SelectorList = { universal: false, tags: null, complexes: [] };
	each(splitTopLevel(selector, ","), part => {
		const { simples, combinators } = splitComplex(part);
		if (!simples.length) return;
		const compounds = simples.map(compileCompound);
		const only = compounds[0];
		if (compounds.length === 1 && only.bare) {
			if (only.tag === null) list.universal = true;
			else (list.tags ??= new Set()).add(only.tag);
			return;
		}
		list.complexes.push({ compounds, combinators });
	});
	if (compiledSelectors.size >= MAX_CACHED_SELECTORS) compiledSelectors.clear();
	compiledSelectors.set(selector, list);
	return list;
}

function isWhitespace(code: number): boolean {
	return (
		code === 0x20 ||
		(code >= 0x09 && code <= 0x0d) ||
		code === 0xa0 ||
		code === 0x1680 ||
		(code >= 0x2000 && code <= 0x200a) ||
		code === 0x2028 ||
		code === 0x2029 ||
		code === 0x202f ||
		code === 0x205f ||
		code === 0x3000 ||
		code === 0xfeff
	);
}

/** Whether a whitespace-separated class string contains a token, without splitting it. */
export function hasClassToken(className: string, token: string): boolean {
	if (!token) return false;
	{
		let cursor3 = 0;
		const spin9 = (index: number, budget9: number): Returned<boolean> | Break | undefined => {
			if (!(index < token.length)) return BREAK;
			if (isWhitespace(token.charCodeAt(index))) return returning(false);
			if (budget9 === 0) {
				cursor3 = index + 1;
				return;
			}
			return spin9(index + 1, budget9 - 1);
		};
		{
			const walked1 = unfold(() => spin9(cursor3, 64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	let from = 0;
	{
		const spin10 = (budget10: number): Returned<boolean> | undefined => {
			const found = className.indexOf(token, from);
			if (found < 0) return returning(false);
			const end = found + token.length;
			if (
				(found === 0 || isWhitespace(className.charCodeAt(found - 1))) &&
				(end === className.length || isWhitespace(className.charCodeAt(end)))
			) {
				return returning(true);
			}
			from = found + 1;

			return budget10 === 0 ? undefined : spin10(budget10 - 1);
		};
		return unfold(() => spin10(64)).value;
	}
}

function matchAttribute(element: Element, test: AttributeTest): boolean {
	const actual = element.getAttribute(test.name);
	if (!test.operator) return actual !== null;
	if (actual === null) return false;
	const left = test.ignoreCase ? actual.toLowerCase() : actual;
	const right = test.value;
	switch (test.operator) {
		case "=":
			return left === right;
		case "^=":
			return left.startsWith(right);
		case "$=":
			return left.endsWith(right);
		case "*=":
			return left.includes(right);
		case "~=":
			return left.split(/\s+/).includes(right);
		case "|=":
			return left === right || left.startsWith(`${right}-`);
		default:
			return false;
	}
}

/** One-based position among element siblings, or 0 without a parent element. */
function elementIndex(element: Element): number {
	const parent = element.parentElement;
	if (!parent) return 0;
	let index = 0;
	{
		const walked2 = first(parent.childNodes, (sibling): Returned<number> | undefined => {
			if (!(sibling instanceof Element)) return;
			index++;
			if (sibling === element) return returning(index);
		});
		if (walked2) return walked2.value;
	}
	return 0;
}

function matchNth(element: Element, test: NthTest): boolean {
	if (test.kind === "invalid") return false;
	const index = elementIndex(element);
	switch (test.kind) {
		case "odd":
			return index % 2 === 1;
		case "even":
			return index % 2 === 0;
		case "index":
			return index === test.index;
		case "formula":
			return test.coefficient === 0
				? index === test.offset
				: (index - test.offset) / test.coefficient >= 0 &&
						Number.isInteger((index - test.offset) / test.coefficient);
	}
}

function hasSingleElementChild(parent: Element): boolean {
	let count = 0;
	{
		const walked3 = first(parent.childNodes, (child): Returned<boolean> | undefined => {
			if (child instanceof Element && ++count > 1) return returning(false);
		});
		if (walked3) return walked3.value;
	}
	return count === 1;
}

function matchPseudo(element: Element, pseudo: PseudoTest): boolean {
	switch (pseudo.name) {
		case "not":
			return !matchesList(element, pseudo.list as SelectorList);
		case "is":
		case "where":
			return matchesList(element, pseudo.list as SelectorList);
		case "first-child":
			return element.parentElement?.firstElementChild === element;
		case "last-child":
			return element.parentElement?.lastElementChild === element;
		case "only-child": {
			const parent = element.parentElement;
			return parent !== null && hasSingleElementChild(parent);
		}
		case "empty":
			return (
				!element.hasChildNodes() ||
				element.childNodes.every(child => child.nodeType === Node.COMMENT_NODE || child.textContent === "")
			);
		case "root":
			return element.ownerDocument?.documentElement === element;
		case "nth-child":
			return matchNth(element, pseudo.nth as NthTest);
		case "first-of-type": {
			{
				let sibling = element.previousElementSibling;
				const spin11 = (budget11: number): Returned<boolean> | Break | undefined => {
					if (!sibling) return BREAK;
					if (sibling.tagName === element.tagName) return returning(false);

					sibling = sibling.previousElementSibling;
					return budget11 === 0 ? undefined : spin11(budget11 - 1);
				};
				{
					const walked4 = unfold(() => spin11(64));
					if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
				}
			}
			return true;
		}
		case "last-of-type": {
			{
				let sibling = element.nextElementSibling;
				const spin12 = (budget12: number): Returned<boolean> | Break | undefined => {
					if (!sibling) return BREAK;
					if (sibling.tagName === element.tagName) return returning(false);

					sibling = sibling.nextElementSibling;
					return budget12 === 0 ? undefined : spin12(budget12 - 1);
				};
				{
					const walked5 = unfold(() => spin12(64));
					if (walked5 !== undefined && walked5 !== BREAK) return walked5.value;
				}
			}
			return true;
		}
		default:
			return false;
	}
}

function matchCompound(element: Element, compound: CompoundSelector): boolean {
	if (compound.invalid) return false;
	if (compound.tag !== null && element.localName !== compound.tag) return false;
	if (compound.bare) return true;
	{
		const walked6 = first(compound.ids, (id): Returned<boolean> | undefined => {
			if (element.id !== id) return returning(false);
		});
		if (walked6) return walked6.value;
	}
	if (compound.classes.length) {
		const className = element.className;
		{
			const walked7 = first(compound.classes, (token): Returned<boolean> | undefined => {
				if (!hasClassToken(className, token)) return returning(false);
			});
			if (walked7) return walked7.value;
		}
	}
	{
		const walked8 = first(compound.attributes, (attribute): Returned<boolean> | undefined => {
			if (!matchAttribute(element, attribute)) return returning(false);
		});
		if (walked8) return walked8.value;
	}
	{
		const walked9 = first(compound.pseudos, (pseudo): Returned<boolean> | undefined => {
			if (!matchPseudo(element, pseudo)) return returning(false);
		});
		if (walked9) return walked9.value;
	}
	return true;
}

function matchComplexAt(element: Element, complex: ComplexSelector, index: number): boolean {
	if (!matchCompound(element, complex.compounds[index])) return false;
	if (index === 0) return true;
	const combinator = complex.combinators[index - 1] ?? " ";
	if (combinator === ">")
		return element.parentElement !== null && matchComplexAt(element.parentElement, complex, index - 1);
	if (combinator === "+") {
		const previous = element.previousElementSibling;
		return previous !== null && matchComplexAt(previous, complex, index - 1);
	}
	if (combinator === "~") {
		{
			let sibling = element.previousElementSibling;
			const spin13 = (budget13: number): Returned<boolean> | Break | undefined => {
				if (!sibling) return BREAK;
				if (matchComplexAt(sibling, complex, index - 1)) return returning(true);

				sibling = sibling.previousElementSibling;
				return budget13 === 0 ? undefined : spin13(budget13 - 1);
			};
			{
				const walked10 = unfold(() => spin13(64));
				if (walked10 !== undefined && walked10 !== BREAK) return walked10.value;
			}
		}
		return false;
	}
	{
		let ancestor = element.parentElement;
		const spin14 = (budget14: number): Returned<boolean> | Break | undefined => {
			if (!ancestor) return BREAK;
			if (matchComplexAt(ancestor, complex, index - 1)) return returning(true);

			ancestor = ancestor.parentElement;
			return budget14 === 0 ? undefined : spin14(budget14 - 1);
		};
		{
			const walked11 = unfold(() => spin14(64));
			if (walked11 !== undefined && walked11 !== BREAK) return walked11.value;
		}
	}
	return false;
}

function matchesList(element: Element, list: SelectorList): boolean {
	if (list.universal) return true;
	if (list.tags?.has(element.localName)) return true;
	{
		const walked12 = first(list.complexes, (complex): Returned<boolean> | undefined => {
			if (matchComplexAt(element, complex, complex.compounds.length - 1)) return returning(true);
		});
		if (walked12) return walked12.value;
	}
	return false;
}

function collectMatches(nodes: Node[], list: SelectorList, result: Element[]): void {
	{
		let cursor4 = 0;
		const spin15 = (index: number, budget15: number): Break | undefined => {
			if (!(index < nodes.length)) return BREAK;
			const node = nodes[index];
			if (node instanceof Element && matchesList(node, list)) result.push(node);
			if (node.hasChildNodes()) collectMatches(node.childNodes, list, result);

			if (budget15 === 0) {
				cursor4 = index + 1;
				return;
			}
			return spin15(index + 1, budget15 - 1);
		};
		unfold(() => spin15(cursor4, 64));
	}
}

function findMatch(nodes: Node[], list: SelectorList): Element | null {
	{
		let cursor5 = 0;
		const spin16 = (index: number, budget16: number): Returned<Element | null> | Break | undefined => {
			if (!(index < nodes.length)) return BREAK;
			const node = nodes[index];
			if (node instanceof Element && matchesList(node, list)) return returning(node);
			if (node.hasChildNodes()) {
				const found = findMatch(node.childNodes, list);
				if (found) return returning(found);
			}

			if (budget16 === 0) {
				cursor5 = index + 1;
				return;
			}
			return spin16(index + 1, budget16 - 1);
		};
		{
			const walked13 = unfold(() => spin16(cursor5, 64));
			if (walked13 !== undefined && walked13 !== BREAK) return walked13.value;
		}
	}
	return null;
}

/** Whether an element matches a CSS selector list. */
export function matchesSelector(element: Element, selector: string): boolean {
	return matchesList(element, compileSelector(selector));
}

/** Nearest inclusive ancestor of an element matching a CSS selector list. */
export function closestMatching(element: Element, selector: string): Element | null {
	const list = compileSelector(selector);
	{
		let current: Element | null = element;
		const spin17 = (budget17: number): Returned<Element | null> | Break | undefined => {
			if (!current) return BREAK;
			if (matchesList(current, list)) return returning(current);

			current = current.parentElement;
			return budget17 === 0 ? undefined : spin17(budget17 - 1);
		};
		{
			const walked14 = unfold(() => spin17(64));
			if (walked14 !== undefined && walked14 !== BREAK) return walked14.value;
		}
	}
	return null;
}

/** Query descendants of a node in document order. */
export function querySelectorAllFrom(
	root: Document | DocumentFragment | Element,
	selector: string,
	_includeRoot: boolean,
): Element[] {
	const result: Element[] = [];
	if (root.hasChildNodes()) collectMatches(root.childNodes, compileSelector(selector), result);
	return result;
}

/** First descendant of a node in document order matching a selector, stopping at the first match. */
export function querySelectorFrom(root: Document | DocumentFragment | Element, selector: string): Element | null {
	return root.hasChildNodes() ? findMatch(root.childNodes, compileSelector(selector)) : null;
}
