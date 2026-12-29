import { sloppyOpenPath } from "@swcstudio/continuum-utils/edit-input-paths";
import { type Break, BREAK, unfold } from "@swcstudio/continuum-kernel/unfold";

// Case and column zero are significant, even in source code that resembles a patch.
const ESCAPED_CONTROL = /^\\+@@:(?:begin|end|find|repn?|before|after|open(?: [^\n]*)?)$/;
const ESCAPED_CODEX_END = /^\\+\*{3}[ \t][ \t\r\f]*end[ \t\r\f]+patch[ \t\r\f]*$/i;

/** Visit a colon-dialect transcript. Never treat archived patch syntax in its raw rows as an operation. */
export function visitSloppyHistory(
	input: string,
	visitor: {
		file?(path: string): void;
		action?(): void;
		find?(path: string, lines: string[], all: boolean): void;
	},
): void {
	let path: string | undefined;
	let finding = false;
	let source: string[] | undefined;
	{
		let start = 0,
			end: number;
		const spin = (budget: number): Break | undefined => {
			if (!(start < input.length)) return BREAK;
			const lf = input.indexOf("\n", start);
			end = lf < 0 ? input.length : lf;
			// Summaries need only control rows; payloads can be much larger than the headers.
			if (input[start] !== "@" && !source) {
				start = end + 1;
				return budget === 0 ? undefined : spin(budget - 1);
			}
			const row = input.slice(start, lf >= 0 && input[end - 1] === "\r" ? end - 1 : end);
			if (row.startsWith("@@:open ") || row === "@@:open") {
				path = sloppyOpenPath(row);
				if (path !== undefined) visitor.file?.(path);
			} else if (row === "@@:find") {
				finding = true;
				source = visitor.find ? [] : undefined;
				{
					start = end + 1;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			} else if (row === "@@:rep" || row === "@@:repn" || row === "@@:before" || row === "@@:after") {
				if (path !== undefined && finding) {
					visitor.action?.();
					if (source?.length) visitor.find?.(path, source, row === "@@:repn");
				}
			} else {
				if (source) source.push(ESCAPED_CONTROL.test(row) || ESCAPED_CODEX_END.test(row) ? row.slice(1) : row);
				{
					start = end + 1;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			}
			finding = false;
			source = undefined;

			start = end + 1;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
}
