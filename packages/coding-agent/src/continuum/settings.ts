import { isRecord } from "@swcstudio/continuum-utils";
import { register } from "../config/registry";

const DECISIONS: ReadonlySet<unknown> = new Set(["allow", "ask", "deny"]);
const EMPTY_TOOLS: string[] = [];

function validateRules(raw: unknown): void {
	if (raw === undefined) return;
	if (!isRecord(raw) || !Object.values(raw).every(value => DECISIONS.has(value))) {
		throw new Error('continuum.rules must map tool names (or "*") to "allow", "ask" or "deny"');
	}
}

export const cfgContinuumRules = register({
	id: "continuum.rules",
	type: "record",
	default: {},
	ui: {
		tab: "interaction",
		group: "Continuum",
		label: "Wanda Rules",
		description:
			'Rules every tool call passes, by tool name or "*": "allow", "ask" (approval prompt in every approval mode) or "deny". Approval settings still apply on top.',
	},
	validate: validateRules,
});

export const cfgContinuumPlan = register({
	id: "continuum.plan",
	type: "boolean",
	default: false,
	ui: {
		tab: "interaction",
		group: "Continuum",
		label: "Wanda Plan Mode",
		description: "Block every tool call that does more than read.",
	},
});

export const cfgContinuumTools = register({
	id: "continuum.tools",
	type: "array",
	default: EMPTY_TOOLS,
	ui: {
		tab: "interaction",
		group: "Continuum",
		label: "Wanda Closed Surface",
		editor: "json",
		description: "When not empty, only these tools may run. A JSON list of tool names.",
	},
	validate: raw => {
		if (raw === undefined) return;
		if (!Array.isArray(raw) || !raw.every(name => typeof name === "string")) {
			throw new Error("continuum.tools must be a list of tool names");
		}
	},
});

export const cfgContinuumInterface = register({
	id: "continuum.interface",
	type: "boolean",
	default: false,
	ui: {
		tab: "interaction",
		group: "Continuum",
		label: "Continuum Interface",
		description:
			"Show the phase graph, each call's phase, and Continuum's own input box and bottom bar. Records transitions while on.",
	},
});

export const cfgContinuumRecord = register({
	id: "continuum.record",
	type: "boolean",
	default: false,
	ui: {
		tab: "interaction",
		group: "Continuum",
		label: "Cosmo Transitions",
		description: "Record every tool call's phase transitions in the session; /continuum shows the graph.",
	},
});
