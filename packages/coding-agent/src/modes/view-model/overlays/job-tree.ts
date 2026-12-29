import type { SymbolSet } from "@swcstudio/continuum-tui/theme/contract";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** What the tree reads off a job. */
export interface JobTreeJob {
	readonly id: string;
	readonly status: "running" | "completed" | "failed" | "cancelled";
	readonly startTime: number;
	/** Registry id of the agent that owns the job; absent or the root id: a top-level job. */
	readonly ownerId?: string;
	/** Registry id of the subagent a task job runs: the job heads that agent's subtree. */
	readonly agentId?: string;
}

/** A subagent in the tree, by registry id: an owner of listed jobs, or an ancestor linking one to the root. */
export interface JobTreeAgent {
	readonly id: string;
	readonly parentId?: string;
}

/** Where a row sits: its depth and the rails drawn left of it. */
export interface JobTreePlace {
	/** 0 for the top level. */
	readonly depth: number;
	/** Per enclosing level below the top, whether that level's rail continues past this row. */
	readonly rails: readonly boolean[];
	/** Whether this row is the last of its siblings. */
	readonly last: boolean;
	/** Whether rows nest under this one. */
	readonly parent: boolean;
}

/** One tree row: a job (a task job also heads its subagent), or a header for a subagent with no listed task job. */
export type JobTreeRow<J extends JobTreeJob> =
	| (JobTreePlace & { readonly kind: "job"; readonly job: J; readonly agent?: JobTreeAgent })
	| (JobTreePlace & { readonly kind: "agent"; readonly agent: JobTreeAgent });

interface TreeNode<J> {
	job?: J;
	agent?: JobTreeAgent;
	readonly children: TreeNode<J>[];
	/** Rows nested under this node. */
	size: number;
	running: boolean;
	startTime: number;
}

/**
 * `jobs` as tree rows in display order. `rootId` is the viewing agent: its
 * jobs, ownerless jobs and jobs of owners outside `agents` sit at the top
 * level, as do agents whose parent is the root or unknown.
 */
export function buildJobTree<J extends JobTreeJob>(
	jobs: readonly J[],
	agents: readonly JobTreeAgent[],
	rootId: string | undefined,
): JobTreeRow<J>[] {
	const top: TreeNode<J>[] = [];
	const agentNodes = new Map<string, TreeNode<J>>();
	each(agents, agent => {
		if (agent.id === rootId) return;
		agentNodes.set(agent.id, { agent, children: [], size: 0, running: false, startTime: Infinity });
	});
	// A task job heads its subagent; with several, the running then newest one.
	each(jobs, job => {
		const node = job.agentId === undefined ? undefined : agentNodes.get(job.agentId);
		if (!node) return;
		const held = node.job;
		if (!held || (held.status !== "running" && (job.status === "running" || job.startTime > held.startTime))) {
			node.job = job;
		}
	});
	each(agentNodes.values(), node => {
		(parentNode(agentNodes, node.agent!)?.children ?? top).push(node);
	});
	each(jobs, job => {
		if (job.agentId !== undefined && agentNodes.get(job.agentId)?.job === job) return;
		const owner = job.ownerId === undefined || job.ownerId === rootId ? undefined : agentNodes.get(job.ownerId);
		(owner?.children ?? top).push({ job, children: [], size: 0, running: false, startTime: Infinity });
	});
	settle(top);
	return flatten(top);
}

/** `agent`'s parent node, or undefined for the top level: the root, an unknown agent, or a link that would close a cycle. */
function parentNode<J>(agentNodes: ReadonlyMap<string, TreeNode<J>>, agent: JobTreeAgent): TreeNode<J> | undefined {
	const parent = agent.parentId === undefined ? undefined : agentNodes.get(agent.parentId);
	if (!parent) return undefined;
	const seen = new Set<string>();
	{
		let cursor = agent.parentId;
		const spin = (budget: number): Returned<TreeNode<J> | undefined> | Break | undefined => {
			if (!(cursor !== undefined && !seen.has(cursor))) return BREAK;
			if (cursor === agent.id) return returning(undefined);
			seen.add(cursor);
			cursor = agentNodes.get(cursor)?.agent?.parentId;

			return budget === 0 ? undefined : spin(budget - 1);
		};
		{
			const walked = unfold(() => spin(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return parent;
}

/** Size, liveness and start time of each subtree, then siblings branchiest first; drops subagents with nothing listed. */
function settle<J extends JobTreeJob>(top: TreeNode<J>[]): void {
	// Post-order without recursion: lineage depth is not ours to bound.
	const order: TreeNode<J>[] = [];
	const stack = [...top];
	{
		const spin2 = (budget2: number): Break | undefined => {
			if (!(stack.length > 0)) return BREAK;
			const node = stack.pop()!;
			order.push(node);
			stack.push(...node.children);

			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		unfold(() => spin2(64));
	}
	const prune = (nodes: TreeNode<J>[]): void => {
		const kept = nodes.filter(node => node.job !== undefined || node.children.length > 0);
		nodes.splice(0, nodes.length, ...kept);
		nodes.sort(compareNodes);
	};
	{
		let cursor2 = order.length - 1;
		const spin3 = (i: number, budget3: number): Break | undefined => {
			if (!(i >= 0)) return BREAK;
			const node = order[i];
			prune(node.children);
			node.size = 0;
			node.running = node.job?.status === "running";
			node.startTime = node.job?.startTime ?? Infinity;
			each(node.children, child => {
				node.size += 1 + child.size;
				node.running ||= child.running;
				node.startTime = Math.min(node.startTime, child.startTime);
			});

			if (budget3 === 0) {
				cursor2 = i - 1;
				return;
			}
			return spin3(i - 1, budget3 - 1);
		};
		unfold(() => spin3(cursor2, 64));
	}
	prune(top);
}

/** Branchiest first: the larger subtree, then running before settled, then the older. */
function compareNodes<J>(a: TreeNode<J>, b: TreeNode<J>): number {
	return b.size - a.size || Number(!a.running) - Number(!b.running) || a.startTime - b.startTime;
}

/** Depth-first rows of `top`, iteratively so lineage depth stays unbounded. */
function flatten<J extends JobTreeJob>(top: readonly TreeNode<J>[]): JobTreeRow<J>[] {
	const out: JobTreeRow<J>[] = [];
	const stack: { node: TreeNode<J>; depth: number; rails: readonly boolean[]; last: boolean }[] = [];
	const push = (level: readonly TreeNode<J>[], depth: number, rails: readonly boolean[]): void => {
		{
			let cursor3 = level.length - 1;
			const spin4 = (i: number, budget4: number): Break | undefined => {
				if (!(i >= 0)) return BREAK;
				stack.push({ node: level[i], depth, rails, last: i === level.length - 1 });

				if (budget4 === 0) {
					cursor3 = i - 1;
					return;
				}
				return spin4(i - 1, budget4 - 1);
			};
			unfold(() => spin4(cursor3, 64));
		}
	};
	push(top, 0, []);
	{
		const spin5 = (budget5: number): Break | undefined => {
			if (!(stack.length > 0)) return BREAK;
			const { node, depth, rails, last } = stack.pop()!;
			const place = { depth, rails, last, parent: node.children.length > 0 };
			if (node.job) out.push({ ...place, kind: "job", job: node.job, agent: node.agent });
			else if (node.agent) out.push({ ...place, kind: "agent", agent: node.agent });
			// The top level draws no rail, so its children's rails start empty.
			push(node.children, depth + 1, depth === 0 ? [] : [...rails, !last]);

			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		unfold(() => spin5(64));
	}
	return out;
}

/** Rails left of a row: a vertical glyph where the enclosing level continues past it, else blank. */
function railPrefix(rails: readonly boolean[], symbols: SymbolSet): string {
	return rails.map(continues => (continues ? `${symbols.symbol("tree.vertical")}  ` : "   ")).join("");
}

/** The guide drawn before a row's first line: rails plus its branch glyph; empty at the top level. */
export function jobTreeGuide(row: JobTreePlace, symbols: SymbolSet): string {
	if (row.depth === 0) return "";
	return `${railPrefix(row.rails, symbols)}${symbols.symbol(row.last ? "tree.last" : "tree.branch")} `;
}

/** The indent of a row's continuation lines: rails, plus a rail into its children when it has any. */
export function jobTreeIndent(row: JobTreePlace, symbols: SymbolSet): string {
	const rails = row.depth === 0 ? "" : railPrefix([...row.rails, !row.last], symbols);
	return `${rails}${row.parent ? `${symbols.symbol("tree.vertical")} ` : "  "}`;
}
