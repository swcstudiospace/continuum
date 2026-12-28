# Phase 09 PRD: Rust crates loop-free

**Wave:** W5 · **Requirements:** CNT-07

## Goal

First-party crates have no `for`/`while`/`loop`; vendored crates keep upstream code.

## Design

```rust
// for x in it { body }           -> it.into_iter().for_each(|x| body)
// with break/continue/return/?    -> try_for_each(..) -> ControlFlow / Result
// async and unbounded loops       -> std::iter::from_fn / successors drivers or futures stream unfold
```

## Acceptance

- [ ] Gate reports 0 Rust loops for converted crates
- [ ] bun run test:rs passes; native addon smoke passes

## Verification

```sh
bun run test:rs
bun scripts/continuum/check-no-loops.ts
```

## Plans

- 09-01: Rust codemod (syn, span-preserving)
- 09-02: natives/edit/diff/iso crates
- 09-03: shell and builtins crates
