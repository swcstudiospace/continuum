# W5 — Cosmo Core Port (tools & skills)

Executor seat record, 2026-12-30. Programme: Cosmo Core Integration into the
Continuum Harness (phase 15). Plane SI-48. The port set is the W1 census in
full: **all 130 tools + all 363 skills**, carried by the port manifest
(`15-PORT-MANIFEST.json`) as data.

## Gates

- **Realm: PASS (this lane's own probe).** Receipt
  `superintelligence-binding-receipt-2026-12-30-cosmo-core-integration-w5.json`
  — verdict pass, all checks ok, probe-attributed tool calls 281→283,
  muse-ssh attached=146. A designated session was already live (another
  actor's hold — used, not released), per the W2 lesson.
- **Governor:** advisory PASS, lane
  `continuum-cosmo-core-integration-20261230-w5` (load1 280.88, build procs
  101, window CLOSED — advisory per the owner's 2026-12-30 03:13 lift);
  released at phase end.
- **Baselines:** canonical HEAD == origin/main == `30b0dd5d` (post-W4)
  verified before cloning; Cosmo frozen port baseline `14fe4039` (the W1
  census freeze) — the pack and the approval set were taken from that tree.
- **Clone:** `--shared` scratch clone
  `/data/administrator/scratch/continuum-cosmo-core-w5`, branch
  `w5/cosmo-core-port`. The execution-risk check did not fire.

## What was built (`packages/continuum`)

### The registry — Cosmo's roster as Harness data

`src/cosmo-core/manifest.ts` (generated) + `src/cosmo-core/registry.ts`:
every one of the 130 tools exactly once, with its census classification
(PORTABLE 37 / ADAPT 77 / HOST-BOUND 16), its W5 **route** with a recorded
basis, the host's approval-required flag, and whether the current production
release serves it. `validateCosmoRegistry()` reconciles the data against the
census totals (130 tools, 38 approval-required, 105 served / 25 prepared,
363 skills in 13 groups) — unit-tested and re-run live.

Approval set (38) read from `KeptTools.approval_required_tools()` at the
frozen baseline (`kept_tools.ex:416`). Served/prepared split (105/25) from
the connector-upgrade record of 2026-12-30.

### The skills pack — ported as data, byte-identical

`packages/continuum/skills/`: the full pack extracted from Cosmo at
`14fe4039` (`cosmo_host/priv/skills`) — **529 files, 363 SKILL.json in 13
groups**, plus the pack's own `manifest.json` and `commitments-registry.json`.
A `.gitattributes` freeze (`* -text`) inside the pack protects the bytes
against line-ending normalization. `src/cosmo-core/skills-index.ts`
(generated) carries a sha256 per file; `src/cosmo-core/skills.ts` is the
reader: index lookup by `<group>/<name>`, full read with hash verification,
and `verifyIntegrity()` over all 529 files. The trading group ports as data
with its paper-mode constraint recorded in the census manifest; the omp
group's provenance review is W6's, per the census — neither changes a byte.

### The dispatch — one callable surface, three routes

`src/cosmo-core/dispatch.ts`: `call(name, args)` resolves the registry
entry, enforces the host's approval gate Harness-side (refusal wording is
the host's own: *"approval_required: … requires approval — re-run with
"approved" => true once the operator has approved; nothing was done"* —
and nothing is executed), then routes:

| Route | Count | Meaning |
|---|---|---|
| native | 18 | Implemented in this package (below) |
| connection | 3 | A W3 connection's own surface |
| host | 109 | The live Cosmo host surface, consumed as served |

No fallback across routes. With a ledger configured, every call is recorded
in the W2 ledger's `continuum_receipts` (best-effort; receipt failure never
fails a call) — the store `lead_receipt_check` reads.

**Native (18):** `skill_read` (pack), `skill_view` / `harness_get` /
`harness_list` (pack reads — not served by the current host release; the
port makes them live in the Harness), `web_fetch` / `web_extract` (native
fetch + extraction), `web_search` (native structured refusal — no search
backend is configured, the host surface's own posture), the gate trio
`qua_gates_run` / `qua_secret_scan` / `qua_supply_chain_check` (Cosmo's gate
semantics executed against **the Harness's own gates**: loop gate, package
typecheck, package tests; a secret-shape scan and a lockfile/specifier
check over the Harness tree), `infra_db_health` (SELECT 1 over the W2
namespace), `infra_tailscale_status` / `infra_vps_units` (estate CLIs),
`app_tools_load` (mounts this registry; approval-gated), and the desk reads
`lead_roster_status` / `lead_doctor` / `lead_brief` / `lead_receipt_check`
over Harness state (W3 connections, registry, pack integrity, ledger
receipts).

**Connection (3):** `ult_sessions_list` rides the Ultrathink connection —
the MCP's confirmed `ultrathink_sessions` tool over the W3 mTLS pipeline
(the pipeline scripts are imported from boot-connections, not copied).
`mcp_call` / `mcp_tools` are generic MCP calls/listings over the
ultrathink/substrate connections (approval-gated, as on the host).

**Host (109):** everything else consumes the live host surface
(`POST 127.0.0.1:4000/connector/tools/run`, `{"tool","args"}` — the
connector helper's exact shape; the bearer is read from
`~/.omega-host/connector-token` **inside the shell pipeline** and piped to
curl's stdin header; it never enters the process, an argument, or a log).
This is the census's design, not a shortcut: the cosmo_host application and
the Rust NIF/executor vessels are HOST-BOUND — *the Harness ports its
tool/skill surface, not the BEAM host* — and the books/storefront logic's
state lives in that application's ledger.

### Route decisions recorded (evidence, not preference)

- **LSP tools (7) route host.** The census adaptation ("broker pattern
  adapts to the Harness's native TypeScript language services") is not
  buildable as stated: TypeScript 7 exposes no embeddable LanguageService
  API (verified at build — `createLanguageService` is `undefined` on
  typescript@7.0.2), and the Harness's LSP client lives in
  `packages/coding-agent`, which depends on this package (importing it
  would cycle the package graph). A continuum-native LSP client over a
  spawned server is carried to W7 (below). The host serves six of the
  seven today; `sys_lsp_diagnostics` is prepared (FLIP-PROOF).
- **ult reads (3 of 4) route host.** Only `ultrathink_sessions` has a
  confirmed direct MCP tool name (W3); `ult_status` / `ult_ship_assess` /
  `ult_session_get` ride the host's ult surface, which aggregates the
  connection.
- **Books / storefront (34) route host** — see above; the native re-host
  decision is W7's (FLIP-PROOF).
- **`dispatch` / `forge_run` route host** — the Session Provider seam
  (phase 14) is dispatch's Harness home and CosmoHost.Forge is the forge;
  native wiring is W7's (FLIP-PROOF).

### The generator

`packages/continuum/scripts/generate-cosmo-core.ts` regenerates both data
modules (skills leg + manifest leg, route table included as data in the
script). It was verified to produce data identical to the first
(Python-generated) emission before the Python drafts were discarded.
Regenerating produces unformatted output — run the package `fmt` after
regenerating, as with any source change.

## Proof (workflow-testing law)

**Unit (CI floor):** `test/cosmo-core.test.ts` — 19 tests: registry
reconciliation, approval/prepared data, native-handler set == native route
set, pack index + full byte-integrity verification, dispatch routing per
route with fake transports, the approval gate refusing **before any
transport is touched**, secret-scan findings without value leakage, supply
chain over the real workspace, MCP response decoding. Package suite after
the change: **167 pass / 15 skip / 0 fail** (W4 baseline 148/4 — the +19
unit tests and +11 live skips reconcile). Typecheck clean (43 files).
**Loop gate: 0 repo-wide** — the first gate run caught 16 loop statements
in this wave's own code (11 TS + 5 in the draft Python generators); all
were rewritten in the kernel idiom (recursion + combinators) and the
generators re-authored in TypeScript. Two handler fixes came from the live
proof: `workspace:` is the monorepo's own linking protocol, not a
non-registry specifier; the AgentOS surface takes shared-folder-relative
paths (`""` lists the shared root).

**Live (env-gated `test/cosmo-core.live.test.ts`, `HARNESS_COSMO_CORE_LIVE=1`,
real Texas estate, data plane env-configured with the namespace-owner
principal as in the W2/W4 proofs): 11/11 PASS.**

| Leg | Exercised | Verdict |
|---|---|---|
| Registry + pack | `lead_brief` native: registry reconciles, 529 pack files verify byte-for-byte | PASS |
| Native skill read | `skill_read core/code-review` from the ported pack, sha matches index | PASS |
| Native gates | `qua_secret_scan` (0 findings over src), `qua_supply_chain_check` (ok; lockfile, 18 packages, 170 deps), `qua_gates_run` legs loop+types against the Harness's own gates (88 s) | PASS |
| Native estate reads | `infra_tailscale_status` (real peer set), `infra_vps_units` (real unit list) | PASS |
| Native data plane | `infra_db_health` — SELECT 1 over `continuum_harness` | PASS |
| Connection route | `ult_sessions_list` via the real Ultrathink MCP (mTLS pipeline) | PASS |
| Host route (desk) | `durable_status` answered by the live host | PASS |
| Host route (HOST-BOUND) | `agentos_fs_list` answered by the live host (shared root; its path discipline surfaced and honoured) | PASS |
| Approval gate live | `cron_job_remove` without `approved` → `approval_required`, nothing executed | PASS |
| Prepared honesty | `a2a_discover` (prepared, not served by the current release) → the host's unserved refusal surfaces as the route's failure, never a fabricated success | PASS |
| Receipts | dispatch calls recorded in `continuum_receipts`; `lead_receipt_check` reads the marker back | PASS |

## FLIP-PROOF rows carried to W7

1. **The 25 prepared tools' live proof** — on Cosmo main, not served by
   the current production release; live proof lands with the release flip
   (12 of them are approval-required: their W5 proof is the gate refusal +
   this record). Native-routed prepared names (authoring reads,
   `mcp_tools`, `app_tools_load`, the two estate reads) are already live
   in the Harness via the port — their flip-proof concerns the host
   surface only.
2. **Books / storefront native re-host decision** — W5 proves the served
   surface through the port; whether the logic re-hosts natively onto
   the W2 plane is taken at the W7 deployment step.
3. **`dispatch` native seam wiring** — to the phase-14 claude-session
   provider, at the W7 deployment step.
4. **`forge_run` native wiring** — to a Harness forge surface, at W7.
5. **Continuum-native LSP client** — over a spawned language server, at
   W7 (TS 7 has no embeddable LanguageService API; see above).
6. **The `omega_plane` grant on `continuum_harness.*`** (W2's named
   follow-up, unchanged) — until it lands, live data-plane work runs
   with the namespace-owner principal via env config, as in W2/W4/W5.

## Files

542 files in the PR: the skills pack (530 incl. its `.gitattributes`),
`src/cosmo-core/` (7 modules + 2 generated data modules), `src/cosmo-core.ts`
+ one export line in `src/index.ts`, `scripts/generate-cosmo-core.ts`,
`test/cosmo-core.test.ts`, `test/cosmo-core.live.test.ts`, this wave doc and
the W5 record in `15-PLAN.md`. Formatting by oxfmt 0.80.0 + the repo
`.oxfmtrc.json` on an AVX2-capable machine (the Texas CPU SIGILLs oxfmt, per
the standing condition); oxlint clean.
