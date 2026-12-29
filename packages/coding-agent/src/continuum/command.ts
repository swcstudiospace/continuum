/**
 * `/continuum`: the session's Cosmo graph, one line per tool call.
 *
 * The `loop` subcommand is loop mode's entry (Wave 3 rewire, G-S1/G-S4): it
 * drives the same loop state the retired `/loop` registration drove — in RPC
 * mode the host's `RpcLoopController` through `runtime.runLoopCommand`, in the
 * TUI the interactive mode's loop state through `ctx.handleLoopCommand`. The
 * bare command keeps showing the graph.
 */
import { type GraphNode, projectGraph } from "@swcstudio/continuum-kernel/cosmo/projection";
import { sanitizeText } from "@swcstudio/continuum-utils";
import type { Settings } from "../config/settings";
import { reportTextView } from "../modes/controllers/command-views";
import { describeLoopCondition } from "../modes/loop-condition";
import { describeLoopLimitRuntime } from "../modes/loop-limit";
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

const LOOP_DESCRIPTION =
	"Toggle loop mode: re-send the next prompt after every yield, bounded by a count or duration or gated by a --while/--until command. Abort pauses the loop; `/continuum loop off` ends it.";

export const BUILTIN_CONTINUUM_SLASH_COMMANDS: ReadonlyArray<SlashCommandSpec> = [
	{
		name: "continuum",
		icon: "branch",
		description: "Show the phase of every tool call in this session; `loop` drives loop mode",
		allowArgs: true,
		subcommands: [
			{
				name: "loop",
				description: LOOP_DESCRIPTION,
				usage: "[off] [count|duration] [--while|--until '<cmd>'] [prompt]",
			},
		],
		subcommandOptional: true,
		inlineHint: "[loop [off] [count|duration] [--while|--until '<cmd>'] [prompt]]",
		getTuiAutocompleteDescription: runtime => {
			if (!runtime.ctx.loopModeEnabled) return undefined;
			if (runtime.ctx.loopModePaused) return "Loop: paused";
			const bounds = [
				runtime.ctx.loopLimit ? describeLoopLimitRuntime(runtime.ctx.loopLimit) : undefined,
				runtime.ctx.loopCondition ? describeLoopCondition(runtime.ctx.loopCondition) : undefined,
			].filter((part): part is string => part !== undefined);
			if (bounds.length > 0) return `Loop: on (${bounds.join(", ")})`;
			if (runtime.ctx.loopPrompt) return "Loop: on (repeating prompt)";
			return "Loop: on (waiting for next prompt)";
		},
		handle: async (command, runtime) => {
			const { verb, rest } = parseSubcommand(command.args);
			if (verb === "loop") {
				// Hosts that run loops (RPC) own their state; the handler only reports and forwards the first prompt.
				if (!runtime.runLoopCommand) return usage("Loop mode is not available in this mode.", runtime);
				const result = runtime.runLoopCommand(rest);
				if ("error" in result) return usage(result.error, runtime);
				if (result.message) await runtime.output(result.message);
				if (result.prompt) return { prompt: result.prompt };
				return { consumed: true };
			}
			if (verb !== "") {
				return usage(
					`Unknown /continuum subcommand "${verb}". Use /continuum for the session graph or /continuum loop for loop mode.`,
					runtime,
				);
			}
			const text = graphText(runtime.sessionManager.getBranch(), runtime.settings);
			if (runtime.report) runtime.report("Continuum", text);
			else await runtime.output(text);
			return { consumed: true };
		},
		handleTui: async (command, runtime) => {
			const { verb, rest } = parseSubcommand(command.args);
			if (verb === "loop") {
				const prompt = await runtime.ctx.handleLoopCommand(rest);
				clearSubmittedText(runtime);
				// Surface any inline prompt so the dispatcher returns it and the normal
				// submit flow runs the first loop iteration (recording it as the loop prompt).
				if (prompt) return { prompt };
				return;
			}
			if (verb !== "") {
				runtime.ctx.showError(
					`Unknown /continuum subcommand "${verb}". Use /continuum for the session graph or /continuum loop for loop mode.`,
				);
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
