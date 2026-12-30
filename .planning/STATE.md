---
gsd_state_version: "1.0"
milestone: v2.1
status: Milestone v2.1 completed
last_updated: "2026-12-30T20:45:00.000Z"
last_activity: 2026-12-30
last_activity_desc: v2.0 closed out (phase 18 endpoint decision, phase 21 interface); milestone v2.1 completed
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
- Iterator helpers in Bun 1.5.0 are ~40x slower than for-of; the kernel uses native array methods and site-local recursion.
- JavaScriptCore runs proper tail calls; V8 does not, so walks cap recursion depth.
- oxlint/oxfmt need AVX2; on hosts without it run them under `qemu-x86_64 -cpu max`.

## HITL decisions applied (defaults, 2026-12-30)

| Card | Question | Applied default | Record |
| ---- | -------- | --------------- | ------ |
| phase-18-endpoints | Replace remaining Omp/Stencil endpoints now? | Keep upstream endpoints as compatibility defaults; no new hosts; accept upstream export asset hosting | `docs/hosted-endpoints.md`, `.planning/phases/18-omp-brand/18-2-DECISION.md` |
| phase-21-interface | Accept the Continuum interface for default use? | On: `continuum.interface` default `true`; explicit off/overrides kept | `.planning/phases/22-continuum-interface-default/22-PLAN.md` |
| phase-24-nomad | How to host the harness on the Cosmo Nomad estate? | `cosmo-nomad` agent + raw_exec/systemd drop-ins; cosmo-databend root/no role; cosmo-nats service discovery | `infra/nomad/README.md`, `.planning/phases/24-cosmo-core-nomad/24-PLAN.md` |

## Operator Next Steps

- Apply the Nomad bundle on the Cosmo estate following `infra/nomad/README.md` (deploy is an operator HITL gate).
- Start the next milestone with /gsd-new-milestone
