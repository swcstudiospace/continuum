import { describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { defaultTransports } from "../src/boot-connections";
import {
	CosmoRegistry,
	NATIVE_HANDLERS,
	SKILL_INDEX,
	createCosmoCore,
	decodeToolCall,
	extractText,
	validateCosmoRegistry,
	type CosmoTransports,
	type NativeContext,
} from "../src/cosmo-core";
import { SkillsPack } from "../src/cosmo-core/skills";

function fakeTransports() {
	const calls: { surface: string; tool: string }[] = [];
	const transports: CosmoTransports = {
		hostCall: async tool => {
			calls.push({ surface: "host", tool });
			return { ok: true, value: { served: tool } };
		},
		ultrathinkCall: async tool => {
			calls.push({ surface: "ultrathink", tool });
			return { ok: true, value: { sessions: [] } };
		},
		substrateCall: async tool => {
			calls.push({ surface: "substrate", tool });
			return { ok: true, value: {} };
		},
		ultrathinkList: async () => ({ ok: true, value: [{ name: "ultrathink_sessions" }] }),
		substrateList: async () => ({ ok: true, value: [{ name: "planning_status" }] }),
	};
	return { transports, calls };
}

const fakeExec = async () => ({ exitCode: 0, stdout: "", stderr: "" });

function fixtureContext(registry: CosmoRegistry, overrides: Partial<NativeContext> = {}): NativeContext {
	return {
		pack: new SkillsPack(),
		registry,
		exec: fakeExec,
		packageDir: path.join(import.meta.dir, ".."),
		repoRoot: path.join(import.meta.dir, "..", "..", ".."),
		bootConfig: {
			coreRepo: "/core",
			ultrathinkUrl: "https://127.0.0.1:8795/mcp",
			ultrathinkEnvFile: "/etc/ultrathink/ultrathink.env",
			ultrathinkCa: "/ca",
			ultrathinkCert: "/cert",
			ultrathinkKey: "/key",
			substrateUrl: "http://127.0.0.1:7410/mcp",
			substrateEnvFile: "/etc/substrate/substrate.env",
			substrateTokenVar: "SUBSTRATE_TOKEN_MUSE",
			swarmRepo: "/swarm",
		},
		fetchFn: fetch,
		...overrides,
	};
}

describe("cosmo core registry", () => {
	it("reconciles with the census totals", () => {
		const registry = new CosmoRegistry();
		expect(validateCosmoRegistry(registry)).toEqual([]);
		expect(registry.tools()).toHaveLength(130);
		expect(registry.approvalRequired()).toHaveLength(38);
		expect(registry.prepared()).toHaveLength(25);
		// Route census is derived, not hard-coded: native routes are
		// exactly the handler set, and the routes partition the roster.
		expect(registry.byRoute("native")).toHaveLength(NATIVE_HANDLERS.size);
		expect(registry.byRoute("connection")).toHaveLength(3);
		expect(registry.byRoute("host")).toHaveLength(
			registry.tools().length - registry.byRoute("native").length - registry.byRoute("connection").length,
		);
		expect(registry.skillCount()).toBe(363);
		expect(registry.frozenBaseline).toBe("14fe4039acca1a6cf86ae14a232fc3709b18bfa0");
	});

	it("carries the host's approval set and the prepared set as data", () => {
		const registry = new CosmoRegistry();
		expect(registry.tool("cron_job_remove")?.approvalRequired).toBe(true);
		expect(registry.tool("app_tools_load")?.approvalRequired).toBe(true);
		expect(registry.tool("lead_roster_status")?.approvalRequired).toBe(false);
		expect(registry.tool("a2a_discover")?.hostServed).toBe(false);
		expect(registry.tool("store_status")?.hostServed).toBe(true);
		expect(registry.tool("skill_view")?.route).toBe("native");
		expect(registry.tool("ast_grep")?.classification).toBe("HOST-BOUND");
	});

	it("has a native handler for exactly the native routes", () => {
		const registry = new CosmoRegistry();
		const nativeNames = registry
			.byRoute("native")
			.map(tool => tool.name)
			.sort();
		expect([...NATIVE_HANDLERS.keys()].sort()).toEqual(nativeNames);
	});
});

describe("ported skills pack", () => {
	it("indexes 363 skills in 13 groups and verifies byte integrity", async () => {
		const pack = new SkillsPack();
		expect(pack.index()).toHaveLength(363);
		expect(pack.groups()).toHaveLength(13);
		expect(pack.files()).toHaveLength(529);
		expect(await pack.verifyIntegrity()).toEqual([]);
	});

	it("reads a skill by id and refuses an unknown id as not-found", async () => {
		const pack = new SkillsPack();
		const first = SKILL_INDEX[0]!;
		const doc = await pack.read(first.id);
		expect(doc?.id).toBe(first.id);
		expect(doc?.sha256).toBe(first.sha256);
		expect(doc?.document).toBeDefined();
		expect(await pack.read("no-such-group/no-such-skill")).toBeUndefined();
	});
});

describe("cosmo core dispatch", () => {
	it("refuses an unknown tool", async () => {
		const { transports } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const result = await core.call("not_a_tool");
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.code).toBe("unknown_tool");
	});

	it("enforces the approval gate before any route is touched", async () => {
		const { transports, calls } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const refused = await core.call("cron_job_remove", { id: "x" });
		expect(refused.ok).toBe(false);
		if (!refused.ok) {
			expect(refused.code).toBe("approval_required");
			expect(refused.error).toContain("nothing was done");
		}
		expect(calls).toEqual([]);
		const approved = await core.call("cron_job_remove", { id: "x", approved: true });
		expect(approved.ok).toBe(true);
		expect(calls).toEqual([{ surface: "host", tool: "cron_job_remove" }]);
	});

	it("routes host tools to the live host surface", async () => {
		const { transports, calls } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const result = await core.call("store_status");
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.route).toBe("host");
		expect(calls).toEqual([{ surface: "host", tool: "store_status" }]);
	});

	it("routes ult_sessions_list over the Ultrathink connection", async () => {
		const { transports, calls } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const result = await core.call("ult_sessions_list");
		expect(result.ok).toBe(true);
		expect(calls).toEqual([{ surface: "ultrathink", tool: "ultrathink_sessions" }]);
	});

	it("routes mcp_tools over the named connection, behind the approval gate", async () => {
		const { transports } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const refused = await core.call("mcp_tools", { connection: "substrate" });
		expect(refused.ok).toBe(false);
		const result = await core.call("mcp_tools", { connection: "substrate", approved: true });
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value).toEqual([{ name: "planning_status" }]);
		const badSurface = await core.call("mcp_tools", { connection: "swarm", approved: true });
		expect(badSurface.ok).toBe(false);
	});

	it("serves skill_read natively from the ported pack", async () => {
		const { transports } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const first = SKILL_INDEX[0]!;
		const result = await core.call("skill_read", { id: first.id });
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.route).toBe("native");
			expect((result.value as { sha256: string }).sha256).toBe(first.sha256);
		}
		const missing = await core.call("skill_read", { id: "nope/nope" });
		expect(missing.ok).toBe(false);
		if (!missing.ok) expect(missing.code).toBe("refused");
	});

	it("refuses web_search by configuration, as the host surface does", async () => {
		const { transports } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const result = await core.call("web_search", { query: "continuum" });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.code).toBe("refused");
			expect(result.error).toContain("refused-by-configuration");
		}
	});

	it("mounts the pack through app_tools_load behind its approval gate", async () => {
		const { transports } = fakeTransports();
		const core = createCosmoCore({ transports, nativeContext: fixtureContext(new CosmoRegistry()) });
		const result = await core.call("app_tools_load", { approved: true });
		expect(result.ok).toBe(true);
		if (result.ok) expect((result.value as { count: number }).count).toBe(130);
	});
});

describe("native gate handlers", () => {
	it("secret scan reports findings without leaking the matched value", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cosmo-core-scan-"));
		try {
			await fs.writeFile(path.join(dir, "bad.ts"), "const k = 'AKIAIOSFODNN7EXAMPLE';\n");
			await fs.writeFile(path.join(dir, "good.ts"), "export const x = 1;\n");
			const registry = new CosmoRegistry();
			const ctx = fixtureContext(registry, { packageDir: dir, repoRoot: dir });
			const handler = NATIVE_HANDLERS.get("qua_secret_scan")!;
			const result = (await handler({ root: dir }, ctx)) as {
				ok: boolean;
				findings: { file: string; pattern: string }[];
			};
			expect(result.ok).toBe(false);
			expect(result.findings).toEqual([{ file: "bad.ts", pattern: "aws_access_key_id" }]);
			expect(JSON.stringify(result)).not.toContain("AKIAIOSFODNN7EXAMPLE");
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("supply chain check reads the real workspace", async () => {
		const registry = new CosmoRegistry();
		const ctx = fixtureContext(registry);
		const handler = NATIVE_HANDLERS.get("qua_supply_chain_check")!;
		const result = (await handler({}, ctx)) as { lockfile: boolean; packages: number; dependencies: number };
		expect(result.lockfile).toBe(true);
		expect(result.packages).toBeGreaterThan(10);
		expect(result.dependencies).toBeGreaterThan(50);
	});

	it("extractText strips markup and scripts", () => {
		expect(extractText("<html><script>var x=1</script><body><p>Hello <b>world</b></p></body></html>")).toBe(
			"Hello world",
		);
	});
});

describe("transport decoding", () => {
	it("decodes an SSE-framed tools/call response", () => {
		const body = `event: message\ndata: ${JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			result: { content: [{ type: "text", text: JSON.stringify({ sessions: 3 }) }] },
		})}\n`;
		const outcome = decodeToolCall(body, "ultrathink_sessions");
		expect(outcome).toEqual({ ok: true, value: { sessions: 3 } });
	});

	it("surfaces an MCP error as the transport's failure", () => {
		const body = JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "no such tool" } });
		const outcome = decodeToolCall(body, "nope");
		expect(outcome.ok).toBe(false);
	});

	it("default transports are constructible without touching the network", () => {
		expect(defaultTransports.exec).toBeDefined();
	});
});
