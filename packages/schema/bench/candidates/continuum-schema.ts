/** Pipeline: `type(def)` compiles lazily; each call returns data or ContinuumErrors directly. */
import { ContinuumErrors, type } from "../../src";
import type { Candidate } from "../candidate";
import type { Def } from "../ir";

export const schemaCandidate: Candidate = {
	name: "continuum-schema",
	type(def: Def) {
		// Runtime-generated benchmark definitions cannot preserve the const generic.
		return type(def as never);
	},
	allows(def: Def) {
		const schema = type(def as never);
		return (value: unknown) => schema.allows(value);
	},
	isErrors: result => result instanceof ContinuumErrors,
	summary: result => (result instanceof ContinuumErrors ? result.summary : ""),
};
