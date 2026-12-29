import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as os from "node:os";
import * as path from "node:path";
import { TRUNCATE_LENGTHS } from "@swcstudio/continuum-coding-agent/utils/render-utils";
import { Settings } from "@swcstudio/continuum-coding-agent/config/settings";
import * as evalIndex from "@swcstudio/continuum-coding-agent/eval";
import * as pyKernel from "@swcstudio/continuum-coding-agent/eval/py/kernel";
import type { ToolSession } from "@swcstudio/continuum-coding-agent/tools";
import { EvalTool } from "@swcstudio/continuum-coding-agent/tools/eval";
import { resolveEvalBackends } from "@swcstudio/continuum-coding-agent/tools/eval-backends";
import { ToolAbortError } from "@swcstudio/continuum-coding-agent/tools/tool-errors";

import { cfgEvalJs, cfgEvalPy } from "@swcstudio/continuum-coding-agent/eval/settings";
import { cfgToolsMaxTimeout } from "@swcstudio/continuum-coding-agent/tools/settings";
import { evalResult, toolSession } from "../helpers/ucodingagen7";

let originalPiPy: string | undefined;
let originalPiJs: string | undefined;

function restoreEnv(name: "CONTINUUM_PY" | "CONTINUUM_JS", value: string | undefined): void {
	if (value === undefined) {
		delete Bun.env[name];
		return;
	}
	Bun.env[name] = value;
}
function makeSession(settings = Settings.isolated()): ToolSession {
	return toolSession("/tmp/eval-test", { settings });
}

const mockResult = evalResult("ok");

describe("EvalTool language dispatch", () => {
	beforeEach(() => {
		originalPiPy = Bun.env.CONTINUUM_PY;
		originalPiJs = Bun.env.CONTINUUM_JS;
		delete Bun.env.CONTINUUM_PY;
		delete Bun.env.CONTINUUM_JS;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		restoreEnv("CONTINUUM_PY", originalPiPy);
		restoreEnv("CONTINUUM_JS", originalPiJs);
	});

	it("dispatches each cell only to its selected backend, even within one session", async () => {
		vi.spyOn(pyKernel, "checkPythonKernelAvailability").mockResolvedValue({ ok: true });
		vi.spyOn(evalIndex.pythonBackend, "checkAvailability").mockResolvedValue({ ok: true });
		const js = vi.spyOn(evalIndex.jsBackend, "execute").mockResolvedValue(mockResult);
		const py = vi.spyOn(evalIndex.pythonBackend, "execute").mockResolvedValue(mockResult);
		const tool = new EvalTool(makeSession());
		await tool.execute("dispatch-js", { language: "js", code: "x = 1" });
		expect(js).toHaveBeenCalledTimes(1);
		expect(py).not.toHaveBeenCalled();
		await tool.execute("dispatch-py", { language: "py", code: "x = 1" });
		expect(js).toHaveBeenCalledTimes(1);
		expect(py).toHaveBeenCalledTimes(1);
	});

	it("bounds backend probing by the effective global eval timeout and surfaces the probe reason", async () => {
		const settings = Settings.isolated();
		cfgToolsMaxTimeout.set(settings, 1);
		const reason = "No working Python interpreter found. Tried: /shims/python (exit code 1)";
		const probeSpy = vi.spyOn(evalIndex.pythonBackend, "checkAvailability").mockResolvedValue({ ok: false, reason });

		const tool = new EvalTool(makeSession(settings));
		const execution = tool.execute("call-py-probe-timeout", { language: "py", code: "never runs" });
		await expect(execution).rejects.toThrow(/Python backend is unavailable/);
		await expect(execution).rejects.toThrow(reason);

		expect(probeSpy.mock.calls[0]?.[1]).toMatchObject({ timeoutMs: 1_000 });
	});

	it("shortens home paths and bounds a failed Python probe list in the eval error", async () => {
		const home = os.homedir();
		const reason = `No working Python interpreter found. Tried: ${path.join(home, ".local", "share", "mise", "shims", "python")} (exit code 1);\t${Array.from({ length: 40 }, (_, index) => `/opt/broken-${index}/python (exit code 1)`).join("; ")}`;
		vi.spyOn(evalIndex.pythonBackend, "checkAvailability").mockResolvedValue({ ok: false, reason });

		let message = "";
		try {
			await new EvalTool(makeSession()).execute("call-py-probe-failure", { language: "py", code: "never runs" });
		} catch (err) {
			if (err instanceof Error) message = err.message;
		}

		expect(message).toContain("~/.local/share/mise/shims/python (exit code 1)");
		expect(message).not.toContain(home);
		expect(message).not.toContain("\t");
		const lines = message.split("\n");
		expect(lines).toHaveLength(2);
		expect(Bun.stringWidth(lines[1])).toBeLessThanOrEqual(TRUNCATE_LENGTHS.RECAP);
	});

	it("preserves caller cancellation during py availability probing", async () => {
		const settings = Settings.isolated();
		const controller = new AbortController();
		vi.spyOn(evalIndex.pythonBackend, "checkAvailability").mockImplementation(async () => {
			controller.abort();
			return { ok: false };
		});

		const tool = new EvalTool(makeSession(settings));
		await expect(
			tool.execute("call-py-abort", { language: "py", code: "never runs" }, controller.signal),
		).rejects.toBeInstanceOf(ToolAbortError);
	});

	it.each(["py", "js"] as const)("rejects %s cells when that backend is disabled", async language => {
		const settings = Settings.isolated({ [`eval.${language}`]: false });
		const tool = new EvalTool(makeSession(settings));
		await expect(tool.execute("disabled", { language, code: "x = 1" })).rejects.toThrow(`eval.${language} = false`);
	});

	it("uses settings for eval backends whose env flag is unset", () => {
		Bun.env.CONTINUUM_PY = "1";
		const settings = Settings.isolated();
		cfgEvalPy.set(settings, false);
		cfgEvalJs.set(settings, false);

		expect(resolveEvalBackends(makeSession(settings))).toEqual({
			python: true,
			js: false,
		});
	});

	it("lets CONTINUUM_JS disable js execution even when eval.js is enabled", async () => {
		Bun.env.CONTINUUM_JS = "0";
		const settings = Settings.isolated();
		cfgEvalJs.set(settings, true);
		const tool = new EvalTool(makeSession(settings));

		await expect(
			tool.execute("call-js-env-disabled", {
				language: "js",
				code: "const x = 1;",
			}),
		).rejects.toThrow(/CONTINUUM_JS=0/);
	});
});
