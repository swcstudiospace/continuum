/**
 * Split command arguments on spaces/tabs.
 *
 * Default mode treats prose apostrophes literally: a `'`/`"` only delimits when it starts an
 * argument or follows an option `=`, and a matching quote ends one (`--model="model selector"`
 * stays one argument; `don't stop` splits into `don't`, `stop`). `strict` applies shell-style
 * quoting and escapes instead and throws on an unterminated quote or trailing backslash.
 */
import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export function parseCommandArgs(argsString: string, options?: { strict?: boolean }): string[] {
	const args: string[] = [];
	let current = "";
	let inQuote: string | null = null;
	let started = false;

	{
		let i = 0;
		const spin = (budget: number): Break | undefined => {
			if (!(i < argsString.length)) return BREAK;
			const char = argsString[i];
			if (options?.strict && char === "\\" && inQuote !== "'") {
				const next = argsString[i + 1];
				if (next === undefined) throw new Error("Incomplete command escape.");
				if (inQuote === null || next === '"' || next === "\\" || next === "$" || next === "`") {
					current += next;
					started = true;
					i++;
					{
						i++;
						return budget === 0 ? undefined : spin(budget - 1);
					}
				}
			}
			if (inQuote) {
				if (char === inQuote) {
					inQuote = null;
				} else {
					current += char;
				}
			} else if ((char === '"' || char === "'") && options?.strict) {
				inQuote = char;
				started = true;
			} else if ((char === '"' || char === "'") && (!started || current.endsWith("="))) {
				const close = findClosingQuote(argsString, i);
				current += close === -1 ? char : argsString.slice(i + 1, close);
				started = true;
				if (close !== -1) i = close;
			} else if (char === " " || char === "\t") {
				if (current || (options?.strict && started)) {
					args.push(current);
				}
				current = "";
				started = false;
			} else {
				current += char;
				started = true;
			}

			i++;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}

	if (options?.strict && inQuote) throw new Error("Unterminated command quote.");
	if (current || (options?.strict && started)) {
		args.push(current);
	}

	return args;
}

/** Index of the quote matching `argsString[open]` that ends an argument, or -1 when none does. */
function findClosingQuote(argsString: string, open: number): number {
	const quote = argsString[open];
	{
		let cursor = open + 1;
		const spin2 = (i: number, budget2: number): Returned<number> | Break | undefined => {
			if (!(i < argsString.length)) return BREAK;
			const next = argsString[i + 1];
			if (argsString[i] === quote && (next === undefined || next === " " || next === "\t")) return returning(i);

			if (budget2 === 0) {
				cursor = i + 1;
				return;
			}
			return spin2(i + 1, budget2 - 1);
		};
		{
			const walked = unfold(() => spin2(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return -1;
}

/**
 * Substitute argument placeholders in template content
 * Supports $1, $2, ... for positional args, $@ and $ARGUMENTS for all args
 *
 * Note: Replacement happens on the template string only. Argument values
 * containing patterns like $1, $@, or $ARGUMENTS are NOT recursively substituted.
 */
export function substituteArgs(content: string, args: string[]): string {
	const allArgs = args.join(" ");

	return content.replace(
		/\$@\[(\d+)(?::(\d*)?)?\]|\$ARGUMENTS|\$@|\$(\d+)/g,
		(match, startRaw?: string, lengthRaw?: string, positionalNum?: string) => {
			if (positionalNum !== undefined) {
				const index = Number.parseInt(positionalNum, 10) - 1;
				return args[index] ?? "";
			}

			if (startRaw !== undefined) {
				const start = Number.parseInt(startRaw, 10);
				if (!Number.isFinite(start) || start < 1) return "";
				const startIndex = start - 1;
				if (startIndex >= args.length) return "";

				if (lengthRaw === undefined || lengthRaw === "") {
					return args.slice(startIndex).join(" ");
				}

				const length = Number.parseInt(lengthRaw, 10);
				if (!Number.isFinite(length) || length <= 0) return "";
				return args.slice(startIndex, startIndex + length).join(" ");
			}

			if (match === "$ARGUMENTS" || match === "$@") {
				return allArgs;
			}

			return match;
		},
	);
}
