import * as fs from "node:fs/promises";
import * as path from "node:path";
import { benchSettingsYaml } from "../bench-settings";
import { routingModelsYaml } from "./forwarder";
import type { AgentBinaries, AgentConfig, GatewayConfig, GuestArch } from "./types";
import type { TrialVm } from "./vmon";
import { each, eachAsync } from "@swcstudio/continuum-kernel/unfold";

const REPO_ROOT = path.resolve(import.meta.dir, "../../../..");
const CODING_AGENT_DIR = path.join(REPO_ROOT, "packages", "coding-agent");
const NATIVES_DIR = path.join(REPO_ROOT, "packages", "natives", "native");

function shellQuote(value: string): string {
	return `'${value.replaceAll("'", `'"'"'`)}'`;
}

async function run(command: string[], cwd?: string): Promise<void> {
	const process = Bun.spawn(command, { cwd, stdout: "inherit", stderr: "inherit" });
	const exitCode = await process.exited;
	if (exitCode !== 0) throw new Error(`${command.join(" ")} exited with code ${exitCode}`);
}
/**
 * Refresh cross-target `continuum_natives.linux-<arch>*.node` files in
 * `packages/natives/native/` from the published npm leaf package.
 *
 * The binary build embeds whatever `.node` files sit in that directory; on a
 * non-linux host they are stale local cross-builds that can fail `dlopen`
 * inside task guests (undefined libstdc++ symbols). The matching published
 * leaf is the artifact real installs load, so it is the ground truth for
 * embedding; an unpublished working-tree version fails instead of risking
 * loader/API skew.
 */
async function refreshCrossNatives(arches: GuestArch[], version: string): Promise<void> {
	await eachAsync(arches, async arch => {
		if (process.platform === "linux" && process.arch === arch) return;
		const pkg = `continuum-natives-linux-${arch}`;
		const response = await fetch(`https://registry.npmjs.org/@swcstudio/${pkg}/-/${pkg}-${version}.tgz`);
		if (!response.ok) throw new Error(`Fetching @swcstudio/${pkg}@${version} failed: HTTP ${response.status}`);
		const archive = new Bun.Archive(await response.arrayBuffer());
		let extracted = 0;
		await eachAsync(await archive.files(), async ([entry, file]) => {
			const name = path.posix.basename(entry);
			if (!name.startsWith(`continuum_natives.linux-${arch}`) || !name.endsWith(".node")) return;
			await Bun.write(path.join(NATIVES_DIR, name), file);
			extracted++;
		});
		if (extracted === 0) throw new Error(`@swcstudio/${pkg}@${version} tarball contained no .node files`);
	});
}

/** Build and cache self-contained continuum binaries for the selected guest architectures. */
export async function prepareAgentBinaries(opts: {
	arches: GuestArch[];
	cacheDir: string;
	rebuild: boolean;
}): Promise<AgentBinaries> {
	const manifest = (await Bun.file(path.join(CODING_AGENT_DIR, "package.json")).json()) as { version?: unknown };
	if (typeof manifest.version !== "string" || manifest.version.length === 0) {
		throw new Error("packages/coding-agent/package.json has no valid version");
	}

	const arches = [...new Set(opts.arches)];
	const cached: Partial<Record<GuestArch, string>> = {};
	each(arches, arch => {
		cached[arch] = path.join(opts.cacheDir, `omp-linux-${arch}-${manifest.version}`);
	});
	const missing: GuestArch[] = [];
	await eachAsync(arches, async arch => {
		if (opts.rebuild || !(await Bun.file(cached[arch]!).exists())) missing.push(arch);
	});

	if (missing.length > 0) {
		await fs.mkdir(opts.cacheDir, { recursive: true });
		await refreshCrossNatives(missing, manifest.version);
		const targets = missing.map(arch => `linux-${arch}`).join(",");
		await run(["bun", "scripts/ci-release-build-binaries.ts", "--targets", targets], REPO_ROOT);
		await eachAsync(missing, async arch => {
			const source = path.join(CODING_AGENT_DIR, "binaries", `omp-linux-${arch}`);
			const destination = cached[arch]!;
			if (!(await Bun.file(source).exists())) throw new Error(`Binary build did not produce ${source}`);
			await Bun.write(destination, Bun.file(source));
			await fs.chmod(destination, 0o755);
		});
	}

	const binaries: AgentBinaries = { version: manifest.version };
	each(arches, arch => {
		binaries[arch] = cached[arch];
	});
	return binaries;
}

/** Upload the continuum binary into one running trial VM; returns its guest path. */
export async function installAgent(vm: TrialVm, binaries: AgentBinaries): Promise<string> {
	const binary = binaries[vm.arch];
	if (!binary) throw new Error(`No continuum binary available for guest architecture ${vm.arch}`);

	const entrypoint = "/opt/continuum/continuum";
	const mkdir = await vm.exec("mkdir -p /opt/continuum");
	if (mkdir.exitCode !== 0) throw new Error(`Could not create /opt/continuum: ${mkdir.stderr.trim()}`);
	await vm.copyTo(binary, entrypoint);
	const chmod = await vm.exec(`chmod 755 ${shellQuote(entrypoint)}`);
	if (chmod.exitCode !== 0) throw new Error(`Could not make continuum executable: ${chmod.stderr.trim()}`);
	const warmup = await vm.exec(`${shellQuote(entrypoint)} --version`);
	if (warmup.exitCode !== 0) throw new Error(`continuum --version failed: ${warmup.stderr.trim()}`);
	return entrypoint;
}

/** Write credential-free continuum configuration into the guest: gateway providers, then forwarded host providers. */
export async function configureAgent(vm: TrialVm, gateway: GatewayConfig, agent: AgentConfig): Promise<void> {
	const modelsYaml = routingModelsYaml(gateway);
	const configYaml = `providers:
  openrouterVariant: ${gateway.openrouterVariant}
modelRoles:
  vision: openrouter/qwen/qwen3.7-flash
edit:
  mode: replace
web_search:
  enabled: false
find:
  enabled: ${agent.tools.includes("find")}
${benchSettingsYaml()}`;
	const writeConfig = await vm.exec(
		`mkdir -p "$HOME/.continuum/agent"\ncat > "$HOME/.continuum/agent/models.yml" <<'CONTINUUM_MODELS_EOF'\n${modelsYaml}CONTINUUM_MODELS_EOF\ncat > "$HOME/.continuum/agent/config.yml" <<'CONTINUUM_CONFIG_EOF'\n${configYaml}CONTINUUM_CONFIG_EOF`,
	);
	if (writeConfig.exitCode !== 0)
		throw new Error(`Could not install continuum configuration: ${writeConfig.stderr.trim()}`);
}
