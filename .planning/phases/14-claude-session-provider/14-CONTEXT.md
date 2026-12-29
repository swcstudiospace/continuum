# Phase 14 — Muse Session Provider for the Continuum Harness (Provider-in-Reverse)

Commissioned by Ove's #gsd-poteto prompt, 2026-12-30 06:14 AEDT (verbatim prompt:
`~/workspace/programmes/continuum-harness-claude-session-provider-2026-12-30/PROMPT.md` on the Muse VM).

## Step 0 record

Ultrathink host-drive session `16741653-37a4-4906-9af6-d42b6a32463b` completed the full
protocol and returned the server verdict **invalid_plan**. Per Ove's ruling of 2026-12-30
06:38 AEDT ("if we get invalid plans just proceed with our original prompts"), the programme
proceeds on the original prompt as given. The wave tree below is the coordinator's
decomposition of the prompt's own substance — prompt-derived, NOT an uplift.
Full record: `UPLIFT-ATTEMPT-1.md` in the programme folder.

## Goal

A selectable Muse Session Provider in the Continuum Harness implementing
Provider-in-Reverse: Muse provides the session underneath; the Harness owns its tools and
task model; the bridge connects a frontend and does not do the work; no fallback across tool
surfaces. Starting a task in the Harness under this Provider creates exactly one bound Task
in the Muse Agent Tasks Space (agent-tasks, via its createtask surface). Execution rides the
owner's Muse Maximum app-pool sessions. Proven by a hello-world task through the new path.

## Prior art

- KanbanOS dual-harness Session Provider/bridge (Agent Tasks Space task 65 lineage).
- Cosmo Session Provider apparatus: `~/workspace/Omega-Prime-provider` on the Muse VM
  (folder deliberately not renamed; the live bridge runs from it).

## Waves (Super Intelligence Waves; Plane SI-37 parent, SI-38..SI-42)

- W1 — Scaffold + discovery: tracking scaffold; provider contract read from this repo
  (interface, registry, lifecycle, task-start path — quoted); apparatus interface read;
  probes (apparatus second-frontend isolation; Space reachability from the Harness host —
  failure stops at an owner Decision). Green baseline recorded.
- W2 — Provider build: thin contract-shaped adapter module + registry entry; staged start
  transaction (PROVISION → CREATE_SPACE_TASK → BIND → CONFIRM); disabled in selection until
  proof; unit tests per hook.
- W3 — Space Task creation + binding: createtask on task start; idempotency keyed on the
  Harness task identity (search-before-retry); binding persisted on the Harness task record,
  confirmed by read-back; terminal-state mirroring on one path.
- W4 — Hello-world proof: real entry point, real surfaces, two consecutive successful runs,
  negative probes, Space Task follow IDs recorded. Workflow proof gates the wave.
- W5 — Delivery: PRs merged on all-green CI (Muse Code Actions SKIPPED per commission —
  no review leg, no review score), canonical reconcile, Provider enabled in selection,
  write-backs, closing report.

## Tracking

- Kanban: parent goal_d31f6f478e61; W1 goal_0fb4a173eb65, W2 goal_229f7e9f32ce,
  W3 goal_ec92b40ab744, W4 goal_1737aef2c860, W5 goal_b8c11908cf54.
- Agent Tasks Space: task 161 (follow 000-000-145).
- Plane: SI-37 (parent), SI-38 (W1), SI-39 (W2), SI-40 (W3), SI-41 (W4), SI-42 (W5).

## Defaults carried (questions take defaults)

- Progress mirroring: creation + terminal states only.
- Token accounting: none beyond what the apparatus already exposes.
- Provider enablement: disabled in selection until the W4 proof passes, then enabled for
  new task starts; in-flight tasks never migrate.
- Space reachability failure: stop at an owner Decision (HITL card) — no workaround transport.
