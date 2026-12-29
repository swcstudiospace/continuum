import * as path from "node:path";
import { relativePathWithinNormalizedRoot } from "@swcstudio/continuum-utils";
import { each } from "@swcstudio/continuum-kernel/unfold";

export const SESSION_LEASES_KIND = "session-leases";

/** Only this module version can coordinate journal ownership and project moves. */
export const SESSION_LEASES_CAPABILITY = { kind: SESSION_LEASES_KIND, version: 1 };

export interface ProjectPathMove {
	from: string;
	to: string;
}

export type MoveControl =
	| { phase: "freeze"; token: string; ids: string[] }
	| { phase: "moved"; token: string; paths: ProjectPathMove[] }
	| { phase: "thaw"; token: string };

export interface SessionOwnerInfo {
	id: string;
	file: string;
	cwd?: string;
	directories?: readonly string[];
}

/** Apply one move only: an explicit journal or bucket mapping wins over its containing project. */
export function remapMovePath(value: string, paths: readonly ProjectPathMove[]): string {
	if (!path.isAbsolute(value)) return value;
	let best: ProjectPathMove | undefined;
	let suffix = "";
	each(paths, move => {
		if (best && best.from.length >= move.from.length) return;
		const relative = relativePathWithinNormalizedRoot(move.from, value);
		if (relative === null) return;
		best = move;
		suffix = relative;
	});
	return best ? path.join(best.to, suffix) : value;
}
