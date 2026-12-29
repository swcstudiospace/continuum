/**
 * Validate the sparse exact-agent-name map of `spotlight.experiment.enabled` values a subagent starts with. An
 * absent or empty (`null`) mapping means no overrides; any other non-mapping container is a config typo that would
 * otherwise silently disable every override.
 */
import { each } from "@swcstudio/continuum-kernel/unfold";

export function validateAgentSpotlightOverrides(value: unknown): Record<string, boolean> {
	const overrides: Record<string, boolean> = {};
	if (value === undefined || value === null) return overrides;
	if (typeof value !== "object" || Array.isArray(value)) {
		throw new Error(
			`Invalid task.agentSpotlightOverrides: expected a map of agent name to true or false, got ${Array.isArray(value) ? "an array" : `a ${typeof value}`}.`,
		);
	}
	each(Object.entries(value), ([agentName, enabled]) => {
		// `null` clears an entry a lower-priority config set, as in the cache retention map.
		if (enabled === null) return;
		if (typeof enabled !== "boolean") {
			throw new Error(
				`Invalid value for task.agentSpotlightOverrides.${agentName}: ${String(enabled)}. Expected true or false.`,
			);
		}
		overrides[agentName] = enabled;
	});
	return overrides;
}
