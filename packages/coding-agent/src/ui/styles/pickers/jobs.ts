/**
 * The jobs sheet in the terminal (`term.role = "continuum.jobs.sheet"`): a heading
 * with the running count, the job tree (`>` marks the selected job), then
 * the selected job's caption or command, its facts on one line, its widget
 * and the tail of the output it shows.
 */
import { type Block, defineRolePainter } from "@swcstudio/continuum-tui/term/paint";
import { replaceTabs, truncate, wrap } from "@swcstudio/continuum-tui/text/width";
import { jobTreeGuide, type JobTreePlace } from "../../../modes/view-model/overlays/job-tree";
import type { JobWidgetView } from "../../../tools/details/job-widget";
import { jobWidgetRows } from "../tools/jobs/widget";
import { termOf } from "../panels/common";
import { each } from "@swcstudio/continuum-kernel/unfold";

/** A job or subagent heading in the job tree. */
export type JobsTermRow = {
	readonly place: JobTreePlace;
	readonly label: string;
} & (
	| { readonly kind: "agent" }
	| { readonly kind: "job"; readonly status: string; readonly type: string; readonly age: string }
);

/** The selected job's facts. */
export interface JobsTermDetail {
	/** A task's caption (shown instead of a command). */
	readonly caption?: string;
	readonly command?: string;
	/** `cwd … · pid … · exit … · local://….log`. */
	readonly facts: string;
	readonly widget?: JobWidgetView;
	/** The shown output's text. */
	readonly output?: string;
}

/** The sheet's term facts. */
export type JobsSheetTerm = {
	readonly role: "continuum.jobs.sheet";
	readonly running: number;
	readonly rows: readonly JobsTermRow[];
	/** Index of the selected job, not counting headings (-1: none). */
	readonly selected: number;
	readonly detail?: JobsTermDetail;
};

/** Command lines shown before the count of the rest. */
const COMMAND_LINES = 12;
/** Output lines shown from its end. */
const OUTPUT_TAIL_LINES = 8;
/** Detail rows are indented under the list. */
const DETAIL_INDENT = "   ";
/** The widget never draws wider. */
const WIDGET_MAX_WIDTH = 80;

defineRolePainter("col", "continuum.jobs.sheet", (node, cx): Block => {
	const term = termOf<JobsSheetTerm>(node);
	const width = cx.width;
	const theme = cx.theme;
	const rows = [truncate(` Background jobs · ${term.running ?? 0} running`, width)];
	const entries = term.rows ?? [];
	if (entries.length === 0) {
		rows.push(truncate(" No background jobs", width));
		return { rows };
	}
	let jobIndex = 0;
	each(entries, entry => {
		const guide = jobTreeGuide(entry.place, theme.symbols);
		if (entry.kind === "agent") {
			rows.push(truncate(`  ${guide}${entry.label}`, width));
			return;
		}
		const marker = jobIndex++ === term.selected ? "> " : "  ";
		rows.push(truncate(`${marker}${guide}${entry.status}  ${entry.type} ${entry.age}  ${entry.label}`, width));
	});
	const detail = term.detail;
	if (!detail) return { rows };
	const inner = Math.max(1, width - DETAIL_INDENT.length);
	const indent = (line: string): string => truncate(`${DETAIL_INDENT}${line}`, width);
	if (detail.caption)
		each(wrap(detail.caption, inner), line => {
			rows.push(indent(theme.fg("muted", line)));
		});
	else if (detail.command !== undefined) {
		const lines = replaceTabs(detail.command).split("\n");
		each(lines.slice(0, COMMAND_LINES), line => {
			rows.push(indent(line));
		});
		if (lines.length > COMMAND_LINES) rows.push(indent(`… ${lines.length - COMMAND_LINES} more command lines`));
	}
	if (detail.facts) rows.push(indent(detail.facts));
	if (detail.widget)
		each(jobWidgetRows(theme, detail.widget, Math.min(inner, WIDGET_MAX_WIDTH)), line => {
			rows.push(indent(line));
		});
	const output = (detail.output ?? "").replace(/\n+$/, "");
	if (output)
		each(output.split("\n").slice(-OUTPUT_TAIL_LINES), line => {
			rows.push(indent(replaceTabs(line)));
		});
	return { rows };
});
