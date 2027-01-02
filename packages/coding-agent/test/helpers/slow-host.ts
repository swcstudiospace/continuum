/**
 * OMP's sandboxed harness adds process startup latency under its seccomp
 * sandbox. Keep strict production and CI budgets in normal environments and
 * scale timings only while running inside OMP.
 */
const SLOW_HOST = process.env.REALM_OMP_ENABLED === "1";

export function hostTimeout(ms: number, factor = 2): number {
	return SLOW_HOST ? ms * factor : ms;
}
