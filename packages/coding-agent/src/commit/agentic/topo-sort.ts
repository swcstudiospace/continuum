import type { SplitCommitGroup } from "./state";
import { type Break, type Returned, BREAK, each, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export function computeDependencyOrder(groups: SplitCommitGroup[]): number[] | { error: string } {
	const total = groups.length;
	// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
	const inDegree = new Array<number>(total).fill(0);
	const edges = Array.from({ length: total }, () => new Set<number>());

	{
		let index = 0;
		const spin = (budget: number): Returned<number[] | { error: string }> | Break | undefined => {
			if (!(index < total)) return BREAK;
			const dependencies = groups[index]?.dependencies ?? [];
			{
				const walked = first(dependencies, (dependency): Returned<number[] | { error: string }> | undefined => {
					if (dependency < 0 || dependency >= total) {
						return returning({ error: `Invalid dependency index: ${dependency}` });
					}
					if (!edges[dependency]?.has(index)) {
						edges[dependency]?.add(index);
						inDegree[index] += 1;
					}
				});
				if (walked) return walked;
			}

			index += 1;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		{
			const walked1 = unfold(() => spin(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}

	const queue: number[] = [];
	{
		let cursor = 0;
		const spin2 = (index: number, budget2: number): Break | undefined => {
			if (!(index < total)) return BREAK;
			if (inDegree[index] === 0) queue.push(index);

			if (budget2 === 0) {
				cursor = index + 1;
				return;
			}
			return spin2(index + 1, budget2 - 1);
		};
		unfold(() => spin2(cursor, 64));
	}

	const order: number[] = [];
	{
		const spin3 = (budget3: number): Break | undefined => {
			if (!(queue.length > 0)) return BREAK;
			const current = queue.shift();
			if (current === undefined) return BREAK;
			order.push(current);
			each(edges[current] ?? [], next => {
				inDegree[next] -= 1;
				if (inDegree[next] === 0) {
					queue.push(next);
				}
			});

			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}

	if (order.length !== total) {
		return { error: "Circular dependency detected in split commit plan." };
	}

	return order;
}
