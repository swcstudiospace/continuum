/** @jsxImportSource @swcstudio/continuum-tui */
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { AssistantMessage } from "@swcstudio/continuum-ai";
import { getBundledModel } from "@swcstudio/continuum-catalog/models";
import { AgentRequests } from "@swcstudio/continuum-coding-agent/debug";
import { AgentRegistry } from "@swcstudio/continuum-coding-agent/registry/agent-registry";
import type {
	AgentSessionHandle,
	AgentViewSession,
} from "@swcstudio/continuum-coding-agent/session/agent-session-handle";
import { RequestMonitor } from "@swcstudio/continuum-coding-agent/session/request-trace";
import { createRoot } from "@swcstudio/continuum-tui";
import { paintNode, staticEnvironment } from "@swcstudio/continuum-tui/term/paint";
import { stripEscapes } from "@swcstudio/continuum-tui/text/ansi";
import { loadThemeSync } from "@swcstudio/continuum-tui/theme/loader";
import { single } from "../ui/transcript/messages/harness";

const T = 1_800_000_000_000;
const model = getBundledModel("anthropic", "claude-sonnet-4-5")!;

afterEach(() => setSystemTime());

/** A view session carrying only what `/debug request` reads. */
function viewSession(requests = new RequestMonitor()): AgentViewSession & AgentSessionHandle {
	return { activeToolExecutionUpdates: () => [], requests } as unknown as AgentViewSession & AgentSessionHandle;
}

function report(registry: AgentRegistry, viewed: AgentViewSession): string {
	return createRoot(dispose => {
		const painted = paintNode(
			staticEnvironment(loadThemeSync("dark")),
			single(<AgentRequests viewed={viewed} registry={registry} />),
			120,
		);
		dispose();
		return stripEscapes(painted.rows.join("\n"));
	});
}

const settled = { role: "assistant", content: [], stopReason: "stop", timestamp: T } as unknown as AssistantMessage;

describe("/debug request", () => {
	test("lists every live agent's latest request, marks the viewed one, and skips agents without a session", () => {
		setSystemTime(new Date(T));
		const registry = new AgentRegistry();
		const mainRequests = new RequestMonitor();
		const main = viewSession(mainRequests);
		const sub = viewSession();
		registry.register({ id: "Main", displayName: "Main", kind: "main", session: main });
		registry.register({ id: "Explore-1", displayName: "Explore", kind: "sub", parentId: "Main", session: sub });
		registry.register({ id: "Old-1", displayName: "Old-1", kind: "sub", session: null, status: "parked" });

		const hooks = mainRequests.begin(model).instrument({});
		setSystemTime(new Date(T + 2_000));
		void hooks.onResponse?.({ status: 200, headers: { "cf-ray": "8f1e" }, requestId: "req_1" });
		setSystemTime(new Date(T + 15_000));
		const live = report(registry, sub);

		expect(live).toContain("Main · main · running");
		expect(live).toContain("200 · waiting for the first event 13s");
		expect(live).toContain("cf-ray: 8f1e");
		expect(live).toContain("Explore-1 (Explore) · sub · running · viewing");
		expect(live).toContain("No request yet");
		expect(live).not.toContain("Old-1");

		// An ended request stays, with its duration.
		mainRequests.finish(settled);
		setSystemTime(new Date(T + 20_000));
		const ended = report(registry, sub);
		expect(ended).toContain("ended 5s ago");
		expect(ended).toContain("took 15.0s");
	});
});
