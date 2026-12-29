/**
 * Bun-target no-op for `@swcstudio/continuum-utils/bun/polyfill`.
 * Selected via the `"bun"` export condition so actual Bun clients package zero polyfill bytes.
 */
import type { BunPolyfillOptions } from "./types";

/** No-op on Bun: `globalThis.Bun` is already natively provided by the runtime. */
export function installBunPolyfill(_options?: BunPolyfillOptions): boolean {
	return false;
}
