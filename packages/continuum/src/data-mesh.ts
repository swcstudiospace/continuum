/**
 * The Harness data mesh registry: Cosmo's frozen-baseline pattern
 * (`CosmoHost.DataMesh.Registry`, Cosmo `14fe4039`) adapted to the
 * Harness namespace in the `continuum_harness` database.
 *
 *   - `continuum_data_products` — one row per data product:
 *     `product_id, owner, domain, description, graph_id,
 *     registered_at`. The `graph_id` is the product's continuum graph,
 *     `data-mesh/<product>`.
 *   - `continuum_data_contracts` — one row per quality-contract
 *     version: `contract_id, product_id, dataset, version,
 *     contract_ref, declared_at`. The contract body stays an artefact;
 *     `contract_ref` is its registry entry — the artefact path plus
 *     the `sha256:` of its content.
 *
 * Both tables are insert-only: a corrected registration is a new row
 * (a new product id or a new contract version), never an edit.
 * Timestamps are caller-supplied ISO-8601 strings, the ledger's
 * standing convention.
 */
import { createHash } from "node:crypto";
import { DATA_MESH_TABLES } from "./data-plane";
import { Ledger, literal, type LedgerRow } from "./ledger";

export const DATA_MESH_DDL: readonly string[] = [
	`
    CREATE TABLE IF NOT EXISTS continuum_data_products (
        product_id    VARCHAR NOT NULL,
        owner         VARCHAR,
        domain        VARCHAR,
        description   VARCHAR,
        graph_id      VARCHAR,
        registered_at VARCHAR
    )
    `,
	`
    CREATE TABLE IF NOT EXISTS continuum_data_contracts (
        contract_id  VARCHAR NOT NULL,
        product_id   VARCHAR NOT NULL,
        dataset      VARCHAR NOT NULL,
        version      VARCHAR NOT NULL,
        contract_ref VARCHAR,
        declared_at  VARCHAR
    )
    `,
];

export interface DataProduct {
	readonly productId: string;
	readonly owner: string;
	readonly domain: string;
	readonly description: string;
}

export interface DataContract {
	readonly contractId: string;
	readonly productId: string;
	readonly dataset: string;
	readonly version: string;
	/** Artefact path plus the `sha256:` of its content. */
	readonly artefactPath: string;
	readonly artefactContent: string;
}

/** Compose a contract's registry ref: artefact path + content hash. */
export function contractRef(contract: Pick<DataContract, "artefactPath" | "artefactContent">): string {
	const digest = createHash("sha256").update(contract.artefactContent).digest("hex");
	return `${contract.artefactPath} sha256:${digest}`;
}

export class DataMesh {
	readonly #ledger: Ledger;

	constructor(ledger: Ledger) {
		this.#ledger = ledger;
	}

	/** The registry's table names, in DDL order. */
	static tables(): readonly string[] {
		return DATA_MESH_TABLES;
	}

	/** Apply the registry DDL (idempotent — every statement is IF NOT EXISTS). */
	async ensureTables(): Promise<void> {
		await DATA_MESH_DDL.reduce<Promise<void>>(
			(chain, statement) => chain.then(() => this.#ledger.exec(statement)),
			Promise.resolve(),
		);
	}

	/** Register a data product if absent (insert-only, idempotent). */
	async registerProduct(product: DataProduct, at: string): Promise<void> {
		const existing = await this.#ledger.query(
			`SELECT product_id FROM continuum_data_products WHERE product_id = ${literal(product.productId)}`,
		);
		if (existing.length > 0) return;
		const values = [
			literal(product.productId),
			literal(product.owner),
			literal(product.domain),
			literal(product.description),
			literal(`data-mesh/${product.productId}`),
			literal(at),
		];
		await this.#ledger.exec(
			`INSERT INTO continuum_data_products (product_id, owner, domain, description, graph_id, registered_at) VALUES (${values.join(", ")})`,
		);
	}

	/** Read a product row back, or `undefined` when it is not registered. */
	async getProduct(productId: string): Promise<LedgerRow | undefined> {
		const rows = await this.#ledger.query(
			`SELECT product_id, owner, domain, description, graph_id, registered_at FROM continuum_data_products WHERE product_id = ${literal(productId)}`,
		);
		return rows[0];
	}

	/** Declare one contract version for a product (insert-only, idempotent on its key). */
	async declareContract(contract: DataContract, at: string): Promise<void> {
		const existing = await this.#ledger.query(
			`SELECT contract_id FROM continuum_data_contracts WHERE contract_id = ${literal(contract.contractId)} AND product_id = ${literal(contract.productId)} AND dataset = ${literal(contract.dataset)} AND version = ${literal(contract.version)}`,
		);
		if (existing.length > 0) return;
		const values = [
			literal(contract.contractId),
			literal(contract.productId),
			literal(contract.dataset),
			literal(contract.version),
			literal(contractRef(contract)),
			literal(at),
		];
		await this.#ledger.exec(
			`INSERT INTO continuum_data_contracts (contract_id, product_id, dataset, version, contract_ref, declared_at) VALUES (${values.join(", ")})`,
		);
	}

	/** Read back every contract version declared for a product. */
	async contractsFor(productId: string): Promise<LedgerRow[]> {
		return this.#ledger.query(
			`SELECT contract_id, product_id, dataset, version, contract_ref, declared_at FROM continuum_data_contracts WHERE product_id = ${literal(productId)} ORDER BY version`,
		);
	}
}
