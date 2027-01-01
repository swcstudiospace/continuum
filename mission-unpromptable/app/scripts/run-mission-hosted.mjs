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

/**
 * KEY=VALUE lines of the relay env file; values are never printed.
 * Handles the shapes a shell env file legitimately carries (F-31):
 * an optional `export ` prefix, quoted values, and an inline
 * comment after an unquoted value.
 */
function readEnvFile(path) {
	const out = {};
	for (const line of readFileSync(path, 'utf8').split('\n')) {
		let trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		if (trimmed.startsWith('export ')) trimmed = trimmed.slice(7).trim();
		const eq = trimmed.indexOf('=');
		if (eq < 1) continue;
		let value = trimmed.slice(eq + 1).trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		} else {
			const comment = value.indexOf(' #');
			if (comment >= 0) value = value.slice(0, comment).trim();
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

/**
 * One journal's commits, CRCs verified. Returns the commits and
 * whether the tail is torn: trailing bytes that are neither a clean
 * end nor the journal's own all-zero end mark. The proof asserts on
 * the flag — a torn tail is an anomaly once the turn has settled,
 * never something to silently read past (F-8).
 */
function journalCommits(dir) {
	const bytes = readFileSync(join(dir, 'journal.log'));
	const found = [];
	let tornTail = false;
	// A loop, not recursion (F-26): a long-lived session's journal
	// holds thousands of frames and must not grow the stack per frame.
	let offset = 0;
	while (offset < bytes.length) {
		if (bytes.subarray(offset).every((byte) => byte === 0)) break;
		if (offset + 12 > bytes.length) {
			tornTail = true;
			break;
		}
		const size = bytes.readUInt32BE(offset);
		if (offset + 12 + size > bytes.length) {
			tornTail = true;
			break;
		}
		const lengthBytes = bytes.subarray(offset, offset + 4);
		const payload = bytes.subarray(offset + 12, offset + 12 + size);
		if (crc32(lengthBytes) !== bytes.readUInt32BE(offset + 4)) {
			fail(`journal in ${dir} is corrupt at offset ${offset}: length CRC`);
		}
		if (crc32(payload) !== bytes.readUInt32BE(offset + 8)) {
			fail(`journal in ${dir} is corrupt at offset ${offset}: payload CRC`);
		}
		found.push(JSON.parse(payload.toString('utf8')));
		offset += 12 + size;
	}
	return { commits: found, tornTail };
}

/**
 * One Databend count query; the password is read per call, never
 * kept. The endpoint is the estate's own loopback route: the relay
 * env's SI_DATABEND_URL when the file names one (the same trust
 * basis the host itself runs on), else the documented default.
 * The graph id is validated against its derived charset before it
 * is interpolated (F-9): it is base32 over a SHA-256, 'i-' prefixed,
 * and nothing else may reach the SQL.
 */
let databendUrl = DATABEND_URL;
async function databendCount(sql) {
	// The estate password goes only to a loopback http endpoint or
	// an https one (F-21): anything else is refused before the
	// Authorization header is ever built.
	const url = new URL(databendUrl);
	const loopback = ['127.0.0.1', '::1', '[::1]', 'localhost'].includes(
		url.hostname,
	);
	if (!(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))) {
		fail(`refusing to send the ledger credential to ${url.protocol}//${url.host}`);
	}
	const password = readFileSync(PASS_FILE, 'utf8').trim();
	// A hung ledger must not hang the run (F-27/F-28): the fetch is
	// time-boxed, and a non-OK or non-JSON answer is a ledger
	// failure in words, not a raw parse error.
	const response = await fetch(`${databendUrl}/v1/query`, {
		method: 'POST',
		signal: AbortSignal.timeout(30_000),
		headers: {
			'content-type': 'application/json',
			authorization:
				'Basic ' + Buffer.from(`omega_prime:${password}`).toString('base64'),
		},
		body: JSON.stringify({ sql }),
	}).catch((err) => {
		fail(`ledger query failed: ${String(err?.message ?? err)}`);
	});
	let body;
	try {
		body = await response.json();
	} catch {
		fail(`ledger query failed: HTTP ${response.status}, non-JSON answer`);
	}
	if (!response.ok || body.state !== 'Succeeded') {
		fail(
			`ledger query failed: ${JSON.stringify(body.error ?? body.state ?? response.status)}`,
		);
	}
	return Number(body.data[0][0]);
}

async function ledgerCounts(sid) {
	if (!/^i-[a-z2-7]+$/.test(sid)) {
		fail(`refusing to query the ledger for an underived graph id: ${sid}`);
	}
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

/**
 * A sleep whose timer never holds the process open (F-37): used by
 * the cleanup races, whose timeouts must not keep the driver alive
 * after the proof is written when the raced work settled early.
 */
const sleepUnref = (ms) =>
	new Promise((resolve) => {
		const timer = setTimeout(resolve, ms);
		timer.unref?.();
	});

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
	// One requestId for every attempt (F-5): the host answers a
	// repeated requestId with the original submission instead of
	// running a second turn, so a retry after a lost or malformed
	// response can never duplicate the mission in the session.
	const payload = JSON.stringify({
		message: MISSION.transmission,
		requestId: SESSION,
	});
	let lastError = null;
	for (let i = 0; i < attempts; i++) {
		try {
			const response = await fetch(`${BASE}/agents/${AGENT}/${SESSION}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: payload,
			});
			const body = await response.json().catch(() => ({}));
			if (response.status === 202 && typeof body.submissionId === 'number') {
				return body.submissionId;
			}
			lastError = new Error(
				`delivery refused: ${response.status} ${JSON.stringify(body)}`,
			);
		} catch (err) {
			// A transient network error (the gateway still coming up)
			// is a retry, not a verdict (F-4).
			lastError = err;
		}
		// No worker registered yet (503 runtime_unavailable): wait and
		// deliver again, as a client of a starting runtime must.
		if (i < attempts - 1) await sleep(1000);
	}
	throw lastError ?? new Error('delivery never attempted');
}

async function awaitSettled(submission, spectate) {
	let lastError = null;
	for (let i = 0; i < 20; i++) {
		try {
			const response = await fetch(
				`${BASE}/agents/${AGENT}/${SESSION}/submissions/${submission}?wait=30`,
			);
			const body = await response.json().catch(() => ({}));
			if (response.status === 200) {
				spectate.settledAt = Date.now();
				return body;
			}
			lastError = new Error(
				`settlement poll answered ${response.status}: ${JSON.stringify(body)}`,
			);
			// A status burst gets the same backoff as a thrown error
			// (F-36): 20 instant retries would exhaust in under a
			// second against a gateway that is merely busy.
			await sleep(1000);
		} catch (err) {
			// One transient error must not kill a long-poll (F-4).
			lastError = err;
			await sleep(1000);
		}
	}
	throw lastError ?? new Error('the submission never settled');
}

/** Every `kind` string anywhere in a parsed SSE view payload. */
function collectKinds(value, into = new Set()) {
	if (Array.isArray(value)) {
		for (const item of value) collectKinds(item, into);
	} else if (value && typeof value === 'object') {
		for (const [key, item] of Object.entries(value)) {
			if (key === 'kind' && typeof item === 'string') into.add(item);
			else collectKinds(item, into);
		}
	}
	return into;
}

/**
 * Live spectate: subscribe to the instance's SSE feed and record the
 * frames that arrive while the run is in flight. The first frame is
 * the view at attach; later frames are live commits.
 *
 * Attachment starts BEFORE delivery and retries until the instance
 * exists (F-14), so the feed is live from the delivery's first
 * commit. The leg is asserted on what the frames SHOW, not on poll
 * timing (F-3): a frame whose parsed view holds no `turn_ended`
 * entry kind (F-15 — structural, never a substring test) is the
 * session observed mid-run, and the assertion requires one such
 * frame received before settlement was observed, plus at least one
 * further live frame. A stream that only ever shows the settled
 * state fails the leg honestly instead of passing on a snapshot.
 * Frames split on LF or CRLF blank lines, per the SSE spec (F-16).
 */
function startSpectate() {
	const state = {
		frames: [],
		liveFrames: 0,
		sawInProgress: false,
		settledAt: null,
		attachedAt: null,
		error: null,
		// Set by cleanup, separately from settledAt (F-30): closing
		// the stream must not rewrite the run's own timeline — a
		// transport failure before settlement stays recorded.
		closed: false,
	};
	// The stream is abortable (F-32): cleanup stops the attach loop
	// and the reader, so nothing here keeps the process alive after
	// the finally has written the proof.
	const controller = new AbortController();
	let markAttached;
	const attached = new Promise((resolve) => {
		markAttached = resolve;
	});
	const noteFrame = (frame) => {
		const dataLine = frame
			.split(/\r?\n/)
			.find((line) => line.startsWith('data:'));
		if (!dataLine) return;
		let kinds = new Set();
		try {
			kinds = collectKinds(JSON.parse(dataLine.slice(5).trim()));
		} catch {
			// An unparseable frame shows nothing; it is not evidence
			// for either side of the leg.
			return;
		}
		const inProgress = !kinds.has('turn_ended');
		state.frames.push({ at: Date.now(), inProgress });
		if (!state.settledAt && !state.closed) {
			if (state.frames.length > 1) state.liveFrames += 1;
			if (inProgress) state.sawInProgress = true;
		}
	};
	const run = (async () => {
		try {
			// The instance does not exist until the delivery's first
			// commit: retry the attach until the gateway streams.
			let response = null;
			for (let i = 0; i < 240 && !response && !controller.signal.aborted; i++) {
				try {
					const attempt = await fetch(`${BASE}/agents/${AGENT}/${SESSION}`, {
						headers: { accept: 'text/event-stream' },
						signal: controller.signal,
					});
					if (attempt.ok && attempt.body) {
						response = attempt;
					} else {
						await attempt.text().catch(() => {});
						await sleep(250);
					}
				} catch {
					if (controller.signal.aborted) break;
					await sleep(250);
				}
			}
			if (!response) {
				if (!controller.signal.aborted) {
					state.error = 'spectate never attached (instance never streamed)';
				}
				markAttached();
				return;
			}
			state.attachedAt = Date.now();
			markAttached();
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			let text = '';
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				text += decoder.decode(value, { stream: true });
				let match;
				while ((match = /\r?\n\r?\n/.exec(text)) !== null) {
					const frame = text.slice(0, match.index);
					text = text.slice(match.index + match[0].length);
					if (frame.startsWith('event:')) noteFrame(frame);
				}
			}
		} catch (err) {
			// The stream ends when the host stops or cleanup aborts
			// it; only a failure while the run was live is recorded.
			if (!state.closed) state.error = String(err?.message ?? err);
			markAttached();
		}
	})();
	return {
		state,
		run,
		attached,
		stop: () => {
			state.closed = true;
			controller.abort();
		},
	};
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
let timeoutId;
try {
	// The run deadline rejects a promise the long operations race
	// (F-1/F-2/F-13): a timeout is an ordinary failure through the
	// finally cleanup — children are killed, the proof file is
	// written — never a process.exit that orphans the detached host.
	const deadline = new Promise((_, reject) => {
		timeoutId = setTimeout(
			() => reject(new Error(`hosted run timed out after ${RUN_TIMEOUT_MS}ms`)),
			RUN_TIMEOUT_MS,
		);
	});
	deadline.catch(() => {});
	const withDeadline = (promise) => Promise.race([promise, deadline]);

	if (!existsSync(HOST_BIN)) fail(`SI_HOST_BIN is not a file: ${HOST_BIN}`);
	const relayEnv = readEnvFile(RELAY_ENV);
	for (const key of ['SI_DATABEND_URL', 'SI_NATS_URL']) {
		if (!relayEnv[key]) fail(`the relay env names no ${key}: ${RELAY_ENV}`);
	}
	if (relayEnv.SI_DATABEND_URL) databendUrl = relayEnv.SI_DATABEND_URL;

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

	// A random socket name (F-12): the worker shows its token to
	// whatever accepts its connection at this path, so the path must
	// not be predictable from the driver's pid.
	const socketPath = join(tmpdir(), `si-mip-${randomUUID()}.sock`);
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
	// Exit is tracked by event, not exitCode (F-35): a signal-killed
	// child keeps exitCode null forever, so only the event is truth.
	host.siExited = false;
	host.once('exit', () => {
		host.siExited = true;
	});
	const hostOut = [];
	// A spawn failure arrives as an 'error' event, not a throw
	// (F-17): record it and let the run fail through the guarded
	// cleanup instead of crashing outside it.
	host.on('error', (err) => {
		hostOut.push(`spawn error: ${String(err?.message ?? err)}`);
		appendFileSync(hostLog, `spawn error: ${String(err?.message ?? err)}\n`);
	});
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
	worker.siExited = false;
	worker.once('exit', () => {
		worker.siExited = true;
	});
	worker.on('error', (err) => {
		appendFileSync(
			join(sessionDir, 'worker.log'),
			`spawn error: ${String(err?.message ?? err)}\n`,
		);
	});
	worker.stdout.on('data', (d) =>
		appendFileSync(join(sessionDir, 'worker.log'), d),
	);
	worker.stderr.on('data', (d) =>
		appendFileSync(join(sessionDir, 'worker.log'), d),
	);

	await withDeadline(waitForGateway());
	proof.legs.hostBoot = { ok: true, gateway: BASE, root: HOST_ROOT };

	const before = await withDeadline(ledgerCounts(SID));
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

	// Spectate starts BEFORE delivery and retries its attach until
	// the instance exists (F-14), so the feed is live from the
	// delivery's first commit, not racing the turn after the fact.
	spectate = startSpectate();
	const submission = await withDeadline(deliver());
	proof.legs.delivery = { ok: true, submission };
	await withDeadline(spectate.attached);
	const settled = await withDeadline(awaitSettled(submission, spectate.state));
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

	// The host journal: the session's own record, CRCs verified, and
	// no torn tail once the turn has settled (F-8). The read polls
	// (F-23): the final commit's flush can lag settlement, so a
	// single early read must not fail a healthy run on a torn tail
	// that is only a write in flight.
	const journalDir = join(HOST_ROOT, SID);
	assert(
		existsSync(join(journalDir, 'journal.log')),
		`no host journal at ${journalDir}`,
	);
	const pollJournal = (async () => {
		let read = journalCommits(journalDir);
		for (
			let i = 0;
			i < 30 && (read.tornTail || read.commits.length === 0);
			i++
		) {
			await sleep(500);
			read = journalCommits(journalDir);
		}
		return read;
	})();
	const { commits, tornTail } = await withDeadline(pollJournal);
	const kinds = [
		...new Set(commits.flatMap((c) => c.entries.map((e) => e.kind))),
	];
	proof.legs.journal = { commits: commits.length, kinds, dir: journalDir, tornTail };
	assert(commits.length > 0, 'the host journal holds no commits');
	assert(!tornTail, 'the host journal ends in a torn frame after settlement');

	// Live spectate (F-3): the feed must have shown the session
	// mid-run — a frame with no turn_ended entry — before settlement
	// was observed, with at least one further live frame after the
	// attach view.
	await sleep(500);
	proof.legs.spectate = {
		attachedAt: spectate.state.attachedAt,
		frames: spectate.state.frames.length,
		liveFrames: spectate.state.liveFrames,
		sawInProgress: spectate.state.sawInProgress,
		error: spectate.state.error,
	};
	assert(
		spectate.state.attachedAt !== null,
		`the spectate stream never attached: ${String(spectate.state.error)}`,
	);
	assert(
		spectate.state.sawInProgress,
		'the spectate feed never showed the session mid-run (attached too late?)',
	);
	assert(
		spectate.state.liveFrames >= 1,
		`no live frame arrived before settlement (frames: ${spectate.state.frames.length})`,
	);

	// The ledger leg: the outbox relays off the session's effect
	// path, one ledger write per journal commit, so it drains
	// BEHIND the session. The leg waits for the drain to finish —
	// the outbox cursor reaching the journal's final commit —
	// before counting. Asserting on a mid-drain snapshot would
	// under-report the relay, and shutting the host down mid-drain
	// (the finally below) would truncate it for real.
	const lastSeq = commits.length > 0 ? commits[commits.length - 1].seq : -1;
	const cursorFile = join(journalDir, 'outbox.cursor');
	const pollDrain = (async () => {
		let cursor = -1;
		for (let i = 0; i < 120; i++) {
			try {
				cursor = Number(readFileSync(cursorFile, 'utf8').trim());
			} catch {
				cursor = -1;
			}
			if (cursor >= lastSeq) break;
			await sleep(500);
		}
		return cursor;
	})();
	const drainedCursor = await withDeadline(pollDrain);
	proof.legs.outbox = { cursor: drainedCursor, lastSeq };
	assert(
		drainedCursor >= lastSeq,
		`the outbox did not drain: cursor ${drainedCursor}, journal last seq ${lastSeq}`,
	);
	const after = await withDeadline(ledgerCounts(SID));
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
	// Cleanup is ordered and guarded (F-10): the timer dies first,
	// the children are terminated next, and the record writes come
	// last — each in its own guard, so a failed write can never
	// orphan the detached host or worker. Termination escalates
	// (F-18): SIGTERM, a bounded wait for exit, then SIGKILL — and
	// the stub close cannot hang on the host's keep-alive sockets.
	clearTimeout(timeoutId);
	// Stop the spectate stream first (F-32), via its own closed flag
	// (F-30) — the run's settledAt timeline is never rewritten here.
	try {
		spectate?.stop();
	} catch {}
	// Only children that have not exited are signalled (F-29): a
	// group signal aimed at an exited child's pid could reach a
	// reused process group. Exited state is tracked from the exit
	// events themselves; the residual race is the same one the
	// local adapter carries (run-mission.mjs F-18 pattern).
	const live = [worker, host].filter(
		(child) => child?.pid && !child.siExited,
	);
	const exits = live.map(
		(child) =>
			new Promise((resolve) => {
				child.once('exit', resolve);
				const timer = setTimeout(resolve, 5000);
				timer.unref?.();
			}),
	);
	for (const child of live) {
		try {
			process.kill(-child.pid, 'SIGTERM');
		} catch {
			try {
				child.kill('SIGTERM');
			} catch {}
		}
	}
	await Promise.race([
		Promise.all(exits),
		sleepUnref(6000),
	]);
	for (const child of live) {
		if (!child.siExited) {
			try {
				process.kill(-child.pid, 'SIGKILL');
			} catch {}
		}
	}
	if (stub) {
		stub.server.closeAllConnections?.();
		await Promise.race([
			new Promise((resolve) => stub.server.close(resolve)),
			sleepUnref(3000),
		]);
	}
	try {
		writeFileSync(
			join(sessionDir, 'hosted-proof.json'),
			JSON.stringify(proof, null, 2),
		);
	} catch {}
	try {
		appendLog({
			ts: new Date().toISOString(),
			session: SESSION,
			type: 'session_disposed',
			note: 'log retained — the trophy survives the machine',
		});
	} catch {}
}
