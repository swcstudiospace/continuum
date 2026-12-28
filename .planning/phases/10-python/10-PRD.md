# Phase 10 PRD: Python preludes and workers loop-free

**Wave:** W5 · **Requirements:** CNT-08

## Goal

Eval preludes and worker scripts have no loop statement; behaviour unchanged.

## Design

```python
deque(map(handle, items), maxlen=0)                 # for
deque(iter(lambda: step(), DONE), maxlen=0)          # while
```

## Acceptance

- [ ] Gate reports 0 Python loops
- [ ] eval/prelude tests pass

## Verification

```sh
bun scripts/continuum/check-no-loops.ts
```

## Plans

- 10-01: Eval and tool preludes
- 10-02: RE workers (ida, binja, ghidra)
