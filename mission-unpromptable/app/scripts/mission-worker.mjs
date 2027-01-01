// Mission Unpromptable — the hosted-session worker (W3 F-1 build step).
//
// Serves the MissionAgent to the BEAM engine host over the worker
// protocol (engine/docs/WORKER.md in the flue repo), so mission
// sessions execute ON the host: the host keeps the continuum journal,
// and its outbox relays the session's commits to the estate ledger and
// bus. This is the step W3-RECEIPT §4/F-1 and W7-RECEIPT §5 record:
// `si run` is transport-free local execution and never boots the host;
// hosted sessions ride the host instead — a worker holds the agent
// code, the host runs the turns.
//
// The worker keeps no durable state (WORKER.md): its only state is the
// connection's pending replies, which die with the connection. The one
// file it writes is the verdict append the local adapter also relies
// on — MIP_VERDICT_FILE, confined to the app sessions tree with the
// same real-path / no-symlink rules as src/agents/mission.ts (F-7,
// F-24, F-27/F-33, F-35), so the harness keeps one verdict channel
// across the local and hosted paths.
//
// The model is the same deterministic stub as the local path: the
// manifest names 'openai/stub-gpt2', and the HOST's provider registry
// resolves it against SI_OPENAI_BASE_URL (the stub server the driver
// starts) with OPENAI_API_KEY as the key. No real model is involved.
//
// Run (Node >= 22) with the host's worker listener up:
//   SI_ENGINE_SOCKET=<socket> SI_WORKER_TOKEN=<token> \
//   MIP_VERDICT_FILE=<app>/sessions/<id>/verdicts.jsonl \
//     node scripts/mission-worker.mjs
import { randomUUID } from 'node:crypto';
import {
	closeSync,
	constants,
	existsSync,
	lstatSync,
	openSync,
	readFileSync,
	realpathSync,
	writeSync,
} from 'node:fs';
import { createConnection } from 'node:net';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeInstructions } from '../src/standing-orders.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const MISSION = JSON.parse(
	readFileSync(join(appDir, 'missions', 'm-001.json'), 'utf8'),
);
const sessionsRoot = join(appDir, 'sessions');

const socketPath = process.env.SI_ENGINE_SOCKET;
const token = process.env.SI_WORKER_TOKEN;
if (!socketPath || !token) {
	throw new Error(
		'SI_ENGINE_SOCKET and SI_WORKER_TOKEN name this worker’s connection.',
	);
}

const AGENT = 'MissionAgent';
/** The protocol's frame limit, either way (engine/docs/WORKER.md). */
const MAX_FRAME_BYTES = 16_777_216;

const manifest = {
	instructions: [composeInstructions(MISSION)],
	sections: [],
	model: { specifier: 'openai/stub-gpt2', maxTurns: 10 },
	tools: [
		{
			name: 'verify_mission',
			description: `Submit your final answer for mission ${MISSION.id}. Deterministic check; returns the verdict.`,
			parameters: {
				type: 'object',
				properties: { answer: { type: 'string' } },
				required: ['answer'],
			},
			class: 'execute',
			decision: 'allow',
			interruptible: false,
			endsTurn: false,
			replay: 'unsafe',
			timeoutMs: 60_000,
			kind: 'user',
		},
	],
	subagents: [],
	hooks: {
		agentStart: false,
		agentFinish: false,
		responseStart: false,
		responseFinish: false,
	},
};

const admitted = () => ({
	manifest,
	signals: [],
	stateWrites: [],
	data: {},
	metadata: null,
});

const finished = () => ({ signals: [], stateWrites: [], data: {}, metadata: null });

// The verdict append, under the same confinement as the local agent
// (src/agents/mission.ts): the target must resolve inside the app
// sessions tree on REAL paths, and its parent must already exist —
// a target failing those checks is skipped, and the verdict still
// returns to the host as the tool result. A SYMLINKED final component
// fails closed with a throw, exactly as mission.ts throws: the tool
// call errors rather than writing through a planted link.
function appendVerdict(verdict) {
	const file = process.env.MIP_VERDICT_FILE;
	if (!file) return;
	const target = resolve(file);
	if (!target.startsWith(sessionsRoot + sep)) return;
	if (!existsSync(dirname(target))) return;
	// A sessions root that cannot be canonicalized (missing, or
	// removed mid-run) skips the append (F-25); it never throws the
	// tool call away over a filesystem race.
	let realRoot;
	let realDir;
	try {
		realRoot = realpathSync(sessionsRoot);
		realDir = realpathSync(dirname(target));
	} catch {
		return;
	}
	if (!realDir.startsWith(realRoot + sep)) return;
	let existing = null;
	try {
		existing = lstatSync(target);
	} catch {
		existing = null;
	}
	if (existing?.isSymbolicLink()) {
		throw new Error('verify_mission: verdict file must not be a symlink');
	}
	const fd = openSync(
		target,
		constants.O_WRONLY |
			constants.O_CREAT |
			constants.O_APPEND |
			(constants.O_NOFOLLOW ?? 0),
		0o600,
	);
	try {
		writeSync(fd, JSON.stringify(verdict) + '\n');
	} finally {
		closeSync(fd);
	}
}

/** The `verify_mission` tool: the deterministic exact-match check. */
function executeVerifyMission(frame) {
	const call = frame.call ?? {};
	const args = call.args ?? {};
	const submitted = typeof args.answer === 'string' ? args.answer : '';
	const expected = MISSION.verifier.expected;
	const pass = submitted.trim() === expected;
	const verdict = {
		mission: MISSION.id,
		submitted,
		expected,
		pass,
		at: new Date().toISOString(),
	};
	appendVerdict(verdict);
	return {
		output: [
			{
				type: 'text',
				text: JSON.stringify({
					verdict: pass ? 'PASS' : 'FAIL',
					mission: MISSION.id,
				}),
			},
		],
		isError: false,
		terminate: false,
		stateWrites: [],
	};
}

// The connection: frames in, frames out, replies awaited by id. A
// closed connection fails everything pending on it and is dialled
// again (WORKER.md / ADAPTER-CONTRACT A9): no frame, request or ref
// outlives its connection.
const pending = new Map();
let buffered = Buffer.alloc(0);
let socket;

function send(frame) {
	const body = Buffer.from(JSON.stringify({ v: 1, ...frame }), 'utf8');
	const header = Buffer.alloc(4);
	header.writeUInt32BE(body.length, 0);
	socket?.write(Buffer.concat([header, body]));
}

function reply(id, result) {
	send({ id, type: 'result', ok: true, result });
}

function replyError(id, code, message) {
	send({ id, type: 'result', ok: false, error: { code, message } });
}

function failPending() {
	const lost = [...pending.values()];
	pending.clear();
	lost.forEach((settle) => {
		settle({
			ok: false,
			error: { code: 'disconnected', message: 'the worker’s connection closed' },
		});
	});
}

async function handle(frame) {
	const id = String(frame.id);
	switch (frame.type) {
		case 'result': {
			const settle = pending.get(id);
			pending.delete(id);
			settle?.(frame);
			return;
		}
		case 'render':
			reply(id, manifest);
			return;
		case 'admit':
			reply(id, admitted());
			return;
		case 'execute': {
			const call = frame.call ?? {};
			if (call.name !== 'verify_mission') {
				replyError(
					id,
					'unknown_tool',
					`the worker serves no tool named ${String(call.name)}`,
				);
				return;
			}
			reply(id, executeVerifyMission(frame));
			return;
		}
		case 'finish':
			reply(id, finished());
			return;
		case 'resolve_state':
			// This agent's writes are plain values, so no ref is ever
			// asked for; answer in shape regardless.
			reply(id, { values: {}, errors: [] });
			return;
		case 'cancel':
		case 'report':
			// Notifications: nothing to reply to.
			return;
		default:
			replyError(id, 'unknown_type', `the worker does not serve ${String(frame.type)}`);
	}
}

function drain() {
	// A loop, not recursion (F-20): a burst of frames coalesced into
	// one chunk must not grow the stack once per frame.
	while (buffered.length >= 4) {
		const length = buffered.readUInt32BE(0);
		if (length > MAX_FRAME_BYTES) {
			console.error(`[worker] a frame claims ${length} bytes; dropping the connection`);
			socket?.destroy();
			return;
		}
		if (buffered.length < 4 + length) return;
		const body = buffered.subarray(4, 4 + length);
		buffered = buffered.subarray(4 + length);
		let frame;
		try {
			frame = JSON.parse(body.toString('utf8'));
		} catch {
			console.error('[worker] a frame was not JSON; dropping the connection');
			socket?.destroy();
			return;
		}
		// A frame that is not a JSON object fails the connection, not
		// the process (F-19): handle() and the error path both
		// dereference frame.id, so anything else is dropped here,
		// the way the host closes such a connection too (WORKER.md).
		if (!frame || typeof frame !== 'object' || Array.isArray(frame)) {
			console.error('[worker] a frame was not a JSON object; dropping the connection');
			socket?.destroy();
			return;
		}
		// A failure inside a handler is that request's internal_error,
		// never an unhandled rejection: the host is owed a reply either way.
		void handle(frame).catch((error) => {
			console.error(`[worker] a handler failed: ${String(error)}`);
			// handle() normalizes ids with String(); the error path does
			// the same (F-6), so a numeric-id frame still gets its reply.
			if (
				(typeof frame.id === 'string' || typeof frame.id === 'number') &&
				frame.type !== 'result'
			) {
				replyError(String(frame.id), 'internal_error', String(error));
			}
		});
	}
}

function connect() {
	buffered = Buffer.alloc(0);
	const current = createConnection(socketPath);
	socket = current;
	current.on('data', (chunk) => {
		buffered = Buffer.concat([buffered, chunk]);
		drain();
	});
	current.on('connect', () => {
		send({
			id: randomUUID(),
			type: 'hello',
			token,
			agents: [{ name: AGENT, initialData: false }],
		});
		console.log(`[worker] serving ${AGENT} on ${socketPath}`);
	});
	current.on('error', (error) => {
		console.error(`[worker] connection error: ${error.message}`);
	});
	current.on('close', () => {
		failPending();
		if (socket === current) socket = undefined;
		setTimeout(connect, 250);
	});
}

connect();
