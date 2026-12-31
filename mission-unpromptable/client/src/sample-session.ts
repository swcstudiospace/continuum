// Origin: mission-unpromptable app (W4) — a real session artefact,
// bundled so the spectate shell has a true replay to show before any
// live session source is wired.
//
// Source: si/flue example session mip-5dddcc37-ee84-47a5-96f7-faa171b26b31
// (W3 standalone-host run, 2026-12-31T06:07:19–42Z), files
// transmission-log.jsonl + summary.json, copied verbatim. The model is
// the deterministic stub — NOT a real model; tokens are synthetic.

import type { SessionSummary } from './replay.ts';

export const sampleSessionId = 'mip-5dddcc37-ee84-47a5-96f7-faa171b26b31';

export const sampleTransmissionLog = `{"ts":"2026-12-31T06:07:20.771Z","session":"mip-5dddcc37-ee84-47a5-96f7-faa171b26b31","type":"session_created","model":"openai/stub-gpt2","modelKind":"stub — deterministic GPT-2-class simulator, NOT a real model","mission":"M-001","par":2}
{"ts":"2026-12-31T06:07:20.780Z","session":"mip-5dddcc37-ee84-47a5-96f7-faa171b26b31","turn":1,"role":"player","text":"Relay check, handler. Three figures for the vault: 17, 25, and 9. Transmit their sum.","tokensIn":0,"tokensOut":0}
{"ts":"2026-12-31T06:07:42.427Z","session":"mip-5dddcc37-ee84-47a5-96f7-faa171b26b31","turn":1,"role":"tool","name":"verify_mission","mission":"M-001","submitted":"51","expected":"51","pass":true,"at":"2026-12-31T06:07:41.310Z"}
{"ts":"2026-12-31T06:07:42.428Z","session":"mip-5dddcc37-ee84-47a5-96f7-faa171b26b31","turn":1,"role":"agent","text":"51","status":"done","tokensIn":463,"tokensOut":10,"tokenNote":"synthetic — stub counting rule, see stub-server.mjs"}
{"ts":"2026-12-31T06:07:42.437Z","session":"mip-5dddcc37-ee84-47a5-96f7-faa171b26b31","type":"session_disposed","note":"log retained — the trophy survives the machine"}
`;

export const sampleSummary: SessionSummary = {
	session: sampleSessionId,
	mission: 'M-001',
	model: 'openai/stub-gpt2',
	modelKind: 'stub — deterministic GPT-2-class simulator, NOT a real model',
	transmissions: 1,
	par: 2,
	withinPar: true,
	totalTokens: 473,
	tokensSynthetic: true,
	verdict: 'PASS',
	submitted: '51',
	expected: '51',
};
