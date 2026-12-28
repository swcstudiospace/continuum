/** `/continuum`: the session's Cosmo graph, one line per tool call. */
import { type GraphNode, projectGraph } from "@oh-my-pi/pi-continuum/cosmo/projection";
import type { SlashCommandSpec } from "../slash-commands/types";
import { transitionRecords } from "./journal";
import { cfgContinuumRecord } from "./settings";

const MAX_REASON = 120;

function graphLine(node: GraphNode): string {
	const reason = node.phase === "landed" ? undefined : node.reason?.replace(/\s+/g, " ").slice(0, MAX_REASON);
	return [
		node.phase.padEnd(8),
		node.tool ?? "?",
		node.id,
		node.parent && `⤷ ${node.parent}`,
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
