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
[`24-LIVE-PROOF.md`](./24-LIVE-PROOF.md).

| Check | Result |
| --- | --- |
| Cross-agent Docker GC fix (`container = false` in `wanda.hcl` and `cosmo-nomad.hcl`; raw_exec drop-in installed) | both agents restarted, plugins healthy, zero untracked-container removals after 21:18:50 UTC |
| `cosmo-databend` / `cosmo-nats` allocations | `5d184ab1` / `b7745f0d` running 13m/14m; stable past the 5-minute Wanda GC window |
| `continuum-harness` job v2 alloc `00acd8d2` | running; deployment `f93f3b8a` `successful`; service `continuum-harness` `127.0.0.1:29909`; `/ready` check `success` |
| `/health`, `/ready`, `/status` | HTTP 200; `/ready` `{"ok":true}`; all four boot connections `core`, `ultrathink`, `substrate`, `swarm` `ok: true`; flow `CONTINUUM_HARNESS` messages 15 |
| `boot-connections.live.test.ts` | 2 pass, 0 fail (root environment; agent shell has `NoNewPrivs=1`) |
| `data-plane.live.test.ts` + `engine.live.test.ts` | 2 pass, 0 fail |
| `cosmo-core.live.test.ts` | 11 pass, 0 fail: initial 10/11 due to `agentos_fs_list` archived in live Cosmo host release `17e3dbda`; follow-up replaced the HOST-BOUND leg with served `ast_grep` (bounded_compute, count 1), connector and Cosmo Core host transport verified; host route also proven by `durable_status`; the sudo-dependent `ult_sessions_list` passes as root |
