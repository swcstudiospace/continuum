# Mission Unpromptable — W2 spike (harness skeleton)

The first working slice of the Mission Unpromptable harness (Rivet × Flue ×
Lynx, per the programme's W1 architecture verdict): one vintage model
driven end-to-end through the Superintelligence engine on mission M-001,
behind a SessionAdapter with the agentOS lifecycle shape
(create / transmit / getLog / dispose).

**The model is a stub.** `openai/stub-gpt2` names a deterministic GPT-2-class
simulator served over loopback (an OpenAI-compatible SSE endpoint). It has
no weights and makes no network calls; it follows a fixed script —
extract the transmission's integers, submit their sum through the
`verify_mission` tool, then confirm the sum. Token counts are synthetic
(a deterministic `ceil(chars/4)` rule) and are labelled synthetic in every
artefact; the accounting path (provider usage → transmission log →
summary) is real.

## Layout

- `app/` — the runnable spike, a workspace example of the Superintelligence
  engine monorepo (`examples/mission-unpromptable` in that repo):
  the MissionAgent (`src/agents/mission.ts`), instruction composition with
  Standing Orders as harness module #1 (`src/standing-orders.mjs`), the
  mission pack (`missions/m-001.json`), the stub provider
  (`scripts/stub-server.mjs`) and the SessionAdapter
  (`scripts/run-mission.mjs`).
- `evidence/` — the recorded run: transmission log, summary, verifier
  verdicts, stub ledger and the `si run` envelope for the W2 session.

## The W2 run

Engine built from the engine monorepo at the recorded pin (Bazel
`//core/main:si-core` + the `engine/host` Mix release); the adapter booted
it via `si run`, the engine called the stub provider (declared at module
scope on the `openai` provider via `setProvider`, base URL still from
`SI_OPENAI_BASE_URL`), the worker executed the verifier tool, and the
session settled `done` with the verifier's verdict PASS (submitted 51,
expected 51, one transmission against par 2).
Full numbers are in `evidence/summary.json`.

What this does not claim: a real model, a hosted agentOS VM, or the
bridge. Those are later waves (W3 builds the Cosmo continuum bridge;
the W1 verdict's split placement stands — the BEAM never runs inside an
agentOS isolate).
