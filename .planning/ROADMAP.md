# Roadmap: Continuum

## Overview

Continuum is omp with loop-driven control flow replaced by continuum transitions, Wanda wired in as the base AI, Cosmo's Graph Phase Continuum on top, and its own CLI mark. Upstream: can1357/oh-my-pi.

## Milestones

- ✅ **v1.0 Continuum** — Phases 1-12 (shipped 2026-12-29)
- ✅ **v2.0 Continuum Harness** — Phases 14-21 (shipped 2026-12-30)
- ✅ **v2.1 Production-Grade Continuum** — Phases 22-24 (shipped 2026-12-30)

## Phases

<details>
<summary>✅ v1.0 Continuum (Phases 1-12) — SHIPPED 2026-12-29</summary>

- [x] Phase 1: Continuum kernel, loop gate and codemod — completed 2026-12-29
- [x] Phase 2: Wanda: the base-AI tool gate — completed 2026-12-29
- [x] Phase 3: Cosmo: Graph Phase Continuum over tool calls — completed 2026-12-29
- [x] Phase 4: Continuum CLI mark and animation — completed 2026-12-29
- [x] Phase 5: Agent turn loop as a continuum — completed 2026-12-29
- [x] Phase 6: Libraries loop-free — completed 2026-12-29
- [x] Phase 7: Coding agent loop-free — completed 2026-12-29
- [x] Phase 8: TUI, web and tooling loop-free — completed 2026-12-29
- [x] Phase 9: Rust crates loop-free — completed 2026-12-29
- [x] Phase 10: Python preludes and workers loop-free — completed 2026-12-29
- [x] Phase 11: Hardening: performance, depth and upstream merge — completed 2026-12-29
- [x] Phase 12: Continuum identity and AGPL-3.0 — completed 2026-12-29

Full details: `milestones/v1.0-ROADMAP.md`; audit: `milestones/v1.0-MILESTONE-AUDIT.md`.

</details>

<details>
<summary>✅ v2.0 Continuum Harness (Phases 14-21) — SHIPPED 2026-12-30</summary>

- [x] Phase 14: The move from .omp to .continuum completes — completed 2026-12-30
- [x] Phase 15: .continuum first, with .omp, .pi and .claude still read — completed 2026-12-30
- [x] Phase 16: Vite out, Rstack and TanStack in — completed 2026-12-30
- [x] Phase 17: The phase continuum as XState statecharts and actors — completed 2026-12-30
- [x] Phase 18: Remove the remaining Omp brand — completed 2026-12-30
- [x] Phase 19: Retire /loop by moving the RPC loop onto /continuum — completed 2026-12-30
- [x] Phase 20: Remove the worktree implementation — completed 2026-12-30
- [x] Phase 21: Redesigned Continuum TUI — completed 2026-12-30

</details>

<details>
<summary>✅ v2.1 Production-Grade Continuum (Phases 22-24) — SHIPPED 2026-12-30</summary>

- [x] Phase 22: Continuum interface on by default — completed 2026-12-30
- [x] Phase 23: Code quality and graph engineering hardening — completed 2026-12-30
- [x] Phase 24: Cosmo Core on Nomad — completed 2026-12-30

</details>

## Phase Details

### Phase 18: Remove the remaining Omp brand

**Goal**: User-visible Omp strings are gone and the remaining hosted endpoints are inventoried with the default owner decision recorded (`docs/hosted-endpoints.md`).
**Success Criteria**:

1. Packaged export viewer derives from `buildServiceUrl()` so `CONTINUUM_BUILD_URL` governs it
2. `docs/hosted-endpoints.md` lists every hosted endpoint, override and owner
3. `docs/provider-quirks.md` matches `APP_URL`; `scripts/ci-build-upload.ts` audience derives from `SERVICE_URL`

### Phase 21: Redesigned Continuum TUI

**Goal**: Continuum's own terminal interface is default on (`continuum.interface: true`): phase panel, phase-tagged cards, phase-colored composer rail and phase-led status line, with inherited streaming unchanged.
**Success Criteria**:

1. Fresh settings resolve `composerShapeFor = continuum` and `statusLinePresetFor = continuum`
2. Explicit shape/preset still wins; `continuum.interface: false` restores the inherited look
3. Startup prepaint, setup wizard, changelog and docs follow the default

### Phase 22: Continuum interface on by default

**Goal**: `continuum.interface` default flips to true with a `DEFAULT_CHANGES` prompt; startup prepaint and setup wizard follow the effective shape; docs updated.
**Success Criteria**:

1. Default-on and explicit-off behavior covered by `appearance` and `tool-gate` tests
2. Startup prepaint and composer scene tests pass with the continuum default
3. `check:defaults`, typechecks, lint/format and loop gate pass

### Phase 23: Code quality and graph engineering hardening

**Goal**: Serialized per-node transitions, hardened data-plane error handling, sanitized TUI renderer text, guarded late failures and AGENTS.md rule compliance.
**Success Criteria**:

1. Concurrent engine test proves no duplicate `(node_id, seq)` rows
2. Continuum suite / typechecks green; no `ReturnType<>` in touched files
3. Loop gate stays 0/0/0

### Phase 24: Cosmo Core on Nomad

**Goal**: Harness HTTP service entry and `infra/nomad/` deployment bundle make Cosmo Core deployable on the Cosmo Nomad estate.
**Success Criteria**:

1. `/health`, `/ready`, `/status` tests pass without leaking secrets
2. Nomad job and merged agent config validate; no literal secrets
3. Runbook covers install, verification and rollback

**Live deployment (2026-12-30)**: deployed `continuum-harness` job v3 (alloc `f0b2f06b`, service `127.0.0.1:21937`, deployment `e620e976` successful) with all four boot connections ok and 77 flow messages active, `cosmo-databend`/`cosmo-nats` allocs `5d184ab1`/`2d584538` stable after disabling cross-agent Docker container GC, harness env aligned to the stable tailnet Cosmo endpoint `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` (Kata VM `cosmo-host` at `10.99.0.10:4000`; Nomad host-mapped port dynamic, do not hardcode), and consolidated live suites **15/15 pass** (85 expects, 135.13s) — boot connections 2, data plane 1, engine 1, Cosmo Core 11 with the HOST-BOUND leg on served `ast_grep`. Receipt: `.planning/phases/24-cosmo-core-nomad/24-LIVE-PROOF.md`.
