# Continuum

## What This Is

The omp agent harness (fork of can1357/oh-my-pi) with continuums in place of loops: work is a node in a phase graph and advances by recorded transitions. Wanda is the base AI layer every tool call passes; Cosmo projects the Graph Phase Continuum on top of Wanda; the CLI shows the Continuum mark.

## Core Value

Agent work advances by explicit, recorded transitions, and the pattern stays enforced while upstream omp keeps moving.

## Constraints

- No loop statement in first-party application source; tests, fixtures, benches, generated code and vendored crates are not application source.
- `omp` command, `~/.omp` config and `@oh-my-pi/*` package names stay; `continuum` is an added bin.
- Upstream merges are followed by the codemod, never by hand-rewriting upstream files twice.

## Key Decisions (HTIL, defaults applied; answer the cards to change them)

| Card | Question | Applied default |
| ---- | -------- | --------------- |
| htil-f344bda9611b | Repository home | new private repo swcstudiospace/continuum |
| htil-407c0c352782 | Loop removal scope | every loop in first-party source, control loops first |
| htil-bf6279312f4a | Wanda/Cosmo form | TypeScript packages in process |
| htil-8b1c31474d9a | Rename scope | brand and `continuum` alias; names unchanged |
