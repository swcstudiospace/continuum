# Mission Unpromptable — W2 spike

One vintage model end-to-end through the Superintelligence engine, behind
a SessionAdapter with the agentOS lifecycle shape.

The model is **stub-gpt2**: a deterministic GPT-2-class *simulator* (see
`scripts/stub-server.mjs`). It is not a real model — no weights, no
network, no inference endpoint. The engine's default `openai` provider is
pointed at the stub server over loopback (`SI_OPENAI_BASE_URL`), the agent
declares `useModel('openai/stub-gpt2')`, and the stub follows a fixed
script: extract the transmission's integers, submit their sum through the
`verify_mission` tool, then confirm the sum as the final answer. Token
counts are synthetic (a deterministic `ceil(chars/4)` rule, labelled as
such in every artefact); the accounting path is real.

## Run

Prerequisites: the engine is built (`engine/` — Bazel `//core/main:si-core`
plus the `engine/host` Mix release) and workspace dependencies are
installed (`pnpm install` at the repository root).

```bash
SI_ENGINE_BIN=/path/to/engine/host/_build/prod/rel/superintelligence/bin/superintelligence \
SI_CORE_BIN=/path/to/engine/bazel-bin/core/main/si-core \
pnpm --filter mission-unpromptable run spike
```

Artefacts land in `sessions/<session-id>/`: `transmission-log.jsonl`
(append-only), `summary.json` (verdict, token totals, par), `mission.json`,
`loadout.json`, `verdicts.jsonl`, `stub-ledger.jsonl`, `si-run.json` (the
`si run` envelope) and `si-run.stderr.log` (engine/worker progress). The
engine's own session journal lives under `sessions/engine-data/`.

Exit code is 0 only when the run settles `done` and the verifier's
verdict is PASS.
