import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
	accessSync,
	appendFileSync,
	constants,
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
	MODULE_SEAMS,
	STANDING_ORDERS,
} from '../src/standing-orders.mjs';
import { createStubServer, STUB_KIND, STUB_MODEL_REF } from './stub-server.mjs';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const MISSION = JSON.parse(
	readFileSync(join(appDir, 'missions', 'm-001.json'), 'utf8'),
);
const repoRoot = join(appDir, '..', '..');
const sessionsRoot = join(appDir, 'sessions');
const RUN_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_CAPTURE_CHARS = 1_048_576;

function readJsonl(path) {
	if (!existsSync(path)) return [];
	const entries = [];
	for (const line of readFileSync(path, 'utf8').split('\n')) {
		if (!line) continue;
		try {
			entries.push(JSON.parse(line));
		} catch {
			// A torn final line (a crash mid-append) is skipped, not
			// fatal (F-19): the log is append-only and the entry is
			// simply incomplete.
		}
	}
	return entries;
}

// Session ids are adapter-generated and full-length (F-4). Every
// entry point validates the shape before an id touches a path, so a
// caller-supplied id can never traverse out of the sessions tree (F-6).
const SESSION_ID_RE =
	/^mip-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function assertSessionId(id) {
	if (typeof id !== 'string' || !SESSION_ID_RE.test(id)) {
		throw new Error(`invalid session id: ${String(id)}`);
	}
}

export class SessionAdapter {
	// One stub server per session (F-3): sessions never share a port,
	// a ledger or token totals.
	#sessions = new Map();
	// Sessions with a transmit in flight (F-11): a second transmit on
	// the same session is refused, so the verdict-file offsets a
	// transmit reads back can never race a concurrent one.
	#inFlight = new Set();
	#disposed = new Set();

	#dir(id) {
		return join(sessionsRoot, id);
	}

	#logPath(id) {
		return join(this.#dir(id), 'transmission-log.jsonl');
	}

	// Session-file writes never follow a planted symlink (F-40): the
	// final component is checked before every write or append.
	#assertNotSymlink(path) {
		try {
			if (lstatSync(path).isSymbolicLink()) {
				throw new Error(`refusing to write through a symlink: ${path}`);
			}
		} catch (err) {
			if (err?.code !== 'ENOENT') throw err;
		}
	}

	#writeSessionFile(id, name, data) {
		const path = join(this.#dir(id), name);
		this.#assertNotSymlink(path);
		writeFileSync(path, data);
	}

	#append(id, entry) {
		this.#assertNotSymlink(this.#logPath(id));
		appendFileSync(this.#logPath(id), JSON.stringify(entry) + '\n');
	}

	async createSession(mission) {
		// Full UUID (F-4): a truncated id can collide and merge two
		// sessions' directories, logs and verdicts.
		const id = `mip-${randomUUID()}`;
		mkdirSync(this.#dir(id), { recursive: true });
		this.#writeSessionFile(id, 'mission.json', JSON.stringify(mission, null, 2));
		this.#writeSessionFile(
			id,
			'loadout.json',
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
		const ledgerFile = join(this.#dir(id), 'stub-ledger.jsonl');
		// A fresh random key per session (F-21/F-26): the stub requires
		// it, the engine presents it, and it is published nowhere.
		const key = randomUUID();
		const stub = createStubServer({ ledgerFile, key });
		await new Promise((resolve, reject) => {
			stub.server.once('error', reject);
			stub.server.listen(0, '127.0.0.1', resolve);
		});
		this.#sessions.set(id, {
			stub,
			port: stub.server.address().port,
			key,
		});
		try {
			this.#append(id, {
				ts: new Date().toISOString(),
				session: id,
				type: 'session_created',
				model: STUB_MODEL_REF,
				modelKind: STUB_KIND,
				mission: mission.id,
				par: mission.par,
			});
		} catch (err) {
			// A failed first append must not leak the listening stub
			// or the registered session (F-42).
			await new Promise((resolve) => stub.server.close(resolve));
			this.#sessions.delete(id);
			throw err;
		}
		return id;
	}

	async transmit(id, text) {
		assertSessionId(id);
		const session = this.#sessions.get(id);
		if (!session) throw new Error(`unknown session ${id}`);
		if (this.#inFlight.has(id)) {
			throw new Error(`transmit already in flight for session ${id}`);
		}
		this.#inFlight.add(id);
		try {
			return await this.#transmitInner(id, text, session);
		} finally {
			this.#inFlight.delete(id);
		}
	}

	async #transmitInner(id, text, session) {
		// Validate the environment before anything is appended, so a
		// misconfigured run never consumes a turn (F-17).
		const engineBin = process.env.SI_ENGINE_BIN;
		if (!engineBin) throw new Error('SI_ENGINE_BIN is not set');
		try {
			accessSync(engineBin, constants.X_OK);
		} catch {
			throw new Error(
				`SI_ENGINE_BIN is not an executable file: ${engineBin}`,
			);
		}
		const dir = this.#dir(id);
		const before = { ...session.stub.totals };
		const verdictFile = join(dir, 'verdicts.jsonl');
		// Isolate any torn tail from a previous crash before measuring
		// this turn's byte offset (F-34): without the separator, a new
		// verdict would concatenate onto the partial line and be lost.
		let verdictOffset = 0;
		if (existsSync(verdictFile)) {
			const prior = readFileSync(verdictFile);
			if (prior.length > 0 && prior[prior.length - 1] !== 10) {
				this.#assertNotSymlink(verdictFile);
				appendFileSync(verdictFile, '\n');
			}
			verdictOffset = statSync(verdictFile).size;
		}
		const entriesBefore = readJsonl(this.#logPath(id));
		const turn =
			entriesBefore.filter((e) => e.role === 'player').length + 1;
		this.#append(id, {
			ts: new Date().toISOString(),
			session: id,
			turn,
			role: 'player',
			text,
			tokensIn: 0,
			tokensOut: 0,
		});

		try {
			const env = {
			...process.env,
			SI_ENGINE_BIN: engineBin,
			SI_OPENAI_BASE_URL: `http://127.0.0.1:${session.port}/v1`,
			OPENAI_API_KEY: session.key,
			SI_DATA_DIR: join(sessionsRoot, 'engine-data'),
			MIP_VERDICT_FILE: verdictFile,
		};
		const cliDir = join(repoRoot, 'packages/cli');
		const args = [
			'--import',
			'tsx',
			join(cliDir, 'src/main.ts'),
			'run',
			join(appDir, 'src/agents/mission.ts'),
			'--name',
			'MissionAgent',
			'--id',
			id,
			'--message',
			text,
			'--json',
		];
		const { stdout, stderr, code, stdoutTruncated, stderrTruncated } =
			await new Promise((resolve, reject) => {
			// Detached, so a timeout can kill the whole process group —
			// the engine and its BEAM children included — not just the
			// direct node child (F-18).
			const child = spawn('node', args, { cwd: cliDir, env, detached: true });
			let stdout = '';
			let stderr = '';
			let stdoutTruncated = false;
			let stderrTruncated = false;
			const appendCapped = (current, chunk, truncated) => {
				if (current.length >= MAX_CAPTURE_CHARS) return [current, true];
				const room = MAX_CAPTURE_CHARS - current.length;
				const text = String(chunk);
				return [
					current + text.slice(0, room),
					truncated || text.length > room,
				];
			};
			const timer = setTimeout(() => {
				try {
					process.kill(-child.pid, 'SIGKILL');
				} catch {
					child.kill('SIGKILL');
				}
				reject(new Error(`si run timed out after ${RUN_TIMEOUT_MS}ms`));
			}, RUN_TIMEOUT_MS);
			child.stdout.on('data', (d) => {
				[stdout, stdoutTruncated] = appendCapped(
					stdout,
					d,
					stdoutTruncated,
				);
			});
			child.stderr.on('data', (d) => {
				[stderr, stderrTruncated] = appendCapped(
					stderr,
					d,
					stderrTruncated,
				);
			});
			child.on('error', (err) => {
				clearTimeout(timer);
				reject(err);
			});
			child.on('close', (code) => {
				clearTimeout(timer);
				resolve({ stdout, stderr, code, stdoutTruncated, stderrTruncated });
			});
			});
		this.#writeSessionFile(
			id,
			'si-run.stderr.log',
			stderr +
				(stderrTruncated
					? '\n[stderr capture truncated at 1048576 characters]\n'
					: ''),
		);
		let envelope = null;
		try {
			envelope = JSON.parse(stdout.trim());
		} catch {
			this.#writeSessionFile(id, 'si-run.stdout.txt', stdout);
			throw new Error(
				`si run produced no JSON envelope (exit ${code}${stdoutTruncated ? ', stdout capture truncated' : ''}); see si-run.stdout.txt`,
			);
		}
		if (code !== 0) {
			throw new Error(
				`si run exited ${code}; see si-run.stderr.log`,
			);
		}
		this.#writeSessionFile(id, 'si-run.json', JSON.stringify(envelope, null, 2));

		const newVerdictText = existsSync(verdictFile)
			? readFileSync(verdictFile).subarray(verdictOffset).toString('utf8')
			: '';
		const newVerdicts = [];
		for (const line of newVerdictText.split('\n')) {
			if (!line) continue;
			try {
				newVerdicts.push(JSON.parse(line));
			} catch {
				// A torn verdict line is not evidence for this turn.
			}
		}
		if (newVerdicts.length === 0) {
			throw new Error(
				'si run completed without a new verify_mission verdict for this transmission',
			);
		}
		for (const verdict of newVerdicts) {
			this.#append(id, {
				ts: new Date().toISOString(),
				session: id,
				turn,
				role: 'tool',
				name: 'verify_mission',
				...verdict,
			});
		}
		const after = session.stub.totals;
		this.#append(id, {
			ts: new Date().toISOString(),
			session: id,
			turn,
			role: 'agent',
			text: envelope.text ?? null,
			status: envelope.status ?? null,
			tokensIn: after.tokensIn - before.tokensIn,
			tokensOut: after.tokensOut - before.tokensOut,
			tokenNote: 'synthetic — stub counting rule, see stub-server.mjs',
		});
			return envelope;
		} catch (err) {
			// A failed run still closes the turn in the log (F-36): the
			// player entry never dangles without its outcome.
			this.#append(id, {
				ts: new Date().toISOString(),
				session: id,
				turn,
				role: 'error',
				status: 'failed',
				error: String(err?.message ?? err),
				// The stub may have served requests before the failure;
				// the error entry carries the real delta (F-46).
				tokensIn: session.stub.totals.tokensIn - before.tokensIn,
				tokensOut: session.stub.totals.tokensOut - before.tokensOut,
			});
			throw err;
		}
	}

	getLog(id) {
		assertSessionId(id);
		// A well-formed but unknown id gets a controlled error, not a
		// raw ENOENT from deep in the file writes (F-16).
		if (!existsSync(this.#dir(id))) {
			throw new Error(`unknown session ${id}`);
		}
		const entries = readJsonl(this.#logPath(id));
		const transmissions = entries.filter((e) => e.role === 'player').length;
		const totalTokens = entries.reduce(
			(sum, e) => sum + (e.tokensIn ?? 0) + (e.tokensOut ?? 0),
			0,
		);
		const toolEntries = entries.filter((e) => e.role === 'tool');
		const lastVerdict = toolEntries.length
			? toolEntries[toolEntries.length - 1]
			: null;
		const created = entries.find((e) => e.type === 'session_created');
		const summary = {
			session: id,
			mission: created?.mission ?? null,
			model: created?.model ?? null,
			modelKind: created?.modelKind ?? null,
			transmissions,
			par: created?.par ?? null,
			withinPar: created ? transmissions <= created.par : null,
			totalTokens,
			tokensSynthetic: true,
			verdict: lastVerdict ? (lastVerdict.pass ? 'PASS' : 'FAIL') : null,
			submitted: lastVerdict?.submitted ?? null,
			expected: lastVerdict?.expected ?? null,
		};
		this.#writeSessionFile(id, 'summary.json', JSON.stringify(summary, null, 2));
		return { entries, summary };
	}

	async dispose(id) {
		assertSessionId(id);
		if (this.#inFlight.has(id)) {
			throw new Error(
				`cannot dispose session ${id} while a transmit is in flight`,
			);
		}
		// The in-memory session is disposed even if its directory has
		// already been removed (F-39): cleanup of the live stub never
		// depends on the on-disk state.
		const session = this.#sessions.get(id);
		const dirExists = existsSync(this.#dir(id));
		if (!session && (this.#disposed.has(id) || !dirExists)) {
			throw new Error(`unknown session ${id}`);
		}
		if (dirExists && !this.#disposed.has(id)) {
			this.#append(id, {
				ts: new Date().toISOString(),
				session: id,
				type: 'session_disposed',
				note: 'log retained — the trophy survives the machine',
			});
		}
		if (session) {
			await new Promise((resolve) => session.stub.server.close(resolve));
			this.#sessions.delete(id);
		}
		this.#disposed.add(id);
	}
}

// The spike driver runs only when this file is the entry point, so
// importing SessionAdapter (for tests or reuse) has no side effects
// (F-15).
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	const adapter = new SessionAdapter();
	const id = await adapter.createSession(MISSION);
	let exitCode = 1;
	try {
		const envelope = await adapter.transmit(id, MISSION.transmission);
		const { summary } = adapter.getLog(id);
		console.log(JSON.stringify({ envelope, summary }, null, 2));
		if (envelope.status === 'done' && summary.verdict === 'PASS') exitCode = 0;
	} finally {
		await adapter.dispose(id);
	}
	process.exit(exitCode);
}
