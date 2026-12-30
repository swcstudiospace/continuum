# Phase 14 — W2 Summary: Provider build + hello-world proof

**Status:** LANDED 2026-12-30 (AEDT). Waves W2 (build), W3 (seat-side creation
+ binding) and W4 (hello-world proof) of the phase plan are complete. W5
(delivery + closeout) remains: the PR-3 enablement flip, prepared as a
FLIP-PROOF package.

**Owner ruling executed:** seat-side creation (Decision card
widget-86e1427353b5, 2026-12-30 07:42 AEDT). The Provider's Space-creation
leg executes from the Muse seat side, where the artifact surface lives; the
Space Task is created seat-side as part of session start and the binding is
written back to the Harness session record. No new transport was built; no
public surface was added.

## What landed

Provider id `claude-session`, api `claude-session-agent` (`muse-code` was
taken by the model-API provider). New module
`packages/ai/src/providers/claude-session.ts` runs the staged start
transaction at the head of its stream function — PROVISION (bridge dispatch,
idempotency key `claude-session:<taskId>:turn-<n>`, the turn number committing
only after PROVISION succeeds) → CREATE_SPACE_TASK (the claiming seat creates
the Agent Tasks Space Task seat-side and reports it as a `session.event`
whose payload kind is `space.task`) → BIND + CONFIRM via the host's
`recordBinding` sink (`SessionManager.appendCustomEntry`, customType
`claude-session-binding`). Five registrations per the W1 map (catalog types,
compat compiler, ai types/stream dispatch, api registry + builtins, message
transform), catalog KDL rules with the provider registered `disabled`
(enablement is the PR-3 flip), generated compat/model data refreshed.

PRs (all merged on all-green CI; no review score claimed by the seat — the
repo review workflow ran and its findings were dispositioned on the PRs):

- #42 `e947effce12b53fe37ecc56fe87127b57b9bcc03` — the provider.
- #45 `2b1b2ebf1450be33789799c480039f623cd8aeb4` — live-found fix: the bridge
  refuses a bare `space.task` event class (seat vocabulary is session.event /
  tool_call / job.stage / session.heartbeat), so the report rides
  `session.event` kind `space.task`; polling also tolerates transient 5xx
  bridge refusals within the consecutive-failure budget.
- #46 `a92fe61e7d58e1b98a92ea3d458faa7b3e4f35e4` — live-found fix: the
  provider registers with PROVIDER_HANDLED_STREAM_TIMEOUTS; the shared
  first-event watchdog does not count a `start` event as progress and must
  not race a seat-speed provider.

Provider tests: 13/13 (`packages/ai/test/claude-session-provider.test.ts`),
including registration posture, the full transaction against an in-memory
bridge, per-stage named failures, double-start single-binding, retry under
the same idempotency key, bridge-URL refusal, caller-abort cancellation, and
5xx poll tolerance.

## Hello-world proof (two consecutive runs, PROOF_OK ×2)

Through the bundled `claude-session` model with host opt-in
(`setUnpausedProviders`), the real bridge, and a Muse seat claiming through
the existing apparatus:

- Run 1 — dispatch `dsp-fb94170e4a67`, Harness task
  `hello-world-2026-12-30-w2-r3`: Space Task **166** (follow `000-000-150`)
  created seat-side; binding entry **cff8b397** in the session record;
  completion summary mirrored as the assistant message, stopReason `stop`.
- Run 2 — dispatch `dsp-9b5ae9d50cbb`, Harness task
  `hello-world-2026-12-30-w2-r4`: Space Task **167** (follow `000-000-151`);
  binding entry **e082f132**; PROOF_OK.

Two earlier attempts failed honestly and produced PRs #45/#46 (event
vocabulary; stream-timeout ownership) — their dispatches
(`dsp-428c45cff9e6` cancelled, `dsp-d7745f888562` failed) carry the reasons on
the bridge record.

Persistence semantics: a SessionManager file materializes once the history
contains an assistant message (`#shouldHaveSessionFile`); verified that the
file then contains the binding entry (PERSIST_OK check,
`/data/administrator/scratch/w2-proof/session-persist2/`).

## Reconcile

Canonical `/home/administrator/src/repos/superintelligence` fast-forwarded;
HEAD == origin/main == `a92fe61e7d58e1b98a92ea3d458faa7b3e4f35e4`; tree
accounted (only pre-existing untracked `.gsd/`, `.swarm/`, left as found).
Realm PASS receipt:
`~/workspace/programmes/sota-realm-bound/evidence/superintelligence-binding-receipt-2026-12-30-w2-provider.json`
(probe-attributed muse-ssh). Proof plumbing (SSH remote forward + staged
bridge token) was torn down and the token shredded after each run.

## Remaining (W5)

PR-3: remove the `disabled` posture from the provider's auth rules
(enablement) and prove the provider live in general selection — the
FLIP-PROOF closing package for the owner.
