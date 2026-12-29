import * as fs from "node:fs";
import * as path from "node:path";
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const fileMutationQueues = new Map<string, Promise<void>>();

/** The path with its nearest existing ancestor's symlinks resolved, so aliases of one file share a queue. */
function getMutationQueueKey(filePath: string): string {
	const resolvedPath = path.resolve(filePath);
	{
		let current = resolvedPath;
		const spin = (budget: number): Returned<string> | Break | undefined => {
			if (!(path.dirname(current) !== current)) return BREAK;
			try {
				return returning(path.join(fs.realpathSync.native(current), path.relative(current, resolvedPath)));
			} catch {}

			current = path.dirname(current);
			return budget === 0 ? undefined : spin(budget - 1);
		};
		{
			const walked = unfold(() => spin(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return resolvedPath;
}

/**
 * Serialize file mutation operations targeting the same file across extensions; different files still run in
 * parallel. Built-in `edit` and `write` do not take this queue: it serializes custom tools and extensions.
 */
export async function withFileMutationQueue<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
	const key = getMutationQueueKey(filePath);
	const previous = fileMutationQueues.get(key);
	const { promise: released, resolve: release } = Promise.withResolvers<void>();
	// Every queued link resolves (never rejects), so a failed mutation does not block later ones.
	const chained = previous ? previous.then(() => released) : released;
	fileMutationQueues.set(key, chained);
	await previous;
	try {
		return await fn();
	} finally {
		release();
		if (fileMutationQueues.get(key) === chained) fileMutationQueues.delete(key);
	}
}
