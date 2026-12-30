/**
 * The ported Cosmo skills pack (W5, Cosmo Core Integration phase 15).
 *
 * Cosmo's skills are SKILL.json data (363 skills in 13 groups). They
 * port as data, byte-identical: the pack lives at
 * `packages/continuum/skills/` (extracted from Cosmo at the frozen
 * baseline `14fe4039`, `cosmo_host/priv/skills`), frozen against git
 * line-ending normalization by its own `.gitattributes`, and indexed
 * by `skills-index.ts` with a sha256 per file.
 *
 * This module is the pack's reader: index lookup by `<group>/<name>`,
 * full-text read (the `skill_read` behaviour), and integrity
 * verification of every pack file against the index. The trading
 * group ports as data with its paper-mode constraint recorded in the
 * registry manifest; the omp group's provenance review is W6's, per
 * the census — neither changes the bytes.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { PACK_FILES, SKILL_INDEX, type PackFileEntry, type SkillIndexEntry } from "./skills-index";

export type { PackFileEntry, SkillIndexEntry } from "./skills-index";
export { PACK_FILES, SKILL_INDEX } from "./skills-index";

/** Default pack location: `packages/continuum/skills`, beside `src/`. */
export const DEFAULT_PACK_DIR = path.join(import.meta.dir, "..", "..", "skills");

export interface SkillDocument {
	readonly id: string;
	readonly group: string;
	readonly name: string;
	readonly sha256: string;
	/** The parsed SKILL.json document. */
	readonly document: unknown;
	/** The exact file text, as committed. */
	readonly text: string;
}

export class SkillsPack {
	readonly dir: string;
	readonly #byId: ReadonlyMap<string, SkillIndexEntry>;

	constructor(dir: string = DEFAULT_PACK_DIR) {
		this.dir = dir;
		this.#byId = new Map(SKILL_INDEX.map(entry => [entry.id, entry]));
	}

	/** All 363 skill index entries, in id order. */
	index(): readonly SkillIndexEntry[] {
		return SKILL_INDEX;
	}

	/** Every file in the pack (529, incl. group manifests), with hashes. */
	files(): readonly PackFileEntry[] {
		return PACK_FILES;
	}

	entry(id: string): SkillIndexEntry | undefined {
		return this.#byId.get(id);
	}

	groups(): readonly string[] {
		return [...new Set(SKILL_INDEX.map(entry => entry.group))];
	}

	byGroup(group: string): readonly SkillIndexEntry[] {
		return SKILL_INDEX.filter(entry => entry.group === group);
	}

	/**
	 * Read one skill's SKILL.json by `<group>/<name>` id. Returns
	 * undefined for an unknown id (the host surface's not-found
	 * posture), and throws on a hash mismatch — a ported file that no
	 * longer matches its index is a defect, not a variant.
	 */
	async read(id: string): Promise<SkillDocument | undefined> {
		const entry = this.#byId.get(id);
		if (!entry) return undefined;
		const text = await fs.readFile(path.join(this.dir, entry.path), "utf8");
		const sha256 = createHash("sha256").update(text, "utf8").digest("hex");
		if (sha256 !== entry.sha256)
			throw new Error(`skills pack integrity: ${entry.path} sha256 ${sha256} != index ${entry.sha256}`);
		return { id: entry.id, group: entry.group, name: entry.name, sha256, document: JSON.parse(text), text };
	}

	/**
	 * Verify every pack file against the index (byte length + sha256).
	 * Returns the list of mismatches (empty = the port is intact).
	 */
	async verifyIntegrity(): Promise<readonly string[]> {
		const checks = await Promise.all(
			PACK_FILES.map(async (file): Promise<string | undefined> => {
				let data: Buffer;
				try {
					data = await fs.readFile(path.join(this.dir, file.path));
				} catch {
					return `missing pack file: ${file.path}`;
				}
				if (data.length !== file.bytes)
					return `pack file ${file.path}: ${data.length} bytes != index ${file.bytes}`;
				const sha256 = createHash("sha256").update(data).digest("hex");
				return sha256 === file.sha256 ? undefined : `pack file ${file.path}: sha256 mismatch`;
			}),
		);
		return checks.filter((problem): problem is string => problem !== undefined);
	}
}
