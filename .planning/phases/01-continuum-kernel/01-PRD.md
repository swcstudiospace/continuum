# Phase 01 PRD: Continuum kernel, loop gate and codemod

**Wave:** W1 · **Requirements:** CNT-01, CNT-02

## Goal

A shared, loop-free control-flow kernel every package can use, a codemod that rewrites upstream loops after each merge, and a gate so no loop comes back.

## Design

```ts
// @oh-my-pi/pi-continuum
drive<S extends { phase: string }, R>(phases: Phases<S, R>, initial: S, observe?): Promise<R>
step(node: NodeState, event: ContinuumEvent, evidence?): StepResult   // proposed|active|gated|held|landed
unfold<R>(step: () => R | undefined): R                               // loop-free driver, log-depth stack
first / each / iterate / unfoldAsync / forAwait                        // traversal with early exit and await
generate<T>(step, dispose?) / generateAsync<T>(step, dispose?)         // streaming generators, O(1) per item
```

## Acceptance

- [ ] Kernel stacks stay bounded on JSC and V8 (3M sync steps, 100k async steps)
- [ ] `bun scripts/continuum/codemod.ts` rewrites every supported loop shape without changing behaviour
- [ ] `bun scripts/continuum/check-no-loops.ts` fails a change that adds a loop and names file:line

## Verification

```sh
bun --cwd=packages/continuum run test
bun test ./scripts/continuum/codemod.test.ts ./scripts/continuum/check-no-loops.test.ts
bun scripts/continuum/check-no-loops.ts
```

## Plans

- 01-01: Kernel: unfold/drive/machine/generate
- 01-02: Codemod and narrowing fixer
- 01-03: Loop ratchet gate and baseline
- 01-04: Continuum CI and Muse review workflows
