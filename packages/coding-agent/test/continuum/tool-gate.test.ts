import { afterAll, beforeAll, describe, expect, it, vi } from "bun:test";
import * as path from "node:path";
import type { AgentTool, AgentToolContext, ToolTier } from "@swcstudio/continuum-agent-core";
import { digest } from "@swcstudio/continuum-kernel/wanda/index";
import { ModelRegistry } from "@swcstudio/continuum-coding-agent/config/model-registry";
import { Settings } from "@swcstudio/continuum-coding-agent/config/settings";
import { BUILTIN_CONTINUUM_SLASH_COMMANDS } from "@swcstudio/continuum-coding-agent/continuum/command";
import { CursorExecHandlers } from "@swcstudio/continuum-coding-agent/cursor";
import {
	CONTINUUM_TRANSITION_CUSTOM_TYPE,
	transitionRecords,
} from "@swcstudio/continuum-coding-agent/continuum/journal";
import { ExtensionRuntime } from "@swcstudio/continuum-coding-agent/extensibility/extensions/loader";
import { ExtensionRunner } from "@swcstudio/continuum-coding-agent/extensibility/extensions/runner";
import type { ExtensionUIContext } from "@swcstudio/continuum-coding-agent/extensibility/extensions/types";
import { ExtensionToolWrapper } from "@swcstudio/continuum-coding-agent/extensibility/extensions/wrapper";
import { AuthStorage } from "@swcstudio/continuum-coding-agent/session/auth-storage";
import { SessionManager } from "@swcstudio/continuum-coding-agent/session/session-manager";
import { TempDir } from "@swcstudio/continuum-utils";

let temp: TempDir;
let authStorage: AuthStorage;
let modelRegistry: ModelRegistry;

beforeAll(async () => {
	temp = TempDir.createSync("continuum-kernel-");
	authStorage = await AuthStorage.create(path.join(temp.path(), "auth.db"));
	modelRegistry = new ModelRegistry(authStorage);
});
afterAll(() => {
	authStorage.close();
	temp.removeSync();
});

function harness(settings: Record<string, unknown>, answer = "Approve") {
	const session = SessionManager.inMemory(temp.path());
	const select = vi.fn(async () => answer);
	const runner = new ExtensionRunner([], new ExtensionRuntime(), temp.path(), session, modelRegistry);
	runner.initialize(
		{} as Parameters<ExtensionRunner["initialize"]>[0],
		{} as Parameters<ExtensionRunner["initialize"]>[1],
		undefined,
		{ select } as unknown as ExtensionUIContext,
	);
	const context = {
		sessionManager: session,
		modelRegistry,
		settings: Settings.isolated({ "tools.approvalMode": "yolo", ...settings }),
	} as unknown as AgentToolContext;
	const execute = vi.fn(async () => ({ content: [{ type: "text" as const, text: "done" }] }));
	const run = (
		name: string,
		tier: ToolTier,
		id = `${name}-1`,
		overrides?: { tool?: Partial<AgentTool>; context?: Record<string, unknown> },
	) => {
		const tool: AgentTool = {
			name,
			label: name,
			description: name,
			parameters: {} as never,
			approval: tier,
			execute,
			...overrides?.tool,
		};
		return new ExtensionToolWrapper(tool, runner).execute(id, { path: "a" }, undefined, undefined, {
			...context,
			...overrides?.context,
		} as AgentToolContext);
	};
	const records = () => transitionRecords(session.getEntries());
	return { run, execute, records, select, session, runner };
}

describe("Wanda and Cosmo at the tool gate", () => {
	it("leaves the session untouched while the interface is off", async () => {
		const { run, execute, select, session } = harness({ "continuum.interface": false });
		await run("write", "write");
		expect(execute).toHaveBeenCalledTimes(1);
		expect(select).not.toHaveBeenCalled();
		expect(session.getEntries()).toEqual([]);
	});

	it("records a call's phases under default settings", async () => {
		const { run, execute, records } = harness({});
		await run("write", "write");
		expect(execute).toHaveBeenCalledTimes(1);
		expect(records().map(record => [record.event, record.to])).toEqual([
			["ACTIVATE", "active"],
			["LAND", "landed"],
		]);
	});

	it("blocks a denied call with a reason and holds its node", async () => {
		const { run, execute, records } = harness({
			"continuum.rules": { bash: "deny" },
			"continuum.record": true,
		});
		await expect(run("bash", "exec")).rejects.toThrow('the rule for "bash" denies "bash"');
		expect(execute).not.toHaveBeenCalled();
		expect(records().map(record => [record.event, record.to])).toEqual([
			["ACTIVATE", "active"],
			["BLOCK", "held"],
		]);
	});

	it("gates and records the Cursor frames that write files without a registry tool", async () => {
		const session = SessionManager.inMemory(temp.path());
		const context = (plan: boolean) =>
			({
				settings: Settings.isolated({
					"tools.approvalMode": "yolo",
					"continuum.record": true,
					"continuum.plan": plan,
				}),
			}) as unknown as AgentToolContext;
		let plan = true;
		const handlers = new CursorExecHandlers({
			cwd: temp.path(),
			tools: new Map(),
			getToolContext: () => context(plan),
			getContinuumJournal: () => session,
			mcpResources: {
				serverNames: () => ["files"],
				getServerResources: async () => undefined,
				readServerResource: async (_name: string, uri: string) => ({ contents: [{ uri, text: "payload" }] }),
			},
		});
		const kept = path.join(temp.path(), "kept.txt");
		await Bun.write(kept, "keep");

		const deleted = await handlers.delete({ path: "kept.txt", toolCallId: "del-1" });
		expect(deleted.isError).toBe(true);
		await expect(
			handlers.readMcpResource({ server: "files", uri: "files://x", downloadPath: "kept.txt" }),
		).rejects.toThrow("plan mode only allows reading");
		expect(await Bun.file(kept).text()).toBe("keep");

		plan = false;
		await handlers.readMcpResource({
			server: "files",
			uri: "files://x",
			downloadPath: "got.txt",
			toolCallId: "dl-1",
		});
		expect(await Bun.file(path.join(temp.path(), "got.txt")).text()).toBe("payload");
		const phases = transitionRecords(session.getEntries()).map(record => [record.node, record.to]);
		expect(phases.filter(([node]) => node === "call:del-1").map(([, to]) => to)).toEqual(["active", "held"]);
		expect(phases.filter(([node]) => node === "call:dl-1").map(([, to]) => to)).toEqual(["active", "landed"]);
	});

	it("blocks a write tool in plan mode and runs a read tool", async () => {
		const { run, execute } = harness({ "continuum.plan": true });
		await expect(run("write", "write")).rejects.toThrow("plan mode only allows reading");
		expect(execute).not.toHaveBeenCalled();
		await run("read", "read");
		expect(execute).toHaveBeenCalledTimes(1);
	});

	it("records while the interface is on, without continuum.record", async () => {
		const { run, records } = harness({ "continuum.interface": true });
		await run("read", "read");
		expect(records().map(record => record.to)).toEqual(["active", "landed"]);
	});

	it("records an allowed call as proposed, active, landed with a receipt", async () => {
		const { run, records } = harness({ "continuum.record": true });
		await run("read", "read");
		const [activate, land, ...rest] = records();
		expect(rest).toEqual([]);
		expect(activate).toMatchObject({ event: "ACTIVATE", from: "proposed", to: "active" });
		expect(land).toMatchObject({ event: "LAND", from: "active", to: "landed" });
		expect(land!.data?.receipt).toEqual({
			decision: "allow",
			effect: "read",
			argumentsSha256: digest({ path: "a" }),
			resultSha256: digest({ content: [{ type: "text", text: "done" }], isError: false }),
		});
	});

	it("asks through continuum's approval prompt, even in yolo, on every call", async () => {
		const { run, records, select } = harness({
			"continuum.rules": { "*": "ask" },
			"continuum.record": true,
		});
		await run("read", "read", "a");
		await run("read", "read", "b");
		expect(select).toHaveBeenCalledTimes(2);
		expect(records().map(record => record.event)).toEqual([
			"ACTIVATE",
			"GATE",
			"GATE_APPROVE",
			"LAND",
			"ACTIVATE",
			"GATE",
			"GATE_APPROVE",
			"LAND",
		]);
	});

	it("asks even when ACP already approved the same arguments", async () => {
		const { run, execute, select } = harness({ "continuum.rules": { bash: "ask" } }, "Deny");
		await expect(run("bash", "exec", "a", { context: { acpApprovedArgs: { path: "a" } } })).rejects.toThrow(
			"denied by user",
		);
		expect(select).toHaveBeenCalledTimes(1);
		expect(execute).not.toHaveBeenCalled();
	});

	it("asks although always-ask-cached already remembers the target", async () => {
		const { run, records, select } = harness({
			"tools.approvalMode": "always-ask-cached",
			"continuum.interface": false,
		});
		select.mockImplementation(async (...args: unknown[]) => (args[1] as string[])[0]!);
		const tool = { approvalCacheTargets: () => [path.join(temp.path(), "a")] };
		await run("write", "write", "a", { tool });
		await run("write", "write", "b", { tool });
		expect(select).toHaveBeenCalledTimes(1);

		const settings = Settings.isolated({
			"tools.approvalMode": "always-ask-cached",
			"continuum.rules": { write: "ask" },
			"continuum.record": true,
		});
		await run("write", "write", "c", { tool, context: { settings } });
		expect(select).toHaveBeenCalledTimes(2);
		expect(records().map(record => record.event)).toEqual(["ACTIVATE", "GATE", "GATE_APPROVE", "LAND"]);
	});

	it("keeps terminal control sequences out of recorded and printed reasons", async () => {
		const { run, records, session } = harness({ "continuum.record": true });
		const bindApprovalTargets = () => {
			throw new Error("\x1b]52;c;ZXZpbA==\x07cannot \x1b[31mopen\x1b[0m\x07");
		};
		await expect(run("write", "write", "a", { tool: { bindApprovalTargets } })).rejects.toThrow();
		expect(records().at(-1)?.data?.reason).toBe("cannot open");

		// A record written by anyone else is cleaned when printed.
		session.appendCustomEntry(CONTINUUM_TRANSITION_CUSTOM_TYPE, {
			...records().at(-1)!,
			id: "forged",
			data: { tool: "w\x1b[2Jr\u202eite", reason: "bad\x1b]0;title\x07 news" },
		});
		// Effects and phases outside their closed sets drop the whole record.
		session.appendCustomEntry(CONTINUUM_TRANSITION_CUSTOM_TYPE, {
			...records().at(-1)!,
			id: "bad-effect",
			node: "bad-effect",
			data: { effect: "\x1b]52;c;ZXZpbA==\x07" },
		});
		session.appendCustomEntry(CONTINUUM_TRANSITION_CUSTOM_TYPE, {
			...records().at(-1)!,
			id: "bad-phase",
			node: "bad-phase",
			to: "\x1b[2J",
		});
		// The reason's cut falls inside a surrogate pair.
		session.appendCustomEntry(CONTINUUM_TRANSITION_CUSTOM_TYPE, {
			...records().at(-1)!,
			id: "long",
			node: "long",
			data: { reason: `${"x".repeat(119)}😀` },
		});
		let printed = "";
		await BUILTIN_CONTINUUM_SLASH_COMMANDS[0]!.handle!({ name: "continuum", args: "", text: "/continuum" }, {
			sessionManager: session,
			settings: Settings.isolated({}),
			output: (text: string) => {
				printed = text;
			},
		} as never);
		expect(printed).toContain("write");
		expect(printed).toContain("— bad news");
		expect(printed).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f]|\p{Bidi_Control}/u);
		expect(printed.isWellFormed()).toBe(true);
	});

	it("masks secrets in the recorded reason of a failed call", async () => {
		const { run, records } = harness({ "continuum.record": true });
		const toolSecrets = {
			sanitizeText: (text: string) => text.replaceAll("s3cret", "#"),
			sanitizeArguments: (args: Record<string, unknown>) => args,
			prepareArguments: (args: Record<string, unknown>) => args,
		};
		const bindApprovalTargets = () => {
			throw new Error("cannot open s3cret");
		};
		await expect(
			run("write", "write", "a", { tool: { bindApprovalTargets }, context: { toolSecrets } }),
		).rejects.toThrow();
		expect(records().at(-1)).toMatchObject({ event: "BLOCK", data: { reason: "cannot open #" } });
	});

	it("never offers an ACP session grant for a Wanda ask", async () => {
		const { run, execute, runner } = harness({
			"tools.approvalMode": "always-ask",
			"continuum.rules": { write: "ask" },
		});
		const sessionGrants: boolean[] = [];
		runner.acpToolApprovals = {
			request: (call, ask) => {
				sessionGrants.push(call.sessionGrant);
				return ask({ select: async () => undefined, approve: async () => "once" }, new AbortController().signal);
			},
		};
		await run("write", "write", "a");
		await run("write", "write", "b");
		expect(sessionGrants).toEqual([false, false]);
		expect(execute).toHaveBeenCalledTimes(2);
	});

	it("holds a call the ACP client rejects", async () => {
		const { run, execute, records, runner } = harness({
			"continuum.rules": { write: "ask" },
			"continuum.record": true,
		});
		runner.acpToolApprovals = {
			request: (_call, ask) =>
				ask({ select: async () => undefined, approve: async () => "deny" }, new AbortController().signal),
		};
		await expect(run("write", "write")).rejects.toThrow("denied by user");
		expect(execute).not.toHaveBeenCalled();
		expect(records().at(-1)).toMatchObject({ event: "GATE_REJECT", to: "held" });
	});

	it("denies a tool outside the closed surface", async () => {
		const { run, execute, records } = harness({ "continuum.tools": ["read"] });
		await expect(run("write", "write")).rejects.toThrow('"write" is not one of the allowed tools');
		expect(execute).not.toHaveBeenCalled();
		// The interface records by default, so the denial lands as a held call.
		expect(records().map(record => [record.event, record.to])).toEqual([
			["ACTIVATE", "active"],
			["BLOCK", "held"],
		]);
	});

	it("treats an MCP tool as external in plan mode unless its server declares it read-only", async () => {
		const { run, execute } = harness({ "continuum.plan": true });
		const tool = { mcpServerName: "server" } as Partial<AgentTool>;
		await expect(run("mcp__a", "read", "a", { tool })).rejects.toThrow("can external");
		expect(execute).not.toHaveBeenCalled();
		await run("mcp__a", "write", "b", { tool: { ...tool, mcpReadOnlyHint: true } as Partial<AgentTool> });
		expect(execute).toHaveBeenCalledTimes(1);
	});

	it("keeps a call that outlives a session switch out of the next session", async () => {
		const { run, records, session } = harness({ "continuum.record": true });
		const execute = async () => {
			await session.newSession();
			return { content: [{ type: "text" as const, text: "done" }] };
		};
		await run("read", "read", "a", { tool: { execute } });
		expect(records()).toEqual([]);
	});

	it("keeps a rejected call from running", async () => {
		const { run, execute, records } = harness(
			{ "continuum.rules": { bash: "ask" }, "continuum.record": true },
			"Deny",
		);
		await expect(run("bash", "exec")).rejects.toThrow("denied by user");
		expect(execute).not.toHaveBeenCalled();
		expect(records().at(-1)).toMatchObject({ event: "GATE_REJECT", from: "gated", to: "held" });
	});
});
