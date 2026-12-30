# Phase 24 Verification

Date: 2026-12-30. Branch: `pr/v2.1-wave5` (merged to main via PR).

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

## Live deployment (2026-12-30, after merge)

The operator deployed from release `8194276e2b76` on `baremetal-jxyc` after the
user authorized deployment and live proof. Full receipt:
[`24-LIVE-PROOF.md`](./24-LIVE-PROOF.md). Current final state is the
consolidated proof run at 23:38 UTC below.

| Check | Result |
| --- | --- |
| Cross-agent Docker GC fix (`container = false` in `wanda.hcl` and `cosmo-nomad.hcl`; raw_exec drop-in installed) | both agents restarted, plugins healthy, zero untracked-container removals since 21:18:50 UTC |
| `cosmo-databend` / `cosmo-nats` allocations | `5d184ab1` / `2d584538` (NATS job v3, service `172.26.64.21:4222`) running; stable past the 5-minute Wanda GC window |
| `continuum-harness` job v3 alloc `f0b2f06b` | running on node `77ab6538`; deployment `e620e976` `successful`; service `continuum-harness` `127.0.0.1:21937` (dynamic host port) |
| `/health`, `/ready`, `/status` | all HTTP 200; `/ready` `{"ok":true}`; all four boot connections `core`, `ultrathink`, `substrate`, `swarm` `ok: true`; flow `CONTINUUM_HARNESS` messages 77 active at 23:38 UTC |
| Consolidated live suite (one combined run of `boot-connections.live.test.ts`, `data-plane.live.test.ts`, `engine.live.test.ts`, `cosmo-core.live.test.ts`) | **15 pass, 0 fail, 85 expect() calls, 4 files, 135.13s**; breakdown: boot-connections 2 (cold boot all four estate services + degradation leg), data-plane 1 (ledger append/read-back, flow publish/consume/checkpoint, registry round trips), engine 1 (transition set driven end to end), cosmo-core 11 (HOST-BOUND `ast_grep`; registry/pack, `skill_read`, native gates, estate reads, data-plane health, `ult_sessions_list`, desk read, approval gate refusal, `a2a_discover` refusal, dispatch receipts); run as root because the agent shell has `NoNewPrivs=1`, with the temporary 0600 password file removed after |
| Cosmo host | `cosmo-host` job v9 alloc `689df609` running in the Kata VM CNI bridge (`cosmo-vm`, service/VM `10.99.0.10:4000`); aligned stable proof endpoint `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` (`tailscale serve --bg --https=8444 http://10.99.0.10:4000`, tailnet only); host loopback port 4000 not mapped and host-mapped port dynamic (`30010` → `20123` → `25321` observed) |
| Harness env alignment / host route | deployed alloc env verified via `nomad alloc exec` to hold `HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run` (with `HOME=/home/administrator`); tailnet `/health` and `/ready` HTTP 200; connector POST with token works from root and deployed alloc; alloc-exec `durable_status` returned `{ok:true, route:"host"}` |

### Historical notes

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
