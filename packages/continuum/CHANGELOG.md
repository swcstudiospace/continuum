# Changelog

## [Unreleased]

### Changed

- The phase machine is an XState statechart, each Cosmo node is an actor supervised by its graph, and `Cosmo.node(id)` rebuilds a node from its recorded history. `step`, the transition records and their ids are unchanged.

### Added

- Continuum kernel: loop-free data traversal (`unfold`, `first`, `each`, `forAwait`), the phase driver `drive` and the Graph Phase Continuum machine `step`.
- Wanda (`wanda/index`): effect classes, allow/ask/deny rules, plan mode, closed tool surface and argument-bound receipts.
- Cosmo (`cosmo/index`): tool calls as phase-graph nodes, serializable transition records and their graph projection.
