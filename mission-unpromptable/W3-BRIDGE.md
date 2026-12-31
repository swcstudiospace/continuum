# W3 — Cosmo continuum bridge: relay runbook

How the SI engine host on Texas is wired to the estate continuum plane
(Databend ledger + JetStream bus), what is proven, and what blocks the
last leg. Full evidence: the programme's `W3-RECEIPT.md` (2026-12-31).

## Relay environment

The engine's relay exists only when `SI_DATABEND_URL` or `SI_NATS_URL`
is set as the host starts (`Superintelligence.Outbox`). The estate
wiring lives in a host-side env file on Texas:

- Path: `/data/administrator/si-relay/si-relay.env` (mode 0600).
- Keys (values stay in the file; never commit them):
  - `SI_DATABEND_URL=http://127.0.0.1:8000`
  - `SI_DATABEND_USER=omega_prime` — password sourced host-side from
    `~/.omega-bridge/databend-omega.pass`
  - `SI_DATABEND_ROLE=omega_plane`
  - `SI_DATABEND_DATABASE=kanbanos_bridge`
  - `SI_NATS_URL=nats://127.0.0.1:4422`
  - `SI_NATS_TOKEN` — sourced host-side from
    `/etc/omega-plane-nats/nats-server.conf`

Notes that cost time to learn:

- The substrate env's Databend user does not exist on the estate
  Databend (`UnknownUser`, code 2201), and its port-18000 URL is a
  container-side route. The estate principal is `omega_prime`.
- `omega_plane` cannot create databases (error 1063, CreateDatabase
  privilege) — the same constraint Core Integration recorded for
  `continuum_harness`. The engine's ledger tables are the estate
  continuum tables by origin (`priv/migrations/0001_continuum.sql`
  matches `kanbanos_bridge.continuum_*` column-for-column), so the
  bridge targets the shared estate ledger database. A dedicated
  `superintelligence` database is a Databend root act away and then a
  one-line env change.

## Bring-up

```sh
# 1. Apply the engine ledger migration to the estate ledger (idempotent)
set -a; . /data/administrator/si-relay/si-relay.env; set +a
<release>/bin/superintelligence eval "Superintelligence.Release.migrate()"
# → Applied 0001_continuum.sql. / migrate: :ok
#    (kanbanos_bridge.schema_migrations records the version)

# 2. Boot the host with the relay env (or let the spike adapter's CLI
#    boot the gateway with the env in force)
SI_DATA_DIR=<host-data> SI_CORE_BIN=<si-core> <release>/bin/superintelligence daemon

# 3. Run a mission (spike harness)
cd examples/mission-unpromptable   # in si/flue
set -a; . /data/administrator/si-relay/si-relay.env; set +a
SI_ENGINE_BIN=<release>/bin/superintelligence SI_CORE_BIN=<si-core> \
  node scripts/run-mission.mjs
```

Proven 2026-12-31: migration applied (`schema_migrations` row at
06:00:07Z); M-001 PASS against the relay-configured host in both
boot shapes (sessions `mip-f4bdb8ac-…`, `mip-5dddcc37-…`).

## Known blockers

**B-1 — stream declaration conflict (bus leg).** The bus declares
`CONTINUUM_MACHINES` on every connect with `max_bytes` 1 GiB and
subjects `continuum.machine.>`, `continuum.graph.>`. The estate stream
already exists with `max_bytes` -1 (unlimited) and subjects
`continuum.>`, `fabric.>`, on a JetStream capped at 2 GiB storage
(~1.19 GiB reserved). Declaration is rejected: JetStream error 10047
("insufficient storage resources available"). The bus therefore never
connects and the outbox's coupled store+publish relay cannot advance.
Fixes: (a) engine adopts an existing stream (declare-if-absent in
`bus.ex`) + release rebuild; or (b) estate stream/JetStream
reconfiguration. `SI_COMMANDS` does not exist yet; its declaration is
unproblematic once the bus connects.

**B-2 — dedicated database.** Creating `superintelligence` + granting
`omega_plane` is a Databend root act (see above). Non-blocking.

**F-1 — `si run` is local.** `si run` is transport-free, one-shot local
execution (per-session SQLite under the CLI's cache); it does not
create host continuum sessions, so mission journals do not reach the
outbox. Hosting mission sessions on the BEAM host is the bridge's
remaining build step after B-1.
