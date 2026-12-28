# Phase 11 PRD: Hardening: performance, depth and upstream merge

**Wave:** W6 · **Requirements:** QA-01

## Goal

Performance on hot paths is measured against the pre-Continuum base, deep-recursion limits are tested, and the upstream merge procedure is documented and exercised.

## Design

```sh
git fetch upstream && git merge upstream/main
bun scripts/continuum/codemod.ts && bun scripts/continuum/fix-narrowing.ts . errors.txt
bun scripts/continuum/check-no-loops.ts
```

## Acceptance

- [ ] tui bench and utils benches within 20% of base, or the regression is recorded
- [ ] Nested walks reach at least 5,000 levels
- [ ] Upstream merge procedure documented

## Verification

```sh
(cd packages/tui && bun run bench:scenarios)
```

## Plans

- 11-01: Hot path benchmarks
- 11-02: Upstream merge playbook
