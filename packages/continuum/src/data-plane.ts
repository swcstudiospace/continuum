/**
 * The Harness data plane namespace and configuration (W2, Cosmo Core
 * Integration phase 15). Adapted from Cosmo's frozen-baseline plane
 * patterns (Cosmo `14fe4039`): Databend is the ledger, JetStream is the
 * flow, Iceberg is the archive — three stores, three distinct jobs.
 *
 * The Harness owns exactly one namespace on the shared Texas plane:
 *
 *   - Databend database `continuum_harness` (the `continuum_*` table
 *     family inside it),
 *   - JetStream stream `CONTINUUM_HARNESS` over subjects
 *     `harness.continuum.>`.
 *
 * Names were selected against a live-plane census (2026-12-30): no
 * existing database or stream collides with them. Writes from this
 * package go only to this namespace.
 *
 * Configuration follows Cosmo's config shape: endpoints and credential
 * file *paths* come from the estate environment; credential values are
 * read from their files at call time and never logged, returned or
 * recorded.
 */
import * as os from "node:os";
import * as path from "node:path";

/** The Harness-owned Databend database. */
export const HARNESS_DATABASE = "continuum_harness";

/** The Harness-owned JetStream stream. */
export const HARNESS_STREAM = "CONTINUUM_HARNESS";

/** The subject space the Harness stream carries. */
export const HARNESS_SUBJECT_PREFIX = "harness.continuum";
export const HARNESS_SUBJECTS = "harness.continuum.>";

/** Ledger / registry table names inside {@link HARNESS_DATABASE}. */
export const LEDGER_TABLES = [
	"continuum_graphs",
	"continuum_transitions",
	"continuum_snapshots",
	"continuum_receipts",
] as const;
export const DATA_MESH_TABLES = ["continuum_data_products", "continuum_data_contracts"] as const;
export const EVENT_CURRENT_TABLES = [
	"continuum_current_streams",
	"continuum_current_checkpoints",
	"continuum_current_seed_caps",
] as const;

export interface DataPlaneConfig {
	readonly databendUrl: string;
	readonly databendUser: string;
	/** Session role, or `null` to send no role (a principal whose roles are its defaults). */
	readonly databendRole: string | null;
	readonly database: string;
	readonly databendPasswordPath: string;
	readonly natsUrl: string;
	readonly natsTokenPath: string;
}

function expandHome(file: string): string {
	return file.startsWith("~/") ? path.join(os.homedir(), file.slice(2)) : file;
}

/**
 * Resolve the plane configuration from the environment, in Cosmo's
 * shape: `OMEGA_DATABEND_URL`, `OMEGA_DATABEND_PASSWORD_PATH` and
 * `OMEGA_NATS_TOKEN_PATH` name the endpoints and credential files;
 * the defaults are the estate's loopback plane endpoints.
 */
export function dataPlaneConfig(env: Readonly<Record<string, string | undefined>> = process.env): DataPlaneConfig {
	return {
		databendUrl: env.OMEGA_DATABEND_URL ?? "http://127.0.0.1:18000",
		databendUser: env.OMEGA_DATABEND_USER ?? "omega_prime",
		databendRole: env.OMEGA_DATABEND_ROLE === "" ? null : (env.OMEGA_DATABEND_ROLE ?? "omega_plane"),
		database: HARNESS_DATABASE,
		databendPasswordPath: expandHome(
			env.OMEGA_DATABEND_PASSWORD_PATH ?? "~/.omega-bridge/databend-omega.pass",
		),
		natsUrl: env.OMEGA_NATS_URL ?? "nats://127.0.0.1:4422",
		natsTokenPath: expandHome(env.OMEGA_NATS_TOKEN_PATH ?? "~/.omega-bridge/nats-plane.token"),
	};
}

/** A data-plane failure with a stable, value-free reason. */
export class DataPlaneError extends Error {
	readonly reason: string;
	constructor(reason: string, detail?: string) {
		super(detail === undefined ? reason : `${reason}: ${detail}`);
		this.name = "DataPlaneError";
		this.reason = reason;
	}
}

/**
 * Iceberg archive tier — HOST-BOUND pattern adoption record (W2
 * subsystem 5). Cosmo's Iceberg wiring lives in estate substrate
 * services (Polaris catalog, Databend external catalogs), not in the
 * Cosmo repo, so there is no archive machinery to port into the
 * Harness. W2 adopts the pattern and binds it in the data-mesh
 * registry as the `harness-archive-tier` product; building archive
 * machinery is explicitly out of scope for this wave.
 */
export const ICEBERG_ADOPTION = {
	pattern: "iceberg-archive-tier",
	catalog: "polaris",
	readBack: "databend-external-catalog",
	status: "host-bound",
	machineryBuilt: false,
	dataMeshProductId: "harness-archive-tier",
	note: "Pattern adopted; the archive tier stays bound to the estate substrate services that operate it. The Harness registers the binding in its data mesh (see 15-W2-DATA-PLANE.md) and builds no archive machinery.",
} as const;
