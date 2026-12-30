---
gsd_state_version: "1.0"
milestone: v2.1
status: Milestone v2.1 completed
last_updated: "2026-12-30T23:42:00.000Z"
last_activity: 2026-12-30
last_activity_desc: Phase 24 live proof re-run consolidated across all four live suites (15/15 pass) on deployed harness job v3 alloc f0b2f06b aligned to tailnet Cosmo endpoint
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
Last activity: 2026-12-30 — Milestone v2.1 complete; v2.0 closed out

## Forensic baseline (upstream e9a492a637)

- TypeScript/JavaScript: ~17,000 loop statements in first-party source
- Rust: ~9,300 in first-party crates; Python: ~400
- Agent turn loop: packages/agent/src/agent-loop.ts (outer follow-up loop around the tool loop)
- Tool dispatch chokepoint: ExtensionToolWrapper (extensibility/extensions/wrapper.ts)

## Verification baseline (2026-12-30)

- Live deployment (phase 24): `continuum-harness` job v3 alloc `f0b2f06b`,
  service `127.0.0.1:21937`, deployment `e620e976` successful; `/health`,
  `/ready`, `/status` 200 with all four connections (`core`, `ultrathink`,
  `substrate`, `swarm`) ok and 77 flow messages active; data plane allocs
  `5d184ab1` (Databend) and `2d584538` (NATS) stable past Wanda's Docker GC
  window after adding `container = false` to both agents' Docker GC config
  (0 untracked-container removals since the fix). Deployed harness env aligned
  to the stable tailnet Cosmo endpoint
  `HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (Tailscale serve `:8444` → Kata VM `cosmo-host` at `http://10.99.0.10:4000`;
  host loopback 4000 no longer mapped and the Nomad host-mapped port is
  dynamic, 30010→20123→25321). One consolidated live suite run across all four
  live files: **15 pass, 0 fail, 85 expect() calls, 135.13s** — boot
  connections 2, data plane 1, engine 1, Cosmo Core 11 (HOST-BOUND leg uses
  served `ast_grep` and the host route via the aligned tailnet endpoint).
  Receipt: `.planning/phases/24-cosmo-core-nomad/24-LIVE-PROOF.md`.

- Loop gate: `bun scripts/continuum/check-no-loops.ts` → 0 TypeScript/JavaScript, 0 Rust, 0 Python.
- `packages/continuum` suite: 188 pass, 15 skip, 0 fail (17 files; includes engine concurrency, service and Nomad bundle tests).
- Typechecks: continuum 48 files, coding-agent 6,399 files, tui 326 files — clean.
- Coding-agent touched suites: appearance/tool-gate pass; setup-wizard 30 pass; extensions-runner 160 pass / 1 skip; startup-composer 21 pass with `--timeout 60000`; export-html-template + build-service 49 pass; yield 1 pass.
- Nomad: `nomad job validate` successful; merged `cosmo-nomad.hcl` + harness drop-in `nomad config validate` valid; job formatted with `nomad fmt`.
- Local host note: `oxlint`/`oxfmt` run under `qemu-x86_64 -cpu max` (AVX2 absent); `test/continuum/interface-screen.test.ts:72` fails on this host on pristine main (`trimEnd()` leaves the rail row as `▎`, not `▎ `) and CI was green at HEAD — left untouched. Loaded-host slow tests need `--timeout 60000`.

## Accumulated Context

- v1.0 shipped on `main` `0ff884ec9d`; accepted debt: `milestones/v1.0-MILESTONE-AUDIT.md`. Phase 13 (rename, PR #22) merged after v1.0.
- v2.0 closed out 2026-12-30: phase 18 endpoint inventory + default owner decision (`docs/hosted-endpoints.md`), phase 21 Continuum interface on by default.
- v2.1 shipped 2026-12-30: phase 22 TUI default, phase 23 quality hardening, phase 24 Cosmo Core Nomad bundle (`infra/nomad/`, `packages/continuum/src/{service,serve}.ts`).
- Phase 24 live proof 2026-12-30: deployed `continuum-harness` job v3 on `cosmo-nomad` (raw_exec host network, alloc `f0b2f06b`, deployment `e620e976` successful, service `127.0.0.1:21937`); data plane allocs `5d184ab1` (Databend) and `2d584538` (NATS, job v3, service address `172.26.64.21:4222`); fixed cross-agent Docker GC on `wanda-nomad` + `cosmo-nomad` with `container = false` (backups `*.bak-20261230T211840Z`); systemd drop-in not needed on this root/full-caps unit; Cosmo host release `17e3dbda` archived `agentos_fs_list`, so the live HOST-BOUND leg uses served `ast_grep`; Cosmo host now runs in the Kata VM (`cosmo-vm`, `10.99.0.10:4000`), so `HARNESS_COSMO_URL` is aligned to the stable tailnet endpoint `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` (host loopback 4000 no longer mapped; Nomad host-mapped port is dynamic, 30010→20123→25321); consolidated live suites green at 15/15 pass (boot 2, data plane 1, engine 1, Cosmo Core 11), 85 expects, 135.13s.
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

- Harness and data plane are live on `cosmo-nomad` (harness job v3 alloc
  `f0b2f06b` at `127.0.0.1:21937`; data-plane allocs `5d184ab1`/`2d584538`);
  monitor `nomad job status continuum-harness` and `/ready` (see
  `infra/nomad/README.md`). The harness is aligned to the stable tailnet Cosmo
  endpoint `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (Kata VM `cosmo-host` `10.99.0.10:4000`; do not hardcode the dynamic Nomad
  host port). The HOST-BOUND live leg uses served `ast_grep` (Cosmo Core live
  suite 11/11; consolidated live suites 15/15 pass); the archived
  `agentos_fs_list` follow-up is resolved.
- Start the next milestone with /gsd-new-milestone
