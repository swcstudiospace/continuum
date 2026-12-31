import { describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { NATIVE_HANDLERS, type NativeContext } from "../src/cosmo-core/native";
import { LspClient, LspMessageParser, encodeLspMessage, findWorkspaceRoot } from "../src/cosmo-core/lsp-client";
import { SkillsPack } from "../src/cosmo-core/skills";
import { CosmoRegistry } from "../src/cosmo-core/registry";

/**
 * Unit tests for the continuum-native LSP client (FLIP-PROOF row 5):
 * JSON-RPC framing, request/response correlation against a fake
 * spawned server, publishDiagnostics handling, and the native
 * handlers' argument contract.
 */

const FAKE_SERVER = `
let buffer = Buffer.alloc(0);
function send(msg) {
	const body = Buffer.from(JSON.stringify(msg), "utf8");
	process.stdout.write(Buffer.concat([Buffer.from("Content-Length: " + body.length + "\\r\\n\\r\\n", "ascii"), body]));
}
process.stdin.on("data", chunk => {
	buffer = Buffer.concat([buffer, chunk]);
	for (;;) {
		const end = buffer.indexOf("\\r\\n\\r\\n");
		if (end === -1) return;
		const header = buffer.subarray(0, end).toString("ascii");
		const length = Number(/Content-Length:\\s*(\\d+)/i.exec(header)[1]);
		if (buffer.length < end + 4 + length) return;
		const msg = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString("utf8"));
		buffer = buffer.subarray(end + 4 + length);
		if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { capabilities: {} } });
		else if (msg.method === "textDocument/didOpen") {
			send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: msg.params.textDocument.uri, diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, severity: 1, message: "fake diagnostic" }] } });
		} else if (msg.method === "textDocument/hover") send({ jsonrpc: "2.0", id: msg.id, result: { contents: { kind: "markdown", value: "fake hover" } } });
		else if (msg.method === "textDocument/definition") send({ jsonrpc: "2.0", id: msg.id, result: [{ uri: msg.params.textDocument.uri, range: { start: { line: 2, character: 0 }, end: { line: 2, character: 5 } } }] });
		else if (msg.method === "textDocument/references") send({ jsonrpc: "2.0", id: msg.id, result: [{ uri: msg.params.textDocument.uri, range: { start: { line: 2, character: 0 }, end: { line: 2, character: 5 } } }] });
		else if (msg.method === "textDocument/documentSymbol") send({ jsonrpc: "2.0", id: msg.id, result: [{ name: "fakeSymbol", kind: 5, range: { start: { line: 0, character: 0 }, end: { line: 3, character: 0 } }, selectionRange: { start: { line: 0, character: 6 }, end: { line: 0, character: 16 } } }] });
		else if (msg.method === "shutdown") { send({ jsonrpc: "2.0", id: msg.id, result: null }); }
		else if (msg.method === "exit") process.exit(0);
	}
});
`;

async function fakeWorkspace(): Promise<{ dir: string; file: string; client: LspClient }> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lsp-client-test-"));
	await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "fake-ws", type: "module" }));
	await fs.writeFile(path.join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: {} }));
	const file = path.join(dir, "sample.ts");
	await fs.writeFile(file, "export const fakeSymbol = 1;\nconsole.log(fakeSymbol);\n");
	const serverPath = path.join(dir, "fake-server.mjs");
	await fs.writeFile(serverPath, FAKE_SERVER);
	const client = new LspClient({
		command: `${process.execPath} ${serverPath}`,
		requestTimeoutMs: 10_000,
		diagnosticsTimeoutMs: 5_000,
	});
	return { dir, file, client };
}

describe("LSP JSON-RPC framing", () => {
	it("round-trips a message and reassembles split chunks", () => {
		const parser = new LspMessageParser();
		const wire = encodeLspMessage({ jsonrpc: "2.0", id: 7, method: "textDocument/hover", params: { x: "ü" } });
		expect(wire.subarray(0, wire.indexOf("\r\n\r\n")).toString("ascii")).toContain("Content-Length:");
		const messages = [...parser.feed(wire.subarray(0, 10)), ...parser.feed(wire.subarray(10))];
		expect(messages).toHaveLength(1);
		expect((messages[0] as { id: number }).id).toBe(7);
	});

	it("parses two messages delivered in one chunk", () => {
		const parser = new LspMessageParser();
		const wire = Buffer.concat([encodeLspMessage({ id: 1 }), encodeLspMessage({ id: 2 })]);
		expect(parser.feed(wire).map(m => (m as { id: number }).id)).toEqual([1, 2]);
	});
});

describe("LspClient against a fake spawned server", () => {
	it("correlates requests, surfaces diagnostics, and reports live sessions", async () => {
		const { file, client } = await fakeWorkspace();
		try {
			const diagnostics = await client.diagnostics(file);
			expect(diagnostics.count).toBe(1);
			expect(diagnostics.diagnostics[0]?.message).toBe("fake diagnostic");
			const hover = await client.hover(file, 0, 13);
			expect((hover.hover as { contents: { value: string } }).contents.value).toBe("fake hover");
			const definition = await client.definition(file, 1, 13);
			expect(Array.isArray(definition.definition)).toBe(true);
			const references = await client.references(file, 1, 13);
			expect(Array.isArray(references.references)).toBe(true);
			const symbols = await client.symbols(file);
			expect((symbols.symbols as { name: string }[])[0]?.name).toBe("fakeSymbol");
			const status = await client.status();
			expect(status.servers[0]?.name).toBe("typescript-language-server");
			expect(status.sessions).toHaveLength(1);
		} finally {
			await client.shutdownAll();
		}
	}, 30_000);

	it("finds the workspace root by walking up to tsconfig/package.json", async () => {
		const { dir, file } = await fakeWorkspace();
		expect(await findWorkspaceRoot(file)).toBe(dir);
	});
});

describe("native LSP handlers' argument handling", () => {
	function stubContext(calls: unknown[][]): NativeContext {
		const stub = {
			diagnostics: async (...a: unknown[]) => (calls.push(["diagnostics", ...a]), { count: 0, diagnostics: [] }),
			definition: async (...a: unknown[]) => (calls.push(["definition", ...a]), { definition: null }),
			references: async (...a: unknown[]) => (calls.push(["references", ...a]), { references: [] }),
			hover: async (...a: unknown[]) => (calls.push(["hover", ...a]), { hover: null }),
			symbols: async (...a: unknown[]) => (calls.push(["symbols", ...a]), { symbols: [] }),
			status: async () => (calls.push(["status"]), { servers: [], sessions: [] }),
		};
		return {
			pack: new SkillsPack(),
			registry: new CosmoRegistry(),
			exec: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
			packageDir: import.meta.dir,
			repoRoot: import.meta.dir,
			bootConfig: undefined as never,
			fetchFn: fetch,
			lspClient: stub as never,
		};
	}

	it("defaults line/character to 0 and passes workspace through", async () => {
		const calls: unknown[][] = [];
		const ctx = stubContext(calls);
		await NATIVE_HANDLERS.get("lsp_hover")!({ path: "/ws/a.ts" }, ctx);
		expect(calls[0]).toEqual(["hover", "/ws/a.ts", 0, 0, undefined]);
		await NATIVE_HANDLERS.get("lsp_definition")!({ path: "/ws/a.ts", line: 3, character: 9, workspace: "/ws" }, ctx);
		expect(calls[1]).toEqual(["definition", "/ws/a.ts", 3, 9, "/ws"]);
		await NATIVE_HANDLERS.get("lsp_status")!({}, ctx);
		expect(calls[2]).toEqual(["status"]);
	});

	it("refuses a missing path instead of fabricating a result", async () => {
		const ctx = stubContext([]);
		await expect(NATIVE_HANDLERS.get("lsp_diagnostics")!({}, ctx)).rejects.toThrow(
			"missing required string argument",
		);
		await expect(NATIVE_HANDLERS.get("sys_lsp_diagnostics")!({}, ctx)).rejects.toThrow(
			"missing required string argument",
		);
	});
});
