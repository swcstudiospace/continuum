'use agent';
// The Mission Unpromptable field agent, engine shape (W2 spike).
//
// The model is a vintage stub: useModel names 'openai/stub-gpt2', and the
// engine's default openai provider is pointed at a local deterministic
// stub server (SI_OPENAI_BASE_URL) that simulates a GPT-2-class model.
// No real model, no weights, no external inference endpoint is involved.
//
// The deterministic verifier is mounted as a tool. Every verdict is also
// appended to the file named by MIP_VERDICT_FILE (set by the
// SessionAdapter) so the adapter can write it into the transmission log
// without scraping the conversation.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useModel, useTool } from '@superintelligence-ai/runtime';
import * as v from 'valibot';
import { composeInstructions } from '../standing-orders.mjs';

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
