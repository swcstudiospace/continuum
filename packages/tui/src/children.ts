/**
 * Child resolution: JSX children → the list of nodes a parent holds.
 *
 * Arrays flatten; `false`/`null`/`undefined`/`true`/`""` drop out; strings
 * and numbers become `text` nodes. Each function child is a dynamic region
 * with its own structural computed, so a change re-runs only that region
 * (recreating only the nodes it builds), never its siblings.
 */
import { UiNode } from "./node";
import { type Accessor, structural } from "./reactive";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

type Part = UiNode | Accessor<readonly UiNode[]>;

function sameNodes(a: readonly UiNode[], b: readonly UiNode[]): boolean {
	if (a.length !== b.length) return false;
	{
		let cursor = 0;
		const spin = (i: number, budget: number): Returned<boolean> | Break | undefined => {
			if (!(i < a.length)) return BREAK;
			if (a[i] !== b[i]) return returning(false);
			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return true;
}

const SAME_NODES = { equals: sameNodes };

function describe(value: unknown): string {
	if (typeof value === "function") return "function";
	if (typeof value === "object" && value !== null) return value.constructor?.name ?? "object";
	return typeof value;
}

/** Collect `value` into `out`; returns whether it held a dynamic region. */
function collect(value: unknown, out: Part[]): boolean {
	if (value === undefined || value === null || value === "" || typeof value === "boolean") return false;
	if (Array.isArray(value)) {
		let dynamic = false;
		each(value, item => {
			dynamic = collect(item, out) || dynamic;
		});
		return dynamic;
	}
	if (value instanceof UiNode) {
		out.push(value);
		return false;
	}
	if (typeof value === "string" || typeof value === "number") {
		out.push(new UiNode("text", { text: String(value) }));
		return false;
	}
	if (typeof value === "function") {
		const fn = value as () => unknown;
		out.push(
			structural(() => {
				const nodes: UiNode[] = [];
				flatten(fn(), nodes);
				return nodes;
			}, SAME_NODES),
		);
		return true;
	}
	throw new TypeError(`JSX: a ${describe(value)} cannot be a child node`);
}

/** Flatten `value` fully, reading dynamic regions, into `out`. */
function flatten(value: unknown, out: UiNode[]): void {
	const parts: Part[] = [];
	collect(value, parts);
	each(parts, part => {
		if (part instanceof UiNode) out.push(part);
		else out.push(...part());
	});
}

/** A parent's children as an accessor; the list keeps its identity while no region changed. */
export function resolveChildren(children: unknown): Accessor<readonly UiNode[]> {
	const parts: Part[] = [];
	if (!collect(children, parts)) {
		const fixed = parts as UiNode[];
		return () => fixed;
	}
	return structural(() => {
		const out: UiNode[] = [];
		each(parts, part => {
			if (part instanceof UiNode) out.push(part);
			else out.push(...part());
		});
		return out;
	}, SAME_NODES);
}
