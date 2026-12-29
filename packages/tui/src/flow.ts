/**
 * Control flow: conditional and list regions.
 *
 * Each returns a dynamic region (an accessor) the parent resolves in place.
 * Static JSX children are evaluated before the control-flow element runs, so
 * they are created once and kept across toggles; pass a function child to
 * create the branch only while it shows (and afresh each time it shows).
 */
import {
	type Accessor,
	createRoot,
	isAccessor,
	onCleanup,
	type Reactive,
	read,
	signal,
	structural,
	untrack,
} from "./reactive";
import { jsx } from "./element";
import type { JSXNode } from "./types";
import { type Break, BREAK, each as eachKernel, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** A child that is either a node, or a function building it from the narrowed value. */
type Branch<T> = JSXNode | ((value: T) => JSXNode);

function isBuilder<T>(branch: Branch<T>): branch is (value: T) => JSXNode {
	return typeof branch === "function" && branch.length > 0;
}

/** `children` while `when` is truthy, else `fallback`. A builder child receives the truthy value. */
export function Show<T>(props: {
	when: Reactive<T | undefined | null | false | 0 | "">;
	fallback?: JSXNode;
	children: Branch<NonNullable<T>>;
}): JSXNode {
	const children = props.children;
	const builder = isBuilder(children);
	const value = structural(() => read(props.when), builder ? undefined : { equals: (a, b) => !a === !b });
	return () => {
		const current = value();
		if (!current) return props.fallback;
		return builder ? untrack(() => children(current as NonNullable<T>)) : children;
	};
}

/** One branch of a {@link Switch}. */
export interface MatchCase {
	readonly when: Accessor<unknown>;
	readonly children: Branch<unknown>;
}

const kMatch = Symbol("jsx.match");

interface MatchElement extends MatchCase {
	readonly [kMatch]: true;
}

/** A {@link Switch} branch: shown when it is the first whose `when` is truthy. */
export function Match<T>(props: {
	when: Reactive<T | undefined | null | false | 0 | "">;
	children: Branch<NonNullable<T>>;
}): JSXNode {
	const element: MatchElement = {
		[kMatch]: true,
		when: () => read(props.when),
		children: props.children as Branch<unknown>,
	};
	// A Match only means something inside a Switch, which reads it as a case.
	return element as unknown as JSXNode;
}

function isMatch(value: unknown): value is MatchElement {
	return typeof value === "object" && value !== null && kMatch in value;
}

/** The first {@link Match} whose `when` is truthy, else `fallback`. */
export function Switch(props: { fallback?: JSXNode; children: JSXNode }): JSXNode {
	const cases = (Array.isArray(props.children) ? props.children.flat(Infinity) : [props.children]).filter(isMatch);
	const selected = structural(
		() => {
			{
				let i = 0;
				{
					const walked = unfold(() => {
						if (!(i < cases.length)) return BREAK;
						const value = cases[i]!.when();
						if (value) return returning({ index: i, value });

						i++;
					});
					if (walked !== undefined && walked !== BREAK) return walked.value;
				}
			}
			return { index: -1, value: undefined };
		},
		{
			equals: (a, b) =>
				a.index === b.index && (a.index === -1 || !isBuilder(cases[a.index]!.children) || a.value === b.value),
		},
	);
	return () => {
		const { index, value } = selected();
		if (index === -1) return props.fallback;
		const branch = cases[index]!.children;
		return isBuilder(branch) ? untrack(() => branch(value)) : branch;
	};
}

interface Mapped<T> {
	item: T;
	node: JSXNode;
	index: (value: number) => void;
	dispose: () => void;
}

function stable(node: JSXNode): JSXNode {
	return typeof node === "function" ? structural(node) : node;
}

/**
 * One child per item, keyed by item identity: an item that stays keeps its
 * node (only its index updates), a new item is mapped once, a removed one is
 * disposed.
 */
export function For<T>(props: {
	each: Reactive<readonly T[] | undefined | null>;
	fallback?: JSXNode;
	children: (item: T, index: Accessor<number>) => JSXNode;
}): JSXNode {
	let entries: Mapped<T>[] = [];
	onCleanup(() => {
		eachKernel(entries, entry => {
			entry.dispose();
		});
		entries = [];
	});
	const mapped = structural(() => {
		const items = read(props.each) ?? [];
		return untrack(() => {
			const pool = new Map<T, Mapped<T>[]>();
			eachKernel(entries, entry => {
				const list = pool.get(entry.item);
				if (list) list.push(entry);
				else pool.set(entry.item, [entry]);
			});
			const next: Mapped<T>[] = [];
			{
				let cursor = 0;
				const spin = (i: number, budget: number): Break | undefined => {
					if (!(i < items.length)) return BREAK;
					const item = items[i]!;
					const reused = pool.get(item)?.shift();
					if (reused) {
						reused.index(i);
						next.push(reused);
						{
							if (budget === 0) {
								cursor = i + 1;
								return;
							}
							return spin(i + 1, budget - 1);
						}
					}
					next.push(
						createRoot(dispose => {
							const index = signal(i);
							return { item, node: stable(props.children(item, index)), index: index.set, dispose };
						}),
					);

					if (budget === 0) {
						cursor = i + 1;
						return;
					}
					return spin(i + 1, budget - 1);
				};
				unfold(() => spin(cursor, 64));
			}
			eachKernel(pool.values(), list => {
				eachKernel(list, entry => {
					entry.dispose();
				});
			});
			entries = next;
			return next.map(entry => entry.node);
		});
	});
	return () => {
		const nodes = mapped();
		return nodes.length > 0 ? nodes : props.fallback;
	};
}

/**
 * One child per index: the node at an index stays while the list keeps that
 * length and its item accessor updates in place. For lists of values without
 * stable identity (strings, numbers, rebuilt records).
 */
export function Index<T>(props: {
	each: Reactive<readonly T[] | undefined | null>;
	fallback?: JSXNode;
	children: (item: Accessor<T>, index: number) => JSXNode;
}): JSXNode {
	let entries: { node: JSXNode; item: (value: T) => void; dispose: () => void }[] = [];
	onCleanup(() => {
		eachKernel(entries, entry => {
			entry.dispose();
		});
		entries = [];
	});
	const mapped = structural(() => {
		const items = read(props.each) ?? [];
		return untrack(() => {
			{
				let cursor2 = 0;
				const spin2 = (i: number, budget2: number): Break | undefined => {
					if (!(i < Math.min(items.length, entries.length))) return BREAK;
					entries[i]!.item(items[i]!);
					if (budget2 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin2(i + 1, budget2 - 1);
				};
				unfold(() => spin2(cursor2, 64));
			}
			eachKernel(entries.splice(items.length), entry => {
				entry.dispose();
			});
			{
				let cursor3 = entries.length;
				const spin3 = (i: number, budget3: number): Break | undefined => {
					if (!(i < items.length)) return BREAK;
					entries.push(
						createRoot(dispose => {
							const item = signal<T>(items[i]!);
							return { node: stable(props.children(item, i)), item: item.set, dispose };
						}),
					);

					if (budget3 === 0) {
						cursor3 = i + 1;
						return;
					}
					return spin3(i + 1, budget3 - 1);
				};
				unfold(() => spin3(cursor3, 64));
			}
			return entries.map(entry => entry.node);
		});
	});
	return () => {
		const nodes = mapped();
		return nodes.length > 0 ? nodes : props.fallback;
	};
}

/** An element type {@link Dynamic} can build. */
export type DynamicType<P> = ((props: P) => JSXNode) | string;

/**
 * The element `component` names (a component function or a node kind),
 * rebuilt whenever it changes; nothing while it is undefined. A changing
 * `component` must be a branded accessor (`signal`, `computed`, `derived`):
 * a bare function is the component itself.
 */
export function Dynamic<P extends object>(
	props: P & { component: DynamicType<P> | Accessor<DynamicType<P> | undefined> | undefined },
): JSXNode {
	const { component, ...rest } = props;
	const current = structural(() => (isAccessor(component) ? component() : component));
	return () => {
		const type = current();
		return type ? untrack(() => jsx(type, rest)) : null;
	};
}
