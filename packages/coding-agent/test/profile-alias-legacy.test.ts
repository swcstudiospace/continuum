import { describe, expect, it } from "bun:test";
import { installProfileAlias } from "../src/cli/profile-alias";

const legacyBlock = [
	"# >>> omp profile alias: work >>>", // rename:keep
	"stale definition",
	"# <<< omp profile alias: work <<<", // rename:keep
].join("\n");

async function install(shellPath: string, files: Map<string, string>) {
	const result = await installProfileAlias({
		profile: "work",
		aliasName: "work",
		shellPath,
		platform: "linux",
		homeDir: "/home/me",
		env: {},
		readFile: async filePath => files.get(filePath) ?? "",
		writeFile: async (filePath, content) => {
			files.set(filePath, content);
		},
	});
	return result.configPath;
}

describe("profile alias blocks written under the earlier name", () => {
	it("replaces the block in place instead of appending a second one", async () => {
		const files = new Map([["/home/me/.bashrc", `before\n\n${legacyBlock}\n\nafter\n`]]);
		await install("/bin/bash", files);
		const content = files.get("/home/me/.bashrc") ?? "";
		expect(content).not.toContain("stale definition");
		expect(content.match(/profile alias: work >>>/g)).toHaveLength(1);
		expect(content.startsWith("before\n\n")).toBe(true);
		expect(content.endsWith("\n\nafter\n")).toBe(true);
	});

	it("keeps rewriting the earlier fish file, which would otherwise override the new one", async () => {
		const legacyPath = "/home/me/.config/fish/conf.d/omp-profiles.fish"; // rename:keep
		const files = new Map([[legacyPath, `${legacyBlock}\n`]]);
		expect(await install("/usr/bin/fish", files)).toBe(legacyPath);
		expect(await install("/usr/bin/fish", files)).toBe(legacyPath);
		expect([...files.keys()]).toEqual([legacyPath]);
		expect(files.get(legacyPath)).not.toContain("stale definition");
	});
});
