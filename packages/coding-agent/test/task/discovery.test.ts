import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { disableProvider, enableProvider } from "@swcstudio/continuum-coding-agent/capability";
import { clearCache as clearFsCache } from "@swcstudio/continuum-coding-agent/capability/fs";
import { clearAgentPluginRootCache } from "@swcstudio/continuum-coding-agent/discovery/agent-plugin-format";
import { clearClaudePluginRootsCache, injectPluginDirRoots } from "@swcstudio/continuum-coding-agent/discovery/helpers";
import {
	clearContinuumExtensionCliRoots,
	injectContinuumExtensionCliRoots,
} from "@swcstudio/continuum-coding-agent/discovery/continuum-extension-roots";
import * as agentParser from "@swcstudio/continuum-coding-agent/task/agents";
import { discoverAgents } from "@swcstudio/continuum-coding-agent/task/discovery";
import { createAgentFileCache } from "@swcstudio/continuum-coding-agent/task/discovery-cache";
import { removeWithRetries } from "@swcstudio/continuum-utils";

function markdown(
	name: string,
	description: string,
	body: string,
	model?: string,
	tools?: string,
	skills?: string,
): string {
	const fields = [`name: ${name}`, `description: ${description}`];
	if (model) fields.push(`model: ${model}`);
	if (tools) fields.push(`tools: ${tools}`);
	if (skills) fields.push(`skills: ${skills}`);
	return ["---", ...fields, "---", body].join("\n");
}

const CONTINUUM_AGENT_MD = markdown(
	"continuum-test-agent",
	"CONTINUUM-native test agent.",
	"You are an CONTINUUM task agent.",
);
const CLAUDE_AGENT_MD = markdown("cc-test-agent", "Claude Code agent.", "body", "sonnet", "Read, Grep");

async function writeAgent(root: string, name: string, body: string): Promise<void> {
	await Bun.write(path.join(root, "agents", `${name}.md`), body);
}

async function writeContinuumPluginAgent(home: string): Promise<void> {
	const userPluginsRoot = path.join(home, ".continuum", "plugins");
	const pluginRoot = path.join(userPluginsRoot, "node_modules", "loom");
	await Bun.write(
		path.join(pluginRoot, "package.json"),
		JSON.stringify({ name: "loom", version: "1.0.0", continuum: { version: "1.0.0" } }),
	);
	await Bun.write(
		path.join(userPluginsRoot, "package.json"),
		JSON.stringify({
			name: "continuum-plugins-root",
			version: "0.0.0",
			dependencies: { loom: "1.0.0" },
		}),
	);
	await writeAgent(pluginRoot, "loom-verify-spec", markdown("loom-verify-spec", "Plugin agent.", "Verify the spec."));
}

// Register an continuum-installed marketplace plugin via the CONTINUUM plugin registry
// (`~/.continuum/plugins/installed_plugins.json`), the path listClaudePluginRoots
// reads as origin "continuum" — distinct from the node_modules path above. `manifest`
// controls the declared plugin dialect: `.continuum-plugin/plugin.json` (CONTINUUM-native),
// `.claude-plugin/plugin.json` (Claude Code), `both` (CONTINUUM wins by precedence),
// or `none` (bare directory).
async function writeContinuumMarketplacePlugin(
	home: string,
	options: {
		agentName: string;
		model: string;
		manifest: "continuum" | "claude" | "both" | "none";
		tools?: string;
		skills?: string;
	},
): Promise<void> {
	const pluginRoot = path.join(home, "marketplace-cache", options.agentName);
	const { agentName, manifest, model, tools, skills } = options;
	await writeAgent(pluginRoot, agentName, markdown(agentName, "Plugin probe.", "body", model, tools, skills));
	for (const dialect of ["continuum", "claude"]) {
		if (manifest === dialect || manifest === "both") {
			await Bun.write(
				path.join(pluginRoot, `.${dialect}-plugin`, "plugin.json"),
				JSON.stringify({ name: agentName }),
			);
		}
	}

	const registryDir = path.join(home, ".continuum", "plugins");
	await Bun.write(
		path.join(registryDir, "installed_plugins.json"),
		JSON.stringify({
			version: 1,
			plugins: {
				[`${options.agentName}@my-marketplace`]: [
					{ installPath: pluginRoot, version: "1.0.0", scope: "user", enabled: true },
				],
			},
		}),
	);
}

describe("discoverAgents", () => {
	let tempHome: string;
	let projectDir: string;

	beforeEach(async () => {
		tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "continuum-task-agent-discovery-"));
		projectDir = path.join(tempHome, "project");
		await fs.mkdir(projectDir, { recursive: true });
	});

	afterEach(async () => {
		enableProvider("omp-plugins"); // rename:keep
		clearContinuumExtensionCliRoots();
		await injectPluginDirRoots(tempHome, []);
		clearClaudePluginRootsCache();
		clearAgentPluginRootCache();
		clearFsCache();
		await removeWithRetries(tempHome);
	});

	test("loads CONTINUUM agents but skips Claude Code custom agents", async () => {
		await fs.mkdir(path.join(projectDir, ".continuum", "agents"), { recursive: true });
		await Bun.write(path.join(projectDir, ".continuum", "agents", "continuum-test-agent.md"), CONTINUUM_AGENT_MD);

		await fs.mkdir(path.join(tempHome, ".claude", "agents"), { recursive: true });
		await Bun.write(path.join(tempHome, ".claude", "agents", "user-cc-test-agent.md"), CLAUDE_AGENT_MD);
		await fs.mkdir(path.join(projectDir, ".claude", "agents"), { recursive: true });
		await Bun.write(path.join(projectDir, ".claude", "agents", "project-cc-test-agent.md"), CLAUDE_AGENT_MD);

		const { agents, projectAgentsDir } = await discoverAgents(projectDir, tempHome);
		const names = agents.map(agent => agent.name);

		expect(names).toContain("continuum-test-agent");
		expect(names).not.toContain("cc-test-agent");
		expect(projectAgentsDir).toBe(path.join(projectDir, ".continuum", "agents"));
	});

	test("reuses a persisted parse, but reparses a same-size edit with a restored mtime", async () => {
		const file = path.join(projectDir, "probe.md");
		const snapshot = path.join(tempHome, "cache", "agents.bin");
		const mtime = new Date("2024-01-01T00:00:00Z");
		await Bun.write(file, CONTINUUM_AGENT_MD);
		await fs.utimes(file, mtime, mtime);

		const cold = createAgentFileCache(snapshot);
		const original = await cold.load(file, "project");
		await cold.save();

		const parse = spyOn(agentParser, "parseAgent");
		try {
			const warm = createAgentFileCache(snapshot);
			expect(await warm.load(file, "project")).toEqual(original);
			expect(parse).not.toHaveBeenCalled();

			// The cache signature includes ctimeNs. The same-size edit only shows up
			// through ctime, so wait until the clock has ticked past the ctime baked
			// into the persisted signature before making the edit.
			const signedStat = await fs.stat(file, { bigint: true });
			for (let i = 0; i < 500; i++) {
				await fs.utimes(file, mtime, mtime);
				if ((await fs.stat(file, { bigint: true })).ctimeNs !== signedStat.ctimeNs) break;
				await Bun.sleep(2);
			}
			expect((await fs.stat(file, { bigint: true })).ctimeNs).not.toBe(signedStat.ctimeNs);

			await Bun.write(file, CONTINUUM_AGENT_MD.replace("You are", "You use"));
			await fs.utimes(file, mtime, mtime);
			const edited = createAgentFileCache(snapshot);
			expect((await edited.load(file, "project"))?.systemPrompt).toBe("You use an CONTINUUM task agent.");
			expect(parse).toHaveBeenCalledTimes(1);

			await Bun.write(snapshot, "not a cache");
			const corrupt = createAgentFileCache(snapshot);
			expect((await corrupt.load(file, "project"))?.systemPrompt).toBe("You use an CONTINUUM task agent.");
			expect(parse).toHaveBeenCalledTimes(2);
		} finally {
			parse.mockRestore();
		}
	});

	test("rescans additions and removals and promotes the next definition of the same name", async () => {
		const dir = path.join(projectDir, ".continuum", "agents");
		const first = path.join(dir, "01-primary.md");
		await fs.mkdir(dir, { recursive: true });
		await Bun.write(first, CONTINUUM_AGENT_MD);
		await Bun.write(path.join(dir, "02-fallback.md"), CONTINUUM_AGENT_MD.replace("You are", "You were"));

		const before = await discoverAgents(projectDir, tempHome);
		expect(before.agents.find(agent => agent.name === "continuum-test-agent")?.filePath).toBe(first);

		await fs.unlink(first);
		await Bun.write(
			path.join(dir, "03-new.md"),
			CONTINUUM_AGENT_MD.replace("continuum-test-agent", "continuum-new-agent"),
		);
		const after = await discoverAgents(projectDir, tempHome);
		expect(after.agents.find(agent => agent.name === "continuum-test-agent")?.systemPrompt).toBe(
			"You were an CONTINUUM task agent.",
		);
		expect(after.agents.some(agent => agent.name === "continuum-new-agent")).toBe(true);
	});

	test.each([true, false])("discovers npm plugin agents only when continuum-plugins=%s", async enabled => {
		await writeContinuumPluginAgent(tempHome);
		if (!enabled) disableProvider("omp-plugins"); // rename:keep
		const { agents } = await discoverAgents(projectDir, tempHome);
		expect(agents.some(agent => agent.name === "loom-verify-spec")).toBe(enabled);
	});

	test("CLI extension agents win over project `extensions:` settings on dedup", async () => {
		// listContinuumExtensionRoots returns roots in source-precedence order
		// (CLI > project settings > user settings > installed plugins). Agents
		// must honor that order so the `task` surface dedups identically to
		// the skills/hooks/tools surface in discovery/continuum-plugins.ts.
		const cliExt = path.join(tempHome, "cli-ext");
		const projectExt = path.join(tempHome, "project-ext");
		await writeAgent(cliExt, "collide", markdown("collide", "from-cli", "cli body"));
		await writeAgent(projectExt, "collide", markdown("collide", "from-project-settings", "project body"));
		await Bun.write(
			path.join(projectDir, ".continuum", "settings.json"),
			JSON.stringify({ extensions: [projectExt] }),
		);
		injectContinuumExtensionCliRoots([cliExt], tempHome, projectDir);

		const { agents } = await discoverAgents(projectDir, tempHome);
		const collide = agents.find(agent => agent.name === "collide");

		expect(collide?.description).toBe("from-cli");
		expect(collide?.filePath).toBe(path.join(cliExt, "agents", "collide.md"));
	});

	// An extension package keeps the CONTINUUM dialect, but Claude Code's `skills` preloads skills rather than limiting them,
	// so a package whose manifest declares the Claude format drops it as a Claude plugin root does.
	test.each([
		{ manifest: "none", expectedSkills: ["alpha", "review-*"] },
		{ manifest: "claude", expectedSkills: undefined },
	] as const)("an extension package's agent keeps `skills` unless its manifest is Claude's ($manifest)", async row => {
		const ext = path.join(tempHome, "skills-ext");
		await writeAgent(
			ext,
			"ext-probe",
			markdown("ext-probe", "Extension probe.", "body", undefined, undefined, "alpha, review-*"),
		);
		if (row.manifest === "claude") {
			await Bun.write(path.join(ext, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "skills-ext" }));
		}
		injectContinuumExtensionCliRoots([ext], tempHome, projectDir);

		const { agents } = await discoverAgents(projectDir, tempHome);
		const found = agents.find(agent => agent.name === "ext-probe");
		if (!found) throw new Error("Expected extension package agent");
		expect(found.skills).toEqual(row.expectedSkills && [...row.expectedSkills]);
	});

	test("explicit-only CLI roots expose only explicitly named package agents", async () => {
		const staleExt = path.join(tempHome, "stale-ext");
		const explicitExt = path.join(tempHome, "explicit-ext");
		const settingsExt = path.join(tempHome, "settings-ext");
		for (const [root, name] of [
			[staleExt, "stale-agent"],
			[explicitExt, "explicit-agent"],
			[settingsExt, "settings-agent"],
		] as const) {
			await writeAgent(root, name, markdown(name, name, "body"));
		}
		await Bun.write(
			path.join(projectDir, ".continuum", "settings.json"),
			JSON.stringify({ extensions: [settingsExt] }),
		);
		await writeContinuumPluginAgent(tempHome);

		injectContinuumExtensionCliRoots([staleExt], tempHome, projectDir);
		injectContinuumExtensionCliRoots([explicitExt], tempHome, projectDir, {
			mode: "explicit-only",
			replace: true,
		});

		const { agents } = await discoverAgents(projectDir, tempHome);
		const names = agents.map(agent => agent.name);

		expect(names).toContain("explicit-agent");
		for (const name of ["stale-agent", "settings-agent", "loom-verify-spec"]) expect(names).not.toContain(name);
	});

	test("discovers agents from a user-scope --plugin-dir root (#11151)", async () => {
		// `--plugin-dir` roots ride the shared plugin registry as user-scope, origin
		// "plugin-dir" entries; user-scope roots must not be dropped.
		const pluginDir = path.join(tempHome, "my-plugin");
		await writeAgent(pluginDir, "plugin-dir-agent", markdown("plugin-dir-agent", "Explicit plugin agent.", "body"));
		await injectPluginDirRoots(tempHome, [pluginDir], projectDir);

		const { agents } = await discoverAgents(projectDir, tempHome);
		const names = agents.map(agent => agent.name);

		expect(names).toContain("plugin-dir-agent");
	});

	// continuum-installed marketplace plugins use their manifest dialect, not the install origin (#12028, #12031).
	// Claude Code's `skills` preloads skills rather than limiting them, so only the Claude dialect drops it.
	const requestedTools = "Read, WebFetch, TodoWrite, AskUserQuestion, MultiEdit, Agent";
	const skillsAllowlist = ["alpha", "review-*"];
	test.each([
		{ manifest: "none", expectedModel: ["@advisor", "@smol"], expectedSkills: skillsAllowlist },
		{ manifest: "both", expectedModel: ["@advisor", "@smol"], expectedSkills: skillsAllowlist },
		{
			manifest: "claude",
			expectedModel: undefined,
			expectedTools: ["read", "todo", "ask", "edit", "task"],
			spawns: "*",
			expectedSkills: undefined,
		},
		{
			manifest: "continuum",
			expectedModel: ["@advisor", "@smol"],
			expectedTools: ["read", "WebFetch", "TodoWrite", "AskUserQuestion", "MultiEdit", "Agent"],
			expectedSkills: skillsAllowlist,
		},
	] as const)("applies the marketplace agent dialect for $manifest", async row => {
		enableProvider("claude-plugins");
		await writeContinuumMarketplacePlugin(tempHome, {
			agentName: "probe",
			manifest: row.manifest,
			model: row.manifest === "claude" ? "sonnet" : '["@advisor", "@smol"]',
			tools: "expectedTools" in row ? requestedTools : undefined,
			skills: skillsAllowlist.join(", "),
		});
		const { agents } = await discoverAgents(projectDir, tempHome);
		const found = agents.find(agent => agent.name === "probe");
		if (!found) throw new Error("Expected marketplace agent");
		expect(found.model).toEqual(row.expectedModel && [...row.expectedModel]);
		expect(found.skills).toEqual(row.expectedSkills);
		if (row.expectedTools) {
			expect(found.tools).toEqual([...row.expectedTools]);
			expect(found.spawns).toBe("spawns" in row ? row.spawns : undefined);
		}
	});
});
