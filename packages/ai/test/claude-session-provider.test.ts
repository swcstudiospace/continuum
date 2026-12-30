import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import { unfoldAsync } from "@swcstudio/continuum-kernel/unfold";
import { isBuiltinApi } from "../src/api-registry";
import {
	CLAUDE_SESSION_OUTPUT_KIND,
	CLAUDE_SESSION_SPACE_TASK_KIND,
	type ClaudeSessionBinding,
	type ClaudeSessionOptions,
	type ClaudeSessionStreamCursor,
	streamClaudeSession,
} from "../src/providers/claude-session";
import { setUnpausedProviders } from "../src/registry/oauth";
import { stream } from "../src/stream";
import type { Model, ProviderSessionState } from "../src/types";
import { modelFixture, userContext } from "./helpers/uai9";

const model: Model<"claude-session-agent"> = modelFixture({
	id: "claude-session",
	name: "Claude Session (Muse)",
	api: "claude-session-agent",
	provider: "claude-session",
	baseUrl: "http://bridge.test",
	contextWindow: 1,
	maxTokens: 1,
});

interface FakeDispatch {
	dispatch_id: string;
	status: string;
	summary: string;
	idempotency_key: string;
	body: Record<string, unknown>;
	events: { seq: number; class: string; author: string; payload: Record<string, unknown>; ts: string }[];
	cancelled: boolean;
}

/** In-memory stand-in for the Muse Session Provider bridge's host face. */
class FakeBridge {
	readonly dispatches: FakeDispatch[] = [];
	readonly attemptedKeys: string[] = [];
	/** Number of upcoming GET reads to refuse with a transient 503. */
	failReadsWith503 = 0;
	#seq = 0;
	refuseDispatchWith: { status: number; body: Record<string, unknown> } | undefined;

	readonly fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(String(input));
		const method = init?.method ?? "GET";
		const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
		const json = (status: number, value: unknown) =>
			new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

		if (method === "POST" && url.pathname === "/dispatch") {
			this.attemptedKeys.push(String(body.idempotency_key ?? ""));
			if (this.refuseDispatchWith) return json(this.refuseDispatchWith.status, this.refuseDispatchWith.body);
			const idem = String(body.idempotency_key ?? "");
			const existing = this.dispatches.find(d => d.idempotency_key === idem);
			if (existing) {
				return json(200, {
					outcome: "ok",
					duplicate_suppressed: true,
					dispatch_id: existing.dispatch_id,
					status: existing.status,
					correlation_id: body.correlation_id,
				});
			}
			const dispatch: FakeDispatch = {
				dispatch_id: `dsp-test-${this.dispatches.length + 1}`,
				status: "QUEUED",
				summary: "",
				idempotency_key: idem,
				body,
				events: [],
				cancelled: false,
			};
			this.dispatches.push(dispatch);
			return json(202, {
				outcome: "ok",
				dispatch_id: dispatch.dispatch_id,
				status: dispatch.status,
				correlation_id: body.correlation_id,
			});
		}
		if (method === "GET" && this.failReadsWith503 > 0) {
			this.failReadsWith503--;
			return json(503, { error_code: "UPSTREAM_ERROR", detail: "timed out" });
		}
		const eventsMatch = url.pathname.match(/^\/dispatch\/([^/]+)\/events$/);
		if (method === "GET" && eventsMatch) {
			const dispatch = this.#require(eventsMatch[1]!);
			const after = Number(url.searchParams.get("after") ?? "0");
			const events = dispatch.events.filter(e => e.seq > after);
			return json(200, { dispatch_id: dispatch.dispatch_id, events, last_seq: events.at(-1)?.seq ?? after });
		}
		const cancelMatch = url.pathname.match(/^\/dispatch\/([^/]+)\/cancel$/);
		if (method === "POST" && cancelMatch) {
			const dispatch = this.#require(cancelMatch[1]!);
			dispatch.status = "CANCELLED";
			dispatch.cancelled = true;
			return json(200, { outcome: "ok", dispatch_id: dispatch.dispatch_id, status: "CANCELLED" });
		}
		const getMatch = url.pathname.match(/^\/dispatch\/([^/]+)$/);
		if (method === "GET" && getMatch) {
			const dispatch = this.#require(getMatch[1]!);
			return json(200, {
				dispatch_id: dispatch.dispatch_id,
				status: dispatch.status,
				summary: dispatch.summary,
				correlation_id: "corr-test",
			});
		}
		return json(404, { error_code: "NOT_FOUND", detail: `no route ${method} ${url.pathname}` });
	}) as typeof fetch;

	#require(dispatchId: string): FakeDispatch {
		const dispatch = this.dispatches.find(d => d.dispatch_id === dispatchId);
		if (!dispatch) throw new Error(`unknown dispatch ${dispatchId}`);
		return dispatch;
	}

	seatCreatesSpaceTask(dispatchId: string, spaceTaskId: string, followId?: string): void {
		const dispatch = this.#require(dispatchId);
		dispatch.status = "CLAIMED";
		// The live bridge's seat vocabulary: the report rides a session.event
		// whose payload kind is space.task (a bare space.task class is refused).
		dispatch.events.push({
			seq: ++this.#seq,
			class: "session.event",
			author: "seat-test",
			payload: {
				kind: CLAUDE_SESSION_SPACE_TASK_KIND,
				space_task_id: spaceTaskId,
				...(followId ? { follow_id: followId } : {}),
			},
			ts: new Date().toISOString(),
		});
	}

	/** The seat reports its Space Task id as a JSON number (battery Finding 3). */
	seatCreatesSpaceTaskNumeric(dispatchId: string, spaceTaskId: number): void {
		const dispatch = this.#require(dispatchId);
		dispatch.status = "CLAIMED";
		dispatch.events.push({
			seq: ++this.#seq,
			class: "session.event",
			author: "seat-test",
			payload: { kind: CLAUDE_SESSION_SPACE_TASK_KIND, space_task_id: spaceTaskId },
			ts: new Date().toISOString(),
		});
	}

	/** The seat emits one partial-output chunk on the dispatch's stream. */
	seatEmitsOutput(dispatchId: string, text: string): void {
		const dispatch = this.#require(dispatchId);
		dispatch.events.push({
			seq: ++this.#seq,
			class: "session.event",
			author: "seat-test",
			payload: { kind: CLAUDE_SESSION_OUTPUT_KIND, text },
			ts: new Date().toISOString(),
		});
	}

	seatCompletes(dispatchId: string, summary: string): void {
		const dispatch = this.#require(dispatchId);
		dispatch.status = "COMPLETED";
		dispatch.summary = summary;
	}

	seatFails(dispatchId: string, summary: string): void {
		const dispatch = this.#require(dispatchId);
		dispatch.status = "FAILED";
		dispatch.summary = summary;
	}
}

function baseOptions(bridge: FakeBridge, extra: Partial<ClaudeSessionOptions> = {}): ClaudeSessionOptions {
	return {
		taskId: "task-1",
		bridgeUrl: "http://127.0.0.1:18743",
		bridgeToken: "test-token",
		fetch: bridge.fetch,
		pollIntervalMs: 1,
		spaceTaskTimeoutMs: 5_000,
		completionTimeoutMs: 5_000,
		...extra,
	};
}

/** Collect a stream's text_delta payloads, in arrival order. */
async function collectDeltas(stream: AsyncIterable<{ type: string; delta?: string }>): Promise<string[]> {
	const deltas: string[] = [];
	for await (const event of stream) {
		if (event.type === "text_delta" && typeof event.delta === "string") deltas.push(event.delta);
	}
	return deltas;
}

/** Wrap a FakeBridge fetch, recording the Authorization header it receives. */
function capturingFetch(bridge: FakeBridge, seen: { authorization?: string }): typeof fetch {
	return (async (input: string | URL | Request, init?: RequestInit) => {
		const headers = (init?.headers ?? {}) as Record<string, string>;
		if (headers.Authorization) seen.authorization = headers.Authorization;
		return bridge.fetch(input, init);
	}) as typeof fetch;
}

/** Wait until the fake bridge holds at least `count` dispatches. */
async function waitForDispatches(bridge: FakeBridge, count: number): Promise<void> {
	let attempts = 0;
	await unfoldAsync(async () => {
		if (bridge.dispatches.length >= count) return true;
		if (++attempts > 500) throw new Error(`bridge never provisioned ${count} dispatch(es)`);
		await new Promise(resolve => setTimeout(resolve, 1));
		return undefined;
	});
}

/** Let the stream run its PROVISION stage, then hand back the created dispatch. */
async function provisionedDispatch(bridge: FakeBridge): Promise<FakeDispatch> {
	await waitForDispatches(bridge, 1);
	const dispatch = bridge.dispatches[0];
	if (!dispatch) throw new Error("stream never provisioned a dispatch");
	return dispatch;
}

describe("claude-session provider", () => {
	it("is registered for its api id", () => {
		expect(isBuiltinApi("claude-session-agent")).toBe(true);
	});

	it("is turned off for general selection until the host opts it back in", async () => {
		setUnpausedProviders([]);
		const bridge = new FakeBridge();
		let message = "";
		try {
			const result = await stream(model, userContext("Say hello", 1), {
				...baseOptions(bridge),
				recordBinding: () => "entry-1",
			}).result();
			message = result.errorMessage ?? "";
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
		}
		expect(message).toContain("not enabled for general selection");
		expect(bridge.dispatches).toHaveLength(0);
	});

	it("dispatches through stream() once the host opts it back in", async () => {
		setUnpausedProviders(["claude-session"]);
		try {
			const bridge = new FakeBridge();
			const bindings: ClaudeSessionBinding[] = [];
			const resultStream = stream(model, userContext("Say hello", 1), {
				...baseOptions(bridge),
				recordBinding: binding => {
					bindings.push(binding);
					return "entry-1";
				},
			});
			const dispatch = await provisionedDispatch(bridge);
			bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161", "000-000-145");
			bridge.seatCompletes(dispatch.dispatch_id, "Hello via stream().");
			const result = await resultStream.result();
			expect(result.stopReason).toBe("stop");
			expect(result.content).toEqual([{ type: "text", text: "Hello via stream()." }]);
			expect(bindings).toHaveLength(1);
		} finally {
			setUnpausedProviders([]);
		}
	});

	it("runs the staged start transaction and streams the seat's summary", async () => {
		const bridge = new FakeBridge();
		const bindings: ClaudeSessionBinding[] = [];
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			recordBinding: binding => {
				bindings.push(binding);
				return "entry-1";
			},
		});
		const dispatch = await provisionedDispatch(bridge);
		expect(dispatch.body.tool).toBe("session.dispatch");
		expect((dispatch.body.arguments as Record<string, unknown>).board_ref).toBe("continuum:task-1");
		expect(dispatch.idempotency_key).toBe("claude-session:task-1:turn-1");

		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161", "000-000-145");
		bridge.seatCompletes(dispatch.dispatch_id, "Hello from the seat.");

		const result = await stream.result();
		expect(result.stopReason).toBe("stop");
		expect(result.content).toEqual([{ type: "text", text: "Hello from the seat." }]);
		expect(bindings).toHaveLength(1);
		expect(bindings[0]).toMatchObject({
			taskId: "task-1",
			spaceTaskId: "161",
			followId: "000-000-145",
			dispatchId: dispatch.dispatch_id,
		});
	});

	it("fails named at PROVISION when the bridge refuses the dispatch", async () => {
		const bridge = new FakeBridge();
		bridge.refuseDispatchWith = {
			status: 403,
			body: { error_code: "GATE_REFUSAL", detail: "dispatch kill switch engaged" },
		};
		const stream = streamClaudeSession(model, userContext("Say hello", 1), baseOptions(bridge));
		const result = await stream.result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("provision");
		expect(result.errorMessage).toContain("GATE_REFUSAL");
	});

	it("fails named at PROVISION when no bridge token is configured", async () => {
		const bridge = new FakeBridge();
		const options = baseOptions(bridge);
		delete options.bridgeToken;
		const saved = process.env.CLAUDE_SESSION_BRIDGE_TOKEN;
		delete process.env.CLAUDE_SESSION_BRIDGE_TOKEN;
		try {
			const stream = streamClaudeSession(model, userContext("Say hello", 1), options);
			const result = await stream.result();
			expect(result.stopReason).toBe("error");
			expect(result.errorMessage).toContain("bridge_token_missing");
		} finally {
			if (saved !== undefined) process.env.CLAUDE_SESSION_BRIDGE_TOKEN = saved;
		}
	});

	it("resolves the bridge token from bridgeTokenFile, read at runtime", async () => {
		const bridge = new FakeBridge();
		const tokenFile = join(mkdtempSync(join(tmpdir(), "claude-session-token-")), "continuum-token");
		writeFileSync(tokenFile, "file-token\n");
		const seen: { authorization?: string } = {};
		const options = baseOptions(bridge, { fetch: capturingFetch(bridge, seen), bridgeTokenFile: tokenFile });
		delete options.bridgeToken;
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...options,
			recordBinding: () => "entry-1",
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161", "000-000-145");
		bridge.seatCompletes(dispatch.dispatch_id, "Hello from the seat.");
		const result = await stream.result();
		expect(result.stopReason).toBe("stop");
		expect(seen.authorization).toBe("Bearer file-token");
	});

	it("resolves the bridge token from CLAUDE_SESSION_BRIDGE_TOKEN_FILE", async () => {
		const bridge = new FakeBridge();
		const tokenFile = join(mkdtempSync(join(tmpdir(), "claude-session-token-")), "continuum-token");
		writeFileSync(tokenFile, "env-file-token\n");
		const seen: { authorization?: string } = {};
		const options = baseOptions(bridge, { fetch: capturingFetch(bridge, seen) });
		delete options.bridgeToken;
		const savedFile = process.env.CLAUDE_SESSION_BRIDGE_TOKEN_FILE;
		const savedToken = process.env.CLAUDE_SESSION_BRIDGE_TOKEN;
		process.env.CLAUDE_SESSION_BRIDGE_TOKEN_FILE = tokenFile;
		delete process.env.CLAUDE_SESSION_BRIDGE_TOKEN;
		try {
			const stream = streamClaudeSession(model, userContext("Say hello", 1), {
				...options,
				recordBinding: () => "entry-1",
			});
			const dispatch = await provisionedDispatch(bridge);
			bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161", "000-000-145");
			bridge.seatCompletes(dispatch.dispatch_id, "Hello from the seat.");
			const result = await stream.result();
			expect(result.stopReason).toBe("stop");
			expect(seen.authorization).toBe("Bearer env-file-token");
		} finally {
			if (savedFile !== undefined) process.env.CLAUDE_SESSION_BRIDGE_TOKEN_FILE = savedFile;
			else delete process.env.CLAUDE_SESSION_BRIDGE_TOKEN_FILE;
			if (savedToken !== undefined) process.env.CLAUDE_SESSION_BRIDGE_TOKEN = savedToken;
		}
	});

	it("fails named at PROVISION when the named token file cannot be read", async () => {
		const bridge = new FakeBridge();
		const options = baseOptions(bridge, { bridgeTokenFile: "/nonexistent/continuum-token" });
		delete options.bridgeToken;
		const stream = streamClaudeSession(model, userContext("Say hello", 1), options);
		const result = await stream.result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("bridge_token_file_unreadable");
		expect(bridge.dispatches).toHaveLength(0);
	});

	it("fails named at CREATE_SPACE_TASK on timeout and cancels the dispatch", async () => {
		const bridge = new FakeBridge();
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			spaceTaskTimeoutMs: 30,
		});
		const dispatch = await provisionedDispatch(bridge);
		const result = await stream.result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("create_space_task");
		expect(result.errorMessage).toContain("space_task_timeout");
		expect(dispatch.cancelled).toBe(true);
	});

	it("fails named at BIND when the host provides no binding sink", async () => {
		const bridge = new FakeBridge();
		const stream = streamClaudeSession(model, userContext("Say hello", 1), baseOptions(bridge));
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		const result = await stream.result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("bind");
		expect(result.errorMessage).toContain("binding_sink_missing");
		// A task that cannot bind must not be worked: the dispatch is cancelled.
		expect(dispatch.cancelled).toBe(true);
	});

	it("fails named at completion when the seat reports failure", async () => {
		const bridge = new FakeBridge();
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			recordBinding: () => "entry-1",
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		bridge.seatFails(dispatch.dispatch_id, "the seat could not do it");
		const result = await stream.result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("dispatch_failed");
		expect(result.errorMessage).toContain("the seat could not do it");
	});

	it("retries a failed PROVISION under the same idempotency key (F-1)", async () => {
		const bridge = new FakeBridge();
		const providerSessionState = new Map<string, ProviderSessionState>();
		bridge.refuseDispatchWith = {
			status: 503,
			body: { error_code: "FLOW_LAGGED", detail: "event flow lagged" },
		};
		const first = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			providerSessionState,
			recordBinding: () => "entry-1",
		});
		expect((await first.result()).stopReason).toBe("error");
		bridge.refuseDispatchWith = undefined;
		const second = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			providerSessionState,
			recordBinding: () => "entry-1",
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		bridge.seatCompletes(dispatch.dispatch_id, "recovered");
		expect((await second.result()).stopReason).toBe("stop");
		expect(bridge.attemptedKeys).toEqual(["claude-session:task-1:turn-1", "claude-session:task-1:turn-1"]);
	});

	it("refuses a non-loopback http bridge URL before any request (F-6)", async () => {
		let calls = 0;
		const countingFetch = (async (_input: string | URL | Request, _init?: RequestInit) => {
			calls++;
			return new Response("{}", { status: 200 });
		}) as typeof fetch;
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(new FakeBridge()),
			bridgeUrl: "http://bridge.example:18743",
			fetch: countingFetch,
			recordBinding: () => "entry-1",
		});
		const result = await stream.result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("bridge_url_refused");
		expect(calls).toBe(0);
	});

	it("tolerates transient 5xx bridge reads while polling", async () => {
		const bridge = new FakeBridge();
		bridge.failReadsWith503 = 3;
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			recordBinding: () => "entry-1",
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		bridge.seatCompletes(dispatch.dispatch_id, "survived the flap");
		const result = await stream.result();
		expect(result.stopReason).toBe("stop");
		expect(result.content).toEqual([{ type: "text", text: "survived the flap" }]);
	});

	it("binds exactly once across two turns of one task (double-start safety)", async () => {
		const bridge = new FakeBridge();
		const bindings: ClaudeSessionBinding[] = [];
		const providerSessionState = new Map<string, ProviderSessionState>();
		const options: ClaudeSessionOptions = {
			...baseOptions(bridge),
			providerSessionState,
			recordBinding: binding => {
				bindings.push(binding);
				return "entry-1";
			},
		};

		const first = streamClaudeSession(model, userContext("First turn", 1), options);
		const firstDispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(firstDispatch.dispatch_id, "161", "000-000-145");
		bridge.seatCompletes(firstDispatch.dispatch_id, "first done");
		expect((await first.result()).stopReason).toBe("stop");

		const second = streamClaudeSession(model, userContext("Second turn", 1), options);
		await waitForDispatches(bridge, 2);
		const secondDispatch = bridge.dispatches[1]!;
		expect(secondDispatch.idempotency_key).toBe("claude-session:task-1:turn-2");
		bridge.seatCompletes(secondDispatch.dispatch_id, "second done");
		const secondResult = await second.result();
		expect(secondResult.stopReason).toBe("stop");
		expect(secondResult.content).toEqual([{ type: "text", text: "second done" }]);

		// One task, one Space Task, one binding — the second turn reuses it.
		expect(bindings).toHaveLength(1);
	});

	it("streams partial output as it arrives and seals the cursor at completion", async () => {
		const bridge = new FakeBridge();
		const cursors: ClaudeSessionStreamCursor[] = [];
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			recordBinding: () => "entry-1",
			recordStreamCursor: cursor => {
				cursors.push(cursor);
				return `cursor-entry-${cursors.length}`;
			},
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		bridge.seatEmitsOutput(dispatch.dispatch_id, "Hello ");
		bridge.seatEmitsOutput(dispatch.dispatch_id, "from the seat.");
		bridge.seatCompletes(dispatch.dispatch_id, "Hello from the seat.");

		const deltas = await collectDeltas(stream);
		const result = await stream.result();
		// Partials arrived as deltas; the summary (identical here) closes.
		expect(deltas).toEqual(["Hello ", "from the seat."]);
		expect(result.stopReason).toBe("stop");
		expect(result.content).toEqual([{ type: "text", text: "Hello from the seat." }]);
		const sealed = cursors.at(-1);
		expect(sealed).toMatchObject({
			dispatchId: dispatch.dispatch_id,
			sealed: true,
			terminalStatus: "COMPLETED",
			eventsSeen: 3,
			outputChars: "Hello from the seat.".length,
		});
		expect(sealed?.afterSeq).toBeGreaterThan(0);
		expect(sealed?.supersededPartials).toBeUndefined();
	});

	it("lets the completed summary supersede contradictory partials, recorded on the cursor", async () => {
		const bridge = new FakeBridge();
		const cursors: ClaudeSessionStreamCursor[] = [];
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			recordBinding: () => "entry-1",
			recordStreamCursor: cursor => {
				cursors.push(cursor);
				return "cursor-entry";
			},
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		bridge.seatEmitsOutput(dispatch.dispatch_id, "a draft the seat later revised");
		bridge.seatCompletes(dispatch.dispatch_id, "the final answer");

		const result = await stream.result();
		expect(result.stopReason).toBe("stop");
		// The completion is the record of truth; the partial is superseded.
		expect(result.content).toEqual([{ type: "text", text: "the final answer" }]);
		expect(cursors.at(-1)).toMatchObject({ sealed: true, supersededPartials: true });
	});

	it("dedupes events a replaying bridge serves twice (watermark discipline)", async () => {
		const bridge = new FakeBridge();
		// A bridge whose events endpoint ignores `after` and replays the
		// full list on every read: the follower's watermark must dedupe.
		const replayingFetch = (async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(String(input));
			if ((init?.method ?? "GET") === "GET" && /\/events$/.test(url.pathname)) {
				url.searchParams.set("after", "0");
				return bridge.fetch(url, init);
			}
			return bridge.fetch(input, init);
		}) as typeof fetch;
		const cursors: ClaudeSessionStreamCursor[] = [];
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge, { fetch: replayingFetch }),
			recordBinding: () => "entry-1",
			recordStreamCursor: cursor => {
				cursors.push(cursor);
				return "cursor-entry";
			},
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		bridge.seatEmitsOutput(dispatch.dispatch_id, "Hello ");
		bridge.seatEmitsOutput(dispatch.dispatch_id, "from the seat.");
		bridge.seatCompletes(dispatch.dispatch_id, "Hello from the seat.");
		const deltas = await collectDeltas(stream);
		expect((await stream.result()).stopReason).toBe("stop");
		expect(deltas).toEqual(["Hello ", "from the seat."]);
		expect(cursors.at(-1)).toMatchObject({ sealed: true, eventsSeen: 3 });
	});

	it("resumes an interrupted follow from its persisted cursor after a host restart", async () => {
		const bridge = new FakeBridge();
		const cursors: ClaudeSessionStreamCursor[] = [];
		const recordStreamCursor = (cursor: ClaudeSessionStreamCursor) => {
			cursors.push(cursor);
			return "cursor-entry";
		};
		const first = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			completionTimeoutMs: 40,
			recordBinding: () => "entry-1",
			recordStreamCursor,
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTask(dispatch.dispatch_id, "161");
		bridge.seatEmitsOutput(dispatch.dispatch_id, "chunk-1 ");
		expect((await first.result()).stopReason).toBe("error");
		const persisted = cursors.at(-1);
		if (!persisted) throw new Error("no cursor was checkpointed");

		// A new host lifetime: fresh provider session state, the persisted
		// cursor handed back as the resume seed.
		const second = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			recordBinding: () => "entry-1",
			recordStreamCursor,
			resumeStreamCursor: { dispatchId: persisted.dispatchId, afterSeq: persisted.afterSeq },
		});
		bridge.seatEmitsOutput(dispatch.dispatch_id, "chunk-2");
		bridge.seatCompletes(dispatch.dispatch_id, "chunk-1 chunk-2");
		const deltas = await collectDeltas(second);
		expect((await second.result()).stopReason).toBe("stop");
		expect(deltas).toEqual(["chunk-2"]);
	});

	it("bounds a stalled bridge request with the per-request timeout (Finding 2)", async () => {
		const bridge = new FakeBridge();
		// Every read hangs until its signal aborts; only writes answer.
		const hangingFetch = (async (input: string | URL | Request, init?: RequestInit) => {
			const method = init?.method ?? "GET";
			if (method !== "GET") return bridge.fetch(input, init);
			return new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
			});
		}) as typeof fetch;
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge, { fetch: hangingFetch }),
			requestTimeoutMs: 20,
			recordBinding: () => "entry-1",
		});
		await provisionedDispatch(bridge);
		const result = await stream.result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("bridge_request_timeout");
	});

	it("coerces a numeric space_task_id report instead of failing the turn (Finding 3)", async () => {
		const bridge = new FakeBridge();
		const bindings: ClaudeSessionBinding[] = [];
		const stream = streamClaudeSession(model, userContext("Say hello", 1), {
			...baseOptions(bridge),
			recordBinding: binding => {
				bindings.push(binding);
				return "entry-1";
			},
		});
		const dispatch = await provisionedDispatch(bridge);
		bridge.seatCreatesSpaceTaskNumeric(dispatch.dispatch_id, 161);
		bridge.seatCompletes(dispatch.dispatch_id, "Hello from the seat.");
		const result = await stream.result();
		expect(result.stopReason).toBe("stop");
		expect(bindings).toHaveLength(1);
		expect(bindings[0]?.spaceTaskId).toBe("161");
	});
});
