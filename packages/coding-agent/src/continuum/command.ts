/** `/continuum`: the session's Cosmo graph, one line per tool call. */
import { type GraphNode, projectGraph } from "@swcstudio/continuum-kernel/cosmo/projection";
import { sanitizeText } from "@swcstudio/continuum-utils";
import type { SlashCommandSpec } from "../slash-commands/types";
import { transitionRecords } from "./journal";
import { cfgContinuumRecord } from "./settings";

const MAX_REASON = 120;

/** Recorded text comes from providers, tools and session files: no control sequence or bidi override reaches the terminal. */
function oneLine(text: string): string {
	return sanitizeText(text)
		.replace(/\p{Bidi_Control}/gu, "")
		.replace(/\s+/g, " ");
}

function graphLine(node: GraphNode): string {
	const reason =
		node.phase === "landed" || node.reason === undefined
			? undefined
			: // The cut may split a surrogate pair.
				oneLine(node.reason).slice(0, MAX_REASON).toWellFormed();
	return [
		node.phase.padEnd(8),
		oneLine(node.tool ?? "?"),
		oneLine(node.id),
		node.parent && `⤷ ${oneLine(node.parent)}`,
		node.effect,
		reason && `— ${reason}`,
	]
		.filter(Boolean)
		.join("  ");
}

export const BUILTIN_CONTINUUM_SLASH_COMMANDS: ReadonlyArray<SlashCommandSpec> = [
	{
		name: "continuum",
		icon: "branch",
		description: "Show the phase of every tool call in this session",
		handle: async (_command, runtime) => {
			const nodes = projectGraph(transitionRecords(runtime.sessionManager.getBranch()));
			const text =
				nodes.length > 0
					? nodes.map(graphLine).join("\n")
					: cfgContinuumRecord.get(runtime.settings)
						? "No tool calls recorded yet."
						: "No transitions recorded. Enable the `continuum.record` setting.";
			if (runtime.report) runtime.report("Continuum", text);
			else await runtime.output(text);
			return { consumed: true };
		},
	},
];
