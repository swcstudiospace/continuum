/** Wanda's view of an continuum session: its policy from settings and its verdict on a tool. */
import type { AgentTool } from "@swcstudio/continuum-agent-core";
import {
	type Decision,
	decide,
	type Effect,
	effectOf,
	type Policy,
	type Verdict,
} from "@swcstudio/continuum-kernel/wanda/index";
import type { Settings } from "../config/settings";
import type { ToolTier } from "../tools/approval";
import { cfgContinuumPlan, cfgContinuumRules, cfgContinuumTools } from "./settings";

/** The configured policy, or `undefined` when nothing restricts any call. */
export function wandaPolicy(settings: Settings): Policy | undefined {
	const configured = Object.entries(cfgContinuumRules.get(settings));
	const plan = cfgContinuumPlan.get(settings);
	const tools = cfgContinuumTools.get(settings);
	if (configured.length === 0 && !plan && tools.length === 0) return undefined;
	const rules = Object.fromEntries(
		configured.map(([name, value]): [string, Decision] => [
			name,
			value === "allow" || value === "ask" ? value : "deny",
		]),
	);
	return { rules, plan, ...(tools.length > 0 && { tools }) };
}

/** What a call of `tool` at approval level `tier` can do. MCP tools are external unless read-only. */
export function toolEffect(tool: Pick<AgentTool, "effect">, tier: ToolTier): Effect {
	const mcp = tool as { mcpServerName?: unknown; mcpReadOnlyHint?: unknown };
	return effectOf({
		tier: tool.effect ?? tier,
		...(typeof mcp.mcpServerName === "string" && { external: { readOnly: mcp.mcpReadOnlyHint === true } }),
	});
}

export function wandaVerdict(
	policy: Policy | undefined,
	tool: Pick<AgentTool, "name" | "effect">,
	tier: ToolTier,
): Verdict & { readonly effect: Effect } {
	const effect = toolEffect(tool, tier);
	return { ...(policy ? decide(policy, tool.name, effect) : { decision: "allow" }), effect };
}
