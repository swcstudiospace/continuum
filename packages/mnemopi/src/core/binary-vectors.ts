import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

export { cosineSimilarity } from "./vector-math";

const POPCOUNT_TABLE = new Uint8Array(256);
{
	let i = 0;
	const spin2 = (budget: number): Break | undefined => {
		if (!(i < POPCOUNT_TABLE.length)) return BREAK;
		{
			let value = i;
			let count = 0;
			{
				const spin = (budget2: number): Break | undefined => {
					if (!(value !== 0)) return BREAK;
					value &= value - 1;
					count += 1;

					return budget2 === 0 ? undefined : spin(budget2 - 1);
				};
				unfold(() => spin(64));
			}
			POPCOUNT_TABLE[i] = count;
		}
		i += 1;
		return budget === 0 ? undefined : spin2(budget - 1);
	};
	unfold(() => spin2(64));
}
