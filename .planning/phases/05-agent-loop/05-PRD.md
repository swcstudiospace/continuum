# Phase 05 PRD: Agent turn loop as a continuum

**Wave:** W3 · **Requirements:** CNT-03

## Goal

`packages/agent` has no loop statement: the turn loop is a `drive` phase machine over one explicit state; event order, abort, pause, steering and follow-up semantics are unchanged.

## Design

```ts
type TurnPhase = "turn" | "tools" | "followUp";   // drive(phases, state: TurnLoopState)
// waits (pause gate, steering watch, provider event pump) use unfoldAsync / forAwait
```

## Acceptance

- [ ] AST loop count in packages/agent/src is 0
- [ ] All agent tests pass unchanged

## Verification

```sh
(cd packages/agent && bun test --parallel && bun run check:types)
```

## Plans

- 05-01: Turn loop continuum
- 05-02: Pumps, retries and compaction folds
