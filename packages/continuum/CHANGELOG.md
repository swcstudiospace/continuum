# Changelog

## [Unreleased]

### Changed

- The phase machine is an XState statechart, each Cosmo node is an actor supervised by its graph, and `Cosmo.node(id)` rebuilds a node from its recorded history. `step`, the transition records and their ids are unchanged.

### Fixed

- Harness `/ready` now probes the live Cosmo host connector endpoint (`GET /connector/tools`) alongside ledger and flow, failing closed with `cosmo_host_unavailable` (or a combined reason) when that endpoint is unreachable, unauthorized or stale, so endpoint migrations are caught automatically. Host tool calls now reject stale non-JSON or HTTP error responses instead of treating an HTML/404 body as success.

### Added

- Continuum kernel: loop-free data traversal (`unfold`, `first`, `each`, `forAwait`), the phase driver `drive` and the Graph Phase Continuum machine `step`.
- Wanda (`wanda/index`): effect classes, allow/ask/deny rules, plan mode, closed tool surface and argument-bound receipts.
- Cosmo (`cosmo/index`): tool calls as phase-graph nodes, serializable transition records and their graph projection.
