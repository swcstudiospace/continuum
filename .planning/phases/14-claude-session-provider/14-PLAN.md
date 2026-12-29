# Phase 14 Plan — Muse Session Provider (Provider-in-Reverse)

Produced under Core run `run-20261229T194814Z-da938696` (tool: workbook-select, fallback
selection; routing per `omp-plugin/docs/workbook-routing.md` → task shape "multi-step effort
needing a staged plan first" → `multi-phase-plan.md`). The plan is the deliverable of that
run. Execution proceeds under the owner's commission (the #gsd-poteto prompt of 2026-12-30
06:14 AEDT is the operator's go) through the scaffolded waves: Kanban parent
goal_d31f6f478e61, Agent Tasks Space task 161 (000-000-145), Plane SI-37 (parent) with
SI-38..SI-42, .planning phase 14 in the superintelligence repo.

## What changes

A new Provider in the Continuum Harness: the Muse Session Provider. It implements the
Harness's existing Provider contract as a thin adapter (Provider-in-Reverse: Muse provides
the session underneath; the Harness owns its tools; the bridge connects a frontend and does
not do the work; no fallback across tool surfaces). On task start under this Provider it
provisions a Muse session through the existing Session Provider apparatus, creates exactly
one bound Task in the Muse Agent Tasks Space (createtask), persists the binding on the
Harness task record, and mirrors terminal states. It ships disabled in selection until the
hello-world proof passes, then is enabled for new task starts.

## PRs in landing order and dependency graph

- **PR-1 — Discovery record (docs only).** Independent; branches from trunk. Lands first;
  every later PR codes against its quoted contract.
- **PR-2 — The Provider (code).** Depends on PR-1 (contract record). Branches from trunk
  after PR-1 merges.
- **PR-3 — Proof + enablement.** Depends on PR-2. **Review-gated:** it changes an
  interaction (the Provider becomes selectable/enabled) — it waits for the operator's
  review before merge, presented as the FLIP-PROOF package (proof evidence + the flip).
- W5 (delivery/closeout) is process, not a PR: merges, canonical reconcile, write-backs.

## PR-1 — Discovery record (Wave 1; Plane SI-38)

- [ ] Depends on: nothing. Files it may touch: `.planning/phases/14-claude-session-provider/`
  only (new files: `14-CONTRACT.md`, `14-APPARATUS.md`, `14-BASELINE.md`).
- [ ] The one change: the discovery record — the Harness provider contract quoted from this
  repo (interface, one reference implementation, registry/factory, task-start path,
  lifecycle hooks, exact files + symbols); the apparatus interface note (KanbanOS bridge
  lineage; `~/workspace/Omega-Prime-provider` entry points); the two probe outcomes
  (second-frontend isolation; Space reachability from the Harness host context) recorded
  verbatim.
- [ ] The result you see: a contract record a coding agent can build against without
  re-reading the repo; probe verdicts with evidence.
- [ ] Unit box: n/a (docs only) — the record's internal consistency checked against the
  repo at the quoted paths.
- [ ] Live box: the reachability probe is itself a live call — from the Harness host's
  context, list the agent-tasks Space's actions; pass predicate: the action list returns
  and includes `createtask`. The isolation probe provisions one throwaway
  Continuum-identity session; pass predicate: it provisions (or is refused, recorded) and
  Cosmo's live sessions are untouched.
- [ ] Perf box: measure and record the trunk baseline — existing-provider task-start
  latency and the apparatus/Space call latencies (probe: timed calls, 5 samples each);
  these numbers set PR-2's overhead bound. Fails if: no baseline recorded (the box is the
  measurement; an unmeasured baseline fails the PR).

## PR-2 — The Provider (Waves 2–3; Plane SI-39, SI-40)

- [ ] Depends on: PR-1 merged (contract record on trunk).
- [ ] Files it may touch: the new provider module in the Harness's existing provider
  directory (path per 14-CONTRACT.md), its test file(s) beside the existing provider tests,
  the registry file (one added entry), the provider configuration surface (apparatus
  reference only — no credential values). Nothing else.
- [ ] The one change: the Muse Session Provider — registration (disabled in selection),
  the staged start transaction (PROVISION → CREATE_SPACE_TASK → BIND → CONFIRM, each stage
  with a named failure outcome and the task visibly FAILED on any stage failure), Space
  Task creation via createtask with idempotency keyed on the Harness task identity
  (record check before create; search-before-retry on ambiguity), binding persisted on the
  Harness task record and confirmed by read-back, terminal-state mirroring
  (completed/failed/cancelled) on one path.
- [ ] The result you see: the Provider listed in the Harness's provider registry;
  unit tests green; a task started under it in a test environment creates its Space Task.
- [ ] Unit box: the repo's provider + runner suites pass, including new tests —
  registration present, happy path, one test per stage failure, double-start yields
  exactly one Space Task (doubled surfaces).
- [ ] Live box: in the Harness's real runtime (not the test harness), start one task with
  the Provider selected (still disabled for general selection; started by direct
  reference): pass predicate — the Space Task exists in the agent-tasks Space with the
  binding entry, and the Harness task record carries the same Space Task identifier.
- [ ] Perf box: metric — added task-start latency vs the PR-1 trunk baseline; probe —
  5 timed starts through the real path; fails if the median added latency exceeds the
  bound recorded in 14-CONTRACT.md (bound set in PR-1 from measured apparatus/Space call
  latencies, so the bound is evidence-based, not aspirational).

## PR-3 — Proof + enablement (Wave 4; Plane SI-41) — REVIEW-GATED

- [ ] Depends on: PR-2 merged. Waits for the operator's review before merge (interaction
  change: provider selection). Presented as one FLIP-PROOF package.
- [ ] Files it may touch: the provider registration's enablement flag/default, the proof
  record (`.planning/phases/14-claude-session-provider/14-VERIFICATION.md`), nothing else.
- [ ] The one change: enable the Provider in selection for new task starts, on the
  strength of the hello-world proof executed against the PR-2 build.
- [ ] The result you see: a hello-world task started through the Harness's real entry
  point with the Provider selected; its Space Task created and visible; the work returned
  through the Muse session; terminal states matching on both sides.
- [ ] Unit box: full repo suites green on the PR head (the enablement change breaks no
  existing test).
- [ ] Live box: the proof itself — two consecutive hello-world runs through the real
  path; pass predicate per run: Space Task fetchable in the agent-tasks Space, binding
  read back from both sides and matching, work product returned, terminal states equal.
  Negative probes run once each against the real path in a controlled window: apparatus
  unreachable at start (task FAILED at PROVISION, nothing created) and ambiguous creation
  (exactly one Space Task). Both Space Task follow IDs recorded in 14-VERIFICATION.md.
- [ ] Perf box: metric — hello-world round-trip wall time across the two runs; probe —
  the runs themselves; fails if either run's round trip exceeds 3× the PR-1 measured
  apparatus+Space call baseline for the same steps (a working path that only works
  slowly under this estate's load is not proven).

## What stays unproven by this plan

- Mid-run progress mirroring (defaulted out: creation + terminal only).
- Two-way Space surface (in-Space replies steering Harness tasks) — future work.
- Token accounting against the weekly app-pool allowance beyond what the apparatus
  already exposes.
- Behaviour at Harness task volumes far above programme-task volumes (Space volume
  review after the first real week is a recorded follow-up).
