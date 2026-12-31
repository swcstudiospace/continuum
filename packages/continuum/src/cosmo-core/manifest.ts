/** GENERATED — do not edit by hand.
 *
 * The Cosmo core port manifest as data: every tool of Cosmo's frozen
 * roster (130, baseline `14fe4039`), its census classification
 * (PORTABLE / ADAPT / HOST-BOUND), its W5 route (native / connection /
 * host) with the basis for that route, the host's approval-required
 * set (38, from `KeptTools.approval_required_tools()` at the frozen
 * baseline), and whether the current production release serves it
 * (105 served / 25 prepared — the connector record of 2026-12-30).
 * Regenerate: scripts/generate-cosmo-core.ts (manifest leg).
 */

export interface CosmoToolEntry {
	readonly name: string;
	readonly group: string;
	readonly hostHome: string;
	readonly classification: "PORTABLE" | "ADAPT" | "HOST-BOUND";
	readonly reason: string;
	readonly route: "native" | "connection" | "host";
	readonly routeBasis: string;
	readonly surface?: string;
	readonly approvalRequired: boolean;
	readonly hostServed: boolean;
	readonly flipProof?: string;
}

export interface CosmoSkillGroup {
	readonly group: string;
	readonly count: number;
	readonly path: string;
	readonly classification: string;
	readonly wave: string;
	readonly reason: string;
}

export interface CosmoSubsystem {
	readonly name: string;
	readonly classification: string;
	readonly wave: string;
	readonly reason: string;
}

export interface CosmoCoreManifest {
	readonly frozenBaseline: string;
	readonly generatedFrom: string;
	readonly tools: readonly CosmoToolEntry[];
	readonly skillGroups: readonly CosmoSkillGroup[];
	readonly subsystems: readonly CosmoSubsystem[];
}

export const COSMO_CORE_MANIFEST: CosmoCoreManifest = {
	frozenBaseline: "14fe4039acca1a6cf86ae14a232fc3709b18bfa0",
	generatedFrom:
		".planning/phases/15-cosmo-core-integration/15-PORT-MANIFEST.json (W1 census) + KeptTools @approval_required at the frozen baseline + the connector served/prepared record of 2026-12-30",
	tools: [
		{
			name: "qua_gates_run",
			group: "gate_trio",
			hostHome: "CosmoHost.KeptTools (gate runner over the host tree)",
			classification: "ADAPT",
			reason: "Gate semantics port; the runner must execute the Harness's own gates, not Cosmo's tree",
			route: "native",
			routeBasis:
				"Gate semantics port: the runner executes the Harness's own gates (loop gate, package typecheck, package tests), not Cosmo's tree.",
			approvalRequired: false,
			hostServed: true,
			surface: "gates",
		},
		{
			name: "qua_secret_scan",
			group: "gate_trio",
			hostHome: "CosmoHost.KeptTools (gate runner over the host tree)",
			classification: "ADAPT",
			reason: "Gate semantics port; the runner must execute the Harness's own gates, not Cosmo's tree",
			route: "native",
			routeBasis: "Gate semantics port: secret-shape scan over the Harness tree.",
			approvalRequired: false,
			hostServed: true,
			surface: "gates",
		},
		{
			name: "qua_supply_chain_check",
			group: "gate_trio",
			hostHome: "CosmoHost.KeptTools (gate runner over the host tree)",
			classification: "ADAPT",
			reason: "Gate semantics port; the runner must execute the Harness's own gates, not Cosmo's tree",
			route: "native",
			routeBasis:
				"Gate semantics port: supply-chain check over the Harness package set (lockfile presence, non-registry specifiers).",
			approvalRequired: false,
			hostServed: true,
			surface: "gates",
		},
		{
			name: "lead_roster_status",
			group: "desk_reads",
			hostHome: "CosmoHost.KeptTools / desk legs",
			classification: "PORTABLE",
			reason: "Desk reads are data operations over roster/ledger/schedule state",
			route: "native",
			routeBasis:
				"Desk read over the Harness's own roster state: the W3 boot connections + W2 data plane namespace.",
			approvalRequired: false,
			hostServed: true,
			surface: "desk",
		},
		{
			name: "lead_doctor",
			group: "desk_reads",
			hostHome: "CosmoHost.KeptTools / desk legs",
			classification: "PORTABLE",
			reason: "Desk reads are data operations over roster/ledger/schedule state",
			route: "native",
			routeBasis:
				"Desk read: Harness-side health checks over the registry, the ported pack's integrity, and the data plane.",
			approvalRequired: false,
			hostServed: true,
			surface: "desk",
		},
		{
			name: "lead_brief",
			group: "desk_reads",
			hostHome: "CosmoHost.KeptTools / desk legs",
			classification: "PORTABLE",
			reason: "Desk reads are data operations over roster/ledger/schedule state",
			route: "native",
			routeBasis: "Desk read composed from the Harness roster + doctor state.",
			approvalRequired: false,
			hostServed: true,
			surface: "desk",
		},
		{
			name: "lead_receipt_check",
			group: "desk_reads",
			hostHome: "CosmoHost.KeptTools / desk legs",
			classification: "PORTABLE",
			reason: "Desk reads are data operations over roster/ledger/schedule state",
			route: "native",
			routeBasis:
				"Desk read over the W2 ledger's continuum_receipts — the Harness's own receipt store, where this dispatch records its calls.",
			approvalRequired: false,
			hostServed: true,
			surface: "desk",
		},
		{
			name: "omega_capacity",
			group: "desk_reads",
			hostHome: "CosmoHost.KeptTools / desk legs",
			classification: "PORTABLE",
			reason: "Desk reads are data operations over roster/ledger/schedule state",
			route: "host",
			routeBasis: "Host surface: fleet/capacity state lives host-side.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "durable_status",
			group: "desk_reads",
			hostHome: "CosmoHost.KeptTools / desk legs",
			classification: "PORTABLE",
			reason: "Desk reads are data operations over roster/ledger/schedule state",
			route: "host",
			routeBasis: "Host surface: scheduler/durability state lives host-side.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "cron_jobs_list",
			group: "desk_reads",
			hostHome: "CosmoHost.KeptTools / desk legs",
			classification: "PORTABLE",
			reason: "Desk reads are data operations over roster/ledger/schedule state",
			route: "host",
			routeBasis: "Host surface: the scheduler's job state lives host-side.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "ult_status",
			group: "ult_reads",
			hostHome: "CosmoHost.Connections.Ultrathink",
			classification: "ADAPT",
			reason: "Reads ride the Ultrathink connection built in W3",
			route: "host",
			routeBasis:
				"Host surface: the host's ult reads aggregate the Ultrathink connection; only `ultrathink_sessions` has a confirmed direct MCP tool name (W3), so this read rides the host's ult surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "ult_ship_assess",
			group: "ult_reads",
			hostHome: "CosmoHost.Connections.Ultrathink",
			classification: "ADAPT",
			reason: "Reads ride the Ultrathink connection built in W3",
			route: "host",
			routeBasis:
				"Host surface: the host's ult reads aggregate the Ultrathink connection; only `ultrathink_sessions` has a confirmed direct MCP tool name (W3), so this read rides the host's ult surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "ult_sessions_list",
			group: "ult_reads",
			hostHome: "CosmoHost.Connections.Ultrathink",
			classification: "ADAPT",
			reason: "Reads ride the Ultrathink connection built in W3",
			route: "connection",
			routeBasis:
				"Rides the Ultrathink connection (W3): the MCP's confirmed `ultrathink_sessions` tool over the W3 mTLS pipeline shape.",
			approvalRequired: false,
			hostServed: true,
			surface: "ultrathink",
		},
		{
			name: "ult_session_get",
			group: "ult_reads",
			hostHome: "CosmoHost.Connections.Ultrathink",
			classification: "ADAPT",
			reason: "Reads ride the Ultrathink connection built in W3",
			route: "host",
			routeBasis:
				"Host surface: the host's ult reads aggregate the Ultrathink connection; only `ultrathink_sessions` has a confirmed direct MCP tool name (W3), so this read rides the host's ult surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "skill_read",
			group: "bounded_actions",
			hostHome: "CosmoHost.ToolPacks / Forge / Dispatch (Session Provider seam)",
			classification: "ADAPT",
			reason:
				"skill_read is data-portable; forge_run and dispatch adapt to the Harness forge and the Session Provider seam",
			route: "native",
			routeBasis: "The skills pack ports as data (W5); reading it is a native data operation over the ported pack.",
			approvalRequired: false,
			hostServed: true,
			surface: "pack",
		},
		{
			name: "forge_run",
			group: "bounded_actions",
			hostHome: "CosmoHost.ToolPacks / Forge / Dispatch (Session Provider seam)",
			classification: "ADAPT",
			reason:
				"skill_read is data-portable; forge_run and dispatch adapt to the Harness forge and the Session Provider seam",
			route: "host",
			routeBasis:
				"Host surface: CosmoHost.Forge is the forge (ADAPT subsystem); the Harness consumes its served surface in W5. Native forge wiring is FLIP-PROOF for W7.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native wiring (Session Provider seam / Harness forge surface) lands with the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "dispatch",
			group: "bounded_actions",
			hostHome: "CosmoHost.ToolPacks / Forge / Dispatch (Session Provider seam)",
			classification: "ADAPT",
			reason:
				"skill_read is data-portable; forge_run and dispatch adapt to the Harness forge and the Session Provider seam",
			route: "host",
			routeBasis:
				"Host surface in W5: the Session Provider seam (phase 14, the claude-session provider) is dispatch's Harness home; native seam wiring is FLIP-PROOF for W7.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native wiring (Session Provider seam / Harness forge surface) lands with the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "lead_docs_search",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lead_ownership_resolve",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lead_event_emit",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "lead_render_prompt",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lead_intake_next",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "lead_intake_ack",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "lead_graph_register",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "lead_graph_state",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "lead_bus_start",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "lead_bus_wait",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "sys_index_query",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "sys_events_query",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "sys_cache",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "sys_contract_propose",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "sys_design_artifact_get",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "qua_receipt_approve",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "qua_contract_ack",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "qua_contract_ack_status",
			group: "desk_core",
			hostHome: "CosmoHost.DeskCore",
			classification: "PORTABLE",
			reason: "Desk-core tools are file/ledger data operations with approval semantics carried as data",
			route: "host",
			routeBasis:
				"Host surface: desk-core state lives with the host desk; its approval semantics are carried in this registry as data and enforced by the dispatch gate.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "cron_job_create",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis:
				"Host surface: scheduler writes ride the host's admitted scheduler surface in W5; approval gate enforced in this registry.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "cron_job_remove",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis:
				"Host surface: scheduler writes ride the host's admitted scheduler surface in W5; approval gate enforced in this registry.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "ult_track_complete",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis: "Host surface: rides the host's ult surface in W5; approval gate enforced in this registry.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "ult_session_mark",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis: "Host surface: rides the host's ult surface in W5; approval gate enforced in this registry.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "substrate_graph_claim",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis:
				"Host surface: graph writes ride the host's admitted surface in W5 (the W3 substrate connection carries planning reads); approval gate enforced in this registry.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "substrate_graph_release",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis:
				"Host surface: graph writes ride the host's admitted surface in W5 (the W3 substrate connection carries planning reads); approval gate enforced in this registry.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "substrate_graph_complete",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis:
				"Host surface: graph writes ride the host's admitted surface in W5 (the W3 substrate connection carries planning reads); approval gate enforced in this registry.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "substrate_graph_heartbeat",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "host",
			routeBasis:
				"Host surface: graph writes ride the host's admitted surface in W5 (the W3 substrate connection carries planning reads).",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "infra_db_health",
			group: "state_writes",
			hostHome: "CosmoHost.StateWrites",
			classification: "ADAPT",
			reason: "Writes ride the W3 connections (Ultrathink, Substrate) and the Harness scheduler",
			route: "native",
			routeBasis:
				"The Harness's database is its W2 data plane; health is a native SELECT 1 over the continuum_harness namespace.",
			approvalRequired: false,
			hostServed: true,
			surface: "data-plane",
		},
		{
			name: "ast_grep",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "ast_edit",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "checkpoint",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "substrate_solana_anchor_construct",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "substrate_solana_anchor_verify",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "mob_artifact_size_delta",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "mob_lint_baseline_diff",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "mob_entitlements_diff",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "mob_review_risk_check",
			group: "bounded_compute",
			hostHome: "CosmoHost.BoundedCompute (Rust NIF vessel)",
			classification: "HOST-BOUND",
			reason:
				"Served from the Rust NIF vessel; the Harness consumes the surface, it does not re-host the NIFs in W5",
			route: "host",
			routeBasis:
				"Host surface: served from the Rust NIF vessel, which stays host-side (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lsp_diagnostics",
			group: "lsp_tools",
			hostHome: "CosmoHost LSP broker",
			classification: "ADAPT",
			reason: "Broker pattern adapts to the Harness's native TypeScript language services",
			route: "native",
			routeBasis:
				"Native: served by the continuum-native LSP client in this package (src/cosmo-core/lsp-client.ts), which spawns typescript-language-server over stdio — TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2), so the client spawns a server rather than embedding one (FLIP-PROOF row 5).",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lsp_definition",
			group: "lsp_tools",
			hostHome: "CosmoHost LSP broker",
			classification: "ADAPT",
			reason: "Broker pattern adapts to the Harness's native TypeScript language services",
			route: "native",
			routeBasis:
				"Native: served by the continuum-native LSP client in this package (src/cosmo-core/lsp-client.ts), which spawns typescript-language-server over stdio — TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2), so the client spawns a server rather than embedding one (FLIP-PROOF row 5).",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lsp_references",
			group: "lsp_tools",
			hostHome: "CosmoHost LSP broker",
			classification: "ADAPT",
			reason: "Broker pattern adapts to the Harness's native TypeScript language services",
			route: "native",
			routeBasis:
				"Native: served by the continuum-native LSP client in this package (src/cosmo-core/lsp-client.ts), which spawns typescript-language-server over stdio — TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2), so the client spawns a server rather than embedding one (FLIP-PROOF row 5).",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lsp_hover",
			group: "lsp_tools",
			hostHome: "CosmoHost LSP broker",
			classification: "ADAPT",
			reason: "Broker pattern adapts to the Harness's native TypeScript language services",
			route: "native",
			routeBasis:
				"Native: served by the continuum-native LSP client in this package (src/cosmo-core/lsp-client.ts), which spawns typescript-language-server over stdio — TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2), so the client spawns a server rather than embedding one (FLIP-PROOF row 5).",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lsp_symbols",
			group: "lsp_tools",
			hostHome: "CosmoHost LSP broker",
			classification: "ADAPT",
			reason: "Broker pattern adapts to the Harness's native TypeScript language services",
			route: "native",
			routeBasis:
				"Native: served by the continuum-native LSP client in this package (src/cosmo-core/lsp-client.ts), which spawns typescript-language-server over stdio — TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2), so the client spawns a server rather than embedding one (FLIP-PROOF row 5).",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "lsp_status",
			group: "lsp_tools",
			hostHome: "CosmoHost LSP broker",
			classification: "ADAPT",
			reason: "Broker pattern adapts to the Harness's native TypeScript language services",
			route: "native",
			routeBasis:
				"Native: served by the continuum-native LSP client in this package (src/cosmo-core/lsp-client.ts), which spawns typescript-language-server over stdio — TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2), so the client spawns a server rather than embedding one (FLIP-PROOF row 5).",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "sys_lsp_diagnostics",
			group: "lsp_tools",
			hostHome: "CosmoHost LSP broker",
			classification: "ADAPT",
			reason: "Broker pattern adapts to the Harness's native TypeScript language services",
			route: "native",
			routeBasis:
				"Native: served by the continuum-native LSP client in this package (src/cosmo-core/lsp-client.ts), which spawns typescript-language-server over stdio — TypeScript 7 exposes no embeddable LanguageService API (verified at build: `createLanguageService` is undefined on typescript@7.0.2), so the client spawns a server rather than embedding one (FLIP-PROOF row 5).",
			approvalRequired: false,
			hostServed: false,
		},
		{
			name: "book_title_register",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_title_get",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_asset_ingest",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_asset_list",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_profile_list",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_render_personalised",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_render_catalogue",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_preflight_get",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_colouring_assemble",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_order_intake",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_order_get",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_fulfil_plan",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_fulfil_submit",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: true,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_catalogue_sync",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "book_status",
			group: "books",
			hostHome: "CosmoHost.Books.* (native books_compose for renders)",
			classification: "ADAPT",
			reason:
				"Tool logic ports; native compose renders stay behind the Books native surface; fulfil stays paper-gated",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_candidate_add",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_candidate_list",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_candidate_get",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_margin_evaluate",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_margin_get",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_provenance_record",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_provenance_get",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_gate_check",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_compliance_check",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_listing_draft",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_listing_validate",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_listing_submit",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: true,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_tags_set",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_tags_query",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_upsell_plan",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_upsell_get",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_keepa_get",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_fees_estimate",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "store_status",
			group: "storefront",
			hostHome: "CosmoHost.Storefront.* (Connections.Keepa / SpApi)",
			classification: "ADAPT",
			reason: "Tool logic ports; Keepa/SP-API credentials and connections adapt in W3/W5",
			route: "host",
			routeBasis:
				"Host surface: the tool logic's state lives in the host application's ledger (the cosmo_host application is HOST-BOUND by census); the Harness consumes the served surface. A native re-host is a W7 deployment decision.",
			approvalRequired: false,
			hostServed: true,
			flipProof:
				"Native re-host decision (the host application's ledger state) is taken at the W7 deployment step; W5 proves the served surface through the port.",
		},
		{
			name: "agentos_fs_list",
			group: "agentos",
			hostHome: "CosmoHost.AgentOS (Rust cosmo_executor / cosmo_agentos_port)",
			classification: "HOST-BOUND",
			reason: "Executor is the Rust cosmo_executor/agentos_port native; Harness consumes it as a host surface",
			route: "host",
			routeBasis:
				"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "agentos_fs_read",
			group: "agentos",
			hostHome: "CosmoHost.AgentOS (Rust cosmo_executor / cosmo_agentos_port)",
			classification: "HOST-BOUND",
			reason: "Executor is the Rust cosmo_executor/agentos_port native; Harness consumes it as a host surface",
			route: "host",
			routeBasis:
				"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "agentos_fs_stat",
			group: "agentos",
			hostHome: "CosmoHost.AgentOS (Rust cosmo_executor / cosmo_agentos_port)",
			classification: "HOST-BOUND",
			reason: "Executor is the Rust cosmo_executor/agentos_port native; Harness consumes it as a host surface",
			route: "host",
			routeBasis:
				"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: false,
			hostServed: true,
		},
		{
			name: "agentos_fs_write",
			group: "agentos",
			hostHome: "CosmoHost.AgentOS (Rust cosmo_executor / cosmo_agentos_port)",
			classification: "HOST-BOUND",
			reason: "Executor is the Rust cosmo_executor/agentos_port native; Harness consumes it as a host surface",
			route: "host",
			routeBasis:
				"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "agentos_fs_move",
			group: "agentos",
			hostHome: "CosmoHost.AgentOS (Rust cosmo_executor / cosmo_agentos_port)",
			classification: "HOST-BOUND",
			reason: "Executor is the Rust cosmo_executor/agentos_port native; Harness consumes it as a host surface",
			route: "host",
			routeBasis:
				"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "agentos_fs_remove",
			group: "agentos",
			hostHome: "CosmoHost.AgentOS (Rust cosmo_executor / cosmo_agentos_port)",
			classification: "HOST-BOUND",
			reason: "Executor is the Rust cosmo_executor/agentos_port native; Harness consumes it as a host surface",
			route: "host",
			routeBasis:
				"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "agentos_exec",
			group: "agentos",
			hostHome: "CosmoHost.AgentOS (Rust cosmo_executor / cosmo_agentos_port)",
			classification: "HOST-BOUND",
			reason: "Executor is the Rust cosmo_executor/agentos_port native; Harness consumes it as a host surface",
			route: "host",
			routeBasis:
				"Host surface: the executor is the Rust cosmo_executor/agentos_port native (HOST-BOUND by census); the Harness consumes the surface.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "web_fetch",
			group: "web",
			hostHome: "CosmoHost.Web",
			classification: "PORTABLE",
			reason: "Fetch/extract/search are transport-level data operations",
			route: "native",
			routeBasis: "Transport-level data operation; native fetch in the Harness.",
			approvalRequired: false,
			hostServed: true,
			surface: "web",
		},
		{
			name: "web_extract",
			group: "web",
			hostHome: "CosmoHost.Web",
			classification: "PORTABLE",
			reason: "Fetch/extract/search are transport-level data operations",
			route: "native",
			routeBasis: "Transport-level data operation; native fetch + extraction in the Harness.",
			approvalRequired: false,
			hostServed: true,
			surface: "web",
		},
		{
			name: "web_search",
			group: "web",
			hostHome: "CosmoHost.Web",
			classification: "PORTABLE",
			reason: "Fetch/extract/search are transport-level data operations",
			route: "native",
			routeBasis:
				"Native structured refusal: no search backend is configured for the Harness — the same refused-by-configuration posture the host surface carries today. Recorded, never faked.",
			approvalRequired: false,
			hostServed: true,
			surface: "web",
		},
		{
			name: "mcp_call",
			group: "mcp",
			hostHome: "CosmoHost.McpCall",
			classification: "ADAPT",
			reason: "MCP client call adapts to the Harness's MCP client surface",
			route: "connection",
			routeBasis:
				"MCP client call adapted to the Harness's connection surface (ultrathink/substrate MCP transports from W3). Approval-gated, as on the host.",
			approvalRequired: true,
			hostServed: true,
			surface: "mcp",
		},
		{
			name: "mcp_tools",
			group: "mcp",
			hostHome: "CosmoHost.McpCall",
			classification: "ADAPT",
			reason: "MCP client call adapts to the Harness's MCP client surface",
			route: "connection",
			routeBasis:
				"MCP tool listing adapted to the Harness's connection surface. Approval-gated, as on the host. Not served by the current host release — the port makes it live in the Harness.",
			approvalRequired: true,
			hostServed: false,
			surface: "mcp",
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "dap_stop",
			group: "dap",
			hostHome: "CosmoHost.DapStop",
			classification: "ADAPT",
			reason: "Debug-adapter stop adapts to the Harness debugger surface",
			route: "host",
			routeBasis: "Host surface: the Harness debugger surface is the host's in W5. Approval-gated, as on the host.",
			approvalRequired: true,
			hostServed: true,
		},
		{
			name: "web_preview_check",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: false,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "web_vercel_deployments",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: false,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "infra_railway_status",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: false,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "infra_railway_logs",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: false,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "infra_railway_variable_names",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: false,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "infra_tailscale_status",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "native",
			routeBasis:
				"Estate ops read: native `tailscale status --json` on the Harness host. Not served by the current host release — the port makes it live in the Harness.",
			approvalRequired: false,
			hostServed: false,
			surface: "estate-cli",
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "infra_vps_units",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "native",
			routeBasis:
				"Estate ops read: native unit listing on the Harness host. Not served by the current host release — the port makes it live in the Harness.",
			approvalRequired: false,
			hostServed: false,
			surface: "estate-cli",
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "web_vercel_promote",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "web_vercel_rollback",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "infra_railway_redeploy",
			group: "ops",
			hostHome: "CosmoHost.EstateOps / Connections",
			classification: "ADAPT",
			reason: "Estate ops reads/writes adapt to the estate APIs from the Harness host",
			route: "host",
			routeBasis:
				"Host surface: estate ops via the host's admitted surface. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "skill_view",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "native",
			routeBasis:
				"Authoring reads operate on skills-as-data, which ports as data; native over the ported pack. Not served by the current host release — the port makes it live in the Harness.",
			approvalRequired: false,
			hostServed: false,
			surface: "pack",
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "harness_get",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "native",
			routeBasis:
				"Authoring reads operate on skills-as-data, which ports as data; native over the ported pack. Not served by the current host release — the port makes it live in the Harness.",
			approvalRequired: false,
			hostServed: false,
			surface: "pack",
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "harness_list",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "native",
			routeBasis:
				"Authoring reads operate on skills-as-data, which ports as data; native over the ported pack index. Not served by the current host release — the port makes it live in the Harness.",
			approvalRequired: false,
			hostServed: false,
			surface: "pack",
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "skill_manage",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "host",
			routeBasis:
				"Host surface: authoring writes belong to the host's canonical pack until the release flip; reads are native over the ported pack. The writes are not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "manage_skill",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "host",
			routeBasis:
				"Host surface: authoring writes belong to the host's canonical pack until the release flip; reads are native over the ported pack. The writes are not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "harness_upsert",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "host",
			routeBasis:
				"Host surface: authoring writes belong to the host's canonical pack until the release flip; reads are native over the ported pack. The writes are not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "harness_delete",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "host",
			routeBasis:
				"Host surface: authoring writes belong to the host's canonical pack until the release flip; reads are native over the ported pack. The writes are not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "harness_refine",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "host",
			routeBasis:
				"Host surface: authoring writes belong to the host's canonical pack until the release flip; reads are native over the ported pack. The writes are not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "harness_rollback",
			group: "authoring",
			hostHome: "CosmoHost skill/harness authoring surface",
			classification: "PORTABLE",
			reason: "Skill/harness authoring operates on skills-as-data, which ports as data",
			route: "host",
			routeBasis:
				"Host surface: authoring writes belong to the host's canonical pack until the release flip; reads are native over the ported pack. The writes are not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "a2a_discover",
			group: "a2a",
			hostHome: "CosmoHost.A2a",
			classification: "ADAPT",
			reason: "A2A peer protocol adapts to the Harness's agent surfaces",
			route: "host",
			routeBasis:
				"Host surface: no A2A peer surface exists in the Harness yet. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: false,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "a2a_task",
			group: "a2a",
			hostHome: "CosmoHost.A2a",
			classification: "ADAPT",
			reason: "A2A peer protocol adapts to the Harness's agent surfaces",
			route: "host",
			routeBasis:
				"Host surface: no A2A peer surface exists in the Harness yet. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: false,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "a2a_send",
			group: "a2a",
			hostHome: "CosmoHost.A2a",
			classification: "ADAPT",
			reason: "A2A peer protocol adapts to the Harness's agent surfaces",
			route: "host",
			routeBasis:
				"Host surface: no A2A peer surface exists in the Harness yet. Not served by the current host release (prepared) — live proof is FLIP-PROOF.",
			approvalRequired: true,
			hostServed: false,
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
		{
			name: "app_tools_load",
			group: "pack_machinery",
			hostHome: "CosmoHost.ToolPacks",
			classification: "ADAPT",
			reason: "Dynamic tool-pack mounting adapts to the Harness tool registry",
			route: "native",
			routeBasis:
				"Dynamic tool-pack mounting adapts to the Harness tool registry — this registry. Approval-gated, as on the host.",
			approvalRequired: true,
			hostServed: false,
			surface: "registry",
			flipProof:
				"Not served by the current production release (prepared on Cosmo main); live proof lands with the release flip in W7's closing package.",
		},
	],
	skillGroups: [
		{
			group: "books",
			count: 1,
			path: "cosmo_host/priv/skills/books/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "commands",
			count: 19,
			path: "cosmo_host/priv/skills/commands/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "core",
			count: 33,
			path: "cosmo_host/priv/skills/core/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "evot",
			count: 4,
			path: "cosmo_host/priv/skills/evot/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "hermes",
			count: 183,
			path: "cosmo_host/priv/skills/hermes/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "omp",
			count: 18,
			path: "cosmo_host/priv/skills/omp/",
			classification: "ADAPT",
			wave: "W5",
			reason: "Omp-derived group: ported as data, visual/pattern provenance reviewed in W6",
		},
		{
			group: "prime-agent",
			count: 17,
			path: "cosmo_host/priv/skills/prime-agent/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "prompts",
			count: 2,
			path: "cosmo_host/priv/skills/prompts/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "quantum-rainforest",
			count: 30,
			path: "cosmo_host/priv/skills/quantum-rainforest/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "redteam",
			count: 47,
			path: "cosmo_host/priv/skills/redteam/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "roster",
			count: 1,
			path: "cosmo_host/priv/skills/roster/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "storefront",
			count: 1,
			path: "cosmo_host/priv/skills/storefront/",
			classification: "PORTABLE",
			wave: "W5",
			reason: "SKILL.json XML-tagged data; ports as data unchanged",
		},
		{
			group: "trading",
			count: 7,
			path: "cosmo_host/priv/skills/trading/",
			classification: "ADAPT",
			wave: "W5",
			reason: "Paper-mode constraints travel with the skill data",
		},
	],
	subsystems: [
		{
			name: "cosmo_host Phoenix/Elixir application (273 .ex files under cosmo_host/lib)",
			classification: "HOST-BOUND",
			wave: "W5",
			reason: "The host runtime itself stays on Texas; the Harness ports its tool/skill surface, not the BEAM host",
		},
		{
			name: "kernel Rust crates (kernel/core: canonical, continuums, cycle, deploy, distro_port, edit, evidence, image, kernel_port, linkcheck, main, phase, protocol, skill_call, skill_identity, states, tool_call, turn, verify_port)",
			classification: "HOST-BOUND",
			wave: "W4",
			reason:
				"Kernel phase decisions are the twin the W4 XState engine must conform to, not code the TS Harness re-hosts",
		},
		{
			name: "cosmo_host/native Rust NIFs and ports (books_compose, cosmo_agentos_port, cosmo_executor, cosmo_kernel)",
			classification: "HOST-BOUND",
			wave: "W5",
			reason: "Native binaries stay host-side; surfaces consumed through their protocols",
		},
		{
			name: "Graph Phase Continuum implementation (CosmoHost.Continuum.*: Machine, Driver, Ledger, Node, Flow, Branches, Reconciler, States)",
			classification: "ADAPT",
			wave: "W4",
			reason:
				"Semantics (5 phases, 9 events, evidence-guarded LAND) adapt onto the Harness XState machine in packages/continuum",
		},
		{
			name: "Databend ledger (continuum_* tables, kanbanos_bridge database)",
			classification: "ADAPT",
			wave: "W2",
			reason: "Shared estate plane; Harness takes its own namespace on the same ledger pattern",
		},
		{
			name: "Iceberg archive tier (Polaris catalog, Databend external catalogs; consumer trading_core/iceberg_replay in-repo)",
			classification: "HOST-BOUND",
			wave: "W2",
			reason:
				"Archive wiring lives in estate substrate services, not in either repo; Harness adopts the pattern, not the machinery",
		},
		{
			name: "NATS JetStream flow (streams CONTINUUM_MACHINES, KANBANOS_BRIDGE kb.> subjects)",
			classification: "ADAPT",
			wave: "W2",
			reason: "Harness publishes/subscribes its own currents on the shared plane",
		},
		{
			name: "Data Mesh continuum (CosmoHost.DataMesh + Registry: continuum_data_products, continuum_data_contracts)",
			classification: "ADAPT",
			wave: "W2",
			reason: "Domain-layer pattern adapts to Harness data-mesh domains",
		},
		{
			name: "Event Currents continuum (CosmoHost.EventCurrents + Registry: continuum_current_streams, continuum_current_checkpoints, continuum_current_seed_caps)",
			classification: "ADAPT",
			wave: "W2",
			reason: "Stream/checkpoint registry pattern adapts to Harness event currents",
		},
		{
			name: "Boot connections (CosmoHost.Connections: Core, Ultrathink, Substrate, Swarm, Realm, Continuum, Keepa, SpApi)",
			classification: "ADAPT",
			wave: "W3",
			reason:
				"Connection patterns adapt; the four commissioned boot connections are Core, Ultrathink, Substrate, Swarm",
		},
		{
			name: "Session Provider apparatus (session-provider/: Python muse_session_provider + contracts + bridge service)",
			classification: "HOST-BOUND",
			wave: "W5",
			reason: "Owned by the sibling Session Provider programme; W5 consumes its recorded seam only",
		},
		{
			name: "CognitiveOS (CosmoHost.CognitiveOS.* + continuum_cognitiveos_* tables; Quantum Rainforest pack served as data)",
			classification: "ADAPT",
			wave: "W5",
			reason: "QR/CognitiveOS content is data; runtime tables adapt to the W2 plane",
		},
		{
			name: "Forge (CosmoHost.Forge.*: registry, runs, sandbox, trial, verifier)",
			classification: "ADAPT",
			wave: "W5",
			reason: "Forge trial semantics adapt; forged artefacts stay shadow/quarantined",
		},
		{
			name: "Wanda client (CosmoHost.WandaClient.*)",
			classification: "HOST-BOUND",
			wave: "W5",
			reason:
				"Wanda was removed from the plan by owner ruling 2026-12-29 (D10); client stays dormant in Cosmo, not ported",
		},
	],
};
