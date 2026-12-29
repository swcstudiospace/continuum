/**
 * Event delivery shared by both backends: locating a node in a surface and
 * bubbling events up from it.
 */
import type { KeyEvent, PasteEvent, UiEvent } from "./events";
import type { UiNode } from "./node";
import { type Break, type Returned, BREAK, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/**
 * The nodes from a region root down to `target` (inclusive), searching
 * `roots` depth-first; empty when `target` is not in the tree.
 */
export function pathTo(roots: readonly UiNode[], target: UiNode): UiNode[] {
	const path: UiNode[] = [];
	const visit = (node: UiNode): boolean => {
		path.push(node);
		if (node === target) return true;
		{
			const walked = first(node.children(), (child): Returned<boolean> | undefined => {
				if (visit(child)) return returning(true);
			});
			if (walked) return walked.value;
		}
		path.pop();
		return false;
	};
	{
		const walked1 = first(roots, (root): Returned<UiNode[]> | undefined => {
			if (visit(root)) return returning(path);
		});
		if (walked1) return walked1.value;
	}
	return [];
}

/** `node`'s keypath below the first node of `path` (`key` or child index per level, joined by `/`). */
export function keypathOf(path: readonly UiNode[]): string {
	const segments: string[] = [];
	{
		let cursor = 1;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < path.length)) return BREAK;
			const node = path[i]!;
			const key = node.key();
			segments.push(key ?? String(path[i - 1]!.children().indexOf(node)));

			if (budget === 0) {
				cursor = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return segments.join("/");
}

/** Call `node`'s handler for `event`; true when it had one. */
function deliver(node: UiNode, event: UiEvent): boolean {
	const h = node.handlers;
	switch (event.type) {
		case "toggle":
			if (h.onToggle) return (h.onToggle(event.collapsed, event), true);
			break;
		case "select":
			if (h.onSelect) return (h.onSelect(event.item, event), true);
			break;
		case "activate":
			if (h.onActivate) return (h.onActivate(event.item, event), true);
			break;
		case "range":
			if (h.onRange) return (h.onRange(event.from, event.to, event), true);
			break;
		case "action":
			if (h.onAction) return (h.onAction(event.act, event), true);
			break;
		case "change":
			if (h.onChange) return (h.onChange(event), true);
			break;
		case "edit":
			if (h.onEdit) return (h.onEdit(event), true);
			break;
		case "undo":
			if (h.onUndo) return (h.onUndo(event), true);
			break;
		case "send":
			if (h.onSend) return (h.onSend(event.text, event), true);
			break;
		case "hold":
			if (h.onHold) return (h.onHold(event), true);
			break;
		case "focus":
			if (h.onFocus) return (h.onFocus(event), true);
			break;
	}
	if (h.onEvent) return (h.onEvent(event), true);
	return false;
}

/**
 * Deliver `event` to the last node of `path` or, DOM-style, the nearest
 * ancestor with a handler for its type. Returns whether a node handled it.
 */
export function bubbleEvent(path: readonly UiNode[], event: UiEvent): boolean {
	{
		let cursor2 = path.length - 1;
		const spin2 = (i: number, budget2: number): Returned<boolean> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			if (deliver(path[i]!, event)) return returning(true);
			if (budget2 === 0) {
				cursor2 = i - 1;
				return;
			}
			return spin2(i - 1, budget2 - 1);
		};
		{
			const walked2 = unfold(() => spin2(cursor2, 64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return false;
}

/** Offer `key` to `onKey` handlers from the last node of `path` upward; true once one returns true. */
export function bubbleKey(path: readonly UiNode[], key: KeyEvent): boolean {
	{
		let cursor3 = path.length - 1;
		const spin3 = (i: number, budget3: number): Returned<boolean> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			if (path[i]!.handlers.onKey?.(key) === true) return returning(true);
			if (budget3 === 0) {
				cursor3 = i - 1;
				return;
			}
			return spin3(i - 1, budget3 - 1);
		};
		{
			const walked3 = unfold(() => spin3(cursor3, 64));
			if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
		}
	}
	return false;
}

/** Offer `paste` to `onPaste` handlers from the last node of `path` upward; true once one returns true. */
export function bubblePaste(path: readonly UiNode[], paste: PasteEvent): boolean {
	{
		let cursor4 = path.length - 1;
		const spin4 = (i: number, budget4: number): Returned<boolean> | Break | undefined => {
			if (!(i >= 0)) return BREAK;
			if (path[i]!.handlers.onPaste?.(paste) === true) return returning(true);
			if (budget4 === 0) {
				cursor4 = i - 1;
				return;
			}
			return spin4(i - 1, budget4 - 1);
		};
		{
			const walked4 = unfold(() => spin4(cursor4, 64));
			if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
		}
	}
	return false;
}
