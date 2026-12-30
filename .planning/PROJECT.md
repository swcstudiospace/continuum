# Continuum

## What This Is

The Continuum agent harness (a fork of can1357/oh-my-pi) with continuums in place of loops: work is a node in a phase graph and advances by recorded transitions. Wanda is the base AI layer every tool call passes; Cosmo projects the Graph Phase Continuum on top of Wanda; the CLI shows the Continuum mark. Cosmo Core's 130-tool registry, 363-skill pack and boot connections run in-process and deploy as a Nomad service bundle (`infra/nomad/`).

## Core Value

Agent work advances by explicit, recorded transitions, and the pattern stays enforced while upstream omp keeps moving.

## Constraints

- No loop statement in first-party application source; tests, fixtures, benches, generated code and vendored crates are not application source.
- `continuum` is the command; the `omp` command is no longer installed (Phase 12).
- Phase 13 (rename, #22, after v1.0): config lives in `~/.continuum` (an existing `~/.omp` stays in use until `~/.continuum` exists), packages are `@swcstudio/continuum-*`, and `@oh-my-pi/*` extensions still load.
- Upstream merges are followed by the codemod, never by hand-rewriting upstream files twice.
- The Continuum interface is on by default (`continuum.interface: true`); an explicit `composer.shape` or `statusLine.preset` wins, and `false` restores the inherited look.
- Remaining upstream-hosted endpoints are compatibility defaults recorded in `docs/hosted-endpoints.md`; no new Continuum-owned hosts are invented without an operational origin.
- Cosmo Core deploys on the Cosmo Nomad estate via `infra/nomad/` (separate `cosmo-nomad` agent, raw_exec drop-in + systemd capability drop-in, data plane via `cosmo-databend` and `cosmo-nats`).

## Key Decisions (HTIL, defaults applied; answer the cards to change them)

| Card | Question | Applied default |
| ---- | -------- | --------------- |
| htil-f344bda9611b | Repository home | new repo swcstudiospace/continuum (public) |
| htil-407c0c352782 | Loop removal scope | every loop in first-party source, control loops first |
| htil-bf6279312f4a | Wanda/Cosmo form | TypeScript packages in process |
| htil-8b1c31474d9a | Rename scope | brand and `continuum` alias; names unchanged. Superseded: Phase 12 replaced the `omp` command with `continuum`, Phase 13 renamed the config dir and packages |
| phase-18-endpoints | Hosted endpoint decision | Keep upstream endpoints as compatibility defaults; accept upstream export asset hosting; record all in `docs/hosted-endpoints.md` |
| phase-21-interface | Default TUI interface | Continuum interface on by default; inherited streaming unchanged; explicit shape/preset wins |
| phase-24-nomad | Cosmo Core deployment | Harness service entry + `infra/nomad/` bundle on `cosmo-nomad` with raw_exec and systemd capability drop-ins |
