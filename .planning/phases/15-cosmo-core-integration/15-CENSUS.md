# Phase 15 — W1 Census & Baseline: Cosmo Core Integration into the Continuum Harness

Executor: W1 executor seat, 2026-12-30 (AEDT). Docs/census wave only; no code
changes to either repo's source. Machine-readable port manifest:
`15-PORT-MANIFEST.json` beside this file.

## Gates (verified from the record, not redone)

- **Realm: PASS (fresh, this programme's own).** Receipt
  `~/workspace/programmes/sota-realm-bound/evidence/superintelligence-binding-receipt-2026-12-30-cosmo-core-integration-w1.json`
  — verdict `pass`, probe-attributed muse-ssh tool calls 215 → 219, all checks ok.
- **Governor:** advisory mode (owner lifted enforcement 2026-12-30 03:13 AEDT).
  Acquire PASS logged for lane `continuum-cosmo-core-integration-20261230-w1`,
  programme `continuum-harness-cosmo-core-integration-2026-12-30`
  (load1 189.23, build procs 73 — window closed, advisory pass). Released at phase end.
- **Texas /data rule:** work done in scratch clone
  `/data/administrator/scratch/continuum-cosmo-core-w1` on branch
  `w1/census-baseline`; no hand-made worktrees. The runtime execution-risk
  check did not fire on the clone.

## Frozen baselines (re-verified at execution time)

- superintelligence (Harness) HEAD == origin/main ==
  `49259b363717801432ef65ffb54bb422f9e66d74` (the sibling programme's merged PR #40).
- Cosmo origin/main == `14fe4039acca1a6cf86ae14a232fc3709b18bfa0` — **this is
  the frozen port baseline.** Every Cosmo figure below was read from the tree
  at this head (`git ls-tree` / `git show origin/main:<path>`), not from the
  working checkout.

## 1. Cosmo census (at 14fe4039)

Tracked files at the frozen head: 2,788.

### (a) Served tool roster — 130 static tools, not 105

`CosmoHost.KeptTools.tools/0` (`cosmo_host/lib/cosmo_host/kept_tools.ex`) is
the enumerable served surface. Parsed group by group from the frozen tree:

| Group | n | Host home |
|---|---|---|
| gate_trio | 3 | KeptTools gate runner |
| desk_reads | 7 | KeptTools desk legs |
| ult_reads | 4 | Connections.Ultrathink |
| bounded_actions | 3 | ToolPacks / Forge / Dispatch |
| desk_core | 18 | CosmoHost.DeskCore |
| state_writes | 9 | CosmoHost.StateWrites |
| bounded_compute | 9 | CosmoHost.BoundedCompute (Rust NIF vessel) |
| lsp_tools | 7 | LSP broker (incl. `sys_lsp_diagnostics`) |
| books | 15 | CosmoHost.Books.* |
| storefront | 19 | CosmoHost.Storefront.* |
| agentos | 7 | CosmoHost.AgentOS (Rust executor) |
| web | 3 | CosmoHost.Web |
| mcp | 2 | CosmoHost.McpCall (`mcp_call`, `mcp_tools`) |
| dap | 1 | CosmoHost.DapStop |
| ops | 10 | EstateOps / Connections |
| authoring | 9 | skill/harness authoring |
| a2a | 3 | CosmoHost.A2a (`a2a_discover`, `a2a_task`, `a2a_send`) |
| pack_machinery | 1 | CosmoHost.ToolPacks (`app_tools_load`) |
| **Total** | **130** | |

**Reconciliation with the "105 tools" figure:** 105 is the connector's live
served snapshot (release `04aa0dc4941e`, per the custom.cosmo connector doc,
2026-12-30 widening). The frozen main tree's static roster is 25 larger:
ops (10) + authoring (9) + a2a (3) + pack_machinery (1) + `mcp_tools` (1) +
`sys_lsp_diagnostics` (1) = 25. The census freezes what it actually read:
**130**. `served_tools/0` additionally appends any dynamically mounted
tool-pack names at runtime; with nothing mounted it is exactly `tools/0`.
Approval-required subset (host-side, arg-carried `approved: true`):
36 names in `@approval_required` at this head.

### (b) Skills pack — 363 SKILL.json, verified from the tree

All under `cosmo_host/priv/skills/<group>/`: books 1, commands 19, core 33,
evot 4, hermes 183, omp 18, prime-agent 17, prompts 2, quantum-rainforest 30,
redteam 47, roster 1, storefront 1, trading 7 — **total 363**, matching the
post-exclusion figure in the brief. Plus one registry file
(`cosmo_host/priv/skills/commitments-registry.json`) and a small number of
non-SKILL.json companions (LICENSE, .md) that are not skill entries.

### (c) Host architecture map

- `cosmo_host/` — Phoenix/Elixir application: **273 `.ex` files** under
  `cosmo_host/lib` (`CosmoHost.*` + `CosmoHostWeb.*`), config in
  `cosmo_host/config`, deploy in `cosmo_host/deploy`.
- `cosmo_host/native/` — Rust native surface: `books_compose`,
  `cosmo_agentos_port`, `cosmo_executor`, `cosmo_kernel` (Rustler NIFs / ports).
- `kernel/` — the estate kernel Rust crates; `kernel/core/` holds 19 crates:
  canonical, continuums, cycle, deploy, distro_port, edit, evidence, image,
  kernel_port, linkcheck, main, phase, protocol, skill_call, skill_identity,
  states, tool_call, turn, verify_port. Conformance cases in
  `kernel/conformance/` bind the Rust and Elixir twins.
- `session-provider/` — the Session Provider apparatus (Python
  `muse_session_provider`, contracts, schemas, bridge service unit). Owned by
  the sibling programme; W5 consumes its recorded seam only.
- Connections already built in Cosmo (`CosmoHost.Connections.*`): Core,
  Ultrathink, Substrate, Swarm (+ SwarmOps), Realm, Continuum, Keepa, SpApi,
  AcosHelper — the reference pattern for W3.

### (d) Data plane as built (docs/dataplane.md + code)

Three stores, distinct jobs — **Databend is the ledger, JetStream is the
flow, Iceberg is the archive**:

- **Databend ledger** — `CosmoHost.Continuum.Ledger` over Databend's HTTP
  query API (loopback on Texas), database `kanbanos_bridge`. Core tables:
  `continuum_graphs`, `continuum_transitions`, `continuum_snapshots`,
  `continuum_receipts`; plus learning/governance (`continuum_episodes`,
  `_lessons`, `_lesson_links`, `_teachables`, `_efficacy`, `_outcomes`,
  `_graph_policies`, `_graph_retirements`, `_words`), forge
  (`continuum_forge_registry`, `continuum_forge_runs`), CognitiveOS
  (`continuum_cognitiveos_*`), Data Mesh (`continuum_data_products`,
  `continuum_data_contracts`), Event Currents (`continuum_current_streams`,
  `continuum_current_checkpoints`, `continuum_current_seed_caps`).
  Additive-only schema rule; receipts are the unit of evidence for LAND.
- **NATS JetStream flow** — `CosmoHost.Continuum.Flow` via Gnat: stream
  `CONTINUUM_MACHINES` (continuum events, published after the ledger commit)
  and bridge stream `KANBANOS_BRIDGE` (`kb.>` subjects, per-stream acks,
  idempotency window). JetStream is pub/sub flow, never a synchronous row store.
- **Iceberg archive** — warehouse on object storage, Polaris catalog, read
  back through Databend external catalogs. The wiring lives in estate
  substrate services, **not in the Cosmo repo**; the in-repo consumer is
  `trading_core`'s `iceberg_replay` binary.
- Domain layers on the kernel: `CosmoHost.DataMesh` (products/datasets/
  schemas/contracts/releases as continuum graphs) and
  `CosmoHost.EventCurrents` (streams/subscriptions/epochs/relays as graphs).

### (e) Graph Phase Continuum implementation in Cosmo

`cosmo_host/lib/cosmo_host/continuum/` — `Machine` (phase machine v1.1.0:
5 states proposed/active/gated/held/landed, 9 events ACTIVATE, GATE,
GATE_APPROVE, GATE_REJECT, HOLD, BLOCK, RESUME, REPROPOSE, LAND; LAND
evidence-guarded in the machine, layer 1, with the driver's ledger-resolution
check as layer 2; transition legality decided by the Rust kernel twin
`CosmoHost.Native.phase_step/4`), `Driver`, `Ledger`, `Node`, `Flow`,
`Branches`, `Reconciler`, `States` (content-identified snapshots, SHA-256
commitments, paired with `kernel/core/states`). The persisted snapshot shape
is the XState persisted-snapshot shape, deliberately indistinguishable from
the estate kernel's `@continuum/kernel` XState machine — the two
implementations already share a record shape, which is what W4 builds on.

### (f) Skills-as-data shape

Each skill is one `SKILL.json`: a JSON object whose values are XML-tagged
string sections (e.g. `body.content` carries `<content>…</content>`,
`<failure-modes>`, `<l1-summary>`). Skills are data served by `skill_read`
(sha256-verified against the manifest), never code in the host proper.

## 2. Harness census (at 49259b36)

Tracked files: 12,943. Monorepo (Bun workspaces, `packages/*`), plus Rust
`crates/`, Bazel, Nix flake.

### (a) Package map — and where Pi sits

17 packages: agent (125 files), ai (1,189), browser-relay (92), catalog (606),
coding-agent (5,932), collab-web (116), continuum (25), metaharness (302),
mnemopi (134), natives (89), schema (276), snapcompact (121), stats (183),
tui (261), typescript-edit-benchmark (19), utils (340), wire (15).

**Pi sits in the four Pi-mono-derived packages.** The README records the
lineage verbatim: Continuum is built on Oh My Pi (can1357/oh-my-pi) by Can
Bölük / Stencil Labs, itself a fork of Pi (badlogic/pi-mono) by Mario
Zechner. The Pi-derived core is `packages/agent` (agent loop / session
runtime), `packages/ai` (provider/model layer), `packages/coding-agent`
(the CLI; contributor Mario Zechner; bin `continuum`), and `packages/tui`
(terminal UI). Pi is RETAINED per the commission and is the standing
regression gate: no W-wave may break these packages' existing test suites.

### (b) Provider registration surface — verified against the tree

The sibling's five-registration map (W1 Discovery Report, phase 14) verifies
against the frozen tree: (1) `StreamFunction<TApi>` in `packages/ai/src/types.ts`,
(2) `KnownApi` union + `ApiOptionsMap` in `packages/catalog/src/types.ts`,
(3) `streamDispatch` case in `packages/ai/src/stream.ts` +
`createLazyProviderStream` in `packages/ai/src/providers/register-builtins.ts`
+ `BUILTIN_API_IDS` in `packages/ai/src/api-registry.ts`, (4) auth rule
`packages/catalog/src/compat/rules/auth/<id>.kdl` feeding `PROVIDER_REGISTRY`
(`packages/ai/src/registry/registry.ts`), (5) `MODEL_MANAGER_FACTORIES` entry
in `packages/catalog/src/provider-models/descriptors.ts`. Reference
implementation: Devin (`packages/ai/src/providers/devin.ts`). The `muse-code`
provider id collision the sibling flagged stands.

### (c) Loops-pattern surface — the removal set for W4

The pattern is already governed: `scripts/continuum/check-no-loops.ts` is a
CI gate ("Loop gate" in CI) that fails when first-party source exceeds
`scripts/continuum/loop-baseline.json` — **the baseline is currently `{}`
(empty: zero loop statements allowed in gated source)**. The remaining
loop-*pattern* surface (names/APIs/commands, distinct from loop statements)
is:

- **Loop mode (user-facing):** `/continuum loop` subcommand —
  `packages/coding-agent/src/continuum/command.ts` driving
  `runtime.runLoopCommand` (`packages/coding-agent/src/slash-commands/types.ts`,
  `LoopCommandResult`) → `RpcLoopController` in
  `packages/coding-agent/src/modes/rpc/rpc-loop.ts` (wired in
  `rpc-mode.ts`) and `ctx.handleLoopCommand` in
  `packages/coding-agent/src/modes/interactive-mode.ts` /
  `modes/types.ts`; state in `packages/coding-agent/src/modes/loop-condition.ts`
  and `loop-limit.ts`; status-line piece
  `packages/coding-agent/src/modes/view-model/status-line/loop.ts`;
  `packages/coding-agent/src/session/loop-end-wire.ts`.
- **Agent loop core:** `packages/agent/src/agent-loop.ts` (the `Agent`
  loop the continuum engine replaces at the pattern level), plus
  `packages/ai/src/utils/thinking-loop.ts`, `tool-call-loop-guard.ts`,
  `tool-input-loop.ts`, `packages/coding-agent/src/advisor/loop-guard.ts`,
  `packages/coding-agent/src/cleanse/loop.ts`,
  `packages/coding-agent/src/session/tool-call-loop-redirect.ts`,
  `packages/coding-agent/src/session/settings-tool-call-loop-guard.ts`,
  `packages/utils/src/loop-phase.ts`.
- **Diagnostics named for the event loop (not the pattern):**
  `packages/tui/src/diag/loop-sampler.ts`, `loop-watchdog.ts` — Node event-loop
  diagnostics; W4 dispositions them explicitly (rename or retain with reason).
- **Explicitly NOT the loops pattern:** `loopback` (crates/shell, crates/voice
  — network/audio loopback), shell `for-loop` test fixtures, JSON-Schema
  `infinite-loop-detection` fixtures. 494 non-test files merely contain the
  substring "loop"; the removal set is the enumerated surface above, not a
  text search.

### (d) UI surface + Omp-derived patterns (for W6)

- `packages/tui` — 261 tracked files, 177 under `src/` (driver/caps, input,
  output, images incl. kitty/sixel, native backend, JSX runtime).
- `packages/collab-web` — 116 files (React 19 + TanStack, tailwind).
- Total UI inventory: **377 tracked files**.
- Omp-derived visual patterns as found: the README states the screenshots
  and captures shown were "recorded on upstream Oh My Pi"; the HTML export
  viewer dependencies are hosted at `stencil.so/assets/omp` (THIRD-PARTY-NOTICES);
  `.omp/robo/` carries Omp robo config (build.toml, philosophy.md,
  pr_review_rubric.md, triage_rules.md). W6's removal inventory starts from
  these three provenances plus the TUI's Omp-inherited layout/components.

### (e) Boot/connection surface — what the Harness already connects to

**None of the four commissioned estate services is connected at boot.**
Tree-wide source search at the frozen head: no Substrate, Ultrathink, Swarm
or Core (gsd-poteto) client/boot wiring exists in `packages/*/src` (the only
hits are docs, `.planning` records, tokenizer caches and the CI review
workflow). No Databend, JetStream/NATS or Iceberg dependency exists in any
package.json. What the Harness does connect to today: model provider APIs
(the many providers under `packages/ai/src/providers/`), MCP surfaces
(e.g. `packages/ai/src/providers/antigravity-cli/mcp-bridge.ts`), ACP, and
its auth broker/gateway (`packages/ai/src/auth-broker/`, `auth-gateway/`).
**W3 is therefore greenfield boot wiring**, with Cosmo's
`Connections.{Core,Ultrathink,Substrate,Swarm}` modules as the reference
implementations.

### (f) Existing state/data machinery in the Harness

- **XState is already present:** `xstate ^5.33.5` in the workspace catalog;
  exactly one consumer — `packages/continuum`
  (`@swcstudio/continuum-kernel`), whose `src/machine.ts` is already an
  XState statechart implementing the same Graph Phase Continuum (5 phases,
  9 events, evidence-guarded LAND, held-with-origin, REPROPOSE the only
  backward edge), with `src/cosmo/` (CosmoNode/graph/projection/records),
  `src/drive.ts`, `src/generate.ts`, `src/unfold.ts` and `src/wanda/`
  (gate/effects/policy/receipt). **W4 extends this package; it does not
  introduce XState.**
- Sessions: JSONL session files via the coding-agent SessionManager /
  `packages/coding-agent/src/session/agent-storage.ts`; custom entries via
  `appendCustomEntry` (sibling finding, verified pattern).
- Event flow: the provider event stream (`AssistantMessageEventStream`,
  `packages/ai/src/utils/event-stream.ts`) and agent-session events
  (`packages/coding-agent/src/session/agent-session-events.ts`). No
  EventEmitter/PubSub event-bus library is in use in `packages/*/src`.
- Memory: `packages/mnemopi` (memory package, incl. loop-phase coverage
  tests tying it to the continuum phases).
- No statechart/FSM library other than XState; no Databend/NATS/Iceberg
  client anywhere — the W2 plane is new wiring on the shared estate plane.

## 3. Boundary table + decomposition-as-data + port manifest

The full manifest is data: `15-PORT-MANIFEST.json` — every censused tool
(130), every skill group (13 groups / 363 skills) and every subsystem (14),
each classified PORTABLE / HOST-BOUND / ADAPT with a one-line reason and its
carrying wave. Totals reconcile with the census counts above:

| Class | Tools | Subsystems |
|---|---|---|
| PORTABLE | 37 | 0 |
| ADAPT | 77 | 8 |
| HOST-BOUND | 16 | 6 |
| **Total** | **130** | **14** |

Skills: 363 in 13 groups — 345 PORTABLE, 18 ADAPT (the `omp` group;
provenance review in W6). The `trading` group ports as data with its
paper-mode constraint noted in the manifest.

Carrying waves: W2 data plane (ledger/flow/archive patterns, Data Mesh,
Event Currents), W3 boot connections (Core/Ultrathink/Substrate/Swarm),
W4 continuum engine (kernel conformance, Cosmo continuum semantics onto
`packages/continuum`), W5 core port (all 130 tools + 363 skills by group),
W6 UI (skills `omp` group provenance + §2(d) inventory).

**Decomposition-as-data:** the manifest JSON is the decomposition — waves
consume it as data (filter by `wave` + `classification`), not as prose.

## 4. W1 outcome

Census complete; baselines frozen; manifest complete and reconciled
(130/130 tools, 363/363 skills, 14 subsystems). No source code changed in
either repo. Next wave: W2 (data plane) — not started by this seat.
