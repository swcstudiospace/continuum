import { afterEach, expect, test, vi } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import Plugin from "@swcstudio/continuum-coding-agent/commands/plugin";
import * as piUtils from "@swcstudio/continuum-utils";
import type { CliConfig } from "@swcstudio/continuum-utils/cli";

const CLI_CONFIG: CliConfig = { bin: "continuum", version: "0.0.0-test", commands: new Map() };

const plugins = ["a", "b", "c"];
const ids = plugins.map(name => `${name}@m`);

async function writeMarketplace(marketplace: string, version: string): Promise<void> {
	for (const name of plugins) {
		const pluginDir = path.join(marketplace, "plugins", name);
		await Bun.write(path.join(pluginDir, ".claude-plugin", "plugin.json"), JSON.stringify({ name, version }));
		await Bun.write(path.join(pluginDir, "package.json"), JSON.stringify({ name, version, private: true }));
	}
	await Bun.write(
		path.join(marketplace, ".continuum-plugin", "marketplace.json"),
		JSON.stringify({
			name: "m",
			owner: { name: "repro" },
			plugins: plugins.map(name => ({ name, source: `./plugins/${name}`, version })),
		}),
	);
}

afterEach(() => vi.restoreAllMocks());

test("plugin upgrade applies every explicit target (#16829)", async () => {
	using dir = piUtils.TempDir.createSync("continuum-plugin-upgrade-");
	const project = dir.join("project");
	const stdout: string[] = [];
	const stderr: string[] = [];
	vi.spyOn(piUtils, "getPluginsDir").mockReturnValue(dir.join("plugins"));
	vi.spyOn(piUtils, "getPluginsNodeModules").mockReturnValue(dir.join("plugins", "node_modules"));
	vi.spyOn(piUtils, "getPluginsPackageJson").mockReturnValue(dir.join("plugins", "package.json"));
	vi.spyOn(piUtils, "getPluginsLockfile").mockReturnValue(dir.join("plugins", "omp-plugins.lock.json")); // rename:keep
	vi.spyOn(piUtils, "getMarketplacesRegistryPath").mockReturnValue(dir.join("marketplaces.json"));
	vi.spyOn(piUtils, "getProjectDir").mockReturnValue(project);
	vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => void stdout.push(args.map(String).join(" ")));
	vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void stderr.push(args.map(String).join(" ")));
	vi.spyOn(process, "exit").mockImplementation(code => {
		throw new Error(`process.exit(${code})`);
	});

	async function continuum(...args: string[]): Promise<string> {
		stdout.length = 0;
		stderr.length = 0;
		try {
			await new Plugin(args, CLI_CONFIG).run();
		} catch (error) {
			throw new Error(`continuum plugin ${args.join(" ")}: ${stderr.join(" ")}`, { cause: error });
		}
		return stdout.join(" ");
	}

	const marketplace = dir.join("marketplace");
	await fs.mkdir(project);
	await writeMarketplace(marketplace, "1.0.0");

	await continuum("marketplace", "add", marketplace);
	for (const id of ids) await continuum("install", id);

	await writeMarketplace(marketplace, "1.0.1");
	await continuum("marketplace", "update", "m");
	await continuum("upgrade", ...ids);

	const installed = JSON.parse(await continuum("list", "--json"));
	expect(
		installed.marketplace
			.map((item: { id: string; entries: { version: string }[] }) => [item.id, item.entries[0]?.version])
			.sort(),
	).toEqual(ids.map(id => [id, "1.0.1"]));
});
