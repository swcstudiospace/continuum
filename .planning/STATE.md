---
gsd_state_version: "1.0"
milestone: v2.1
status: Milestone v2.1 completed
last_updated: "2026-12-31T01:34:00.000Z"
last_activity: 2026-12-31
last_activity_desc: Deferred live tools/data-plane proof recorded (Cosmo Core live tools, engine node landed, flow 92->97); Continuum bottom status bar now leads with the Graph Phase Continuum summary
progress:
  total_phases: 3
  completed_phases: 3
  total_plans: 3
  completed_plans: 3
milestone_name: Production-Grade Continuum
---

# Project State

See: .planning/PROJECT.md

## Current Position

Phase: Milestone v2.1 complete
Plan: —
Status: Awaiting next milestone
Last activity: 2026-12-31 — PR #66 readiness Cosmo-host probe deployed live; consolidated live suites 16/16 pass

## Forensic baseline (upstream e9a492a637)

- TypeScript/JavaScript: ~17,000 loop statements in first-party source
- Rust: ~9,300 in first-party crates; Python: ~400
- Agent turn loop: packages/agent/src/agent-loop.ts (outer follow-up loop around the tool loop)
- Tool dispatch chokepoint: ExtensionToolWrapper (extensibility/extensions/wrapper.ts)

## Verification baseline (2026-12-31)

- Live deployment (phase 24): `continuum-harness` release `6887a1b23888`
  (PR #66 merge), job v3 alloc `9d59865a`, service `127.0.0.1:25567`, service
  check `/ready` success, deployment `e620e976` successful (job spec unchanged;
  old alloc `f0b2f06b` stopped complete after release swap); `/health`,
  `/ready`, `/status` 200 with all four connections (`core`, `ultrathink`,
  `substrate`, `swarm`) ok and 92 flow messages active at 00:54 UTC; `/ready`
  probes the ledger, flow, and live Cosmo host connector per request; data
  plane allocs `5d184ab1` (Databend) and `2d584538` (NATS) stable past Wanda's
  Docker GC window after adding `container = false` to both agents' Docker GC
  config (0 untracked-container removals since the fix). Deployed harness env
  aligned to the stable tailnet Cosmo endpoint
  `HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (Tailscale serve `:8444` → Kata VM `cosmo-host` at `http://10.99.0.10:4000`;
  Cosmo host job v19 alloc `4d33a171`; host loopback 4000 no longer mapped and
  the Nomad host-mapped port is dynamic, 30010→20123→25321). One consolidated
  live suite run across all four live files: **16 pass, 0 fail, 86 expect()
  calls, 131.31s** — boot connections 2, data plane 1, engine 1, Cosmo Core 12
  including the new host readiness probe test (HOST-BOUND leg uses served
  `ast_grep` and the host route via the aligned tailnet endpoint). Failure
  proof: unreachable `http://127.0.0.1:4000/connector/tools/run` and a stale
  200 non-connector endpoint (`http://127.0.0.1:29999/status/run`) both yield
  `/ready` 503 `{"ok":false,"reason":"cosmo_host_unavailable"}` while
  `/health` stays 200. Receipt:
  `.planning/phases/24-cosmo-core-nomad/24-LIVE-PROOF.md`.

- Loop gate: `bun scripts/continuum/check-no-loops.ts` → 0 TypeScript/JavaScript, 0 Rust, 0 Python.
- `packages/continuum` suite: 206 pass, 16 skip, 0 fail, 541 expect() (18 files; includes engine concurrency, service, readiness probe and Nomad bundle tests).
- Typechecks: continuum 49 files, coding-agent 6,399 files, tui 326 files — clean.
- Coding-agent touched suites: appearance/tool-gate pass; setup-wizard 30 pass; extensions-runner 160 pass / 1 skip; startup-composer 21 pass with `--timeout 60000`; export-html-template + build-service 49 pass; yield 1 pass.
- Nomad: `nomad job validate` successful; merged `cosmo-nomad.hcl` + harness drop-in `nomad config validate` valid; job formatted with `nomad fmt`.
- Local host note: `oxlint`/`oxfmt` run under `qemu-x86_64 -cpu max` (AVX2 absent); `test/continuum/interface-screen.test.ts:72` fails on this host on pristine main (`trimEnd()` leaves the rail row as `▎`, not `▎ `) and CI was green at HEAD — left untouched. Loaded-host slow tests need `--timeout 60000`.

## Accumulated Context

- v1.0 shipped on `main` `0ff884ec9d`; accepted debt: `milestones/v1.0-MILESTONE-AUDIT.md`. Phase 13 (rename, PR #22) merged after v1.0.
- v2.0 closed out 2026-12-30: phase 18 endpoint inventory + default owner decision (`docs/hosted-endpoints.md`), phase 21 Continuum interface on by default.
- v2.1 shipped 2026-12-30: phase 22 TUI default, phase 23 quality hardening, phase 24 Cosmo Core Nomad bundle (`infra/nomad/`, `packages/continuum/src/{service,serve}.ts`).
- Phase 24 live proof 2026-12-31: `continuum-harness` release `6887a1b23888` (PR #66 merge) live on `cosmo-nomad` (raw_exec host network, job v3 alloc `9d59865a`, service `127.0.0.1:25567`, `/ready` service check success); `/ready` now probes the live Cosmo host connector (`GET /connector/tools`) per request alongside ledger and flow, so host migrations fail readiness closed; data plane allocs `5d184ab1` (Databend) and `2d584538` (NATS, job v3, service address `172.26.64.21:4222`); fixed cross-agent Docker GC on `wanda-nomad` + `cosmo-nomad` with `container = false` (backups `*.bak-20261230T211840Z`); systemd drop-in not needed on this root/full-caps unit; Cosmo host release `17e3dbda` archived `agentos_fs_list`, so the live HOST-BOUND leg uses served `ast_grep`; Cosmo host job v19 alloc `4d33a171` now runs in the Kata VM (`cosmo-vm`, `10.99.0.10:4000`), so `HARNESS_COSMO_URL` is aligned to the stable tailnet endpoint `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` (host loopback 4000 no longer mapped; Nomad host-mapped port is dynamic, 30010→20123→25321); consolidated live suites green at 16/16 pass (boot 2, data plane 1, engine 1, Cosmo Core 12 incl. host readiness probe test), 86 expects, 131.31s; old alloc `f0b2f06b` (15/15 pass, 135.13s) is historical/superseded.
- PR #66 failure proof and hardening (2026-12-31): unreachable and stale-200 (non-connector `/status`) Cosmo endpoints both give `/ready` 503 `cosmo_host_unavailable` while `/health` stays 200; host tool calls reject stale non-JSON/HTTP error bodies instead of reporting fake success. Reversible implementation, no user HITL decision needed.
- Phase 24 deferred live tool/data-plane proof (2026-12-31, 01:30 UTC): on the same deployment (release `6887a1b23888`, job v3 alloc `9d59865a`, service `127.0.0.1:25567`, `/health`/`/ready` 200, all four boot connections ok), live Cosmo Core tools ran as root with a temporary 0600 password file removed after the run: registry 130 tools / 25 prepared / 363 skills, `lead_roster_status` ok route `native`, `lead_receipt_check` ok `rows=8` `markerFound=true`, `durable_status` route `host` host counts graphs 178 / receipts 8543 / snapshots 518 / transitions 1719, `ast_grep` route `host` count 1, `ult_sessions_list` ok route `connection`. Live engine/data-plane demo: graph `harness-live-demo-1798680680495`, node `live-demo-1798680680495-node`, path `PROPOSE -> ACTIVATE -> GATE -> GATE_APPROVE -> LAND`, ledger rows `1:PROPOSE` through `5:LAND`, final state `{"phase":"landed"}` `seq=5`, flow consumed 5 events and deployed `/status` flow messages moved `92 -> 97`. No secrets stored; no repo code changed. Full evidence in `.planning/phases/24-cosmo-core-nomad/24-LIVE-PROOF.md`.
- Iterator helpers in Bun 1.5.0 are ~40x slower than for-of; the kernel uses native array methods and site-local recursion.
- JavaScriptCore runs proper tail calls; V8 does not, so walks cap recursion depth.
- oxlint/oxfmt need AVX2; on hosts without it run them under `qemu-x86_64 -cpu max`.

## HITL decisions applied (defaults, 2026-12-30)

| Card | Question | Applied default | Record |
| ---- | -------- | --------------- | ------ |
| phase-18-endpoints | Replace remaining Omp/Stencil endpoints now? | Keep upstream endpoints as compatibility defaults; no new hosts; accept upstream export asset hosting | `docs/hosted-endpoints.md`, `.planning/phases/18-omp-brand/18-2-DECISION.md` |
| phase-21-interface | Accept the Continuum interface for default use? | On: `continuum.interface` default `true`; explicit off/overrides kept | `.planning/phases/22-continuum-interface-default/22-PLAN.md` |
| phase-24-nomad | How to host the harness on the Cosmo Nomad estate? | `cosmo-nomad` agent + raw_exec/systemd drop-ins; cosmo-databend root/no role; cosmo-nats service discovery | `infra/nomad/README.md`, `.planning/phases/24-cosmo-core-nomad/24-PLAN.md` |
| phase-24-deploy | Deploy now and resolve host blockers how? | Deploy authorized; disable cross-agent Docker container GC on both Nomad agents; raw_exec with host address mode, loopback connector, explicit HOME/repo paths; skip unneeded systemd drop-in | `infra/nomad/README.md`, `.planning/phases/24-cosmo-core-nomad/24-LIVE-PROOF.md` |

## Operator Next Steps

- Harness and data plane are live on `cosmo-nomad` (harness release
  `6887a1b23888`, job v3 alloc `9d59865a` at `127.0.0.1:25567`; data-plane
  allocs `5d184ab1`/`2d584538`); monitor `nomad job status continuum-harness`
  and `/ready` (see `infra/nomad/README.md`). `/ready` now probes the live Cosmo
  connector (`GET /connector/tools`) on every request to catch host migrations
  automatically (`503 cosmo_host_unavailable` on drift) while `/health` stays
  200. The harness is aligned to the stable tailnet Cosmo endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (Kata VM `cosmo-host` job v19 alloc `4d33a171` at `10.99.0.10:4000`; do not
  hardcode the dynamic Nomad host port). The HOST-BOUND live leg uses served
  `ast_grep` (Cosmo Core live suite 12/12; consolidated live suites 16/16 pass);
  the archived `agentos_fs_list` follow-up is resolved.
- Start the next milestone with /gsd-new-milestone
