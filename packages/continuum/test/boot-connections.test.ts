import { describe, expect, it } from "bun:test";
import {
	BootConnections,
	bootConnectionsConfig,
	parseCoreValidate,
	parseSubstratePlanning,
	parseSwarmLive,
	parseUltrathinkSessions,
	type BootTransports,
	type CaptureResult,
} from "../src/boot-connections";

const CORE_VALIDATE_OUT = "OK: registry valid (79 tools) at omp-plugin/registry/tools.json\n";

const ULTRATHINK_STRUCTURED = JSON.stringify({
	jsonrpc: "2.0",
	id: 1,
	result: {
		structuredContent: {
			sessions: [
				{ sessionId: "s-1", status: "planned" },
				{ sessionId: "s-2", status: "needs-model" },
				{ sessionId: "s-3", status: "planned" },
			],
		},
	},
});

const ULTRATHINK_SSE_TEXT = [
	"event: message",
	`data: ${JSON.stringify({
		jsonrpc: "2.0",
		id: 1,
		result: { content: [{ type: "text", text: "Recent sessions, newest first (12):\n- s-9" }] },
	})}`,
	"",
].join("\n");

const SUBSTRATE_PLANNING = JSON.stringify({
	jsonrpc: "2.0",
	id: 1,
	result: {
		content: [
			{
				type: "text",
				text: JSON.stringify({
					state: "complete",
					code: "ok",
					checkouts: [{ view: { state: "ok" } }, { view: { state: "unavailable" } }, { view: { state: "ok" } }],
				}),
			},
		],
	},
});

const SWARM_LIVE_OUT = JSON.stringify({
	status: "ok",
	source: "stale",
	live: {
		schema: "swarm.live.v1",
		correlation_id: null,
		stale: true,
		stale_reason:
			"FileNotFoundError: task store not found: /home/administrator/src/repos/agent-swarm/.swarm/tasks.db",
		swarm: { state: "idle", running: 0, queued: 0, completed: 0, failed: 0 },
	},
});

function capture(stdout: string, exitCode = 0, stderr = ""): CaptureResult {
	return { exitCode, stdout, stderr };
}

function fakeTransports(overrides: Partial<BootTransports> = {}): BootTransports {
	return {
		exec: async cmd => {
			if (cmd.some(arg => arg.includes("tool_registry.py"))) return capture(CORE_VALIDATE_OUT);
			if (cmd.some(arg => arg.includes("swarm_live.py"))) return capture(SWARM_LIVE_OUT);
			return capture("", 2, "unknown command");
		},
		shell: async (_script, args) => {
			if (args.some(arg => arg.includes("8795"))) return capture(ULTRATHINK_STRUCTURED);
			if (args.some(arg => arg.includes("7410"))) return capture(SUBSTRATE_PLANNING);
			return capture("", 3, "unknown url");
		},
		...overrides,
	};
}

describe("parsers", () => {
	it("core validate: count and verdict", () => {
		const result = parseCoreValidate(CORE_VALIDATE_OUT);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.summary.tool).toBe("core_validate");
			expect(result.summary.registryTools).toBe(79);
		}
	});

	it("core validate: unexpected output is an error, not a guess", () => {
		expect(parseCoreValidate("registry broken\n").ok).toBe(false);
	});

	it("ultrathink sessions: structured content with per-status counts", () => {
		const result = parseUltrathinkSessions(ULTRATHINK_STRUCTURED);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.summary.sessions).toBe(3);
			expect(result.summary.byStatus).toEqual({ planned: 2, "needs-model": 1 });
			expect(result.summary.recentIds).toEqual(["s-1", "s-2", "s-3"]);
		}
	});

	it("ultrathink sessions: SSE-framed text fallback reads the stated count", () => {
		const result = parseUltrathinkSessions(ULTRATHINK_SSE_TEXT);
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.summary.sessions).toBe(12);
	});

	it("ultrathink sessions: an MCP error is the connection's error", () => {
		const body = JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "unauthenticated" } });
		const result = parseUltrathinkSessions(body);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toContain("unauthenticated");
	});

	it("substrate planning_status: checkout counts by view state", () => {
		const result = parseSubstratePlanning(SUBSTRATE_PLANNING);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.summary.checkouts).toBe(3);
			expect(result.summary.checkoutsOk).toBe(2);
			expect(result.summary.checkoutsUnavailable).toBe(1);
		}
	});

	it("swarm live: the stale-source view is carried honestly", () => {
		const result = parseSwarmLive(SWARM_LIVE_OUT);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.summary.source).toBe("stale");
			expect(result.summary.swarmState).toBe("idle");
			expect(String(result.summary.staleReason)).toContain("task store not found");
		}
	});

	it("swarm live: undecodable output is an error", () => {
		expect(parseSwarmLive("not json").ok).toBe(false);
	});
});

describe("config and name resolution", () => {
	it("defaults are the estate's Texas loopback surfaces", () => {
		const config = bootConnectionsConfig({});
		expect(config.coreRepo.endsWith("src/repos/gsd-pstack")).toBe(true);
		expect(config.ultrathinkUrl).toBe("https://127.0.0.1:8795/mcp");
		expect(config.substrateUrl).toBe("http://127.0.0.1:7410/mcp");
		expect(config.substrateTokenVar).toBe("SUBSTRATE_TOKEN_MUSE");
		expect(config.swarmRepo.endsWith("src/repos/agent-swarm")).toBe(true);
	});

	it("only the fixed connection set resolves", () => {
		const boot = new BootConnections(bootConnectionsConfig({}), fakeTransports());
		expect(boot.names()).toEqual(["core", "ultrathink", "substrate", "swarm"]);
		expect(boot.resolve("core")).toBe("core");
		expect(boot.resolve("realm")).toBeUndefined();
		expect(boot.resolve("CORE")).toBeUndefined();
	});
});

describe("boot", () => {
	it("probes all four connections and records an entry per connection", async () => {
		const boot = new BootConnections(bootConnectionsConfig({}), fakeTransports());
		const entries = await boot.boot();
		expect(entries.map(entry => entry.name)).toEqual(["core", "ultrathink", "substrate", "swarm"]);
		expect(entries.every(entry => entry.result.ok)).toBe(true);
		expect(boot.status().length).toBe(4);
		expect(boot.last("swarm")?.result.ok).toBe(true);
	});

	it("degradation leg: a failed connection is its own entry; boot still resolves", async () => {
		const transports = fakeTransports({
			exec: async cmd => {
				if (cmd.some(arg => arg.includes("swarm_live.py"))) return capture("", 1, "boom");
				return capture(CORE_VALIDATE_OUT);
			},
		});
		const boot = new BootConnections(bootConnectionsConfig({}), transports);
		const entries = await boot.boot();
		const swarm = entries.find(entry => entry.name === "swarm");
		expect(swarm?.result.ok).toBe(false);
		if (swarm && !swarm.result.ok) expect(swarm.result.error).toContain("swarm_live exec exit 1");
		expect(entries.filter(entry => entry.name !== "swarm").every(entry => entry.result.ok)).toBe(true);
	});

	it("degradation leg: a throwing transport is captured, never propagated", async () => {
		const transports = fakeTransports({
			shell: async () => {
				throw new Error("spawn failed");
			},
		});
		const boot = new BootConnections(bootConnectionsConfig({}), transports);
		const entries = await boot.boot();
		expect(entries.filter(entry => !entry.result.ok).map(entry => entry.name)).toEqual(["ultrathink", "substrate"]);
		expect(entries.filter(entry => entry.result.ok).map(entry => entry.name)).toEqual(["core", "swarm"]);
	});
});
