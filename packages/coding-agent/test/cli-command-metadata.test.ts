import { describe, expect, it, spyOn } from "bun:test";
import { type CliConfig, type CommandCtor, type CommandMetadata, renderRootHelp } from "@swcstudio/continuum-utils/cli";
import { commands } from "../src/cli-commands";
import { getExtraHelpText } from "../src/cli/help-extra";

function captureStdout(render: () => void): string {
	const chunks: string[] = [];
	const stdoutSpy = spyOn(process.stdout, "write").mockImplementation(chunk => {
		chunks.push(String(chunk));
		return true;
	});
	try {
		render();
	} finally {
		stdoutSpy.mockRestore();
	}
	return chunks.join("");
}

describe("CLI command help metadata", () => {
	it("renders the same root help as the loaded command classes", async () => {
		const metadata = new Map<string, CommandMetadata>();
		const constructors = new Map<string, CommandCtor>();
		for (const entry of commands) {
			expect(entry.help, `${entry.name} must provide static help metadata`).toBeDefined();
			if (!entry.help) continue;
			metadata.set(entry.name, entry.help);
			constructors.set(entry.name, await entry.load());
		}

		const base = { bin: "continuum", version: "test" };
		const metadataConfig: CliConfig<CommandMetadata> = { ...base, commands: metadata };
		const constructorConfig: CliConfig = { ...base, commands: constructors };
		const metadataRoot = captureStdout(() => renderRootHelp(metadataConfig));
		const constructorRoot = captureStdout(() => renderRootHelp(constructorConfig));
		expect(metadataRoot).toBe(constructorRoot);
	});

	it("renders the root help header without a version and without legacy domains", async () => {
		const metadata = new Map<string, CommandMetadata>();
		for (const entry of commands) {
			if (entry.help) metadata.set(entry.name, entry.help);
		}
		const root = captureStdout(() => renderRootHelp({ bin: "continuum", version: "9.9.9-test", commands: metadata }));
		expect(root.split("\n")[0]).toBe("continuum");
		expect(root).not.toContain("9.9.9-test");
		expect(root).not.toContain("omp.sh");
		expect(root).not.toContain("~/.omp");
	});

	it("renders every launch flag once, without the manual plugin duplicate", () => {
		const launch = commands.find(entry => entry.name === "launch");
		expect(launch?.help).toBeDefined();
		const metadata = new Map<string, CommandMetadata>([["launch", launch!.help!]]);
		const root = captureStdout(() => renderRootHelp({ bin: "continuum", version: "test", commands: metadata }));
		for (const name of [
			"fork",
			"session",
			"plugin-dir",
			"trusted-extension",
			"provider-session-id",
			"prompt-cache-key",
		]) {
			expect(root).toContain(`--${name}=<value>`);
		}
		const help = `${root}\n${getExtraHelpText()}`;
		expect(help.match(/--plugin-dir\b/g) ?? []).toHaveLength(1);
	});
});
