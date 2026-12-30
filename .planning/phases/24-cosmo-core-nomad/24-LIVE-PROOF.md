# Phase 24 Live Deployment Proof

Date: 2026-12-30 (UTC). Host: `baremetal-jxyc`. Release: `8194276e2b76`
(`main`, PR #60). User authorized deployment and live proof ("Now let's deploy
it and live prove").

## Consolidated live proof (2026-12-30, 23:38 UTC)

This section is the single source of truth for the current final deployment and
the consolidated live run.

- **Harness deployment:** `continuum-harness` job v3 alloc `f0b2f06b` running
  on node `77ab6538`; deployment `e620e976` status `successful`; Nomad service
  `continuum-harness` at `127.0.0.1:21937` (dynamic host port).
- **HTTP probes:** `/health` → HTTP 200 `{"ok":true}`; `/ready` → HTTP 200
  `{"ok":true}`; `/status` → HTTP 200 with database `continuum_harness`,
  stream `CONTINUUM_HARNESS`, subjects `harness.continuum.>`, flow messages
  `77` active (at 23:38 UTC), and all four boot connections `core`,
  `ultrathink`, `substrate`, `swarm` `ok: true`.
- **Data plane:**
  - `cosmo-databend` alloc `5d184ab1` running; query HTTP `127.0.0.1:8000`
    `/health` HTTP 200.
  - `cosmo-nats` alloc `2d584538` running (job v3; service address
    `172.26.64.21:4222`, monitor `127.0.0.1:21380`).
  - Wanda untracked-container removals: `0` since the Docker GC fix.
- **Cosmo host:** `cosmo-host` job v9 alloc `689df609` running in the Kata VM
  CNI bridge (`cosmo-vm`; VM/service address `10.99.0.10:4000`). Host loopback
  port `4000` is not mapped, and the Nomad host-mapped port is dynamic
  (`30010` → `20123` → `25321` observed across restarts), so the stable proof
  endpoint is the tailnet route
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (`tailscale serve --bg --https=8444 http://10.99.0.10:4000`; tailnet only).
  Tailnet `/health` and `/ready` returned HTTP 200; the connector POST with
  token works from root and from the deployed harness alloc, and alloc-exec
  `durable_status` returned `{ok:true, route:"host"}`. The Cosmo host is
  concurrently managed outside this repository.
- **Harness env alignment:** the deployed `continuum-harness` alloc env was
  verified via `nomad alloc exec` to contain
  `HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  (and `HOME=/home/administrator`), matching the job file and tailnet endpoint.
- **Consolidated live run** (run as root; the agent shell has `NoNewPrivs=1`,
  which blocks setuid `sudo` used by boot connections; no secrets in env; the
  temporary 0600 password file was removed after the run):

  Env variable names: `HARNESS_BOOT_CONNECTIONS_LIVE`, `HARNESS_DATA_PLANE_LIVE`,
  `HARNESS_COSMO_CORE_LIVE`, `OMEGA_DATABEND_URL`, `OMEGA_DATABEND_USER`,
  `OMEGA_DATABEND_ROLE`, `OMEGA_DATABEND_PASSWORD_PATH`, `OMEGA_NATS_URL`,
  `OMEGA_NATS_TOKEN_PATH`, `HARNESS_CORE_REPO`, `HARNESS_SWARM_REPO`,
  `HARNESS_COSMO_URL`, `HOME`.

  Command:

  ```sh
  HARNESS_BOOT_CONNECTIONS_LIVE=1 \
  HARNESS_DATA_PLANE_LIVE=1 \
  HARNESS_COSMO_CORE_LIVE=1 \
  OMEGA_DATABEND_URL=http://127.0.0.1:8000 \
  OMEGA_DATABEND_USER=root \
  OMEGA_DATABEND_ROLE= \
  OMEGA_DATABEND_PASSWORD_PATH=/tmp/continuum-live-databend.pass \
  OMEGA_NATS_URL=nats://172.26.64.21:4222 \
  OMEGA_NATS_TOKEN_PATH=/home/administrator/.omega-host/nats/token \
  HARNESS_CORE_REPO=/home/administrator/src/repos/gsd-pstack \
  HARNESS_SWARM_REPO=/home/administrator/src/repos/agent-swarm \
  HARNESS_COSMO_URL=https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run \
  PATH=/usr/local/bin:/usr/bin:/bin \
  /usr/local/bin/bun test --timeout 600000 \
    packages/continuum/test/boot-connections.live.test.ts \
    packages/continuum/test/data-plane.live.test.ts \
    packages/continuum/test/engine.live.test.ts \
    packages/continuum/test/cosmo-core.live.test.ts
  ```

  Result: **15 pass, 0 fail, 85 expect() calls across 4 files; 135.13s.**

  Per-suite breakdown:
  - `boot-connections.live.test.ts`: 2 pass (cold boot all four estate
    services + degradation leg).
  - `data-plane.live.test.ts`: 1 pass (ledger append/read-back, flow
    publish/consume/checkpoint, registry round trips).
  - `engine.live.test.ts`: 1 pass (transition set driven end to end).
  - `cosmo-core.live.test.ts`: 11 pass (registry/pack, `skill_read`, native
    gates, estate reads, data-plane health, `ult_sessions_list`, desk read,
    HOST-BOUND `ast_grep`, approval gate refusal, `a2a_discover` unserved
    refusal, dispatch receipts).

## Host prerequisites and changes (with backups)

- Backups:
  - `/etc/nomad.d/wanda.hcl.bak-20261230T211840Z`
  - `/etc/cosmo-nomad.d/cosmo-nomad.hcl.bak-20261230T211840Z`
- Root cause of the recurring data-plane failures: `cosmo-databend` and
  `cosmo-nats` allocations failed every ~5 minutes with exit 137 and a missing
  pause container. The co-located `wanda-nomad` agent shares one Docker daemon
  and its Docker-driver GC removed the `cosmo-nomad` containers as "untracked"
  (`journalctl -u wanda-nomad` showed `removed untracked container` at 21:03,
  21:08, 21:13 UTC).
- Fix: added `container = false` inside the existing
  `plugin "docker" { config { gc { ... } } }` block of both
  `/etc/nomad.d/wanda.hcl` and `/etc/cosmo-nomad.d/cosmo-nomad.hcl`; installed
  `infra/nomad/agent/zz-continuum-harness.hcl` as
  `/etc/cosmo-nomad.d/zz-continuum-harness.hcl` (`driver.allowlist =
  "docker,raw_exec"`, `plugin "raw_exec" { config { enabled = true } }`).
  Both configs validated; `wanda-nomad` and `cosmo-nomad` restarted. Node now
  reports drivers `docker,raw_exec` with `raw_exec true Healthy`.
- Systemd capability drop-in not installed: `cosmo-nomad.service` on this host
  runs as root with the full capability bounding set, so `sudo -n` works
  without it. The drop-in remains documented for hosts that restrict the set.

## Earlier deployment history (2026-12-30, 21:22–23:17 UTC)

These are historical earlier-deployment observations, not the current state.
The current final state is the consolidated section above.

- Previous consolidated deployment (23:17 UTC, superseded by the 23:38 UTC
  state above): `continuum-harness` job v2 alloc `9aa252ca` on node
  `77ab6538`; deployment `f93f3b8a` `successful`; service `127.0.0.1:31685`;
  `/status` flow messages `47` active; Cosmo host job v6 alloc `d28d2a9b` with
  the proof endpoint `http://127.0.0.1:30010/connector/tools/run` (host-mapped
  port `30010`, since replaced as the Nomad host port became dynamic); earlier
  `00acd8d2` / port `29909` were replaced after a stale orphan process held
  port `29909` and caused `EADDRINUSE`; consolidated suite 15 pass, 0 fail, 85
  expect(), 4 files, 123.49s.

- Earlier data-plane state: `cosmo-databend` alloc `5d184ab1`; `cosmo-nats`
  alloc `b7745f0d` (subsequently replaced by alloc `2d584538`, job v3; service
  `172.26.64.21:4222`). At 21:30:25 UTC databend had been running 13m6s and
  nats 14m8s (previously killed every ~5 minutes); Wanda untracked removals
  were `0` since the 21:18:50 UTC agent restart. Database
  `continuum_harness` contains all nine `continuum_*` tables
  (`continuum_graphs`, `continuum_transitions`, `continuum_snapshots`,
  `continuum_receipts`, `continuum_data_products`,
  `continuum_data_contracts`, `continuum_current_streams`,
  `continuum_current_checkpoints`, `continuum_current_seed_caps`); streams
  `CONTINUUM_HARNESS` (`harness.continuum.>`), `CONTINUUM_MACHINES`,
  `KANBANOS_BRIDGE` were present.
- Harness release built with `git archive HEAD` (no clone/worktree) into
  `/data/opt/continuum-harness/releases/8194276e2b76`, symlinked as
  `/data/opt/continuum-harness/current`; `bun install --frozen-lockfile
  --ignore-scripts` installed 268 packages. Job file changes in the receipt
  PR: env adds `HOME=/home/administrator`,
  `HARNESS_CORE_REPO=/home/administrator/src/repos/gsd-pstack`,
  `HARNESS_SWARM_REPO=/home/administrator/src/repos/agent-swarm`, and
  `HARNESS_COSMO_URL=http://127.0.0.1:4000/connector/tools/run`; service uses
  `address_mode = "host"`. (The proof endpoint later moved to the host-mapped
  `http://127.0.0.1:30010/connector/tools/run` after the CNI migration, then
  to the stable tailnet endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`
  with job v3; port `4000` is no longer mapped on the host.)
- First deployment attempt (job version 0, allocs `7132b013`, `0a690bf9`)
  failed at group service setup: `cannot use address_mode="alloc": no
  allocation network status reported`. Fixed by host-mode addressing; job
  version 2 deployed.
- Earlier 21:22 UTC deployment state: alloc `00acd8d2` running on node
  `77ab6538` (later replaced by alloc `9aa252ca`); prestart `install` exit 0;
  log `continuum-harness: listening on http://127.0.0.1:29909`; Nomad service
  `continuum-harness` at `127.0.0.1:29909` (later replaced by
  `127.0.0.1:31685`). Probes at 21:30 UTC: `/health`, `/ready`, `/status` HTTP
  200 with all four boot connections `ok: true` and flow messages `15` (the
  current run shows messages `77`).
- Historical per-suite runs at ~21:30–21:40 UTC were superseded by the
  consolidated run above: `boot-connections` 2 pass; `data-plane` + `engine`
  2 pass total; `cosmo-core` initially 10 pass, 1 fail because live Cosmo host
  release `17e3dbda` (`pr/v29-clean-kata`, deployed independently at 20:58 UTC)
  archived `agentos_fs_list` (`host: unknown or archived tool:
  agentos_fs_list — the kept surface is closed`; harness routing was not at
  fault, host route proven by `durable_status`). The follow-up replaced the
  HOST-BOUND leg with the served HOST-BOUND tool `ast_grep` (bounded_compute;
  inline Elixir `defmodule Foo do\nend\n`, count 1), connector and Cosmo Core
  host transport verified, bringing `cosmo-core` to 11 pass. The
  sudo-dependent `ult_sessions_list` passes as root.

## Stability and rollback

- Current consolidated state (23:38 UTC): harness job v3 alloc `f0b2f06b`
  running on node `77ab6538`; deployment `e620e976` `successful`; service
  `127.0.0.1:21937` (dynamic host port); Cosmo host job v9 alloc `689df609`
  in Kata VM CNI bridge `10.99.0.10:4000`, aligned tailnet endpoint
  `https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run`;
  data-plane allocs `5d184ab1` / `2d584538` running; Wanda untracked removals 0
  since the GC fix.
- No secret values were printed or committed. The temporary 0600 password file
  `/tmp/continuum-live-databend.pass` was created only for the consolidated
  test run and removed after (verified no longer present).
- Rollback: `nomad job stop -address=http://127.0.0.1:5646 continuum-harness`;
  restore the two agent configs from their backups; remove
  `/etc/cosmo-nomad.d/zz-continuum-harness.hcl`; restart agents. Data-plane
  jobs stay untouched.
