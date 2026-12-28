# Phase 06 PRD: Libraries loop-free

**Wave:** W4 · **Requirements:** CNT-04

## Goal

utils, ai, catalog, omptype, mnemopi, snapcompact, wire have no loop statement; streaming readers are state machines with constant memory.

## Design

```ts
// per-token readers: generateAsync(step) — one state object, no promise per line beyond the read
// synchronous hot loops: site-local recursive step run by unfold (JSC tail calls)
```

## Acceptance

- [ ] No loop statement in the listed packages (gate)
- [ ] Package tests pass; lexer linear-time tests pass

## Verification

```sh
bun scripts/continuum/check-no-loops.ts
(cd packages/utils && bun test --parallel)
```

## Plans

- 06-01: Codemod conversion
- 06-02: Stream readers and generators
- 06-03: Type narrowing fixes
