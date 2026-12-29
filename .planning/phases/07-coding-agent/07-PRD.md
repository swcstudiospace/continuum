# Phase 07 PRD: Coding agent loop-free

**Wave:** W4 · **Requirements:** CNT-05

## Goal

packages/coding-agent/src has no loop statement, including in-page browser scripts and eval preludes.

## Design

```ts
// in-page code stays self-contained: array methods and bounded local recursion, no imports
```

## Acceptance

- [ ] No loop statement in packages/coding-agent (gate)
- [ ] coding-agent test buckets pass in CI

## Verification

```sh
bun run ci:check:full
bun run ci:test:coding-agent:singleton && bun run ci:test:coding-agent:runtime
```

## Plans

- 07-01: Session, tools and commit
- 07-02: Modes, eval, daemon and the rest
- 07-03: Browser and prelude scripts
