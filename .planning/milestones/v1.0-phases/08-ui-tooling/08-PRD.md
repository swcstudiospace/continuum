# Phase 08 PRD: TUI, web and tooling loop-free

**Wave:** W4 · **Requirements:** CNT-06

## Goal

tui, stats, collab-web, browser-relay, metaharness, natives loader and scripts have no loop statement; rendering stays allocation-light.

## Design

```ts
// frame rendering: site-local recursive steps, no shared-callback kernel calls in the innermost cell loop
```

## Acceptance

- [ ] No loop statement (gate)
- [ ] tui tests pass

## Verification

```sh
(cd packages/tui && bun test --parallel)
```

## Plans

- 08-01: Codemod conversion
- 08-02: Hand rewrites
