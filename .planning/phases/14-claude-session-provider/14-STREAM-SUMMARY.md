# Phase 14 — W5 / SI-42: durable session stream (PR-3 build, pre-flip)

Executor: W2 stream-build seat (Continuum resumption, Ultrathink session
f9308b80 Wave 2), 2026-12-30 AEDT. Branch `w5/durable-session-stream`,
scratch clone `/data/administrator/scratch/continuum-session-stream-w5`.
Canonical left exactly as found (`cf2ad2d1`, untracked `.gsd/` + `.swarm/`
pre-existing); reconcile is W4's, on the recorded landing sequence.

## What was built

The `claude-session` provider's completion wait is now a **stream
follow** of the dispatch's own persisted event stream
(`packages/ai/src/providers/claude-session.ts`):

- **Watermark discipline + dedupe.** Events are consumed by seq cursor
  (`GET /dispatch/:id/events?after=<seq>`); anything at or below the
  watermark is deduped away, the watermark only advances. A terminal
  status triggers one final tail drain before the follow closes.
- **Resume cursor.** The cursor (`ClaudeSessionStreamCursor`) is held in
  the provider session state per dispatch and checkpointed through a new
  optional host sink `recordStreamCursor` (custom-entry type
  `claude-session-stream-cursor`) at follow start, on interruption
  (deadline — left **unsealed** as the resume record), and **sealed** at
  the dispatch's terminal state. Sealed cursors are retained; unsealed
  cursors are resumable. Across a host restart, the host hands its
  persisted cursor back as `resumeStreamCursor`; when the retried turn's
  idempotency-deduped dispatch id matches, consumption resumes at the
  watermark instead of replaying from seq 0. The follower is read-only
  against the bridge (the only write remains the caller-abort cancel).
- **Partial output streaming** (STREAMING-REQUEST layer 2). A seat emits
  partial work product as a `session.event` with payload kind `output`
  (`CLAUDE_SESSION_OUTPUT_KIND`) and `text`; the follower forwards each
  chunk as `text_start`/`text_delta` as it arrives. The completed
  dispatch summary remains the record of truth: it closes the message
  via `text_end`, and when it differs from the accumulated partials it
  supersedes them — the sealed cursor records `supersededPartials`.
  Partials are presentation, never evidence.

## Battery findings disposition (PROOF.md Findings 1–4)

1. **1,000-char summary truncation — mitigated in-build; cap raise is a
   PR-3 flip gate.** The event-carried output channel above is the
   remedy PROOF.md named ("event-carried product"): a seat can stream
   its full product as output events, unbounded by the summary cap.
   Raising the cap itself (or a `summary_xml` field) is bridge-side
   (VM `session-provider` store) and is named in the PR-3 package.
2. **BridgeClient no per-request timeout — FIXED.** Every bridge request
   now runs under a per-request timeout (`requestTimeoutMs`, default
   30 s, just above the bridge's own ~25 s internal timeout), linked
   with the caller's abort and covering the body read. A stalled
   response fails named (`bridge_request_timeout`) instead of hanging
   the turn; poll tolerance treats it as transient.
3. **space_task_id must be a string — FIXED (provider side).** The
   CREATE_SPACE_TASK matcher now coerces a safe-integer numeric
   `space_task_id` to its string form; the seat did the work, the id is
   an identifier, the coercion is lossless. (Bridge-side validation at
   event post remains available as a future hardening; not required.)
4. **Idempotency does not survive a bridge restart — PR-3 flip gate
   (bridge-side), consumer half landed.** The bridge's idempotency
   index is memory-only in the VM `session-provider` store; persisting
   it is bridge-repo work, named in the PR-3 package. The consumer half
   is this build: the persisted resume cursor + same-key re-provision
   makes a post-restart re-follow safe and non-duplicating on the
   consumer side.

## Proof (local, this clone)

- `bun test test/claude-session-provider.test.ts` — **22 pass / 0 fail**
  (16 pre-existing + 6 new): partial-output streaming + cursor seal;
  summary supersession recorded; replay dedupe under a bridge that
  re-serves events; host-restart resume from the persisted cursor
  (only the post-watermark chunk emitted); per-request timeout on a
  stalled bridge (Finding 2); numeric space_task_id coercion (Finding 3).
- Typecheck: `tsc --noEmit` on packages/ai — 9 errors, **identical count
  and set to canonical main** (all pre-existing `coding-agent`
  generated-prelude declaration gaps in a fresh clone); zero in
  `claude-session.ts` or its test.
- oxfmt/oxlint could not run on Texas: both binaries die with
  `Illegal instruction` on this host (verified against canonical's own
  binaries on an unmodified tree state — a host limitation, not a change
  defect). Formatting follows the file's existing style; CI's
  check:tools leg is the first real run.
- Realm: fresh PASS for this lane before coding (receipt
  `superintelligence-binding-receipt-2026-12-30-w2-stream.json`,
  probe-attributed muse-ssh). The owner's cap-20 flip landed mid-lane
  (daemon b04089a9 → d9dda23e); the post-flip re-provision + re-probe
  receipt is filed alongside (see the build record in the durable
  sessions programme folder) before the PR was pushed.
- Governor: advisory PASS, lane `continuum-session-stream-w5`.

## Landing (W4, on verified GitHub Actions recovery)

CI is org-down (no runner, 0 steps — estate-wide), so this PR stops at
merge per the commission's law. On recovery, in order:

1. Confirm this PR's checks all green (review leg runs; score recorded
   as achieved; Code Actions skipped per commission).
2. Merge to main (squash, per repo pattern).
3. Canonical reconcile: fetch, HEAD == origin/main verified, tree
   accounted (pre-existing untracked `.gsd/` + `.swarm/` only), scratch
   clone dispositioned (kept named or removed).
4. Plane SI-42 stays In Progress — it closes only at the PR-3 flip.
   File the proof summary on SI-42; the PR-3 FLIP-PROOF package gains
   two named rows from this build: (a) bridge summary-cap raise /
   summary_xml (Finding 1 remainder), (b) bridge idempotency-index
   persistence across restarts (Finding 4 remainder), each with the
   live-proof step (streamed real task; restart-and-resume capture)
   the workflow-testing law requires.
