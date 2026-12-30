# Phase 24 Live Deployment Proof

Date: 2026-12-30 (UTC). Host: `baremetal-jxyc`. Release: `8194276e2b76`
(`main`, PR #60). User authorized deployment and live proof ("Now let's deploy
it and live prove").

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

## Data plane

- `cosmo-databend` alloc `5d184ab1` running; service checks
  `cosmo-databend-meta` and `cosmo-databend-query` healthy; query HTTP
  `127.0.0.1:8000` answers; root login with Nomad variable
  `nomad/jobs/cosmo-databend/credentials` `root_password` works (`SELECT 1`
  succeeded); database `continuum_harness` contains all nine `continuum_*`
  tables (`continuum_graphs`, `continuum_transitions`, `continuum_snapshots`,
  `continuum_receipts`, `continuum_data_products`, `continuum_data_contracts`,
  `continuum_current_streams`, `continuum_current_checkpoints`,
  `continuum_current_seed_caps`).
- `cosmo-nats` alloc `b7745f0d` running; service check healthy; NATS auth with
  `/home/administrator/.omega-host/nats/token` works; streams present:
  `CONTINUUM_HARNESS` (`harness.continuum.>`), `CONTINUUM_MACHINES`,
  `KANBANOS_BRIDGE`.
- Coexistence: since the agent restart at 21:18:50 UTC, `journalctl -u
  wanda-nomad --since "2026-12-30 21:18:50" | grep -ci untracked` is `0`; at
  21:30:25 UTC databend had been running 13m6s and nats 14m8s (previously
  killed every ~5 minutes).

## Harness deployment

- Release built with `git archive HEAD` (no clone/worktree) into
  `/data/opt/continuum-harness/releases/8194276e2b76`, symlinked as
  `/data/opt/continuum-harness/current`; `bun install --frozen-lockfile
  --ignore-scripts` installed 268 packages.
- Job file changes in the receipt PR: env adds `HOME=/home/administrator`,
  `HARNESS_CORE_REPO=/home/administrator/src/repos/gsd-pstack`,
  `HARNESS_SWARM_REPO=/home/administrator/src/repos/agent-swarm`, and
  `HARNESS_COSMO_URL=http://127.0.0.1:4000/connector/tools/run`; service uses
  `address_mode = "host"`.
- First deployment attempt (job version 0, allocs `7132b013`, `0a690bf9`)
  failed at group service setup: `cannot use address_mode="alloc": no
  allocation network status reported`. Fixed by host-mode addressing; job
  version 2 deployed:
  - Deployment `f93f3b8a` status `successful` (1 healthy, 0 unhealthy).
  - Alloc `00acd8d2` running on node `77ab6538`; prestart `install` exit 0;
    `harness` started 21:22:38 UTC; log `continuum-harness: listening on
    http://127.0.0.1:29909`.
  - Nomad service `continuum-harness` at `127.0.0.1:29909`; service check
    `/ready` status `success`.
- Probes at 21:30 UTC: `/health` → HTTP 200 `{"ok":true}`; `/ready` → HTTP 200
  `{"ok":true}`; `/status` → HTTP 200 with `database: continuum_harness`,
  `stream: CONTINUUM_HARNESS`, `subjects: harness.continuum.>`, flow
  `{"messages":15,"subjects":["harness.continuum.>"]}`, and all four boot
  connections `core`, `ultrathink`, `substrate`, `swarm` `ok: true`.

## Live suites

Run with env paths pointing at the deployed data plane (`OMEGA_DATABEND_URL`,
`OMEGA_DATABEND_PASSWORD_PATH`, `OMEGA_NATS_URL`, `OMEGA_NATS_TOKEN_PATH`,
`HARNESS_CORE_REPO`, `HARNESS_SWARM_REPO`, `HARNESS_COSMO_URL`, `HOME`; no
secret values in env):

- `packages/continuum/test/boot-connections.live.test.ts` (as root; the agent
  shell has `NoNewPrivs=1`, which blocks setuid `sudo` inside Bun children):
  2 pass, 0 fail (7.24s).
- `packages/continuum/test/data-plane.live.test.ts`: pass.
- `packages/continuum/test/engine.live.test.ts`: pass (2 pass total across
  data-plane + engine in 34.85s).
- `packages/continuum/test/cosmo-core.live.test.ts` (as root from the
  checkout): **11 pass, 0 fail** (28 expect, 100.39s). Initial run was 10
  pass, 1 fail (95.83s)
  because the live Cosmo host release `17e3dbda` (`pr/v29-clean-kata`,
  deployed independently at 20:58 UTC) archived `agentos_fs_list` (`host:
  unknown or archived tool: agentos_fs_list — the kept surface is closed`);
  harness routing was not at fault (host route proven by `durable_status`).
  Follow-up on 2026-12-30 replaced the HOST-BOUND leg with the currently
  served HOST-BOUND tool `ast_grep` (bounded_compute; inline Elixir
  `defmodule Foo do\nend\n`, count 1); connector and Cosmo Core host
  transport verified, and the suite is now fully green. Passing legs:
  registry/pack byte-for-byte, `skill_read`, native gate trio
  (`qua_gates_run` legs loop/types), estate reads, data-plane health,
  connection route `ult_sessions_list`, host route `durable_status`
  (`route: host`), HOST-BOUND `ast_grep`, approval gate refusal,
  prepared-name honesty, dispatch receipts. Running the suite as
  `administrator` in the agent shell required root for `sudo`-dependent
  `ult_sessions_list`; the root run passes that leg.

## Stability and rollback

- At 21:30:25 UTC: harness alloc `00acd8d2` running 7m50s; deployment
  `successful`; data-plane allocs running 13m/14m; Wanda untracked removals 0.
- No secret values were printed or committed. The temporary 0600 password file
  `/tmp/continuum-live-databend.pass` was created only for the test run and
  removed after.
- Rollback: `nomad job stop -address=http://127.0.0.1:5646 continuum-harness`;
  restore the two agent configs from their backups; remove
  `/etc/cosmo-nomad.d/zz-continuum-harness.hcl`; restart agents. Data-plane
  jobs stay untouched.
