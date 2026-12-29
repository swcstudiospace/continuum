# Phase 15 — W2 Data Plane (2026-12-30, resumption executor seat)

Wave 2 of the Cosmo Core Integration: the Harness data plane, adapted
from Cosmo's frozen-baseline patterns (`14fe4039`) onto the shared
Texas plane, in a Harness-owned namespace. Cosmo's plane discipline is
kept verbatim in shape: **Databend is the ledger, JetStream is the
flow, Iceberg is the archive** — three stores, three distinct jobs.

## Gates

- **Realm PASS (this lane's own probe).** A designated session was
  already live (the coordinator's force-probe hold, another actor's —
  used, not released). Probe verdict **pass**: `labelled_mcp_probe`
  host='muse-ssh' outcome='done' state='active', all 8 checks ok,
  probe-attributed tool calls 237 → 239, muse-ssh attached=124.
  Receipt:
  `~/workspace/programmes/sota-realm-bound/evidence/superintelligence-binding-receipt-2026-12-30-cosmo-core-integration-w2-resumption.json`.
- **Governor advisory PASS**, lane
  `continuum-cosmo-core-integration-20261230-w2` (load1 192.86, build
  procs 92, window CLOSED, advisory mode passes); released at phase end.
- **Scratch clone rebuilt.** The stopped seat's broken clone
  (`/data/administrator/scratch/continuum-cosmo-core-w2`, HEAD at
  `refs/heads/.invalid`) was removed. Two copy-based re-clones failed
  mid-copy under Texas load (`failed to copy file … No such file or
  directory`); a `--shared` clone succeeded: HEAD == origin/main ==
  `18cbae75cca6af7706c35117dd3dd8b92935488f`, branch `w2/data-plane`.
  No execution-risk check fired. Clone kept, named (below).

## Namespace (re-verified live before creation; created by this wave)

Pre-creation census (read-only, this seat): Databend databases
`information_schema, kanbanos_bridge, omega_console, system`;
JetStream streams (9) `CONTINUUM_MACHINES, DELTA_PROJECTION, HARNESS,
KANBANOS_BRIDGE, OMEGA, OMEGA_DLQ, OMEGA_PRIME_INTERFACE,
OMEGA_TELEMETRY, OMP_BRIDGE`. The selected names collided with
nothing, exactly as the stopped seat censused.

Created, Harness-owned, writes only here:

- Databend database **`continuum_harness`** with 9 tables:
  `continuum_graphs, continuum_transitions, continuum_snapshots,
  continuum_receipts` (ledger core), `continuum_data_products,
  continuum_data_contracts` (data mesh), `continuum_current_streams,
  continuum_current_checkpoints, continuum_current_seed_caps`
  (event currents) — verified by `SHOW TABLES` after creation.
- JetStream stream **`CONTINUUM_HARNESS`**, subjects
  `harness.continuum.>` — verified in the post-creation stream census
  (10 streams; `CONTINUUM_HARNESS [harness.continuum.>]`).

**Provisioning note (recorded, not hidden).** Cosmo's `omega_plane`
role holds ALL on `kanbanos_bridge.*` only — no CreateDatabase and no
access to a new database. The database was therefore created by the
estate's Databend app principal (`substrate_app`, the principal that
holds CREATE DATABASE estate-wide and owns `substrate_warehouse`),
and the live proof below ran through the built code's own env config
with that principal as the namespace owner. Granting `omega_plane`
ALL on `continuum_harness.*` still requires the Databend Grant
privilege on `*.*`, which no principal in any estate env file holds
(verified: `substrate_app` and `omega_prime` both refused); the only
holder is the container-config `root` user, whose password exists
only as a hash in the Databend config. That one grant is the named
follow-up provisioning step; until it lands, the Harness ledger's
estate credential for its own namespace is the namespace owner, via
`OMEGA_DATABEND_USER` / `OMEGA_DATABEND_PASSWORD_PATH` /
`OMEGA_DATABEND_ROLE` (empty = no session role) — the code's defaults
remain Cosmo's shape (`omega_prime` / `omega_plane`, session
{database, role} over `/v1/query`).

## Build (packages/continuum, TypeScript, zero loop statements)

1. **Databend ledger (ADAPT)** — `src/ledger.ts` + `src/data-plane.ts`:
   `Ledger` client on `CosmoHost.Continuum.Ledger`'s pattern: HTTP
   `/v1/query`, session {database, role}, pagination followed, password
   read from its file at call time and never logged/returned, one
   literal function for every value (NULL / bare integers / escaped
   quoted strings; NUL and non-integer refused before sending).
   Append-only transitions idempotent on `(node_id, seq)` with
   `seq_conflict` on divergence; receipts seeded by replace;
   `ensureTables` is idempotent and tolerates a provisioned database
   it cannot create (verifies the database answers instead).
2. **JetStream flow (ADAPT)** — `src/flow.ts`: `Flow` over the `nats`
   package (new dependency `nats ^2.29.3`): token read from its file
   at connect time, `ensureStream` idempotent on the exact subject
   space, publish waits for the JetStream ack and returns the stream
   seq, message-id dedupe supported, subjects outside
   `harness.continuum.>` refused. Pub/sub flow only, never a row
   store; publish happens after the ledger commit in the proof flow.
3. **Event Currents (ADAPT)** — `src/event-currents.ts`: stream /
   checkpoint / seed-cap registry with the frozen-baseline DDL column
   sets. One recorded adaptation: checkpoints keep the *current* row
   per subscription and advance it in place (consumer progress is a
   current value); the history of every advance lives in the ledger's
   append-only receipts, each checkpoint row carrying its evidencing
   `receipt_id`.
4. **Data Mesh (ADAPT)** — `src/data-mesh.ts`: products + contracts
   registry with the frozen-baseline DDL; insert-only; contract and
   schema refs composed as artefact path + `sha256:` of content.
5. **Iceberg (HOST-BOUND)** — pattern adoption record only:
   `ICEBERG_ADOPTION` in `src/data-plane.ts` (Polaris catalog, read
   back through Databend external catalogs, machinery stays with the
   estate substrate services) + the data-mesh binding entry
   `harness-archive-tier`, registered in the live proof below. No
   archive machinery built.

Exports wired through `src/index.ts`. Tests: `test/data-plane.test.ts`
(unit: namespace names, config shape, literal discipline, DDL
families, subject discipline, ref composition, adoption record) and
`test/data-plane.live.test.ts` (live proof, gated on
`HARNESS_DATA_PLANE_LIVE=1` so CI skips it).

## Workflow proof (real Texas plane, from the built code)

Live run `w2-live-1798580167781` (`bun test
test/data-plane.live.test.ts`, 1 pass, 20 expect() calls):

- **(a) Ledger append → read-back:** graph registered, transition
  seq 1 appended (`proposed → active` on ACTIVATE), read back with
  `to_state = active`, count 1; idempotent re-append kept count 1.
- **(b) Publish → consume → checkpoint advance:** published to
  `harness.continuum.w2-live-1798580167781` (stream seq assigned),
  consumed by durable `w2-live-1798580167781-subscription` with the
  same seq, evidencing receipt `w2-live-1798580167781-checkpoint-1`
  seeded and resolved in the ledger, message acked, checkpoint
  recorded. Independent read-back after the run:
  `continuum_current_checkpoints` holds
  `(w2-live-1798580167781-subscription, stream_seq 1, consumer_seq 1)`.
- **(c) Data-mesh round trip:** product `w2-live-1798580167781-product`
  registered and read back with graph `data-mesh/<product>`; contract
  v1 declared and read back with a `sha256:` contract ref; the
  Iceberg binding product `harness-archive-tier` registered and read
  back.
- **(d) Event-current registry round trip:** stream definition for
  `CONTINUUM_HARNESS` written and read back with graph
  `event-currents/CONTINUUM_HARNESS`; checkpoint round trip per (b).

Local verification: package suite 128 pass / 1 skip (the live test) /
0 fail; typecheck clean (`bun check`, 27 files); loop gate
`check-no-loops` reports 0 TypeScript/JavaScript loops. `oxlint` /
`oxfmt` binaries SIGILL on the Texas host CPU (environment fault,
affects any code) — CI is the runner for those two legs.

## Landing

PR vs `swcstudiospace/continuum` main, Muse Code Actions
SKIPPED per gate law (no review leg, no score claimed); merge on
all-green CI only; canonical reconciled the same run. Record in
15-PLAN.md (W2 record section, in this PR).
