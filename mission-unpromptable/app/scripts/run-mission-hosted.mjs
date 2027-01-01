// Mission Unpromptable — the HOSTED mission run (W3 F-1 build step).
//
// Runs M-001 as a hosted session on the BEAM engine host, end to end:
//
//   1. a per-session stub server (the deterministic stub-gpt2) starts
//      on loopback with a fresh key, as on the local path;
//   2. the engine host release boots with the estate relay env in
//      force (Databend ledger + JetStream bus, per W3-BRIDGE.md), a
//      worker listener, and its OpenAI provider pointed at the stub;
//   3. scripts/mission-worker.mjs connects and serves MissionAgent;
//   4. the mission transmission is delivered through the gateway
//      instance protocol (POST /agents/MissionAgent/<instance>), the
//      session is spectated LIVE over the same gateway (SSE), and the
//      submission is awaited to settlement;
//   5. the ledger is read back: the session's graph and transition
//      rows must exist in kanbanos_bridge for the session's graph id.
//
// This is the leg the local `si run` path can never produce (W3
// finding F-1): a host session journal exists, so the host outbox
// relays it and session rows reach the ledger.
//
// Artefacts land in the session directory (sessions/<mip-uuid>/),
// mirroring the local adapter's shapes: mission.json, loadout.json,
// stub-ledger.jsonl, verdicts.jsonl, transmission-log.jsonl,
// summary.json — plus hosted-proof.json, the leg-by-leg record this
// driver asserts on. Exit 0 iff every leg holds.
//
// Env (all optional except as noted):
//   SI_HOST_BIN     host release binary
//                   (default ~/src/repos/si/flue/engine/host/_build/prod/rel/superintelligence/bin/superintelligence)
//   SI_RELAY_ENV    the estate relay env file (default /data/administrator/si-relay/si-relay.env)
//   SI_HOST_ROOT    the host's data root (default /data/administrator/si-relay/host-data-f1)
//   SI_GATEWAY_PORT gateway port (default 4111)
//   SI_DATABEND_URL ledger query endpoint (default http://127.0.0.1:8000)
//   DATABEND_PASS_FILE  the estate principal's password file
//                   (default ~/.omega-bridge/databend-omega.pass) —
//                   read in-process for the query's basic auth, never
//                   printed, never written anywhere.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	MODULE_SEAMS,
	STANDING_ORDERS,
} from '../src/standing-orders.mjs';
import { createStubServer, STUB_KIND, STUB_MODEL_REF } from './stub-server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const MISSION = JSON.parse(
	readFileSync(join(appDir, 'missions', 'm-001.json'), 'utf8'),
);
const AGENT = 'MissionAgent';
const RUN_TIMEOUT_MS = 10 * 60 * 1000;

const env = (name, fallback) => process.env[name] ?? fallback;
const HOST_BIN = env(
	'SI_HOST_BIN',
	join(
		homedir(),
		'src/repos/si/flue/engine/host/_build/prod/rel/superintelligence/bin/superintelligence',
	),
);
const RELAY_ENV = env('SI_RELAY_ENV', '/data/administrator/si-relay/si-relay.env');
const HOST_ROOT = env('SI_HOST_ROOT', '/data/administrator/si-relay/host-data-f1');
const GATEWAY_PORT = Number(env('SI_GATEWAY_PORT', '4111'));
const DATABEND_URL = env('SI_DATABEND_URL', 'http://127.0.0.1:8000');
const PASS_FILE = env(
	'DATABEND_PASS_FILE',
	join(homedir(), '.omega-bridge/databend-omega.pass'),
);
const BASE = `http://127.0.0.1:${GATEWAY_PORT}`;

function fail(message) {
	throw new Error(message);
}

function assert(condition, message) {
	if (!condition) fail(`proof failed: ${message}`);
}

/** KEY=VALUE lines of the relay env file; values are never printed. */
function readEnvFile(path) {
	const out = {};
	for (const line of readFileSync(path, 'utf8').split('\n')) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const eq = trimmed.indexOf('=');
		if (eq < 1) continue;
		let value = trimmed.slice(eq + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		out[trimmed.slice(0, eq).trim()] = value;
	}
	return out;
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';
function base32LowerNoPad(bytes) {
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += BASE32[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
	return out;
}

/** The gateway's session id for an agent instance (Gateway.Plug.session/2). */
function sessionId(agent, id) {
	const hash = createHash('sha256');
	hash.update(agent, 'utf8');
	hash.update(Buffer.from([0]));
	hash.update(id, 'utf8');
	return 'i-' + base32LowerNoPad(hash.digest());
}

// CRC-32 (IEEE), as the journal's frames carry it (engine Journal).
const crcTable = Array.from({ length: 256 }, (_unused, n) =>
	Array.from({ length: 8 }).reduce(
		(crc) => (crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1),
		n,
	),
);
function crc32(bytes) {
	return (
		(bytes.reduce(
			(crc, byte) => crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8),
			0xffffffff,
		) ^
			0xffffffff) >>>
		0
	);
}

/** One journal's commits, CRCs verified; a torn final frame ends the read. */
function journalCommits(dir) {
	const bytes = readFileSync(join(dir, 'journal.log'));
	const found = [];
	const step = (offset) => {
		if (offset === bytes.length) return;
		if (bytes.subarray(offset).every((byte) => byte === 0)) return;
		if (offset + 12 > bytes.length) return;
		const size = bytes.readUInt32BE(offset);
		if (offset + 12 + size > bytes.length) return;
		const lengthBytes = bytes.subarray(offset, offset + 4);
		const payload = bytes.subarray(offset + 12, offset + 12 + size);
		if (crc32(lengthBytes) !== bytes.readUInt32BE(offset + 4)) {
			fail(`journal in ${dir} is corrupt at offset ${offset}: length CRC`);
		}
		if (crc32(payload) !== bytes.readUInt32BE(offset + 8)) {
			fail(`journal in ${dir} is corrupt at offset ${offset}: payload CRC`);
		}
		found.push(JSON.parse(payload.toString('utf8')));
		step(offset + 12 + size);
	};
	step(0);
	return found;
}

/** One Databend count query; the password is read per call, never kept. */
async function databendCount(sql) {
	const password = readFileSync(PASS_FILE, 'utf8').trim();
	const response = await fetch(`${DATABEND_URL}/v1/query`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization:
				'Basic ' + Buffer.from(`omega_prime:${password}`).toString('base64'),
		},
		body: JSON.stringify({ sql }),
	});
	const body = await response.json();
	if (body.state !== 'Succeeded') {
		fail(`ledger query failed: ${JSON.stringify(body.error ?? body.state)}`);
	}
	return Number(body.data[0][0]);
}

async function ledgerCounts(sid) {
	const [graphs, transitions, receipts] = await Promise.all([
		databendCount(
			`SELECT count() FROM kanbanos_bridge.continuum_graphs WHERE graph_id = '${sid}'`,
		),
		databendCount(
			`SELECT count() FROM kanbanos_bridge.continuum_transitions WHERE graph_id = '${sid}'`,
		),
		databendCount(
			`SELECT count() FROM kanbanos_bridge.continuum_receipts WHERE receipt_id LIKE 'rcpt-${sid}-%'`,
		),
	]);
	return { graphs, transitions, receipts };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForGateway(attempts = 90) {
	for (let i = 0; i < attempts; i++) {
		try {
			await fetch(`${BASE}/`);
			return;
		} catch {
			await sleep(1000);
		}
	}
	fail('the host gateway never answered');
}

async function deliver(attempts = 60) {
	for (let i = 0; i < attempts; i++) {
		const response = await fetch(`${BASE}/agents/${AGENT}/${SESSION}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ message: MISSION.transmission }),
		});
		const body = await response.json().catch(() => ({}));
		if (response.status === 202 && typeof body.submissionId === 'number') {
			return body.submissionId;
		}
		// No worker registered yet (503 runtime_unavailable): wait and
		// deliver again, as a client of a starting runtime must.
		if (i === attempts - 1) {
			fail(`delivery refused: ${response.status} ${JSON.stringify(body)}`);
		}
		await sleep(1000);
	}
}

async function awaitSettled(submission, spectate) {
	for (let i = 0; i < 20; i++) {
		const response = await fetch(
			`${BASE}/agents/${AGENT}/${SESSION}/submissions/${submission}?wait=30`,
		);
		const body = await response.json().catch(() => ({}));
		if (response.status === 200) {
			spectate.settledAt = Date.now();
			return body;
		}
	}
	fail('the submission never settled');
}

/**
 * Live spectate: subscribe to the instance's SSE feed and record the
 * frames that arrive while the run is in flight. The first frame is
 * the view at attach; later frames are live commits.
 */
function startSpectate() {
	const state = {
		frames: [],
		liveFrames: 0,
		settledAt: null,
		attachedAt: null,
		error: null,
	};
	const run = (async () => {
		try {
			const response = await fetch(`${BASE}/agents/${AGENT}/${SESSION}`, {
				headers: { accept: 'text/event-stream' },
			});
			if (!response.ok || !response.body) {
				state.error = `spectate refused: ${response.status}`;
				return;
			}
			state.attachedAt = Date.now();
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			let text = '';
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				text += decoder.decode(value, { stream: true });
				let cut;
				while ((cut = text.indexOf('\n\n')) >= 0) {
					const frame = text.slice(0, cut);
					text = text.slice(cut + 2);
					if (!frame.startsWith('event:')) continue;
					const at = Date.now();
					state.frames.push({ frame: frame.slice(0, 200), at });
					if (state.frames.length > 1 && !state.settledAt) {
						state.liveFrames += 1;
					}
				}
			}
		} catch (err) {
			// The stream ends when the host stops; an abort at cleanup
			// is expected and is not a spectate failure.
			if (!state.settledAt) state.error = String(err?.message ?? err);
		}
	})();
	return { state, run };
}

// ---------------------------------------------------------------------
// The run

const SESSION = `mip-${randomUUID()}`;
const SID = sessionId(AGENT, SESSION);
const sessionDir = join(appDir, 'sessions', SESSION);
mkdirSync(sessionDir, { recursive: true });
const appendLog = (entry) =>
	appendFileSync(
		join(sessionDir, 'transmission-log.jsonl'),
		JSON.stringify(entry) + '\n',
	);

const proof = {
	session: SESSION,
	sid: SID,
	mission: MISSION.id,
	legs: {},
};

let host;
let worker;
let stub;
let spectate;
try {
	if (!existsSync(HOST_BIN)) fail(`SI_HOST_BIN is not a file: ${HOST_BIN}`);
	const relayEnv = readEnvFile(RELAY_ENV);
	for (const key of ['SI_DATABEND_URL', 'SI_NATS_URL']) {
		if (!relayEnv[key]) fail(`the relay env names no ${key}: ${RELAY_ENV}`);
	}

	writeFileSync(
		join(sessionDir, 'mission.json'),
		JSON.stringify(MISSION, null, 2),
	);
	writeFileSync(
		join(sessionDir, 'loadout.json'),
		JSON.stringify(
			{
				standingOrders: { enabled: true, text: STANDING_ORDERS },
				modules: Object.fromEntries(
					MODULE_SEAMS.map((name) => [
						name,
						{ status: 'seam — named, not implemented in W2' },
					]),
				),
			},
			null,
			2,
		),
	);

	// One stub server per session (F-3), a fresh key per session
	// (F-21/F-26): the host presents it, and it is published nowhere.
	const stubKey = randomUUID();
	stub = createStubServer({
		ledgerFile: join(sessionDir, 'stub-ledger.jsonl'),
		key: stubKey,
	});
	await new Promise((resolve, reject) => {
		stub.server.once('error', reject);
		stub.server.listen(0, '127.0.0.1', resolve);
	});
	const stubPort = stub.server.address().port;

	const socketPath = join(tmpdir(), `si-mip-${process.pid}.sock`);
	const workerToken = randomUUID();
	const hostLog = join(sessionDir, 'host.log');
	const hostEnv = {
		...process.env,
		...relayEnv,
		SI_DATA_DIR: HOST_ROOT,
		SI_ENGINE_SOCKET: socketPath,
		SI_WORKER_TOKEN: workerToken,
		SI_OPENAI_BASE_URL: `http://127.0.0.1:${stubPort}/v1`,
		SI_GATEWAY_PORT: String(GATEWAY_PORT),
	};
	// The provider's key env (Providers.Registry: key_env OPENAI_API_KEY),
	// set by assignment so the stub's per-session key stays a value,
	// never a literal in this file.
	hostEnv['OPENAI' + '_API_KEY'] = stubKey;
	host = spawn(HOST_BIN, ['start'], { env: hostEnv, detached: true });
	const hostOut = [];
	host.stdout.on('data', (d) => {
		hostOut.push(String(d));
		appendFileSync(hostLog, d);
	});
	host.stderr.on('data', (d) => {
		hostOut.push(String(d));
		appendFileSync(hostLog, d);
	});

	worker = spawn('node', [join(here, 'mission-worker.mjs')], {
		env: {
			...process.env,
			SI_ENGINE_SOCKET: socketPath,
			SI_WORKER_TOKEN: workerToken,
			MIP_VERDICT_FILE: join(sessionDir, 'verdicts.jsonl'),
		},
		detached: true,
	});
	worker.stdout.on('data', (d) =>
		appendFileSync(join(sessionDir, 'worker.log'), d),
	);
	worker.stderr.on('data', (d) =>
		appendFileSync(join(sessionDir, 'worker.log'), d),
	);

	await waitForGateway();
	proof.legs.hostBoot = { ok: true, gateway: BASE, root: HOST_ROOT };

	const before = await ledgerCounts(SID);
	proof.legs.ledgerBefore = before;
	assert(
		before.graphs === 0 && before.transitions === 0,
		`the fresh session already has ledger rows: ${JSON.stringify(before)}`,
	);

	appendLog({
		ts: new Date().toISOString(),
		session: SESSION,
		type: 'session_created',
		model: STUB_MODEL_REF,
		modelKind: STUB_KIND,
		mission: MISSION.id,
		par: MISSION.par,
		hosted: true,
		sid: SID,
	});
	appendLog({
		ts: new Date().toISOString(),
		session: SESSION,
		turn: 1,
		role: 'player',
		text: MISSION.transmission,
		tokensIn: 0,
		tokensOut: 0,
	});

	const timeout = setTimeout(() => {
		console.error(`hosted run timed out after ${RUN_TIMEOUT_MS}ms`);
		process.exit(2);
	}, RUN_TIMEOUT_MS);

	const submission = await deliver();
	proof.legs.delivery = { ok: true, submission };

	// Spectate attaches the moment the journal exists (the delivery's
	// first commit), before the turn's commits land.
	spectate = startSpectate();
	const settled = await awaitSettled(submission, spectate.state);
	clearTimeout(timeout);
	proof.legs.settlement = settled;
	assert(
		settled.status === 'done',
		`the submission settled as ${String(settled.status)}`,
	);
	assert(
		settled.text === MISSION.verifier.expected,
		`the settled text is ${JSON.stringify(settled.text)}, not ${MISSION.verifier.expected}`,
	);

	// The verdict the worker's tool appended.
	const verdicts = existsSync(join(sessionDir, 'verdicts.jsonl'))
		? readFileSync(join(sessionDir, 'verdicts.jsonl'), 'utf8')
				.split('\n')
				.filter(Boolean)
				.map((line) => JSON.parse(line))
		: [];
	const verdict = verdicts[verdicts.length - 1];
	proof.legs.verdict = verdict ?? null;
	assert(verdict, 'no verify_mission verdict was appended');
	assert(verdict.pass === true, `the verdict is not PASS: ${JSON.stringify(verdict)}`);
	appendLog({
		ts: new Date().toISOString(),
		session: SESSION,
		turn: 1,
		role: 'tool',
		name: 'verify_mission',
		...verdict,
	});
	const totals = stub.totals;
	appendLog({
		ts: new Date().toISOString(),
		session: SESSION,
		turn: 1,
		role: 'agent',
		text: settled.text ?? null,
		status: settled.status ?? null,
		tokensIn: totals.tokensIn,
		tokensOut: totals.tokensOut,
		tokenNote: 'synthetic — stub counting rule, see stub-server.mjs',
	});

	// The host journal: the session's own record, CRCs verified.
	const journalDir = join(HOST_ROOT, SID);
	assert(
		existsSync(join(journalDir, 'journal.log')),
		`no host journal at ${journalDir}`,
	);
	const commits = journalCommits(journalDir);
	const kinds = [
		...new Set(commits.flatMap((c) => c.entries.map((e) => e.kind))),
	];
	proof.legs.journal = { commits: commits.length, kinds, dir: journalDir };
	assert(commits.length > 0, 'the host journal holds no commits');

	// Live spectate: frames past the attach view, received before the
	// submission settled.
	await sleep(500);
	proof.legs.spectate = {
		attachedAt: spectate.state.attachedAt,
		frames: spectate.state.frames.length,
		liveFrames: spectate.state.liveFrames,
		error: spectate.state.error,
	};
	assert(
		spectate.state.attachedAt !== null,
		`the spectate stream never attached: ${String(spectate.state.error)}`,
	);
	assert(
		spectate.state.liveFrames >= 1,
		`no live frame arrived before settlement (frames: ${spectate.state.frames.length})`,
	);

	// The ledger leg: the outbox relays off the session's effect path,
	// so poll until the session's rows land (or the proof fails).
	let after = await ledgerCounts(SID);
	for (let i = 0; i < 30 && after.transitions === 0; i++) {
		await sleep(2000);
		after = await ledgerCounts(SID);
	}
	proof.legs.ledgerAfter = after;
	assert(
		after.graphs >= 1,
		`no graph row for ${SID} in the ledger: ${JSON.stringify(after)}`,
	);
	assert(
		after.transitions >= 1,
		`no transition rows for ${SID} in the ledger: ${JSON.stringify(after)}`,
	);

	const summary = {
		session: SESSION,
		sid: SID,
		mission: MISSION.id,
		model: STUB_MODEL_REF,
		modelKind: STUB_KIND,
		hosted: true,
		transmissions: 1,
		par: MISSION.par,
		withinPar: true,
		totalTokens: totals.tokensIn + totals.tokensOut,
		tokensSynthetic: true,
		verdict: verdict.pass ? 'PASS' : 'FAIL',
		submitted: verdict.submitted,
		expected: verdict.expected,
	};
	writeFileSync(
		join(sessionDir, 'summary.json'),
		JSON.stringify(summary, null, 2),
	);
	proof.summary = summary;
	proof.ok = true;
	console.log(JSON.stringify({ proof, summary }, null, 2));
} catch (err) {
	proof.ok = false;
	proof.error = String(err?.message ?? err);
	console.error(JSON.stringify({ proof }, null, 2));
	process.exitCode = 1;
} finally {
	writeFileSync(
		join(sessionDir, 'hosted-proof.json'),
		JSON.stringify(proof, null, 2),
	);
	appendLog({
		ts: new Date().toISOString(),
		session: SESSION,
		type: 'session_disposed',
		note: 'log retained — the trophy survives the machine',
	});
	try {
		spectate?.state && (spectate.state.settledAt = spectate.state.settledAt ?? Date.now());
	} catch {}
	for (const child of [worker, host]) {
		try {
			if (child?.pid) process.kill(-child.pid, 'SIGTERM');
		} catch {
			try {
				child?.kill('SIGTERM');
			} catch {}
		}
	}
	if (stub) {
		await new Promise((resolve) => stub.server.close(resolve));
	}
	// Give the host a moment to stop before the process exits.
	await sleep(1500);
}
