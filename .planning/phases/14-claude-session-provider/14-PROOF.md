# Phase 14 — Real-World Bridge Proof (2026-12-30)

The claude-session provider was exercised end to end against the live Muse
Session Provider bridge under a dedicated principal (`continuum`), beyond
the W2 hello-worlds. Full record: programme PROOF.md
(`~/workspace/programmes/continuum-harness-claude-session-provider-2026-12-30/PROOF.md`
on the Muse VM).

## Token wiring

- Bridge host face: `continuum` added to the dispatch/steer/hitl/cancel/
  replay principal gates + scopes (session-provider checkout, VM).
- Provider: PR #49 (merged `eedcf089`) — `bridgeTokenFile` option +
  `CLAUDE_SESSION_BRIDGE_TOKEN_FILE` env; resolution explicit token ->
  token file -> env; unreadable named file fails PROVISION as
  `bridge_token_file_unreadable`. Tests 16/16.

## Battery verdicts (all dispatches caller=continuum)

| Leg | Dispatch | Verdict | Receipt |
|---|---|---|---|
| A hello | dsp-e0b250e1bafe | PASS | binding 82f5e1fd, Space Task 169 |
| B owner's design-pattern review | dsp-3e44255073f8 | PASS, qualified (Finding 1) | binding fdd1e8a7, Space Task 170 |
| C steering | dsp-017ce99b6521 | PASS | binding 2581101d, Space Task 172, steering.intent seq 7 |
| D HITL round-trip | dsp-6048952b073e | PASS | binding ed5ce706, Space Task 174, hitl-33e109667613 answered packages/agent |
| E refusal | dsp-fdfbbf40ad38 | PASS (clean recorded refusal) | status FAILED with refusal summary; bridge healthy after |
| F1 concurrency | dsp-2750398284ac | PASS | binding 4cfde36a, Space Task 177 |
| F2 concurrency | dsp-cd490739090e | PASS | binding 2c4659bf, Space Task 176 |

## Timing decomposition

Bridge legs are milliseconds (health 1.3-3.7 ms VM-local; dispatch persist
same-second to ~10 s under load). Turn minutes live in seat claim latency,
the provider's 1 s poll cadence multiplied by per-read costs through the
forward + a lagged event plane (p95 event latency 8.8-15.9 s vs a 1 s
budget), and seat turn time. W2's 172 s / 114 s hello-worlds decompose the
same way. Hypothesis from the owner question: confirmed.

## Findings for the closing package (before the PR-3 enablement flip)

1. Bridge summary truncates at 1,000 chars — long-form seat work product
   does not survive the provider's return channel (leg B: 6,832 posted,
   1,000 returned).
2. BridgeClient has no per-request timeout — a stalled PROVISION response
   hangs the turn past all stage deadlines (leg A attempt 1).
3. space_task_id must be a string; the contract lives only in the
   provider's matcher (leg A attempt 3 failed space_task_missing).
4. Idempotency holds within a bridge lifetime but not across a bridge
   restart; a cancelled dispatch poisons its idempotency key (leg C).
5. Bridge write path under plane lag intermittently returns
   UPSTREAM_ERROR timeouts; writes usually land despite a 500, one event
   post was lost outright (leg E). Verify by read-back, never by response.

The PR-3 enablement flip remains the owner's closing step for this phase;
it was not performed by the proof wave.
