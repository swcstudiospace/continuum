/**
 * ArkType compatibility facade — `@swcstudio/continuum-schema/ark`.
 *
 * Lets code written against arktype keep its imports and names while running
 * on the continuum-schema lazy-JIT runtime: swap `from "arktype"` for
 * `from "@swcstudio/continuum-schema/ark"` and nothing else changes. New code should
 * import `@swcstudio/continuum-schema` directly.
 *
 * Compatibility affordance: `ArkError` / `ArkErrors` alias `ContinuumError` /
 * `ContinuumErrors`. All schema builders, including recursive `scope()`, are
 * re-exported unchanged.
 */
import { ContinuumError, ContinuumErrors } from "./errors";

export * from "./index";

export const ArkError = ContinuumError;
export type ArkError = ContinuumError;
export const ArkErrors = ContinuumErrors;
export type ArkErrors = ContinuumErrors;
