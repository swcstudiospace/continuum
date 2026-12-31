import { describe, expect, it } from "bun:test";
import { CONNECTION_NAMES, type ProbeEntry } from "../src/boot-connections";
import { HARNESS_DATABASE, HARNESS_STREAM, HARNESS_SUBJECTS } from "../src/data-plane";
import { createHarnessService, type HarnessServiceDeps, type HarnessStatus } from "../src/service";

const SECRET_SENTINEL = "sentinel-secret-value-never-returned";

const STREAM: { readonly messages: number; readonly subjects: readonly string[] } = {
	messages: 7,
	subjects: [HARNESS_SUBJECTS],
};

function probeEntries(reverse = false): ProbeEntry[] {
	const entries: ProbeEntry[] = CONNECTION_NAMES.map(name => ({
		name,
		at: "2026-12-30T00:00:00.000Z",
		result: { ok: true, summary: {} },
	}));
	return reverse ? entries.toReversed() : entries;
}

interface FakeDepsOptions {
	readonly entries?: readonly ProbeEntry[];
	readonly onQuery?: (sql: string) => Promise<unknown>;
	readonly onStreamInfo?: () => Promise<{ readonly messages: number; readonly subjects: readonly string[] }>;
	readonly onCosmoHostProbe?: () => Promise<void>;
	readonly calls?: { count: number };
}

function fakeDeps(options: FakeDepsOptions = {}): HarnessServiceDeps {
	const calls = options.calls ?? { count: 0 };
	return {
		ledger: {
			query: sql => {
				calls.count += 1;
				return options.onQuery ? options.onQuery(sql) : Promise.resolve([]);
			},
		},
		flow: {
			streamInfo: () => {
				calls.count += 1;
				return options.onStreamInfo ? options.onStreamInfo() : Promise.resolve(STREAM);
			},
		},
		boot: {
			status: () => {
				calls.count += 1;
				return options.entries ?? probeEntries();
			},
		},
		cosmoHost: {
			probe: () => {
				calls.count += 1;
				return options.onCosmoHostProbe ? options.onCosmoHostProbe() : Promise.resolve();
			},
		},
	};
}

describe("Harness service health", () => {
	it("answers /health with 200 and does no I/O even when the ledger throws", async () => {
		const calls = { count: 0 };
		const service = createHarnessService(
			fakeDeps({
				calls,
				onQuery: async () => {
					throw new Error(`ledger failure: ${SECRET_SENTINEL}`);
				},
				onStreamInfo: async () => {
					throw new Error(`flow failure: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/health"));
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("application/json");
		expect(await response.json()).toEqual({ ok: true });
		expect(calls.count).toBe(0);
	});
});

describe("Harness service readiness", () => {
	it("returns 503 with a value-free reason when the ledger fails", async () => {
		const service = createHarnessService(
			fakeDeps({
				onQuery: async () => {
					throw new Error(`ledger unreachable: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/ready"));
		expect(response.status).toBe(503);
		const body = await response.json();
		expect(body).toEqual({ ok: false, reason: "ledger_unavailable" });
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
	});

	it("returns 200 when the ledger query and stream info both succeed", async () => {
		const queried: string[] = [];
		const service = createHarnessService(
			fakeDeps({
				onQuery: async sql => {
					queried.push(sql);
					return [];
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/ready"));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(queried).toEqual(["SELECT 1"]);
	});

	it("returns 503 with a value-free reason when the flow fails", async () => {
		const service = createHarnessService(
			fakeDeps({
				onStreamInfo: async () => {
					throw new Error(`stream info failed: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/ready"));
		expect(response.status).toBe(503);
		const body = await response.json();
		expect(body).toEqual({ ok: false, reason: "flow_unavailable" });
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
	});

	it("reports a combined value-free reason when both probes fail", async () => {
		const service = createHarnessService(
			fakeDeps({
				onQuery: async () => {
					throw new Error(`ledger: ${SECRET_SENTINEL}`);
				},
				onStreamInfo: async () => {
					throw new Error(`flow: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/ready"));
		expect(response.status).toBe(503);
		const body = await response.json();
		expect(body).toEqual({ ok: false, reason: "ledger_and_flow_unavailable" });
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
	});

	it("returns 503 cosmo_host_unavailable without leaking the host probe error", async () => {
		const service = createHarnessService(
			fakeDeps({
				onCosmoHostProbe: async () => {
					throw new Error(`cosmo host unreachable: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/ready"));
		expect(response.status).toBe(503);
		const body = await response.json();
		expect(body).toEqual({ ok: false, reason: "cosmo_host_unavailable" });
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
	});

	it("reports ledger_and_cosmo_host_unavailable when the ledger and Cosmo host probes fail", async () => {
		const service = createHarnessService(
			fakeDeps({
				onQuery: async () => {
					throw new Error(`ledger: ${SECRET_SENTINEL}`);
				},
				onCosmoHostProbe: async () => {
					throw new Error(`cosmo host: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/ready"));
		expect(response.status).toBe(503);
		const body = await response.json();
		expect(body).toEqual({ ok: false, reason: "ledger_and_cosmo_host_unavailable" });
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
	});

	it("probes the Cosmo host on every /ready instead of caching readiness", async () => {
		const calls = { count: 0 };
		let healthy = true;
		const service = createHarnessService(
			fakeDeps({
				calls,
				onCosmoHostProbe: async () => {
					if (!healthy) throw new Error(`cosmo host stale: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const first = await service.fetch(new Request("http://harness.test/ready"));
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ ok: true });
		healthy = false;
		const second = await service.fetch(new Request("http://harness.test/ready"));
		expect(second.status).toBe(503);
		const body = await second.json();
		expect(body).toEqual({ ok: false, reason: "cosmo_host_unavailable" });
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
		expect(calls.count).toBe(6);
	});
});

describe("Harness service status", () => {
	it("lists boot connections in CONNECTION_NAMES order with namespace constants and stream info", async () => {
		const service = createHarnessService(fakeDeps({ entries: probeEntries(true) }));
		const response = await service.fetch(new Request("http://harness.test/status"));
		expect(response.status).toBe(200);
		const body = (await response.json()) as HarnessStatus;
		expect(body.database).toBe(HARNESS_DATABASE);
		expect(body.stream).toBe(HARNESS_STREAM);
		expect(body.subjects).toBe(HARNESS_SUBJECTS);
		expect(body.connections.map(entry => entry.name)).toEqual([...CONNECTION_NAMES]);
		expect(body.flow).toEqual(STREAM);
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
	});

	it("never leaks a raw flow error through /status", async () => {
		const service = createHarnessService(
			fakeDeps({
				onStreamInfo: async () => {
					throw new Error(`raw stream error: ${SECRET_SENTINEL}`);
				},
			}),
		);
		const response = await service.fetch(new Request("http://harness.test/status"));
		expect(response.status).toBe(200);
		const body = (await response.json()) as HarnessStatus;
		expect(body.flow).toBeNull();
		expect(body.connections.map(entry => entry.name)).toEqual([...CONNECTION_NAMES]);
		expect(JSON.stringify(body)).not.toContain(SECRET_SENTINEL);
	});
});

describe("Harness service routing", () => {
	it("returns 404 JSON for an unknown path", async () => {
		const service = createHarnessService(fakeDeps());
		const response = await service.fetch(new Request("http://harness.test/unknown"));
		expect(response.status).toBe(404);
		expect(response.headers.get("content-type")).toContain("application/json");
		expect(await response.json()).toEqual({ ok: false, error: "not_found" });
	});
});
