// Origin: mission-unpromptable app (W4) — replay model tests.
// Run: pnpm test (tsx). Asserts the projection against the real
// session artefact bundled in src/sample-session.ts.

import assert from 'node:assert/strict';
import { buildReplay, parseTransmissionLog, scoreSession } from '../src/replay.ts';
import { sampleSummary, sampleTransmissionLog } from '../src/sample-session.ts';

const entries = parseTransmissionLog(sampleTransmissionLog);
assert.equal(entries.length, 5, 'five log entries');

const replay = buildReplay(entries);
assert.equal(replay.session, 'mip-5dddcc37-ee84-47a5-96f7-faa171b26b31');
assert.equal(replay.mission, 'M-001');
assert.equal(replay.model, 'openai/stub-gpt2');
assert.equal(replay.frames.length, 5);
assert.equal(replay.frames[0].kind, 'created');
assert.equal(replay.frames[1].kind, 'player');
assert.equal(replay.frames[2].kind, 'tool');
assert.equal(replay.frames[3].kind, 'agent');
assert.equal(replay.playerTransmissions, 1);
assert.equal(replay.totalTokens, 473, '463 in + 10 out, synthetic stub counting');
assert.deepEqual(replay.verdict, { pass: true, submitted: '51', expected: '51' });

const score = scoreSession(sampleSummary);
assert.equal(score.pass, true);
assert.equal(score.withinPar, true);
assert.equal(score.efficiency, 1, 'par 2 over 1 transmission caps at 1');

const failed = scoreSession({ ...sampleSummary, verdict: 'FAIL', transmissions: 4 });
assert.equal(failed.pass, false);
assert.equal(failed.withinPar, false);
assert.equal(failed.efficiency, 0.5);

console.log('replay.test: all assertions passed');
