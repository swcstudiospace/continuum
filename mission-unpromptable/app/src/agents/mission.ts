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
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { setProvider, useModel, useTool } from '@superintelligence-ai/runtime';
import * as v from 'valibot';
import { composeInstructions } from '../standing-orders.mjs';

// Declare stub-gpt2 on the openai provider. Registered at module scope
// so it holds under `si run`; a later registration with the same id
// replaces the built-in catalogue entry for this agent's process, and
// the built-in registration skips ids already registered.
setProvider(
	createProvider({
		id: 'openai',
		auth: {
			apiKey: {
				name: 'OpenAI API key (the stub ignores it)',
				// Mirrors the built-in provider's env key resolution: the
				// SessionAdapter sets a dummy OPENAI_API_KEY, and the stub
				// server never checks it.
				resolve: async ({ ctx }) => ({
					auth: {
						apiKey:
							(await ctx.env('OPENAI_API_KEY')) ?? 'stub-gpt2-local',
					},
					source: 'OPENAI_API_KEY',
				}),
			},
		},
		models: [
			{
				id: 'stub-gpt2',
				name: 'GPT-2 (stub — deterministic simulator)',
				api: 'openai-completions',
				provider: 'openai',
				baseUrl: process.env.SI_OPENAI_BASE_URL ?? 'http://127.0.0.1:0/v1',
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
				mkdirSync(dirname(file), { recursive: true });
				appendFileSync(file, JSON.stringify(verdict) + '\n');
			}
			return JSON.stringify({ verdict: pass ? 'PASS' : 'FAIL', mission: MISSION.id });
		},
	});
	return composeInstructions(MISSION);
}
