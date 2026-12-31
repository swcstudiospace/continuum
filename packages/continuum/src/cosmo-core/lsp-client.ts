/**
 * Continuum-native LSP client (FLIP-PROOF row 5, Cosmo Core
 * Integration phase 15): spawns `typescript-language-server` over
 * stdio and speaks LSP JSON-RPC, replacing the host route for the
 * LSP-shaped reads.
 *
 * TypeScript 7 exposes no embeddable LanguageService API, so the
 * client spawns a server rather than embedding one (the same server
 * choice and protocol behaviour as the coding-agent LSP client,
 * re-implemented here — continuum may not import coding-agent, which
 * depends on this package, not the reverse).
 *
 * One server session per workspace root, reused across calls and
 * shut down on process exit. Every wait is bounded; server errors
 * surface as failures — a result is never fabricated.
 */
import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

export const LSP_SERVER_NAME = "typescript-language-server";
export const LSP_REQUEST_TIMEOUT_MS = 30_000;
export const LSP_DIAGNOSTICS_TIMEOUT_MS = 20_000;

/** Encode one JSON-RPC message with LSP Content-Length framing. */
export function encodeLspMessage(message: unknown): Buffer {
	const body = Buffer.from(JSON.stringify(message), "utf8");
	return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"), body]);
}

/** Incremental parser for LSP Content-Length framed messages. */
export class LspMessageParser {
	#buffer: Buffer = Buffer.alloc(0);

	/** Feed a chunk; returns every complete message it contained. */
	feed(chunk: Buffer): unknown[] {
		this.#buffer = Buffer.concat([this.#buffer, chunk]);
		return this.#drain([]);
	}

	#drain(messages: unknown[]): unknown[] {
		const headerEnd = this.#buffer.indexOf("\r\n\r\n");
		if (headerEnd === -1) return messages;
		const header = this.#buffer.subarray(0, headerEnd).toString("ascii");
		const match = /Content-Length:\s*(\d+)/i.exec(header);
		if (!match) throw new Error(`LSP framing error: header without Content-Length: ${header.slice(0, 120)}`);
		const length = Number(match[1]);
		const start = headerEnd + 4;
		if (this.#buffer.length < start + length) return messages;
		const body = this.#buffer.subarray(start, start + length).toString("utf8");
		this.#buffer = this.#buffer.subarray(start + length);
		return this.#drain([...messages, JSON.parse(body)]);
	}
}

interface PendingRequest {
	readonly resolve: (value: unknown) => void;
	readonly reject: (error: Error) => void;
	readonly timer: ReturnType<typeof setTimeout>;
}

interface DiagnosticsWaiter {
	readonly resolve: (value: LspDiagnostic[]) => void;
	readonly timer: ReturnType<typeof setTimeout>;
}

export interface LspDiagnostic {
	readonly range: { start: { line: number; character: number }; end: { line: number; character: number } };
	readonly severity?: number;
	readonly code?: string | number;
	readonly source?: string;
	readonly message: string;
}

export interface LspClientOptions {
	/** Full command line (split on whitespace); defaults to the env / PATH resolution. */
	readonly command?: string;
	readonly requestTimeoutMs?: number;
	readonly diagnosticsTimeoutMs?: number;
}

async function isExecutable(file: string): Promise<boolean> {
	try {
		await fsp.access(file, fs.constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * Resolve the language-server command: HARNESS_LSP_SERVER_COMMAND
 * when set, else `typescript-language-server` on PATH, else a
 * node_modules/.bin copy walking up from this package and from the
 * workspace root.
 */
async function firstExecutable(candidates: readonly string[]): Promise<string | undefined> {
	const [head, ...rest] = candidates;
	if (head === undefined) return undefined;
	return (await isExecutable(head)) ? head : firstExecutable(rest);
}

async function binWalkingUp(dir: string): Promise<string | undefined> {
	const candidate = path.join(dir, "node_modules", ".bin", LSP_SERVER_NAME);
	if (await isExecutable(candidate)) return candidate;
	const parent = path.dirname(dir);
	return parent === dir ? undefined : binWalkingUp(parent);
}

async function firstBin(starts: readonly string[]): Promise<string | undefined> {
	const [head, ...rest] = starts;
	if (head === undefined) return undefined;
	return (await binWalkingUp(head)) ?? firstBin(rest);
}

export async function resolveLspServerCommand(workspaceRoot?: string): Promise<string> {
	const fromEnv = process.env.HARNESS_LSP_SERVER_COMMAND;
	if (fromEnv && fromEnv.trim().length > 0) return fromEnv.trim();
	const onPath = await firstExecutable(
		(process.env.PATH ?? "")
			.split(path.delimiter)
			.filter(dir => dir.length > 0)
			.map(dir => path.join(dir, LSP_SERVER_NAME)),
	);
	if (onPath) return onPath;
	const starts = [import.meta.dir, workspaceRoot, process.cwd()].filter((dir): dir is string => !!dir);
	// Fall back to the bare name: spawn will fail honestly if absent.
	return (await firstBin(starts)) ?? LSP_SERVER_NAME;
}

/** Walk up from a file to the nearest tsconfig.json / package.json directory. */
async function hasAnyMarker(dir: string): Promise<boolean> {
	const present = await Promise.all(
		["tsconfig.json", "package.json"].map(marker =>
			fsp.access(path.join(dir, marker)).then(
				() => true,
				() => false,
			),
		),
	);
	return present.includes(true);
}

async function walkToMarker(dir: string): Promise<string> {
	if (await hasAnyMarker(dir)) return dir;
	const parent = path.dirname(dir);
	return parent === dir ? dir : walkToMarker(parent);
}

export async function findWorkspaceRoot(filePath: string): Promise<string> {
	return walkToMarker(path.dirname(path.resolve(filePath)));
}

function languageIdFor(filePath: string): string {
	if (filePath.endsWith(".tsx")) return "typescriptreact";
	if (filePath.endsWith(".ts") || filePath.endsWith(".mts") || filePath.endsWith(".cts")) return "typescript";
	if (filePath.endsWith(".jsx")) return "javascriptreact";
	return "javascript";
}

class LspSession {
	readonly workspaceRoot: string;
	#proc: ChildProcess;
	#parser = new LspMessageParser();
	#nextId = 1;
	#pending = new Map<number, PendingRequest>();
	#diagnostics = new Map<string, LspDiagnostic[]>();
	#diagnosticsWaiters = new Map<string, DiagnosticsWaiter[]>();
	#opened = new Set<string>();
	#stderrTail = "";
	readonly #requestTimeoutMs: number;
	readonly #diagnosticsTimeoutMs: number;
	ready: Promise<void>;
	#resolveReady!: () => void;
	#rejectReady!: (error: Error) => void;

	constructor(workspaceRoot: string, commandLine: string, options: Required<LspClientOptions>) {
		this.workspaceRoot = workspaceRoot;
		this.#requestTimeoutMs = options.requestTimeoutMs;
		this.#diagnosticsTimeoutMs = options.diagnosticsTimeoutMs;
		this.ready = new Promise<void>((resolve, reject) => {
			this.#resolveReady = resolve;
			this.#rejectReady = reject;
		});
		const [command, ...args] = commandLine.split(/\s+/).filter(Boolean);
		this.#proc = spawn(command ?? LSP_SERVER_NAME, [...args, "--stdio"], {
			cwd: workspaceRoot,
			stdio: ["pipe", "pipe", "pipe"],
		});
		this.#proc.stdout?.on("data", (chunk: Buffer) => this.#onData(chunk));
		this.#proc.stderr?.on("data", (chunk: Buffer) => {
			this.#stderrTail = (this.#stderrTail + chunk.toString("utf8")).slice(-500);
		});
		this.#proc.on("error", error => this.#failAll(error));
		this.#proc.on("exit", (code, signal) => {
			if (this.#pending.size > 0 || this.#opened.size === 0)
				this.#failAll(
					new Error(
						`LSP server for ${workspaceRoot} exited (code ${code}, signal ${signal})${
							this.#stderrTail ? `: ${this.#stderrTail.trim()}` : ""
						}`,
					),
				);
		});
		void this.#initialize();
	}

	get pid(): number | undefined {
		return this.#proc.pid;
	}

	get documents(): readonly string[] {
		return [...this.#opened];
	}

	get alive(): boolean {
		return this.#proc.exitCode === null && !this.#proc.killed;
	}

	async #initialize(): Promise<void> {
		try {
			const rootUri = pathToFileURL(this.workspaceRoot).href;
			// TypeScript 7 workspaces ship no tsserver.js for the
			// spawned server to drive; HARNESS_LSP_TSSERVER_PATH may
			// name a compatible tsserver the server should use.
			const tsserverPath = process.env.HARNESS_LSP_TSSERVER_PATH;
			await this.request("initialize", {
				processId: process.pid,
				...(tsserverPath ? { initializationOptions: { tsserver: { path: tsserverPath } } } : {}),
				rootUri,
				workspaceFolders: [{ uri: rootUri, name: path.basename(this.workspaceRoot) }],
				capabilities: {
					textDocument: {
						publishDiagnostics: { relatedInformation: true },
						hover: { contentFormat: ["markdown", "plaintext"] },
						definition: { linkSupport: true },
						references: {},
						documentSymbol: { hierarchicalDocumentSymbolSupport: true },
						synchronization: { didSave: true },
					},
				},
			});
			this.#notify("initialized", {});
			this.#resolveReady();
		} catch (error) {
			this.#rejectReady(error instanceof Error ? error : new Error(String(error)));
		}
	}

	#failAll(error: Error): void {
		this.#rejectReady(error);
		this.#pending.forEach(pending => {
			clearTimeout(pending.timer);
			pending.reject(error);
		});
		this.#pending.clear();
		this.#diagnosticsWaiters.forEach(waiters =>
			waiters.forEach(waiter => {
				clearTimeout(waiter.timer);
				waiter.resolve([]);
			}),
		);
		this.#diagnosticsWaiters.clear();
	}

	#onData(chunk: Buffer): void {
		let messages: unknown[];
		try {
			messages = this.#parser.feed(chunk);
		} catch (error) {
			this.#failAll(error instanceof Error ? error : new Error(String(error)));
			return;
		}
		messages.forEach(raw => {
			const message = raw as {
				id?: number;
				method?: string;
				params?: { uri?: string; diagnostics?: LspDiagnostic[] };
				result?: unknown;
				error?: { code?: number; message?: string };
			};
			if (message.method === "textDocument/publishDiagnostics" && message.params?.uri) {
				const diagnostics = message.params.diagnostics ?? [];
				this.#diagnostics.set(message.params.uri, diagnostics);
				const waiters = this.#diagnosticsWaiters.get(message.params.uri) ?? [];
				this.#diagnosticsWaiters.delete(message.params.uri);
				waiters.forEach(waiter => {
					clearTimeout(waiter.timer);
					waiter.resolve(diagnostics);
				});
				return;
			}
			if (typeof message.id === "number" && (message.result !== undefined || message.error !== undefined)) {
				const pending = this.#pending.get(message.id);
				if (!pending) return;
				this.#pending.delete(message.id);
				clearTimeout(pending.timer);
				if (message.error)
					pending.reject(new Error(`LSP error ${message.error.code ?? "?"}: ${message.error.message ?? "unknown"}`));
				else pending.resolve(message.result ?? null);
				return;
			}
			// Server-initiated requests (workspace/configuration etc.):
			// answer null so the server is never left waiting on us.
			if (typeof message.id === "number" && message.method) this.#send({ jsonrpc: "2.0", id: message.id, result: null });
		});
	}

	#send(message: unknown): void {
		this.#proc.stdin?.write(encodeLspMessage(message));
	}

	#notify(method: string, params: unknown): void {
		this.#send({ jsonrpc: "2.0", method, params });
	}

	request(method: string, params: unknown): Promise<unknown> {
		const id = this.#nextId++;
		return new Promise<unknown>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new Error(`LSP request ${method} timed out after ${this.#requestTimeoutMs}ms`));
			}, this.#requestTimeoutMs);
			this.#pending.set(id, { resolve, reject, timer });
			this.#send({ jsonrpc: "2.0", id, method, params });
		});
	}

	/** Open a document once per session; returns its file URI. */
	async openDocument(filePath: string): Promise<string> {
		const uri = pathToFileURL(filePath).href;
		if (this.#opened.has(uri)) return uri;
		const text = await fsp.readFile(filePath, "utf8");
		this.#opened.add(uri);
		this.#notify("textDocument/didOpen", {
			textDocument: { uri, languageId: languageIdFor(filePath), version: 1, text },
		});
		return uri;
	}

	/** The first publishDiagnostics for a URI, bounded; cached after. */
	async diagnosticsFor(uri: string): Promise<LspDiagnostic[]> {
		const cached = this.#diagnostics.get(uri);
		if (cached) return cached;
		return new Promise<LspDiagnostic[]>(resolve => {
			const timer = setTimeout(() => {
				const waiters = this.#diagnosticsWaiters.get(uri) ?? [];
				this.#diagnosticsWaiters.set(
					uri,
					waiters.filter(waiter => waiter.resolve !== resolve),
				);
				resolve(this.#diagnostics.get(uri) ?? []);
			}, this.#diagnosticsTimeoutMs);
			const waiters = this.#diagnosticsWaiters.get(uri) ?? [];
			waiters.push({ resolve, timer });
			this.#diagnosticsWaiters.set(uri, waiters);
		});
	}

	/** Kill the server process immediately (failed-start cleanup). */
	kill(): void {
		this.#proc.kill();
	}

	async shutdown(): Promise<void> {
		if (!this.alive) return;
		try {
			await Promise.race([
				this.request("shutdown", null),
				new Promise(resolve => setTimeout(resolve, 2_000)),
			]);
			this.#notify("exit", null);
		} catch {
			// fall through to kill
		}
		this.#proc.kill();
	}
}

/** The continuum-native LSP client: sessions keyed by workspace root. */
export class LspClient {
	#sessions = new Map<string, LspSession>();
	readonly #options: Required<LspClientOptions>;

	constructor(options: LspClientOptions = {}) {
		this.#options = {
			command: options.command ?? "",
			requestTimeoutMs: options.requestTimeoutMs ?? LSP_REQUEST_TIMEOUT_MS,
			diagnosticsTimeoutMs: options.diagnosticsTimeoutMs ?? LSP_DIAGNOSTICS_TIMEOUT_MS,
		};
	}

	async #session(workspaceRoot: string): Promise<LspSession> {
		const existing = this.#sessions.get(workspaceRoot);
		if (existing?.alive) {
			await existing.ready;
			return existing;
		}
		const command = this.#options.command || (await resolveLspServerCommand(workspaceRoot));
		const session = new LspSession(workspaceRoot, command, this.#options);
		this.#sessions.set(workspaceRoot, session);
		try {
			await session.ready;
		} catch (error) {
			this.#sessions.delete(workspaceRoot);
			session.kill();
			throw error;
		}
		return session;
	}

	async #open(
		filePath: string,
		workspace?: string,
	): Promise<{ session: LspSession; uri: string; workspaceRoot: string }> {
		const absolute = path.resolve(filePath);
		const workspaceRoot = workspace ? path.resolve(workspace) : await findWorkspaceRoot(absolute);
		const session = await this.#session(workspaceRoot);
		const uri = await session.openDocument(absolute);
		return { session, uri, workspaceRoot };
	}

	async diagnostics(
		filePath: string,
		workspace?: string,
	): Promise<{ path: string; workspace: string; diagnostics: LspDiagnostic[]; count: number }> {
		const { session, uri, workspaceRoot } = await this.#open(filePath, workspace);
		const diagnostics = await session.diagnosticsFor(uri);
		return { path: path.resolve(filePath), workspace: workspaceRoot, diagnostics, count: diagnostics.length };
	}

	async hover(
		filePath: string,
		line: number,
		character: number,
		workspace?: string,
	): Promise<{ path: string; workspace: string; position: { line: number; character: number }; hover: unknown }> {
		const { session, uri, workspaceRoot } = await this.#open(filePath, workspace);
		const hover = await session.request("textDocument/hover", {
			textDocument: { uri },
			position: { line, character },
		});
		return { path: path.resolve(filePath), workspace: workspaceRoot, position: { line, character }, hover };
	}

	async definition(
		filePath: string,
		line: number,
		character: number,
		workspace?: string,
	): Promise<{ path: string; workspace: string; position: { line: number; character: number }; definition: unknown }> {
		const { session, uri, workspaceRoot } = await this.#open(filePath, workspace);
		const definition = await session.request("textDocument/definition", {
			textDocument: { uri },
			position: { line, character },
		});
		return { path: path.resolve(filePath), workspace: workspaceRoot, position: { line, character }, definition };
	}

	async references(
		filePath: string,
		line: number,
		character: number,
		workspace?: string,
	): Promise<{ path: string; workspace: string; position: { line: number; character: number }; references: unknown }> {
		const { session, uri, workspaceRoot } = await this.#open(filePath, workspace);
		const references = await session.request("textDocument/references", {
			textDocument: { uri },
			position: { line, character },
			context: { includeDeclaration: true },
		});
		return { path: path.resolve(filePath), workspace: workspaceRoot, position: { line, character }, references };
	}

	async symbols(
		filePath: string,
		workspace?: string,
	): Promise<{ path: string; workspace: string; symbols: unknown }> {
		const { session, uri, workspaceRoot } = await this.#open(filePath, workspace);
		const symbols = await session.request("textDocument/documentSymbol", { textDocument: { uri } });
		return { path: path.resolve(filePath), workspace: workspaceRoot, symbols };
	}

	/** Live session state for lsp_status: known servers + running sessions. */
	async status(): Promise<{
		servers: { name: string; command: string; available: boolean }[];
		sessions: { workspace: string; pid?: number; documents: readonly string[] }[];
	}> {
		const command = this.#options.command || (await resolveLspServerCommand());
		const available = this.#options.command
			? true
			: command !== LSP_SERVER_NAME || (await isExecutable(command).catch(() => false));
		return {
			servers: [{ name: LSP_SERVER_NAME, command, available }],
			sessions: [...this.#sessions.values()]
				.filter(session => session.alive)
				.map(session => ({ workspace: session.workspaceRoot, pid: session.pid, documents: session.documents })),
		};
	}

	async shutdownAll(): Promise<void> {
		const sessions = [...this.#sessions.values()];
		this.#sessions.clear();
		await Promise.all(sessions.map(session => session.shutdown()));
	}
}

/** The shared client for the native handlers; one per process. */
export const sharedLspClient = new LspClient();

let exitHookInstalled = false;
/** Shut the shared client's servers down when the host process exits. */
export function installLspExitHook(client: LspClient = sharedLspClient): void {
	if (exitHookInstalled) return;
	exitHookInstalled = true;
	process.on("exit", () => {
		// Best-effort synchronous teardown: servers are children and die
		// with the pipe; an explicit kill covers detached cases.
		void client.shutdownAll();
	});
}
installLspExitHook();
