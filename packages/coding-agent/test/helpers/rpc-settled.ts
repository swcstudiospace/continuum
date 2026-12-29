import type { RpcClient } from "@swcstudio/continuum-coding-agent/modes/rpc/rpc-client";
import { withTimeout } from "@swcstudio/continuum-utils";

/**
 * Runs `action`, then waits for the next `session_settled` frame. It subscribes before the action, so a frame the
 * action triggers at once is not missed.
 *
 * @param rpc the client to watch
 * @param label names the action in the timeout error
 * @param action the step that should end in a settled session
 */
export async function untilSettled(rpc: RpcClient, label: string, action: () => Promise<unknown>): Promise<void> {
	const settled = Promise.withResolvers<void>();
	const unsubscribe = rpc.onSessionSettled(() => settled.resolve());
	try {
		await action();
		await withTimeout(settled.promise, 15_000, `${label} never settled`);
	} finally {
		unsubscribe();
	}
}
