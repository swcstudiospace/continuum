/**
 * Cosmo core registry (W5, Cosmo Core Integration phase 15): Cosmo's
 * frozen tool roster as Harness data.
 *
 * The registry is the port's spine. Every tool Cosmo's host surface
 * carries at the frozen baseline (`14fe4039`) is present exactly once,
 * with its W1 census classification (PORTABLE / ADAPT / HOST-BOUND),
 * the W5 route that serves it from the Harness (native / connection /
 * host) with the basis for that route, the host's approval-required
 * flag (the dispatch gate enforces it Harness-side, as the host does),
 * and whether the current production release serves it (105 served /
 * 25 prepared — the prepared names' live proof is FLIP-PROOF, carried
 * to W7).
 *
 * Data source: `manifest.ts` (generated from the phase-15 port
 * manifest + `KeptTools.approval_required_tools()` at the frozen
 * baseline + the connector served/prepared record of 2026-12-30).
 * `validateCosmoRegistry()` reconciles the data against the census
 * totals; the unit tests and the W5 live proof both run it.
 */
import { COSMO_CORE_MANIFEST, type CosmoCoreManifest, type CosmoToolEntry } from "./manifest";

export type { CosmoSkillGroup, CosmoSubsystem, CosmoToolEntry } from "./manifest";
export type CosmoRoute = CosmoToolEntry["route"];
export type CosmoClassification = CosmoToolEntry["classification"];

/** The census totals the registry must reconcile against. */
export const COSMO_CENSUS_TOTALS = {
	tools: 130,
	byClassification: { PORTABLE: 37, ADAPT: 77, "HOST-BOUND": 16 },
	skills: 363,
	skillGroups: 13,
	approvalRequired: 38,
	hostServed: 105,
	hostPrepared: 25,
} as const;

export class CosmoRegistry {
	readonly manifest: CosmoCoreManifest;
	readonly #byName: ReadonlyMap<string, CosmoToolEntry>;

	constructor(manifest: CosmoCoreManifest = COSMO_CORE_MANIFEST) {
		this.manifest = manifest;
		this.#byName = new Map(manifest.tools.map(tool => [tool.name, tool]));
	}

	/** The frozen Cosmo baseline this port was taken from. */
	get frozenBaseline(): string {
		return this.manifest.frozenBaseline;
	}

	tool(name: string): CosmoToolEntry | undefined {
		return this.#byName.get(name);
	}

	has(name: string): boolean {
		return this.#byName.has(name);
	}

	tools(): readonly CosmoToolEntry[] {
		return this.manifest.tools;
	}

	byGroup(group: string): readonly CosmoToolEntry[] {
		return this.manifest.tools.filter(tool => tool.group === group);
	}

	byRoute(route: CosmoRoute): readonly CosmoToolEntry[] {
		return this.manifest.tools.filter(tool => tool.route === route);
	}

	byClassification(classification: CosmoClassification): readonly CosmoToolEntry[] {
		return this.manifest.tools.filter(tool => tool.classification === classification);
	}

	approvalRequired(): readonly CosmoToolEntry[] {
		return this.manifest.tools.filter(tool => tool.approvalRequired);
	}

	/** Tools the current production release does not serve yet (FLIP-PROOF live proof). */
	prepared(): readonly CosmoToolEntry[] {
		return this.manifest.tools.filter(tool => !tool.hostServed);
	}

	skillGroups(): CosmoCoreManifest["skillGroups"] {
		return this.manifest.skillGroups;
	}

	skillCount(): number {
		return this.manifest.skillGroups.reduce((sum, group) => sum + group.count, 0);
	}
}

/**
 * Reconcile a registry against the census totals. Returns the list of
 * discrepancies (empty = reconciled). Pure; used by tests and proof.
 */
export function validateCosmoRegistry(registry: CosmoRegistry): readonly string[] {
	const problems: string[] = [];
	const tools = registry.tools();
	if (tools.length !== COSMO_CENSUS_TOTALS.tools)
		problems.push(`tool count ${tools.length} != census ${COSMO_CENSUS_TOTALS.tools}`);
	const seen = new Set<string>();
	tools.forEach(tool => {
		if (seen.has(tool.name)) problems.push(`duplicate tool name: ${tool.name}`);
		seen.add(tool.name);
		if (!tool.routeBasis) problems.push(`tool ${tool.name} has no route basis`);
	});
	Object.entries(COSMO_CENSUS_TOTALS.byClassification).forEach(([classification, expected]) => {
		const actual = registry.byClassification(classification as CosmoClassification).length;
		if (actual !== expected) problems.push(`${classification} count ${actual} != census ${expected}`);
	});
	const approval = registry.approvalRequired().length;
	if (approval !== COSMO_CENSUS_TOTALS.approvalRequired)
		problems.push(`approval-required count ${approval} != ${COSMO_CENSUS_TOTALS.approvalRequired}`);
	const served = tools.filter(tool => tool.hostServed).length;
	if (served !== COSMO_CENSUS_TOTALS.hostServed)
		problems.push(`host-served count ${served} != ${COSMO_CENSUS_TOTALS.hostServed}`);
	if (registry.prepared().length !== COSMO_CENSUS_TOTALS.hostPrepared)
		problems.push(`host-prepared count ${registry.prepared().length} != ${COSMO_CENSUS_TOTALS.hostPrepared}`);
	if (registry.skillCount() !== COSMO_CENSUS_TOTALS.skills)
		problems.push(`skill count ${registry.skillCount()} != census ${COSMO_CENSUS_TOTALS.skills}`);
	if (registry.skillGroups().length !== COSMO_CENSUS_TOTALS.skillGroups)
		problems.push(`skill group count ${registry.skillGroups().length} != ${COSMO_CENSUS_TOTALS.skillGroups}`);
	return problems;
}
