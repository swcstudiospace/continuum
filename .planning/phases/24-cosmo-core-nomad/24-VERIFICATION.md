# Phase 24 Verification

Date: 2026-12-30, updated 2026-12-31 (UTC). Branch: `pr/v2.1-wave5` (merged to
main via PR); PR #66 merged to `main` at `6887a1b23888`.

## Ran

| Check | Result |
| --- | --- |
| `bun test packages/continuum/test/service.test.ts packages/continuum/test/nomad-bundle.test.ts` | 16 pass, 0 fail |
| `bun --cwd=packages/continuum run test` | 188 pass, 15 skip, 0 fail |
| `bun --cwd=packages/continuum run check:types` | no type errors in 48 files |
| `nomad config validate <cosmo base agent.hcl> infra/nomad/agent/zz-continuum-harness.hcl` | Configuration is valid |
| `nomad job validate infra/nomad/jobs/continuum-harness.nomad.hcl` | Job validation successful (no warnings after shutdown_delay) |
| `nomad fmt infra/nomad/jobs/continuum-harness.nomad.hcl` | formatted; `nomad fmt -check` clean for job file |
| `bun scripts/continuum/check-no-loops.ts` | 0 TS/JS, 0 Rust, 0 Python |
| qemu `oxlint` / `oxfmt --check` on changed files | clean |

## Notes

- `nomad fmt -check` rejects the repository's quoted `client.options` attribute spelling used by the Cosmo base `cosmo-nomad.hcl`; the drop-in mirrors the base file and is validated by `nomad config validate` merged with it.
- Bundle tests extract the job's env block and assert drift against `dataPlaneConfig()`, `bootConnectionsConfig()`, and `cosmoTransportConfig()`, including the mixed-case Nomad placeholder substitution fixed during verification.

## Readiness-probe verification (PR #66)

PR #66 makes the harness fail cleanly when the Cosmo host endpoint becomes
unreachable or stale, so migrations are caught automatically. Local gates and
live failure proofs:

| Check | Result |
| --- | --- |
| Targeted tests | 34 pass, 150 expect() |
| `bun --cwd=packages/continuum run test` | **206 pass, 16 skip, 0 fail, 541 expect() across 18 files** |
| `bun --cwd=packages/continuum run check:types` | clean, 49 files |
| `bun scripts/continuum/check-no-loops.ts` | 0 TS/JS, 0 Rust, 0 Python (0/0/0) |
| qemu `oxlint` / `oxfmt --check` on changed files | clean |
| Live readiness probe (`host readiness probe accepts the configured live Cosmo host`) | resolved against deployed Cosmo host; passed in 216.46ms |
| Unreachable Cosmo endpoint proof (real `serve.ts`, local alternate ports, `http://127.0.0.1:4000/connector/tools/run`) | `/health` 200, `/ready` **503 `{"ok":false,"reason":"cosmo_host_unavailable"}`**, `/status` 200 |
| Stale 200 non-connector endpoint proof (`http://127.0.0.1:29999/status/run` deriving `/status` JSON) | `/health` 200, `/ready` **503 `{"ok":false,"reason":"cosmo_host_unavailable"}`** |
| Continuum CI run 52872184264 | `success` (Muse Review failed as skipped) |

Readiness implementation: `/ready` runs three probes in parallel per request
(ledger `SELECT 1`, flow `streamInfo()`, `cosmoHost.probe()`); the Cosmo probe
derives sibling `GET /connector/tools` from `HARNESS_COSMO_URL`, reads the
token in-pipeline, validates surface `omega-host-connector/1.0.0` + `tools`
array, uses 2s curl / 3s shell timeouts, not cached. 503 bodies use fixed
value-free reasons (`ledger_unavailable`, `flow_unavailable`,
`cosmo_host_unavailable`, and `_and_` combinations). Host tool calls use curl
`--fail-with-body` and reject stale non-JSON/HTTP error bodies. Temporary 0600
password files were removed after the live proofs.

## Live deployment (2026-12-31, 00:54 UTC; current)

The operator deployed release `6887a1b23888` (PR #66) on `baremetal-jxyc`.
Full receipt: [`24-LIVE-PROOF.md`](./24-LIVE-PROOF.md). Current final state is
the consolidated proof run at 2026-12-31 00:54 UTC below.

| Check | Result |
| --- | --- |
| Cross-agent Docker GC fix (`container = false` in `wanda.hcl` and `cosmo-nomad.hcl`; raw_exec drop-in installed) | both agents restarted, plugins healthy, zero untracked-container removals since 21:18:50 UTC |
| `cosmo-databend` / `cosmo-nats` allocations | `5d184ab1` / `2d584538` (NATS job v3, service `172.26.64.21:4222`) running unchanged; Wanda removals 0 |
| `continuum-harness` job v3 alloc `9d59865a` | release `/data/opt/continuum-harness/releases/6887a1b23888` (PR #66), symlink `current`; running on node `77ab6538`; deployment `e620e976` `successful` (job spec unchanged; old alloc `f0b2f06b` stopped complete); service `continuum-harness` `127.0.0.1:25567` (dynamic host port), service check `/ready` `success` |
| `/health`, `/ready`, `/status` | all HTTP 200; `/ready` `{"ok":true}` with live per-request three-probe readiness incl. live Cosmo connector; `/status` shape unchanged, all four boot connections `core`, `ultrathink`, `substrate`, `swarm` `ok: true`; flow `CONTINUUM_HARNESS` messages 92 active at 00:54 UTC |
| Consolidated live suite (one combined run of `boot-connections.live.test.ts`, `data-plane.live.test.ts`, `engine.live.test.ts`, `cosmo-core.live.test.ts`) | **16 pass, 0 fail, 86 expect() calls, 4 files, 131.31s**; breakdown: boot-connections 2 (cold boot all four estate services + degradation leg), data-plane 1 (ledger append/read-back, flow publish/consume/checkpoint, registry round trips), engine 1 (transition set driven end to end), cosmo-core 12 (incl. new `host readiness probe accepts the configured live Cosmo host` passed in 216.46ms, HOST-BOUND `ast_grep`; registry/pack, `skill_read`, native gates, estate reads, data-plane health, `ult_sessions_list`, desk read, approval gate refusal, `a2a_discover` refusal, dispatch receipts); run as root because the agent shell has `NoNewPrivs=1`, with the temporary 0600 password file removed after |
| Cosmo host | `cosmo-host` job v19 alloc `4d33a171` running in the Kata VM CNI bridge (`cosmo-vm`, service/VM `10.99.0.10:4000`); aligned stable proof endpoint `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` (`tailscale serve --bg --https=8444 http://10.99.0.10:4000`, tailnet only); host loopback port 4000 not mapped and host-mapped port dynamic (`30010` → `20123` → `25321` observed); connector GET `/connector/tools` returns surface `omega-host-connector/1.0.0` + tools array (~70ms) |
| Harness env alignment / host route | deployed alloc env verified via `nomad alloc exec` to hold `HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` (with `HOME=/home/administrator`); tailnet `/health` and `/ready` HTTP 200; connector `/connector/tools/run` works |
| Readiness failure proofs | unreachable and stale-200 endpoints both return `/ready` 503 `{"ok":false,"reason":"cosmo_host_unavailable"}` while `/health` stays 200 (details in `Readiness-probe verification (PR #66)` above) |

### Historical notes

- Previous consolidated deployment (2026-12-30, 23:38 UTC, release
  `8194276e2b76` PR #60; superseded by the 2026-12-31 00:54 UTC state above):
  `continuum-harness` job v3 alloc `f0b2f06b` on node `77ab6538`, deployment
  `e620e976` `successful`, service `127.0.0.1:21937` (old alloc `f0b2f06b` now
  stopped complete after the release swap), flow messages 77; Cosmo host job v9
  alloc `689df609` (superseded by v19 alloc `4d33a171`); consolidated suite 15
  pass, 0 fail, 85 expect(), 4 files, 135.13s (cosmo-core 11).
- Previous consolidated deployment (23:17 UTC, superseded): `continuum-harness`
  job v2 alloc `9aa252ca` on node `77ab6538`, deployment `f93f3b8a`
  `successful`, service `127.0.0.1:31685`, flow messages 47; Cosmo host job v6
  alloc `d28d2a9b` with proof endpoint
  `http://127.0.0.1:30010/connector/tools/run`; consolidated suite 15 pass, 0
  fail, 85 expect(), 4 files, 123.49s.
- Earlier 21:22 UTC deployment: alloc `00acd8d2` on node `77ab6538`, service
  `127.0.0.1:29909`, NATS alloc `b7745f0d`, flow messages 15; `00acd8d2` and
  port `29909` were replaced after a stale orphan process held port 29909 and
  caused `EADDRINUSE`. Earlier per-suite runs (boot-connections 2, data-plane
  1, engine 1, cosmo-core 11) were superseded by the single consolidated run
  above.
- Initial `cosmo-core.live.test.ts` run was 10/11 because live Cosmo host
  release `17e3dbda` archived `agentos_fs_list`; the HOST-BOUND leg was
  replaced with currently served `ast_grep` (bounded_compute, count 1),
  connector and Cosmo Core host transport verified; host route also proven by
  `durable_status`; the sudo-dependent `ult_sessions_list` passes as root.

### Live harness interaction proof (2026-12-31, 01:30 UTC)

This supplements the 00:54 UTC consolidated proof and readiness-probe
verification above; the current deployment stays at harness release
`6887a1b23888`, job v3 alloc `9d59865a`, service `127.0.0.1:25567`. Full
evidence: [`24-LIVE-PROOF.md`](./24-LIVE-PROOF.md).

| Check | Result |
| --- | --- |
| Deployed harness probes | `/health` 200 `{"ok":true}`, `/ready` 200 `{"ok":true}`, service check `/ready` `success`; `/status` database `continuum_harness`, stream `CONTINUUM_HARNESS`, subjects `harness.continuum.>`, all four boot connections (`core`, `ultrathink`, `substrate`, `swarm`) `ok: true` |
| Live Cosmo Core tools | registry 130 tools / 25 prepared / 363 skills; `lead_roster_status` ok route `native`; `lead_receipt_check` ok (`rows=8`, `markerFound=true`); `durable_status` route `host` (host counts: graphs 178, receipts 8543, snapshots 518, transitions 1719); `ast_grep` route `host` `count=1`; `ult_sessions_list` ok route `connection` |
| Live data-plane and engine demo | graph `harness-live-demo-1798680680495`, node `live-demo-1798680680495-node`; path `PROPOSE -> ACTIVATE -> GATE -> GATE_APPROVE -> LAND`; ledger `1:PROPOSE` through `5:LAND`; final state `{"phase":"landed"}` `seq=5`; flow consumed 5 events and deployed `/status` flow messages moved `92 -> 97` |
| Secret handling | run as root for boot connections; temporary 0600 password file removed after the run; temp script not stored in the repo; no secrets printed or committed; no repo code changed |
