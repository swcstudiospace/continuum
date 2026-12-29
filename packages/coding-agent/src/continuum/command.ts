/**
 * `/continuum`: the session's Cosmo graph, one line per tool call.
 *
 * The bare command shows the graph. Loop mode's `loop` subcommand is
 * removed (W4, phase 15): work is driven as continuum nodes through the
 * phase machine, not re-sent by a loop.
 */
import { type GraphNode, projectGraph } from "@swcstudio/continuum-kernel/cosmo/projection";
import { sanitizeText } from "@swcstudio/continuum-utils";
import type { Settings } from "../config/settings";
import { reportTextView } from "../modes/controllers/command-views";
import type { SessionEntry } from "../session/session-entries";
import { clearSubmittedText } from "../slash-commands/helpers/draft";
import { parseSubcommand, usage } from "../slash-commands/helpers/parse";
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

function graphText(branch: readonly SessionEntry[], settings: Settings): string {
	const nodes = projectGraph(transitionRecords(branch));
	return nodes.length > 0
		? nodes.map(graphLine).join("\n")
		: cfgContinuumRecord.get(settings)
			? "No tool calls recorded yet."
			: "No transitions recorded. Enable the `continuum.record` setting.";
}

export const BUILTIN_CONTINUUM_SLASH_COMMANDS: ReadonlyArray<SlashCommandSpec> = [
	{
		name: "continuum",
		icon: "branch",
		description: "Show the phase of every tool call in this session",
		allowArgs: true,
		subcommandOptional: true,
		handle: async (command, runtime) => {
			const { verb } = parseSubcommand(command.args);
			if (verb !== "") {
				return usage(`Unknown /continuum subcommand "${verb}". Use /continuum for the session graph.`, runtime);
			}
			const text = graphText(runtime.sessionManager.getBranch(), runtime.settings);
			if (runtime.report) runtime.report("Continuum", text);
			else await runtime.output(text);
			return { consumed: true };
		},
		handleTui: async (command, runtime) => {
			const { verb } = parseSubcommand(command.args);
			if (verb !== "") {
				runtime.ctx.showError(`Unknown /continuum subcommand "${verb}". Use /continuum for the session graph.`);
				clearSubmittedText(runtime);
				return;
			}
			const { session } = runtime.ctx;
			const text = graphText(session.sessionManager.getBranch(), session.settings);
			runtime.ctx.showCommandReport({ title: "Continuum", body: () => reportTextView(text.trim()) });
			clearSubmittedText(runtime);
		},
	},
];
