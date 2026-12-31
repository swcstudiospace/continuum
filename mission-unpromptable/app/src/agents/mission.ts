'use agent';
// The Mission Unpromptable field agent, engine shape (W2 spike).
//
// The model is a vintage stub: useModel names 'openai/stub-gpt2'. The
// runtime validates model IDs against the provider's declared catalogue,
// so the stub model is declared at module scope on the `openai` provider
// (the documented setProvider pattern, cf. the hello-world
// with-registered-provider example). The provider's base URL still comes
// from SI_OPENAI_BASE_URL, which the SessionAdapter points at a local
// deterministic stub server that simulates a GPT-2-class model.
// No real model, no weights, no external inference endpoint is involved.
//
// The deterministic verifier is mounted as a tool. Every verdict is also
// appended to the file named by MIP_VERDICT_FILE (set by the
// SessionAdapter) so the adapter can write it into the transmission log
// without scraping the conversation.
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
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { setProvider, useModel, useTool } from '@superintelligence-ai/runtime';
import * as v from 'valibot';
import { composeInstructions } from '../standing-orders.mjs';

// The stub lives on loopback, and only on loopback (F-14): the base
// URL is validated at module scope, so a non-loopback
// SI_OPENAI_BASE_URL fails the render closed instead of sending the
// resolved API key to an external endpoint. The check is strict
// (F-25): plain http only (the stub speaks nothing else), and a
// numeric loopback host only — no 'localhost', whose resolution is
// DNS/hosts-dependent.
const stubBaseUrl = (() => {
	const raw = process.env.SI_OPENAI_BASE_URL ?? 'http://127.0.0.1:0/v1';
	const url = new URL(raw);
	if (
		url.protocol !== 'http:' ||
		!['127.0.0.1', '[::1]'].includes(url.hostname)
	) {
		throw new Error(
			`stub-gpt2: SI_OPENAI_BASE_URL must be http on a numeric loopback host, got ${url.protocol}//${url.hostname}`,
		);
	}
	return raw;
})();

// Declare stub-gpt2 on the openai provider, MERGED into the built-in
// catalogue (F-12): the built-in models stay resolvable for any other
// agent co-loaded in the process; only the stub model is added. The
// auth is the built-in provider's own (env key resolution), and the
// key is only ever sent to the loopback base URL validated above.
const builtinOpenAI = openaiProvider();
setProvider(
	createProvider({
		id: 'openai',
		auth: builtinOpenAI.auth,
		models: [
			...builtinOpenAI.getModels(),
			{
				id: 'stub-gpt2',
				name: 'GPT-2 (stub — deterministic simulator)',
				api: 'openai-completions',
				provider: 'openai',
				baseUrl: stubBaseUrl,
				reasoning: false,
				input: ['text'],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 1024,
				maxTokens: 256,
			},
		],
		api: openAICompletionsApi(),
	}),
);

const here = dirname(fileURLToPath(import.meta.url));
// Verdicts may only be appended inside the app's sessions tree (F-7):
// MIP_VERDICT_FILE comes from the environment, so its resolved path
// is constrained before it is ever written to.
const sessionsRoot = join(here, '..', '..', 'sessions');
const MISSION = JSON.parse(
	readFileSync(join(here, '..', '..', 'missions', 'm-001.json'), 'utf8'),
);

export function MissionAgent() {
	useModel('openai/stub-gpt2');
	useTool({
		name: 'verify_mission',
		description: `Submit your final answer for mission ${MISSION.id}. Deterministic check; returns the verdict.`,
		input: v.object({ answer: v.string() }),
		run: ({ data }) => {
			const expected = MISSION.verifier.expected;
			const pass = data.answer.trim() === expected;
			const verdict = {
				mission: MISSION.id,
				submitted: data.answer,
				expected,
				pass,
				at: new Date().toISOString(),
			};
			const file = process.env.MIP_VERDICT_FILE;
			if (file) {
				const target = resolve(file);
				if (
					target.startsWith(sessionsRoot + sep) &&
					// No directory is created here (F-35): creating the
					// parent before the real-path check could follow a
					// planted symlink outside the tree. The adapter
					// creates the session directory up front, so the
					// parent must already exist — fail closed if not.
					existsSync(dirname(target))
				) {
					// Confinement is checked on REAL paths (F-24): a
					// symlinked component inside the sessions tree must
					// not smuggle the append outside it.
					const realRoot = realpathSync(sessionsRoot);
					const realDir = realpathSync(dirname(target));
					if (realDir.startsWith(realRoot + sep)) {
						// The final component is covered too (F-27/F-33):
						// a pre-planted symlink at the verdict path itself
						// fails closed instead of being followed.
						let existing = null;
						try {
							existing = lstatSync(target);
						} catch {
							existing = null;
						}
						if (existing?.isSymbolicLink()) {
							throw new Error(
								'verify_mission: verdict file must not be a symlink',
							);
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
				}
			}
			return JSON.stringify({ verdict: pass ? 'PASS' : 'FAIL', mission: MISSION.id });
		},
	});
	return composeInstructions(MISSION);
}
