# W4 — Continuum Engine & Loops Removal (phase 15, Cosmo Core Integration)

Resumed lane record, 2026-12-30. The first W4 executor stopped at the
runtime execution-risk check on its fresh clone; the owner stamped the
resumption on the Decision card (widget-9a83f4503f06, 2026-12-30 09:18
AEDT) with the sentence recorded verbatim in the scaffold record. This
lane is that resumption: same clone, same branch.

## Gates

- **Realm: PASS (this lane's own probe).** The provisioner ran PROVEN
  (idempotent; a designated session hold was already live — used, not
  released). Own probe verdict **pass**: probe-attributed tool calls
  257→259, muse-ssh attached=134. Receipt:
  `superintelligence-binding-receipt-2026-12-30-cosmo-core-integration-w4-resumption.json`.
  (The stopped lane's PASS at 253→255 did not carry forward.)
- **Governor:** advisory PASS at phase start, lane
  `continuum-cosmo-core-integration-20261230-w4-resumption` (load1
  236.82, build procs 75, window CLOSED, advisory mode passes);
  released at phase end.
- **Clone:** `/data/administrator/scratch/continuum-cosmo-core-w4`,
  branch `w4/continuum-engine`, verified at the stopped lane's base:
  HEAD == origin/main == `4141c713` (canonical re-verified unchanged at
  seat start). Built in this clone under the owner's stamp.

## Build 1 — the continuum engine (packages/continuum)

`src/engine.ts`, exported from `src/index.ts`. The phase machine
(`src/machine.ts`, landed with the kernel) becomes the Harness's native
execution model, driven over the W2 data plane:

- `ContinuumEngine` drives nodes of a graph through the machine's
  transition set (ACTIVATE, GATE, GATE_APPROVE, GATE_REJECT, HOLD,
  BLOCK, RESUME, REPROPOSE, LAND). The ledger is the truth: a node's
  state is its append-only transition rows folded through the machine
  on every read — no in-memory copy can diverge, and a recorded row
  that disagrees with the machine throws `ledger_replay_mismatch`.
- Every accepted transition commits to the ledger first, then publishes
  to the flow (publish-after-commit, subject
  `harness.continuum.transitions.<graph>`, message id `<node>:<seq>`).
  A refused event appends nothing and publishes nothing.
- `LAND` is evidence-gated twice: the machine's guard requires evidence
  to be present, and the engine additionally requires the reference to
  **resolve in the ledger** — it must name a receipt seeded by the work
  it evidences (`recordEvidence`). A `LAND` with no reference, an empty
  reference, or an unresolvable reference is refused and records
  nothing.
- The engine consumes the W2 ledger/flow through narrow interfaces
  (`EngineLedger`, `EngineFlow`); `Ledger` and `Flow` satisfy them
  structurally. Zero loop statements (gate-verified).

## Build 2 — loops removal (census §2(c))

The `/loop` pattern — a prompt re-sent after each yield, with iteration
budgets and shell continue-conditions — is removed as a mode, on every
surface it touched:

- **Deleted:** `modes/loop-condition.ts`, `modes/loop-limit.ts`,
  `modes/rpc/rpc-loop.ts` (the RPC loop controller),
  `modes/view-model/status-line/loop.ts` (its status types), and their
  test files (`loop-condition`, `loop-limit`, `rpc-loop`,
  `slash-commands/continuum-loop`, `interactive-mode-loop{,-provider-error,-teardown}`,
  `input-controller-loop`).
- **`/continuum loop` subcommand removed** (`continuum/command.ts`);
  `/continuum` keeps the session graph view. The text-mode runtime's
  `runLoopCommand` and `LoopCommandResult` are gone
  (`slash-commands/types.ts`).
- **Interactive mode:** the loop fields, the auto-submit scheduler, the
  iteration driver, the condition gate, `handleLoopCommand` and the
  `sessionModes` `loop` transition are removed from
  `modes/interactive-mode.ts` and the context interface
  (`modes/types.ts`); the Esc-pause, prompt-capture, compaction-drain
  parking and selector call sites in the controllers and `ui-helpers`
  are removed with them. Goal continuation no longer waits on a loop
  (the TUI check and the RPC goal controller's `continuationBlocked`
  probe + `continuationUnblocked` are gone).
- **RPC surface:** the loop controller wiring in `rpc-mode.ts` (skill
  and prompt capture, host-abort stops, `get_state.loop`), the
  `loop_updated` frame and the client's `onLoopUpdated` subscription,
  and the wire catalogue entries (`LoopState`, `LoopLimit`,
  `LoopCondition`, `LoopUpdatedEvent`) are removed; the wire artifacts
  are regenerated (`gen:rpc`: generated TS, schema JSON, Python/Rust/Go
  SDK wire files).
- **Extension API:** `SessionModeRequest`/`SessionModeState` lose the
  `loop` mode (`extensibility/extensions/types.ts`).
- **Settings:** the `loop.mode` and `loop.conditionTimeoutMs`
  registrations are removed (`modes/settings.ts`); `check:defaults`
  passes. The status line loses its loop segment and the
  duration-loop clock trigger (`ui/status/facts.ts`,
  `ui/status/segments.ts`, `modes/interactive/status-line.ts`,
  gallery fixtures).
- **Renamed:** `session/loop-end-wire.ts` → `session/run-end-wire.ts`
  (it encodes the per-agent-run `agent_end` wire shape — run
  vocabulary, not loop mode; importers in collab, print and RPC modes
  updated), and the cleanse driver `cleanse/loop.ts` →
  `cleanse/pass.ts` (`runCleansePass`, `CleansePassResult`, …).

**Retained with reason** (census §2(c) dispositions):

- `packages/agent/src/agent-loop.ts` — Pi's core runtime, retained as
  the standing regression gate (§2(a)); the engine replaces the loop
  *pattern* at the Harness level, not Pi's turn driver.
- The anti-loop guards — `packages/ai/src/utils/thinking-loop.ts`,
  `tool-call-loop-guard.ts`, `tool-input-loop.ts`,
  `coding-agent/src/advisor/loop-guard.ts`,
  `session/tool-call-loop-redirect.ts`,
  `session/settings-tool-call-loop-guard.ts` — stop degenerate loops;
  they are safety machinery, not the loops pattern.
- Node event-loop diagnostics — `packages/utils/src/loop-phase.ts`,
  `packages/tui/src/diag/loop-sampler.ts`, `loop-watchdog.ts` — the
  census allows rename-or-retain for the tui pair; retained as-is
  (runtime diagnostics vocabulary, no pattern surface).
- `session/agent-session.ts` run-lifecycle internals (`#endLoop`,
  `LoopEnd`, `LoopGuards`) — the agent-run lifecycle, not loop mode.

## Proof

- **Live engine proof** (`test/engine.live.test.ts`, gated on
  `HARNESS_DATA_PLANE_LIVE=1`, run against the real Texas plane through
  the built code's env config with the namespace-owner principal, as
  W2): one node driven through the whole transition set — activate,
  gate, approve, hold, resume (→active), gate, gate-reject, resume
  (→gated), approve, hold, repropose, activate — then `LAND` refused
  with no evidence and refused with an unseeded reference (transition
  count unchanged by either refusal), landed on a seeded receipt with
  the reference recorded on the row; a second engine over the same
  ledger folds the identical state; the 14 committed transitions are
  consumed back from the flow and acked. **1 pass, 26 assertions.**
- **Unit proof** (`test/engine.test.ts`, in-memory ledger with the real
  ledger's (node, seq) idempotency + `seq_conflict` semantics): the
  full transition set incl. both RESUME origins and REPROPOSE; machine
  refusals append nothing; publish-after-commit ordering observed by
  the fake flow; replay-mismatch naming. 7/7 pass.
- **Suites:** packages/continuum 148 pass / 4 skip (live-gated) / 0
  fail; typecheck clean (continuum 33 files, coding-agent 6,387
  files); targeted coding-agent suites green — bash-executor,
  compaction-flush, extension-session-modes (21/21), input-controller
  (escape, skill-queue, followup image/paste), main-interactive-input,
  run-end-wire, cleanse (24/24), rpc-goal (64/64 solo). In the first
  combined batch, four rpc-goal tests hit their 30s timeouts under
  multi-lane host contention (load ~170–210); the same file passes
  64/64 run solo — recorded as environment, not change.
- **Loop gate:** `scripts/continuum/check-no-loops.ts` reports **0**
  repo-wide (0 TypeScript/JavaScript, 0 Rust, 0 Python).
- **Lint/format:** oxlint 0 errors on both packages (run on the VM —
  the pinned binary SIGILLs on Texas, no AVX2; CI's Lint leg is the
  estate-side evidence); oxfmt clean on all touched files.
- **CI round (PR #47):** the first run's Lint leg caught one formatting
  miss (an extra blank line in the gallery fixtures where `LOOP_LIMIT`
  was removed — fixed), and two test files still asserted the old
  world where `/continuum loop` was loop mode's live entry:
  `test/acp-builtins.test.ts` (the ACP case now expects the
  unknown-subcommand usage error) and
  `test/slash-commands/retired-commands.test.ts` (now pins that
  `/continuum` has no `loop` subcommand). Both updated; two stale
  code comments naming `/continuum loop …` as an example were
  corrected with them. (A local `/mcp resources` failure in
  acp-builtins is a Texas-environment artefact — the host has a real
  MCP server configured; the same test passes on CI's clean runner.)
  The second CI run also caught `rpc-wire.generated.ts` failing the
  generated-artifacts byte-identity test: the file sits in oxfmt's
  ignorePatterns by design, and this wave's explicit-file format pass
  had reformatted its union types. Restored to raw `gen:rpc` output
  (loop types still removed; the byte-identity test passes locally).

## Outcome

W4 complete on merge of this PR; W5 not started by this seat.
