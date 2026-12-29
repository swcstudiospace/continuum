import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { type MCPServer, mcpCapability } from "@swcstudio/continuum-coding-agent/capability/mcp";
import { loadCapability } from "@swcstudio/continuum-coding-agent/discovery";
import { TempDir } from "@swcstudio/continuum-utils";
import { restoreEnvValue } from "../helpers/settings-test-state";
import { writeFiles } from "../helpers/tcodingagen30-discovery-context";

const ENV: Record<string, string> = {
	CONTINUUM_MCP_URL: "https://mcp.example.com",
	CONTINUUM_MCP_HEADER: "Bearer test-token",
	CONTINUUM_MCP_ENV: "env-value",
	CONTINUUM_OAUTH_TOKEN_URL: "https://provider.example/token",
	CONTINUUM_OAUTH_CLIENT_ID: "oauth-client-id",
	CONTINUUM_OAUTH_REDIRECT_URI: "https://public.example/oauth/callback",
};

/** `${NAME}` placeholder the loader expands from the environment. */
const envRef = (name: string) => `\${${name}}`;

describe("MCP config discovery", () => {
	const original: Record<string, string | undefined> = {};
	let tmp: TempDir;

	beforeEach(() => {
		tmp = TempDir.createSync("continuum-mcp-json-");
		for (const key in ENV) {
			original[key] = process.env[key];
			process.env[key] = ENV[key];
		}
	});

	afterEach(async () => {
		for (const key in original) restoreEnvValue(key, original[key]);
		await tmp.remove();
	});

	async function load(provider: string, files: Record<string, unknown>): Promise<Map<string, MCPServer>> {
		const json: Record<string, string> = {};
		for (const rel in files) json[rel] = JSON.stringify({ mcpServers: files[rel] });
		await writeFiles(tmp.path(), json);
		const result = await loadCapability<MCPServer>(mcpCapability.id, { cwd: tmp.path(), providers: [provider] });
		return new Map(result.items.map(server => [server.name, server]));
	}

	test("standalone mcp.json/.mcp.json expand env in url, headers, env, auth and oauth without adding fields", async () => {
		const servers = await load("mcp-json", {
			"mcp.json": {
				figma: {
					url: `${envRef("CONTINUUM_MCP_URL")}/mcp`,
					headers: { Authorization: envRef("CONTINUUM_MCP_HEADER") },
					env: { MCP_VALUE: envRef("CONTINUUM_MCP_ENV") },
					auth: { type: "oauth", tokenUrl: envRef("CONTINUUM_OAUTH_TOKEN_URL") },
					oauth: { clientId: envRef("CONTINUUM_OAUTH_CLIENT_ID"), callbackPort: 4317 },
				},
			},
			".mcp.json": {
				slack: {
					url: "https://slack.example.com/mcp",
					oauth: { redirectUri: envRef("CONTINUUM_OAUTH_REDIRECT_URI") },
				},
			},
		});

		const { url, headers, env, auth, oauth } = servers.get("figma")!;
		expect({ url, headers, env, auth, oauth }).toEqual({
			url: "https://mcp.example.com/mcp",
			headers: { Authorization: ENV.CONTINUUM_MCP_HEADER },
			env: { MCP_VALUE: ENV.CONTINUUM_MCP_ENV },
			auth: { type: "oauth", tokenUrl: ENV.CONTINUUM_OAUTH_TOKEN_URL },
			oauth: { clientId: ENV.CONTINUUM_OAUTH_CLIENT_ID, callbackPort: 4317 },
		});
		expect(servers.get("slack")?.oauth).toEqual({ redirectUri: ENV.CONTINUUM_OAUTH_REDIRECT_URI });
		expect(servers.get("slack")?.auth).toBeUndefined();
	});

	// #7652: the Claude importer dropped the per-server `enabled` flag.
	test("claude importer carries enabled: false", async () => {
		const servers = await load("claude", {
			".claude/.mcp.json": {
				markitdown: { command: "uvx", args: ["markitdown-mcp"], type: "stdio", enabled: false },
			},
		});
		expect(servers.get("markitdown")?.enabled).toBe(false);
	});
});
