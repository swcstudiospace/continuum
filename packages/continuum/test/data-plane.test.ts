import { describe, expect, it } from "bun:test";
import {
	dataPlaneConfig,
	HARNESS_DATABASE,
	HARNESS_STREAM,
	HARNESS_SUBJECTS,
	ICEBERG_ADOPTION,
} from "../src/data-plane";
import { contractRef } from "../src/data-mesh";
import { schemaRef } from "../src/event-currents";
import { isHarnessSubject } from "../src/flow";
import { DATA_MESH_DDL } from "../src/data-mesh";
import { EVENT_CURRENTS_DDL } from "../src/event-currents";
import { LEDGER_DDL, escapeLiteral, literal } from "../src/ledger";

describe("data plane namespace", () => {
	it("owns exactly the censused names", () => {
		expect(HARNESS_DATABASE).toBe("continuum_harness");
		expect(HARNESS_STREAM).toBe("CONTINUUM_HARNESS");
		expect(HARNESS_SUBJECTS).toBe("harness.continuum.>");
	});

	it("resolves Cosmo-shaped config from the environment", () => {
		const config = dataPlaneConfig({});
		expect(config.databendUrl).toBe("http://127.0.0.1:18000");
		expect(config.databendUser).toBe("omega_prime");
		expect(config.databendRole).toBe("omega_plane");
		expect(config.database).toBe("continuum_harness");
		expect(config.databendPasswordPath.endsWith(".omega-bridge/databend-omega.pass")).toBe(true);
		expect(config.natsUrl).toBe("nats://127.0.0.1:4422");
		expect(config.natsTokenPath.endsWith(".omega-bridge/nats-plane.token")).toBe(true);
	});

	it("lets the environment override endpoints and credential paths", () => {
		const config = dataPlaneConfig({
			OMEGA_DATABEND_URL: "http://127.0.0.1:9999",
			OMEGA_DATABEND_PASSWORD_PATH: "/tmp/pass",
			OMEGA_NATS_URL: "nats://127.0.0.1:1111",
			OMEGA_NATS_TOKEN_PATH: "/tmp/token",
		});
		expect(config.databendUrl).toBe("http://127.0.0.1:9999");
		expect(config.databendPasswordPath).toBe("/tmp/pass");
		expect(config.natsUrl).toBe("nats://127.0.0.1:1111");
		expect(config.natsTokenPath).toBe("/tmp/token");
	});
});

describe("ledger literal discipline", () => {
	it("renders null, integers and quoted strings", () => {
		expect(literal(null)).toBe("NULL");
		expect(literal(42)).toBe("42");
		expect(literal("plain")).toBe("'plain'");
	});

	it("escapes backslashes and quotes", () => {
		expect(escapeLiteral("a\\b'c")).toBe("a\\\\b\\'c");
		expect(literal("it's")).toBe("'it\\'s'");
	});

	it("refuses NUL bytes and non-integer numbers", () => {
		expect(() => literal("a\0b")).toThrow();
		expect(() => literal(1.5)).toThrow();
	});
});

describe("DDL families", () => {
	it("creates the ledger core in the continuum_* family", () => {
		const ddl = LEDGER_DDL.join("\n");
		expect(ddl).toContain("continuum_graphs");
		expect(ddl).toContain("continuum_transitions");
		expect(ddl).toContain("continuum_snapshots");
		expect(ddl).toContain("continuum_receipts");
	});

	it("creates the data-mesh and event-currents registries", () => {
		expect(DATA_MESH_DDL.join("\n")).toContain("continuum_data_products");
		expect(DATA_MESH_DDL.join("\n")).toContain("continuum_data_contracts");
		const currents = EVENT_CURRENTS_DDL.join("\n");
		expect(currents).toContain("continuum_current_streams");
		expect(currents).toContain("continuum_current_checkpoints");
		expect(currents).toContain("continuum_current_seed_caps");
	});
});

describe("flow subject discipline", () => {
	it("accepts subjects inside the Harness space only", () => {
		expect(isHarnessSubject("harness.continuum.node.1")).toBe(true);
		expect(isHarnessSubject("harness.continuum")).toBe(true);
		expect(isHarnessSubject("harness.events.x")).toBe(false);
		expect(isHarnessSubject("continuum.machine.1")).toBe(false);
	});
});

describe("registry refs", () => {
	it("composes contract and schema refs as path + sha256 of content", () => {
		const ref = contractRef({ artefactPath: "contracts/c.json", artefactContent: "{}" });
		expect(ref.startsWith("contracts/c.json sha256:")).toBe(true);
		expect(ref.length).toBe("contracts/c.json sha256:".length + 64);
		const sref = schemaRef({ schemaArtefactPath: "schemas/s.json", schemaContent: "{}" });
		expect(sref.endsWith(ref.slice(ref.indexOf("sha256:")))).toBe(true);
	});
});

describe("iceberg adoption record", () => {
	it("is host-bound and builds no machinery", () => {
		expect(ICEBERG_ADOPTION.status).toBe("host-bound");
		expect(ICEBERG_ADOPTION.machineryBuilt).toBe(false);
		expect(ICEBERG_ADOPTION.dataMeshProductId).toBe("harness-archive-tier");
	});
});
