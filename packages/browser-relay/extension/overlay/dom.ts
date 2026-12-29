/**
 * DOM helpers for the overlay. Everything is built with `createElement`, never markup strings, so a page's Trusted
 * Types policy can't refuse it.
 */

import { MARK_BOX, MARK_PATH, MARK_STROKE } from "@swcstudio/continuum-collab-web/src/components/shell/continuum-mark";
import { each, forInKeys } from "@swcstudio/continuum-kernel/unfold";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Create an HTML element with a class and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className: string,
	...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	node.append(...children);
	return node;
}

/** Create an SVG element with attributes and children. */
export function svg<K extends keyof SVGElementTagNameMap>(
	tag: K,
	attributes: Record<string, string>,
	...children: SVGElement[]
): SVGElementTagNameMap[K] {
	const node = document.createElementNS(SVG_NS, tag);
	each(forInKeys(attributes), (name) => { node.setAttribute(name, attributes[name]);
});
	node.append(...children);
	return node;
}

/** A 16×16 line icon in the current text color. */
export function icon(...shapes: SVGElement[]): SVGSVGElement {
	return svg(
		"svg",
		{
			class: "icon",
			viewBox: "0 0 16 16",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.5",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		},
		...shapes,
	);
}

let markCount = 0;

/**
 * The Continuum mark with its ember → pulse → iris gradient, cropped to the curve so it fills its box. Gradient ids
 * are unique within the shadow root.
 */
export function continuumMark(): SVGSVGElement {
	const id = `continuum-mark-${++markCount}`;
	const { x, y, width, height } = MARK_BOX;
	const stop = (offset: string, color: string) => svg("stop", { offset, "stop-color": color });
	return svg(
		"svg",
		{
			class: "mark",
			viewBox: `${x} ${y} ${width} ${height}`,
			fill: "none",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		},
		svg(
			"defs",
			{},
			svg(
				"linearGradient",
				{
					id,
					gradientUnits: "userSpaceOnUse",
					x1: `${x}`,
					y1: `${y}`,
					x2: `${x + width}`,
					y2: `${y + height}`,
				},
				stop("0", "#ffa53d"),
				stop(".5", "#ff5c7a"),
				stop("1", "#7a5cff"),
			),
		),
		svg("path", { stroke: `url(#${id})`, "stroke-width": `${MARK_STROKE}`, d: MARK_PATH }),
	);
}

/** Longest a wait for painted frames may take; rAF never fires in a tab that stops rendering mid-wait. */
const FRAME_WAIT_LIMIT_MS = 250;

/**
 * Resolve once `count` animation frames have been produced, so style changes made before the call are on screen.
 * A hidden tab paints nothing, so there it resolves on the next task.
 */
export function afterFrames(count: number): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	if (document.visibilityState === "hidden") {
		setTimeout(resolve, 0);
		return promise;
	}
	const step = (left: number): void => {
		if (left === 0) resolve();
		else requestAnimationFrame(() => step(left - 1));
	};
	step(count);
	setTimeout(resolve, FRAME_WAIT_LIMIT_MS);
	return promise;
}

/** Whether to place things directly instead of animating: reduced motion is on, or the tab isn't being painted. */
export function skipMotion(): boolean {
	return document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;
}
