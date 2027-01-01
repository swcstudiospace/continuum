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

## Run hosted (W3 F-1)

`si run` is transport-free local execution: it never boots the BEAM
host, so no host session journal exists for the host outbox to relay
(W3 finding F-1). The hosted path runs the same mission as a **host
session** instead:

- `scripts/mission-worker.mjs` serves `MissionAgent` to the host over
  the worker protocol (`engine/docs/WORKER.md` in the flue repo): the
  worker renders the manifest (the same standing orders + brief, the
  same `verify_mission` tool under the same verdict-file confinement)
  and executes the tool; the host runs the turns and keeps the
  continuum journal.
- `scripts/run-mission-hosted.mjs` drives it: a per-session stub
  server, the host release booted with the estate relay env in force
  (Databend ledger + JetStream bus — see the programme's W3-BRIDGE
  runbook), delivery through the gateway instance protocol, **live
  spectating** over the gateway SSE feed while the run is in flight,
  and a ledger read-back asserting the session's graph + transition
  rows landed in `kanbanos_bridge` under the session's graph id.

```bash
node scripts/run-mission-hosted.mjs   # env knobs: SI_HOST_BIN, SI_RELAY_ENV,
                                      # SI_HOST_ROOT, SI_GATEWAY_PORT
```

Artefacts land in `sessions/<session-id>/` in the local shapes, plus
`hosted-proof.json` (the leg-by-leg record), `host.log` and
`worker.log`. The host journal lives under the host root
(`SI_HOST_ROOT`, default `/data/administrator/si-relay/host-data-f1`).
Exit code is 0 only when every leg holds: settlement `done` with the
expected answer, verdict PASS, a CRC-verified host journal, at least
one live spectate frame before settlement, and the session's rows in
the ledger.
