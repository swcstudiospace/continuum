import { describe, expect, it } from "bun:test";
import { BootConnections, bootConnectionsConfig } from "../src/boot-connections";

/**
 * Live proof for W3 (the workflow-proof law: unit tests + green CI
 * are the floor). Runs only when HARNESS_BOOT_CONNECTIONS_LIVE=1,
 * against the real Texas estate services, from a cold boot: the four
 * connections are probed through their real transports — Core's
 * registry script, Ultrathink's loopback MCP over mTLS,
 * Substrate's loopback MCP, Swarm's live script. Receipts from a
 * live run are filed in 15-W3-BOOT-CONNECTIONS.md.
 */
const LIVE = process.env.HARNESS_BOOT_CONNECTIONS_LIVE === "1";

describe.skipIf(!LIVE)("boot connections live proof", () => {
	it("boot connects all four estate services from a cold start", async () => {
		const boot = new BootConnections(bootConnectionsConfig());
		const entries = await boot.boot();
		expect(entries.map(entry => entry.name)).toEqual(["core", "ultrathink", "substrate", "swarm"]);

		const byName = new Map(entries.map(entry => [entry.name, entry.result]));
		const core = byName.get("core");
		expect(core?.ok).toBe(true);
		if (core?.ok) expect(typeof core.summary.registryTools).toBe("number");

		const ultrathink = byName.get("ultrathink");
		expect(ultrathink?.ok).toBe(true);
		if (ultrathink?.ok) expect(typeof ultrathink.summary.sessions).toBe("number");

		const substrate = byName.get("substrate");
		expect(substrate?.ok).toBe(true);
		if (substrate?.ok) expect(typeof substrate.summary.checkouts).toBe("number");

		// Swarm answers through its live script; with the Task Store
		// absent the view's source is the stale snapshot, carried in
		// the summary — the connection is up, the store's absence is
		// estate state, named not hidden.
		const swarm = byName.get("swarm");
		expect(swarm?.ok).toBe(true);
		if (swarm?.ok) expect(typeof swarm.summary.source).toBe("string");
	}, 180_000);

	it("degradation leg: one dead connection degrades its own entry; boot still completes", async () => {
		const config = { ...bootConnectionsConfig(), coreRepo: "/nonexistent-core-repo-w3" };
		const boot = new BootConnections(config);
		const entries = await boot.boot();
		const core = entries.find(entry => entry.name === "core");
		expect(core?.result.ok).toBe(false);
		expect(entries.filter(entry => entry.name !== "core").every(entry => entry.result.ok)).toBe(true);
	}, 180_000);
});
