import { afterAll, beforeAll, describe, expect, it, vi } from "bun:test";
import * as path from "node:path";
import type { AgentTool, AgentToolContext, ToolTier } from "@oh-my-pi/pi-agent-core";
import { digest } from "@oh-my-pi/pi-continuum/wanda/index";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { transitionRecords } from "@oh-my-pi/pi-coding-agent/continuum/journal";
import { ExtensionRuntime } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/loader";
import { ExtensionRunner } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/runner";
import type { ExtensionUIContext } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";
import { ExtensionToolWrapper } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/wrapper";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { TempDir } from "@oh-my-pi/pi-utils";

let temp: TempDir;
let authStorage: AuthStorage;
let modelRegistry: ModelRegistry;

beforeAll(async () => {
	temp = TempDir.createSync("omp-continuum-");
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
	return { run, execute, records, select, session };
}

describe("Wanda and Cosmo at the tool gate", () => {
	it("leaves the session untouched under default settings", async () => {
		const { run, execute, select, session } = harness({});
		await run("write", "write");
		expect(execute).toHaveBeenCalledTimes(1);
		expect(select).not.toHaveBeenCalled();
		expect(session.getEntries()).toEqual([]);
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

	it("blocks a write tool in plan mode and runs a read tool", async () => {
		const { run, execute } = harness({ "continuum.plan": true });
		await expect(run("write", "write")).rejects.toThrow("plan mode only allows reading");
		expect(execute).not.toHaveBeenCalled();
		await run("read", "read");
		expect(execute).toHaveBeenCalledTimes(1);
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

	it("asks through omp's approval prompt, even in yolo, on every call", async () => {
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
