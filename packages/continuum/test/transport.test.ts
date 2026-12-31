import { describe, expect, it } from "bun:test";
import { type BootTransports, type CaptureResult } from "../src/boot-connections";
import {
	cosmoHostProbeUrl,
	cosmoTransportConfig,
	liveHostProbe,
	liveTransports,
	parseHostProbe,
	type CosmoTransportConfig,
} from "../src/cosmo-core/transport";

const HOST_URL = "https://cosmo.example:8444/connector/tools/run";
const PROBE_URL = "https://cosmo.example:8444/connector/tools";
const TOKEN_FILE = "/tmp/cosmo-token-probe";
const LIVE_SURFACE = JSON.stringify({
	surface: "omega-host-connector/1.0.0",
	tools: [{ name: "a" }, { name: "b" }],
});

function capture(stdout: string, exitCode = 0, stderr = ""): CaptureResult {
	return { exitCode, stdout, stderr };
}

function fakeTransports(shell: BootTransports["shell"]): BootTransports {
	return {
		exec: async () => capture(""),
		shell,
	};
}

function testConfig(): CosmoTransportConfig {
	return cosmoTransportConfig({
		HARNESS_COSMO_URL: HOST_URL,
		HARNESS_COSMO_TOKEN_FILE: TOKEN_FILE,
		HARNESS_COSMO_TIMEOUT_MS: "5000",
	});
}

async function rejectionOf(promise: Promise<void>): Promise<unknown> {
	return promise.then(
		() => undefined,
		(reason: unknown) => reason,
	);
}

describe("cosmoHostProbeUrl", () => {
	it("strips the final /run for the real endpoint shape", () => {
		expect(cosmoHostProbeUrl("https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run")).toBe(
			"https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools",
		);
	});

	it("throws for a URL not ending in /run", () => {
		expect(() => cosmoHostProbeUrl("https://cosmo.example:8444/connector/tools")).toThrow(
			"cosmo host endpoint must end in /run",
		);
		expect(() => cosmoHostProbeUrl("https://cosmo.example:8444/connector/tools/run/extra")).toThrow(
			"cosmo host endpoint must end in /run",
		);
	});
});

describe("parseHostProbe", () => {
	it("accepts the live-shaped connector surface", () => {
		expect(parseHostProbe(LIVE_SURFACE)).toEqual({
			ok: true,
			value: { surface: "omega-host-connector/1.0.0", tools: 2 },
		});
	});

	it("rejects an unauthorized JSON response as an unexpected surface", () => {
		expect(parseHostProbe(JSON.stringify({ ok: false, error: "unauthorized" }))).toEqual({
			ok: false,
			error: "cosmo host: unexpected connector surface",
		});
	});

	it("rejects a wrong surface as an unexpected surface", () => {
		expect(parseHostProbe(JSON.stringify({ surface: "omega-host-connector/0.9.0", tools: [] }))).toEqual({
			ok: false,
			error: "cosmo host: unexpected connector surface",
		});
	});

	it("rejects a non-record JSON body as undecodable", () => {
		expect(parseHostProbe("[]")).toEqual({
			ok: false,
			error: "cosmo host: undecodable connector response",
		});
	});

	it("rejects non-JSON HTML as undecodable", () => {
		expect(parseHostProbe("<html><body>Not Found</body></html>")).toEqual({
			ok: false,
			error: "cosmo host: undecodable connector response",
		});
	});
});

describe("liveHostProbe", () => {
	it("resolves on the live surface and passes the token file and derived probe URL", async () => {
		const calls: { args: readonly string[]; timeoutMs: number }[] = [];
		const transports = fakeTransports(async (_script, args, opts) => {
			calls.push({ args, timeoutMs: opts.timeoutMs });
			return capture(LIVE_SURFACE);
		});
		await liveHostProbe(testConfig(), transports).probe();
		expect(calls).toHaveLength(1);
		expect(calls[0]?.args).toEqual([TOKEN_FILE, PROBE_URL]);
		expect(calls[0]?.timeoutMs).toBe(3000);
	});

	it("rejects on nonzero exit when the connector is unreachable", async () => {
		const transports = fakeTransports(async () => capture("", 7, "curl: (7) Failed to connect"));
		const error = await rejectionOf(liveHostProbe(testConfig(), transports).probe());
		expect(error).toBeInstanceOf(Error);
		const message = (error as Error).message;
		expect(message).toContain("cosmo host probe failed");
		expect(message).not.toContain("cosmo.example");
		expect(message).not.toContain(TOKEN_FILE);
		expect(message).not.toContain("Failed to connect");
	});

	it("rejects a stale 200 JSON response without the connector surface", async () => {
		const transports = fakeTransports(async () => capture(JSON.stringify({ ok: true })));
		const error = await rejectionOf(liveHostProbe(testConfig(), transports).probe());
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toBe("cosmo host: unexpected connector surface");
	});

	it("rejects a stale 200 HTML response", async () => {
		const transports = fakeTransports(async () => capture("<html><body>Not Found</body></html>"));
		const error = await rejectionOf(liveHostProbe(testConfig(), transports).probe());
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toBe("cosmo host: undecodable connector response");
	});
});

describe("liveTransports hostCall", () => {
	it("accepts a valid JSON envelope", async () => {
		const body = JSON.stringify({
			surface: "omega-host-connector/1.0.0",
			tools: [{ name: "store_status" }],
		});
		const transports = fakeTransports(async () => capture(body));
		const result = await liveTransports(testConfig(), transports).hostCall("store_status", {});
		expect(result).toEqual({ ok: true, value: JSON.parse(body) });
	});

	it("rejects a stale 200 HTML response as undecodable", async () => {
		const transports = fakeTransports(async () => capture("<html><body>Not Found</body></html>", 0));
		const result = await liveTransports(testConfig(), transports).hostCall("store_status", {});
		expect(result).toEqual({ ok: false, error: "cosmo host: undecodable connector response" });
	});

	it("rejects exit 22 with a JSON error body and preserves the host error text", async () => {
		const body = JSON.stringify({
			error: "unknown or archived tool: x — the kept surface is closed",
			ok: false,
		});
		const transports = fakeTransports(async () =>
			capture(body, 22, "curl: (22) The requested URL returned error: 422"),
		);
		const result = await liveTransports(testConfig(), transports).hostCall("x", {});
		expect(result).toEqual({
			ok: false,
			error: "host: unknown or archived tool: x — the kept surface is closed",
		});
	});

	it("rejects an unreachable exit 7 with the transport failure", async () => {
		const transports = fakeTransports(async () =>
			capture("", 7, "curl: (7) Failed to connect to 127.0.0.1 port 4000"),
		);
		const result = await liveTransports(testConfig(), transports).hostCall("store_status", {});
		expect(result).toEqual({
			ok: false,
			error: "host transport exit 7: curl: (7) Failed to connect to 127.0.0.1 port 4000",
		});
	});
});
