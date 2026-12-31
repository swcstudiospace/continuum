import { describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createCosmoCore } from "../src/cosmo-core";
import { cosmoTransportConfig, liveHostProbe } from "../src/cosmo-core/transport";

/**
 * Live proof for W5 (the workflow-proof law: unit tests + green CI
 * are the floor). Runs only when HARNESS_COSMO_CORE_LIVE=1, against
 * the real Texas estate: the ported pack on disk, the Harness's own
 * gates, the estate CLIs, the W2 data plane (env-configured with the
 * namespace-owner principal, as in the W2/W4 live proofs), the
 * Ultrathink connection, and the live Cosmo host surface. Receipts
 * from a live run are filed in 15-W5-COSMO-CORE-PORT.md.
 */
const LIVE = process.env.HARNESS_COSMO_CORE_LIVE === "1";

describe.skipIf(!LIVE)("cosmo core live proof", () => {
	it("registry reconciles and the ported pack verifies byte-for-byte", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		expect(core.registry.tools()).toHaveLength(130);
		const brief = await core.call("lead_brief");
		expect(brief.ok).toBe(true);
		if (brief.ok) {
			const value = brief.value as { doctor: { checks: { name: string; ok: boolean }[] } };
			expect(value.doctor.checks.find(check => check.name === "skills_pack_integrity")?.ok).toBe(true);
			expect(value.doctor.checks.find(check => check.name === "registry")?.ok).toBe(true);
		}
	}, 120_000);

	it("native skill_read returns a real ported skill", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const result = await core.call("skill_read", { id: "core/code-review" });
		expect(result.ok).toBe(true);
		if (result.ok) expect((result.value as { id: string }).id).toBe("core/code-review");
	}, 60_000);

	it("native gate trio runs the Harness's own gates", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const scan = await core.call("qua_secret_scan");
		expect(scan.ok).toBe(true);
		const chain = await core.call("qua_supply_chain_check");
		expect(chain.ok).toBe(true);
		if (chain.ok) expect((chain.value as { ok: boolean }).ok).toBe(true);
		const gates = await core.call("qua_gates_run", { legs: ["loop", "types"] });
		expect(gates.ok).toBe(true);
		if (gates.ok) expect((gates.value as { ok: boolean }).ok).toBe(true);
	}, 600_000);

	it("native estate reads answer from the real host", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const tailscale = await core.call("infra_tailscale_status");
		expect(tailscale.ok).toBe(true);
		if (tailscale.ok) expect((tailscale.value as { peerCount: number }).peerCount).toBeGreaterThan(0);
		const units = await core.call("infra_vps_units");
		expect(units.ok).toBe(true);
		if (units.ok) expect((units.value as { count: number }).count).toBeGreaterThan(0);
	}, 120_000);

	it("native data-plane health answers over the W2 namespace", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const health = await core.call("infra_db_health");
		expect(health.ok).toBe(true);
		if (health.ok) expect((health.value as { database: string }).database).toBe("continuum_harness");
	}, 120_000);

	it("connection route: ult_sessions_list answers from the real Ultrathink MCP", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const result = await core.call("ult_sessions_list");
		expect(result.ok).toBe(true);
	}, 180_000);

	it("host route: a desk read answers from the live Cosmo host", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const result = await core.call("durable_status");
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.route).toBe("host");
	}, 180_000);

	it("host route: a HOST-BOUND tool answers from the live host surface", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		// The live host archived the AgentOS surface; ast_grep is a
		// currently served HOST-BOUND bounded-compute tool.
		const result = await core.call("ast_grep", {
			pattern: "defmodule",
			language: "elixir",
			source: "defmodule Foo do\nend\n",
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.route).toBe("host");
			// The host connector envelope carries the tool's result under `result`.
			const envelope = result.value as { result: { count: number } };
			expect(envelope.result.count).toBe(1);
		}
	}, 180_000);

	it("approval gate refuses live, before any surface is touched", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const result = await core.call("cron_job_remove", { id: "w5-live-proof-nonexistent" });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.code).toBe("approval_required");
	}, 60_000);

	it("prepared-name honesty: a2a_discover surfaces the host's unserved refusal", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const result = await core.call("a2a_discover", {});
		// The current production release does not serve the a2a surface
		// (prepared on main): the dispatch must surface that refusal,
		// never a fabricated success. If a future release serves it,
		// this leg reports the served value instead — either way the
		// outcome is the host's, recorded in the wave doc.
		if (result.ok) {
			expect(result.route).toBe("host");
		} else {
			expect(result.code).toBe("transport_failed");
		}
	}, 180_000);

	it("dispatch receipts land in the W2 ledger and read back", async () => {
		const core = createCosmoCore({ caller: "w5-live-proof" });
		const marker = `w5-proof-${Date.now()}`;
		await core.call("lead_roster_status", { correlation_id: marker });
		const receipts = await core.call("lead_receipt_check", { tool: "lead_roster_status" });
		expect(receipts.ok).toBe(true);
		if (receipts.ok) {
			const rows = (receipts.value as { receipts: unknown[][] }).receipts;
			expect(rows.some(row => row.includes(marker))).toBe(true);
		}
	}, 120_000);

	it("host readiness probe accepts the configured live Cosmo host", async () => {
		await expect(liveHostProbe(cosmoTransportConfig()).probe()).resolves.toBeUndefined();
	}, 30_000);
});

describe.skipIf(!LIVE)("cosmo core live proof — native LSP reads (FLIP-PROOF row 5)", () => {
	const targetFile = path.join(import.meta.dir, "..", "src", "cosmo-core", "registry.ts");

	async function symbolPosition(): Promise<{ line: number; character: number }> {
		const text = await fs.readFile(targetFile, "utf8");
		const lines = text.split("\n");
		const line = lines.findIndex(entry => entry.includes("export class CosmoRegistry"));
		const character = lines[line]!.indexOf("CosmoRegistry");
		return { line, character };
	}

	it("lsp_status answers from the spawned-server client's live session state", async () => {
		const core = createCosmoCore({ caller: "row5-live-proof" });
		const result = await core.call("lsp_status");
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.route).toBe("native");
			const value = result.value as { servers: { name: string }[] };
			expect(value.servers[0]?.name).toBe("typescript-language-server");
		}
	}, 60_000);

	it("lsp_diagnostics and sys_lsp_diagnostics answer from the spawned server", async () => {
		const core = createCosmoCore({ caller: "row5-live-proof" });
		for (const tool of ["lsp_diagnostics", "sys_lsp_diagnostics"]) {
			const result = await core.call(tool, { path: targetFile });
			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.route).toBe("native");
				const value = result.value as { diagnostics: unknown[]; count: number };
				expect(Array.isArray(value.diagnostics)).toBe(true);
				expect(value.count).toBe(value.diagnostics.length);
			}
		}
	}, 120_000);

	it("lsp_hover, lsp_definition and lsp_references answer on a known symbol", async () => {
		const core = createCosmoCore({ caller: "row5-live-proof" });
		const position = await symbolPosition();
		const hover = await core.call("lsp_hover", { path: targetFile, ...position });
		expect(hover.ok).toBe(true);
		if (hover.ok) expect((hover.value as { hover: unknown }).hover).not.toBeNull();
		const definition = await core.call("lsp_definition", { path: targetFile, ...position });
		expect(definition.ok).toBe(true);
		if (definition.ok) expect((definition.value as { definition: unknown }).definition).not.toBeNull();
		const references = await core.call("lsp_references", { path: targetFile, ...position });
		expect(references.ok).toBe(true);
		if (references.ok)
			expect(Array.isArray((references.value as { references: unknown[] }).references)).toBe(true);
	}, 120_000);

	it("lsp_symbols lists the file's symbols from the spawned server", async () => {
		const core = createCosmoCore({ caller: "row5-live-proof" });
		const result = await core.call("lsp_symbols", { path: targetFile });
		expect(result.ok).toBe(true);
		if (result.ok) {
			const symbols = (result.value as { symbols: { name: string }[] }).symbols;
			expect(symbols.map(symbol => symbol.name)).toContain("CosmoRegistry");
		}
	}, 120_000);
});
