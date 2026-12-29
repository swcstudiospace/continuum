import { ToolError } from "../../tool-errors";
import type { Page } from "puppeteer-core";
import { puppeteerReactHost, type ReactPageEnvelope, requireReactHookResult } from "./devtools-hook";

/** Options controlling React component tree traversal. */
export interface ReactTreeOptions {
	maxDepth?: number;
	includeHost?: boolean;
}

/** A bounded React component entry with nested rendered children. */
export interface ReactTreeNode {
	id: number;
	name: string;
	type: string;
	key?: string;
	props: Record<string, unknown>;
	children: ReactTreeNode[];
}

/** Bounded details for one React fiber selected by its tree id. */
export interface ReactInspectResult {
	name: string;
	props: unknown;
	/** Class state, or one `{ index, kind, value }` entry per hook. */
	state?: unknown;
	/** Development-build source metadata. */
	source?: { fileName?: string; lineNumber?: number; columnNumber?: number; owner?: string };
	domSelector?: string;
}

/** Opens a page expression that bails with `{ missingHook: true }` unless the hook is installed. */
const HOOK_PRELUDE = `(() => {
	const hook = globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__;
	if (!hook || !hook.__continuumReact) return { missingHook: true };
	const internals = hook.__continuumReact;
	const chunk = new Array(1000).fill(0);
	const drain = step => {
		if (!chunk.some(step)) drain(step);
	};`;

const TREE_SOURCE_BODY = `
	const maxDepth = Number.isFinite(options.maxDepth) ? Math.max(0, Math.min(100, Math.floor(options.maxDepth))) : 20;
	const primitive = value => {
		if (value === null || typeof value === "boolean" || typeof value === "number") return value;
		if (typeof value === "string") return value.length > 160 ? value.slice(0, 157) + "..." : value;
		if (typeof value === "undefined") return "undefined";
		if (typeof value === "function") return "[Function]";
		if (Array.isArray(value)) return "[Array(" + value.length + ")]";
		return "[Object]";
	};
	const summarizeProps = props => {
		if (!props || typeof props !== "object") return {};
		const summary = {};
		const keys = Object.keys(props).filter(key => key !== "children");
		keys.slice(0, 20).forEach(key => {
			try { summary[key] = primitive(props[key]); } catch { summary[key] = "[Unavailable]"; }
		});
		if (keys.length > 20) summary["..."] = "truncated";
		return summary;
	};
	const value = [];
	const stack = [];
	// A task with children emits its node after the whole subtree, so ids are assigned in post-order.
	const step = () => {
		const task = stack.pop();
		if (!task) return true;
		const { fiber, depth, out, children } = task;
		if (children) {
			const name = internals.fiberName(fiber) || task.kind;
			const node = { id: internals.getFiberId(fiber), name, type: task.kind, props: summarizeProps(fiber.memoizedProps), children };
			if (fiber.key != null) node.key = String(fiber.key);
			out.push(node);
			return false;
		}
		if (task.withSiblings && fiber.sibling) stack.push({ fiber: fiber.sibling, depth, out, withSiblings: true });
		if (depth > maxDepth) return false;
		const kind = internals.fiberType(fiber);
		const internalWrapper = kind === "fragment" || kind === "mode" || kind === "offscreen";
		const include = fiber.tag !== 3 && fiber.tag !== 6 && !internalWrapper && (options.includeHost === true || kind !== "host");
		const childOut = include ? [] : out;
		if (include) stack.push({ fiber, kind, out, children: childOut });
		if (fiber.child) stack.push({ fiber: fiber.child, depth: include ? depth + 1 : depth, out: childOut, withSiblings: true });
		return false;
	};
	internals.roots.forEach(rendererRoots => {
		rendererRoots.forEach(root => {
			if (root && root.current) stack.push({ fiber: root.current, depth: 0, out: value });
			drain(step);
		});
	});
	return { value };
})()`;

const INSPECT_SOURCE_BODY = `
	if (!fiber) return { notFound: true };
	const bounded = (value, depth, seen) => {
		if (value === null || typeof value === "boolean" || typeof value === "number") return value;
		if (typeof value === "string") return value.length > 500 ? value.slice(0, 497) + "..." : value;
		if (typeof value === "undefined") return "undefined";
		if (typeof value === "bigint" || typeof value === "symbol") return String(value);
		if (typeof value === "function") return "[Function " + (value.name || "anonymous") + "]";
		if (typeof value !== "object") return String(value);
		if (depth >= 4) return Array.isArray(value) ? "[Array(" + value.length + ")]" : "[Object]";
		if (seen.has(value)) return "[Circular]";
		seen.add(value);
		if (Array.isArray(value)) {
			const result = value.slice(0, 20).map(item => bounded(item, depth + 1, seen));
			if (value.length > 20) result.push("... truncated");
			return result;
		}
		const result = {};
		const keys = Object.keys(value);
		keys.slice(0, 20).forEach(key => {
			try { result[key] = bounded(value[key], depth + 1, seen); } catch { result[key] = "[Unavailable]"; }
		});
		if (keys.length > 20) result["..."] = "truncated";
		return result;
	};
	const summarize = value => bounded(value, 0, new WeakSet());
	const hookKind = (name, hookNode) => {
		if (typeof name === "string" && name.length > 0) {
			const clean = name.startsWith("use") ? name.slice(3) : name;
			return clean || "Unknown";
		}
		const state = hookNode && hookNode.memoizedState;
		if (hookNode && hookNode.queue && typeof hookNode.queue.dispatch === "function") return "State";
		if (state && typeof state === "object" && "current" in state) return "Ref";
		if (state && typeof state === "object" && "create" in state && "deps" in state) return "Effect";
		if (Array.isArray(state) && state.length === 2 && Array.isArray(state[1])) return "Memo";
		return "Unknown";
	};
	const hooks = [];
	let hookNode = fiber.memoizedState;
	const debugTypes = Array.isArray(fiber._debugHookTypes) ? fiber._debugHookTypes : [];
	chunk.slice(0, 100).some((_, index) => {
		if (!hookNode) return true;
		hooks.push({ index, kind: hookKind(debugTypes[index], hookNode), value: summarize(hookNode.memoizedState) });
		hookNode = hookNode.next;
		return false;
	});
	const source = {};
	const debugSource = fiber._debugSource || {};
	[["fileName", "string"], ["lineNumber", "number"], ["columnNumber", "number"]].forEach(([key, type]) => {
		if (typeof debugSource[key] === type) source[key] = debugSource[key];
	});
	if (fiber._debugOwner) source.owner = internals.fiberName(fiber._debugOwner) || undefined;
	const firstHost = start => {
		const stack = start ? [start] : [];
		let found = null;
		drain(() => {
			const current = stack.pop();
			if (!current) return true;
			if (current.tag === 5 && current.stateNode instanceof Element) {
				found = current.stateNode;
				return true;
			}
			if (current.sibling) stack.push(current.sibling);
			if (current.child) stack.push(current.child);
			return false;
		});
		return found;
	};
	const selectorFor = element => {
		if (!element) return undefined;
		if (element.id) return "#" + CSS.escape(element.id);
		const parts = [];
		const climb = current => {
			if (!current || current.nodeType !== 1 || parts.length >= 6) return;
			let part = current.localName;
			const parent = current.parentElement;
			if (parent) {
				const sameTag = Array.from(parent.children).filter(child => child.localName === current.localName);
				if (sameTag.length > 1) part += ":nth-of-type(" + (sameTag.indexOf(current) + 1) + ")";
			}
			parts.unshift(part);
			climb(parent);
		};
		climb(element);
		return parts.join(" > ");
	};
	const kind = internals.fiberType(fiber);
	const value = { name: internals.fiberName(fiber) || kind, props: summarize(fiber.memoizedProps) };
	if (kind === "class") value.state = summarize(fiber.memoizedState);
	else if (hooks.length > 0) value.state = hooks;
	if (Object.keys(source).length > 0) value.source = source;
	const domSelector = selectorFor(firstHost(fiber));
	if (domSelector) value.domSelector = domSelector;
	return { value };
})()`;

/** Page expression walking every mounted fiber root; evaluates to a `ReactPageEnvelope<ReactTreeNode[]>`. */
export function reactTreeSource(options: ReactTreeOptions): string {
	const normalized: ReactTreeOptions = { maxDepth: options.maxDepth, includeHost: options.includeHost === true };
	return `${HOOK_PRELUDE}\n\tconst options = ${JSON.stringify(normalized)};${TREE_SOURCE_BODY}`;
}

/** Page expression inspecting fiber `id`; evaluates to a `ReactPageEnvelope<ReactInspectResult>`. Rejects non-positive-integer ids. */
export function reactInspectSource(id: number): string {
	if (!Number.isInteger(id) || id <= 0)
		throw new ToolError("tab.reactInspect(id) expects a positive integer fiber id");
	return `${HOOK_PRELUDE}\n\tconst fiber = internals.fibersById.get(${JSON.stringify(id)});${INSPECT_SOURCE_BODY}`;
}

/** Unwrap the page result of `reactInspectSource(id)`, mapping a missing fiber or hook to `ToolError`. */
export function reactInspectResult(envelope: unknown, id: number): ReactInspectResult {
	const result = envelope as ReactPageEnvelope<ReactInspectResult>;
	if (result.notFound) throw new ToolError(`React fiber ${id} was not found in the current commit`);
	return requireReactHookResult(result);
}

/** Walk every mounted React fiber root into a bounded nested component tree. */
export async function readReactTree(
	page: Page,
	options: ReactTreeOptions = {},
	signal?: AbortSignal,
): Promise<ReactTreeNode[]> {
	const result = await puppeteerReactHost(page).evaluate(reactTreeSource(options), signal);
	return requireReactHookResult(result as ReactPageEnvelope<ReactTreeNode[]>);
}

/** Inspect props, state, source, and host DOM location for one React fiber id. */
export async function inspectReactFiber(page: Page, id: number, signal?: AbortSignal): Promise<ReactInspectResult> {
	const source = reactInspectSource(id);
	return reactInspectResult(await puppeteerReactHost(page).evaluate(source, signal), id);
}
