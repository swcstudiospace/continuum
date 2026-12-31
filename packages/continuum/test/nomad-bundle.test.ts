import { beforeAll, describe, expect, it } from "bun:test";
import * as path from "node:path";
import { bootConnectionsConfig } from "../src/boot-connections";
import { cosmoTransportConfig } from "../src/cosmo-core/transport";
import { dataPlaneConfig } from "../src/data-plane";

const BUNDLE_ROOT = path.resolve(import.meta.dir, "../../../infra/nomad");
const AGENT_DROPIN = "agent/zz-continuum-harness.hcl";
const SYSTEMD_DROPIN = "agent/cosmo-nomad-continuum-harness.conf";
const JOB_FILE = "jobs/continuum-harness.nomad.hcl";
const README_FILE = "README.md";
const BUNDLE_FILES = [README_FILE, AGENT_DROPIN, SYSTEMD_DROPIN, JOB_FILE] as const;

const ENV_LINE = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*"([^"]*)"\s*$/gm;
const NOMAD_PLACEHOLDER = /\$\{([A-Za-z0-9_]+)\}/g;
const KNOWN_NOMAD_VALUES: Readonly<Record<string, string>> = {
	NOMAD_SECRETS_DIR: "/nomad/alloc/secrets",
	NOMAD_IP_http: "127.0.0.1",
	NOMAD_PORT_http: "23456",
};
const NATS_URL_LINE = /^OMEGA_NATS_URL=(nats:\/\/.*)$/m;

let job = "";
let agentDropIn = "";
let systemdDropIn = "";
let readme = "";

function bundlePath(relative: string): string {
	return path.join(BUNDLE_ROOT, relative);
}

async function readRequired(relative: string): Promise<string> {
	const file = Bun.file(bundlePath(relative));
	if (!(await file.exists())) throw new Error(`missing bundle file: infra/nomad/${relative}`);
	return file.text();
}

function parseEnvBlock(source: string): Record<string, string> {
	const block = /\n\s*env\s*\{([\s\S]*?)\n\s*\}/.exec(source);
	if (!block) throw new Error("job has no env block");
	const pairs = Array.from(block[1].matchAll(ENV_LINE), match => [match[1], match[2]] as const);
	return Object.fromEntries(pairs);
}

function substitutePlaceholders(env: Readonly<Record<string, string>>): Record<string, string> {
	return Object.fromEntries(
		Object.entries(env).map(([key, value]) => {
			const resolved = value.replace(NOMAD_PLACEHOLDER, (whole: string, name: string) => {
				const known = KNOWN_NOMAD_VALUES[name];
				if (known === undefined) throw new Error(`unexpected Nomad placeholder ${whole}`);
				return known;
			});
			return [key, resolved] as const;
		}),
	);
}

function renderedNatsUrl(source: string): string {
	const match = NATS_URL_LINE.exec(source);
	if (!match) throw new Error("job does not render OMEGA_NATS_URL");
	const template = match[1];
	if (!template.includes('nomadService "cosmo-nats"') || !template.includes("{{ .Address }}:{{ .Port }}")) {
		throw new Error("OMEGA_NATS_URL template drifted from the cosmo-nats Nomad service registration");
	}
	return template
		.replace(/\{\{\s*range\s+nomadService\s+"cosmo-nats"\s*\}\}/, "")
		.replace(/\{\{\s*\.Address\s*\}\}/, "cosmo-nats-address")
		.replace(/\{\{\s*\.Port\s*\}\}/, "4222")
		.replace(/\{\{\s*end\s*\}\}/, "");
}

beforeAll(async () => {
	[job, agentDropIn, systemdDropIn, readme] = await Promise.all([
		readRequired(JOB_FILE),
		readRequired(AGENT_DROPIN),
		readRequired(SYSTEMD_DROPIN),
		readRequired(README_FILE),
	]);
});

describe("Nomad bundle files", () => {
	it("ships every deployable file", async () => {
		const checks = await Promise.all(
			BUNDLE_FILES.map(async relative => ({
				relative,
				exists: await Bun.file(bundlePath(relative)).exists(),
			})),
		);
		expect(checks.filter(check => !check.exists).map(check => check.relative)).toEqual([]);
	});

	it("documents health, readiness, status and rollback without literal secrets", () => {
		expect(readme).toContain("/health");
		expect(readme).toContain("/ready");
		expect(readme).toContain("/status");
		expect(readme).toContain("nomad job stop");
		expect(readme).toContain("CONTINUUM_HARNESS");
		expect(readme).toContain("Flow.ensureStream()");
		expect(readme).toContain("/data/opt/continuum-harness/current");
		expect(readme).toContain("CapabilityBoundingSet=~");
		expect(readme).toContain("nomad/jobs/cosmo-databend/credentials");
		expect(readme).toContain("/home/administrator/.omega-host/nats/token");
		expect(readme).toContain("cosmo_host_unavailable");
		expect(readme).toContain("/connector/tools");
		const bundleText = [job, agentDropIn, systemdDropIn, readme].join("\n");
		expect(bundleText).not.toMatch(/[0-9a-f]{32,}/i);
	});
});

describe("continuum-harness job", () => {
	it("declares the Cosmo service job and /ready health check", () => {
		expect(job).toMatch(/job\s+"continuum-harness"\s*\{/);
		expect(job).toMatch(/datacenters\s*=\s*\["cosmo"\]/);
		expect(job).toMatch(/namespace\s*=\s*"default"/);
		expect(job).toMatch(/type\s*=\s*"service"/);
		expect(job).toMatch(/group\s+"harness"\s*\{/);
		expect(job).toMatch(/count\s*=\s*1/);
		expect(job).toMatch(/auto_revert\s*=\s*true/);
		expect(job).toMatch(/health_check\s*=\s*"checks"/);
		expect(job).toMatch(/port\s+"http"\s*\{/);
		expect(job).toMatch(/provider\s*=\s*"nomad"/);
		expect(job).toMatch(/address_mode\s*=\s*"host"/);
		expect(job).toMatch(/path\s*=\s*"\/ready"/);
	});

	it("runs raw_exec tasks from the pinned release directory", () => {
		expect(job.match(/driver\s*=\s*"raw_exec"/g)?.length).toBe(2);
		expect(job).toMatch(/work_dir\s*=\s*"\/data\/opt\/continuum-harness\/current"/);
		expect(job).toMatch(/args\s*=\s*\["install", "--frozen-lockfile", "--ignore-scripts"\]/);
		expect(job).toMatch(/lifecycle\s*\{\s*hook\s*=\s*"prestart"\s*\}/);
		expect(job).toMatch(/args\s*=\s*\["packages\/continuum\/src\/serve\.ts"\]/);
		expect(job).toMatch(/kill_signal\s*=\s*"SIGTERM"/);
		expect(job).toMatch(/kill_timeout\s*=\s*"30s"/);
	});

	it("renders secrets through Nomad templates and NATS URL via service discovery", () => {
		expect(job).toContain('nomadVar "nomad/jobs/cosmo-databend/credentials"');
		expect(job).toContain(".root_password");
		expect(job).toContain('file "/home/administrator/.omega-host/nats/token"');
		expect(job).toMatch(
			/destination\s*=\s*"secrets\/databend\.pass"[\s\S]*?perms\s*=\s*"0600"[\s\S]*?change_mode\s*=\s*"restart"/,
		);
		expect(job).toMatch(
			/destination\s*=\s*"secrets\/nats\.token"[\s\S]*?perms\s*=\s*"0600"[\s\S]*?change_mode\s*=\s*"restart"/,
		);
		expect(job).toContain('nomadService "cosmo-nats"');
		expect(job).toContain("{{ .Address }}:{{ .Port }}");
		expect(job).toMatch(/destination\s*=\s*"local\/nats\.env"[\s\S]*?env\s*=\s*true/);
		expect(job).not.toMatch(/\broot_password\s*=\s*"/);
		expect(job).not.toMatch(/\b(?:password|token)\s*=\s*"[^"]+"/);
	});
});

describe("job env to config helpers", () => {
	it("stays drift-free with the Harness config helpers", () => {
		const staticEnv = parseEnvBlock(job);
		expect(Object.keys(staticEnv).sort()).toEqual([
			"HARNESS_CORE_REPO",
			"HARNESS_COSMO_URL",
			"HARNESS_SERVICE_HOST",
			"HARNESS_SERVICE_PORT",
			"HARNESS_SWARM_REPO",
			"HOME",
			"OMEGA_DATABEND_PASSWORD_PATH",
			"OMEGA_DATABEND_ROLE",
			"OMEGA_DATABEND_URL",
			"OMEGA_DATABEND_USER",
			"OMEGA_NATS_TOKEN_PATH",
		]);
		expect(staticEnv.HOME).toBe("/home/administrator");
		expect(staticEnv.HARNESS_CORE_REPO).toBe("/home/administrator/src/repos/gsd-pstack");
		expect(staticEnv.HARNESS_SWARM_REPO).toBe("/home/administrator/src/repos/agent-swarm");
		expect(staticEnv.OMEGA_DATABEND_URL).toBe("http://127.0.0.1:8000");
		expect(staticEnv.OMEGA_DATABEND_USER).toBe("root");
		expect(staticEnv.OMEGA_DATABEND_ROLE).toBe("");
		expect(staticEnv.OMEGA_DATABEND_PASSWORD_PATH).toBe(`\${NOMAD_SECRETS_DIR}/databend.pass`);
		expect(staticEnv.OMEGA_NATS_TOKEN_PATH).toBe(`\${NOMAD_SECRETS_DIR}/nats.token`);
		expect(staticEnv.OMEGA_NATS_URL).toBeUndefined();
		expect(staticEnv.HARNESS_COSMO_URL).toBe(
			"https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run",
		);
		expect(staticEnv.HARNESS_SERVICE_HOST).toBe(`\${NOMAD_IP_http}`);
		expect(staticEnv.HARNESS_SERVICE_PORT).toBe(`\${NOMAD_PORT_http}`);

		const natsUrl = renderedNatsUrl(job);
		expect(natsUrl).toBe("nats://cosmo-nats-address:4222");
		expect(natsUrl).toMatch(/^nats:\/\/[^:]+:\d+$/);
		const env: Record<string, string> = { ...substitutePlaceholders(staticEnv), OMEGA_NATS_URL: natsUrl };
		expect(env.HARNESS_SERVICE_HOST).toBe("127.0.0.1");
		expect(env.HARNESS_SERVICE_PORT).toBe("23456");

		const plane = dataPlaneConfig(env);
		expect(plane.databendUrl).toBe("http://127.0.0.1:8000");
		expect(plane.databendUser).toBe("root");
		expect(plane.databendRole).toBeNull();
		expect(plane.databendPasswordPath).toBe("/nomad/alloc/secrets/databend.pass");
		expect(plane.databendPasswordPath.startsWith("/nomad/alloc/secrets/")).toBe(true);
		expect(plane.natsTokenPath).toBe("/nomad/alloc/secrets/nats.token");
		expect(plane.natsTokenPath.startsWith("/nomad/alloc/secrets/")).toBe(true);
		expect(plane.natsUrl).toBe(natsUrl);

		const boot = bootConnectionsConfig(env);
		expect(boot.coreRepo).toBe("/home/administrator/src/repos/gsd-pstack");
		expect(boot.swarmRepo).toBe("/home/administrator/src/repos/agent-swarm");
		expect(boot.ultrathinkUrl).toBe("https://127.0.0.1:8795/mcp");
		expect(boot.substrateUrl).toBe("http://127.0.0.1:7410/mcp");
		expect(boot.ultrathinkEnvFile).toBe("/etc/ultrathink/ultrathink.env");
		expect(boot.substrateEnvFile).toBe("/etc/substrate/substrate.env");

		const transport = cosmoTransportConfig(env);
		expect(transport.hostUrl).toBe("https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run");
		expect(transport.hostUrl.endsWith("/connector/tools/run")).toBe(true);
		expect(transport.hostTokenFile.endsWith(".omega-host/connector-token")).toBe(true);
		expect(transport.boot).toEqual(boot);
	});
});

describe("cosmo-nomad drop-ins", () => {
	it("allows docker and raw_exec and enables the raw_exec plugin", () => {
		expect(agentDropIn).toMatch(/"driver\.allowlist"\s*=\s*"docker,raw_exec"/);
		expect(agentDropIn).toMatch(/plugin\s+"raw_exec"\s*\{/);
		expect(agentDropIn).toMatch(/enabled\s*=\s*true/);
		expect(path.basename(AGENT_DROPIN) > "cosmo-nomad.hcl").toBe(true);
	});

	it("resets the systemd capability bounding set for sudo -n", () => {
		expect(systemdDropIn).toMatch(/\[Service\]/);
		expect(systemdDropIn).toMatch(/^CapabilityBoundingSet=~$/m);
	});
});
