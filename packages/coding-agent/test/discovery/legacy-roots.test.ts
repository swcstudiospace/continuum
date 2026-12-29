/**
 * `.omp/` and `.pi/` are read beside `.continuum/`: what only they define is picked up, a name
 * `.continuum` also defines is Continuum's, and nothing loads twice.
 */
import { describe, expect, test } from "bun:test";
import * as path from "node:path";
import { loadCapability } from "@swcstudio/continuum-coding-agent/capability";
import { type Hook, hookCapability } from "@swcstudio/continuum-coding-agent/capability/hook";
import { mcpCapability } from "@swcstudio/continuum-coding-agent/capability/mcp";
import { type Skill, skillCapability } from "@swcstudio/continuum-coding-agent/capability/skill";
import { type SlashCommand, slashCommandCapability } from "@swcstudio/continuum-coding-agent/capability/slash-command";
import { loadProvider, useDiscoveryDirs, writeFile } from "../helpers/tcodingagen30-discovery-builtin";

const dirs = useDiscoveryDirs("legacy-roots-");

function seedSkill(root: string, name: string, body: string): void {
	writeFile(path.join(root, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${body}\n---\n${body}\n`);
}

async function skills(): Promise<Array<[string, string]>> {
	const loaded = await loadCapability<Skill>(skillCapability.id, {
		cwd: dirs.project,
		providers: ["native", "omp-dir", "pi-dir"],
	});
	return loaded.items.map(skill => [skill.name, skill._source.provider] as [string, string]).sort();
}

describe("legacy folder roots", () => {
	test("picks up what only .omp or .pi define, at project and user level", async () => {
		writeFile(path.join(dirs.project, ".continuum", "commands", "mine.md"), "mine\n");
		seedSkill(path.join(dirs.project, ".omp"), "from-project-omp", "a");
		seedSkill(path.join(dirs.home, ".pi", "agent"), "from-user-pi", "b");
		writeFile(path.join(dirs.home, ".omp", "agent", "commands", "old.md"), "old\n");

		expect(await skills()).toEqual([
			["from-project-omp", "omp-dir"],
			["from-user-pi", "pi-dir"],
		]);
		const commands = await loadCapability<SlashCommand>(slashCommandCapability.id, {
			cwd: dirs.project,
			providers: ["native", "omp-dir", "pi-dir"],
		});
		expect(commands.items.map(command => [command.name, command._source.provider]).sort()).toEqual([
			["mine", "native"],
			["old", "omp-dir"],
		]);
	});

	test("a name defined in several roots loads once: .continuum, then .omp, then .pi", async () => {
		seedSkill(path.join(dirs.home, ".continuum", "agent"), "shared", "continuum");
		seedSkill(path.join(dirs.home, ".omp", "agent"), "shared", "omp");
		seedSkill(path.join(dirs.home, ".omp", "agent"), "older", "omp");
		seedSkill(path.join(dirs.home, ".pi", "agent"), "older", "pi");
		writeFile(path.join(dirs.project, ".continuum", "hooks", "pre", "bash.sh"), "continuum\n");
		writeFile(path.join(dirs.project, ".omp", "hooks", "pre", "bash.sh"), "omp\n");

		expect(await skills()).toEqual([
			["older", "omp-dir"],
			["shared", "native"],
		]);
		const hooks = await loadCapability<Hook>(hookCapability.id, {
			cwd: dirs.project,
			providers: ["native", "omp-dir", "pi-dir"],
		});
		expect(hooks.items.map(hook => hook.path)).toEqual([
			path.join(dirs.project, ".continuum", "hooks", "pre", "bash.sh"),
		]);
	});

	test("leaves a project without .continuum to the native root, so .omp is not loaded twice", async () => {
		seedSkill(path.join(dirs.project, ".omp"), "solo", "omp");
		const ctx = { cwd: dirs.project, home: dirs.home, repoRoot: dirs.project };

		expect(await loadProvider(skillCapability.id, "omp-dir", ctx)).toEqual([]);
		expect(await skills()).toEqual([["solo", "native"]]);
	});

	test("does not take a legacy home folder for a project's when run at home", async () => {
		writeFile(path.join(dirs.home, ".omp", "mcp.json"), JSON.stringify({ mcpServers: { x: { command: "x" } } }));
		const ctx = { cwd: dirs.home, home: dirs.home, repoRoot: null };

		expect(await loadProvider(mcpCapability.id, "omp-dir", ctx)).toEqual([]);
	});

	test("reads no legacy user folder for a load with its own agent dir", async () => {
		seedSkill(path.join(dirs.home, ".omp", "agent"), "user-omp", "omp");
		const ctx = {
			cwd: dirs.project,
			home: dirs.home,
			repoRoot: dirs.project,
			agentDir: path.join(dirs.root, "isolated"),
		};

		expect(await loadProvider(skillCapability.id, "omp-dir", ctx)).toEqual([]);
		expect(await loadProvider(skillCapability.id, "omp-dir", { ...ctx, agentDir: undefined })).toHaveLength(1);
	});
});
