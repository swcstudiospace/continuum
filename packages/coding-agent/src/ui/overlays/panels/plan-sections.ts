/** A plan's Markdown as sections: the preamble (level 0) and one per ATX heading outside code fences. */
import { stripInlineMarkdown } from "../../../plan-mode/plan-toc";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** One section of a plan; joining every section's `raw` gives the plan back. */
export interface PlanSection {
	/** 0 for the preamble, else the heading depth (1–6). */
	readonly level: number;
	/** The heading's text without inline Markdown ("" for the preamble). */
	readonly title: string;
	/** The section's source, its heading line and trailing blank lines included. */
	readonly raw: string;
}

const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** The sections of `text`; their sources joined give `text` back. */
export function parsePlanSections(text: string): PlanSection[] {
	const heads: { start: number; level: number; title: string }[] = [];
	let fence: string | undefined;
	let start = 0;
	each(text.split("\n"), line => {
		const run = FENCE.exec(line);
		if (fence) {
			// A closing fence repeats the opening character at least as many times, with nothing after it.
			if (run && run[1]![0] === fence[0] && run[1]!.length >= fence.length && run[2]!.trim() === "")
				fence = undefined;
		} else if (run) {
			fence = run[1];
		} else {
			const heading = HEADING.exec(line);
			if (heading) heads.push({ start, level: heading[1]!.length, title: stripInlineMarkdown(heading[2]!) });
		}
		start += line.length + 1;
	});
	const first = heads[0]?.start ?? text.length;
	const sections: PlanSection[] = first > 0 ? [{ level: 0, title: "", raw: text.slice(0, first) }] : [];
	heads.forEach(({ start, level, title }, i) => {
		sections.push({ level, title, raw: text.slice(start, heads[i + 1]?.start ?? text.length) });
	});
	return sections;
}

/** The sections' sources joined, ending in one newline (empty stays empty). */
export function joinPlanSections(sections: readonly PlanSection[]): string {
	const joined = sections.map(section => section.raw).join("");
	return joined === "" || joined.endsWith("\n") ? joined : `${joined}\n`;
}

/** Indices removed with section `index`: it and the deeper sections under it (none for the preamble). */
export function sectionDeletionSpan(sections: readonly PlanSection[], index: number): number[] {
	const target = sections[index];
	if (!target || target.level === 0) return [];
	const span = [index];
	{
		let cursor = index + 1;
		const spin = (next: number, budget: number): Break | undefined => {
			if (!(next < sections.length && sections[next]!.level > target.level)) return BREAK;
			span.push(next);
			if (budget === 0) {
				cursor = next + 1;
				return;
			}
			return spin(next + 1, budget - 1);
		};
		unfold(() => spin(cursor, 64));
	}
	return span;
}
