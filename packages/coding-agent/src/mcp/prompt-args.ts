import type { MCPPromptArgument } from "./types";
import { type Break, BREAK, each, first, unfold } from "@swcstudio/continuum-kernel/unfold";

const ARGUMENT_NAME_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * Build a `prompts/get` argument map from the tokens a user typed after a prompt command.
 *
 * A `key=value` token lands under its own name when `key` is a declared argument name or looks
 * like a valid argument identifier (preserving unknown-name forwarding so typos such as
 * `pth=src/app.ts` stay visible instead of silently filling a positional slot). Tokens containing
 * `=` whose prefix cannot be an argument name (e.g. paths `/tmp/a=b/app` or URLs) fall through as
 * positional values and fill declared arguments in declaration order, skipping any name already
 * set. Positionals past the last free declared argument are ignored, as they were before.
 *
 * The map is accumulated on a null prototype: a declared argument named `toString`, `constructor` or
 * `__proto__` is a plain key, not an inherited property and not a prototype write.
 */
export function mapPromptArguments(
	declared: readonly MCPPromptArgument[] | undefined,
	tokens: readonly string[],
): Record<string, string> {
	const slots = (declared ?? []).map(argument => argument.name);
	const declaredNames = new Set(slots);
	const named: Record<string, string> = Object.create(null);
	const positional: string[] = [];
	each(tokens, token => {
		const eqIdx = token.indexOf("=");
		const key = eqIdx > 0 ? token.slice(0, eqIdx) : undefined;
		if (key !== undefined && (declaredNames.has(key) || ARGUMENT_NAME_RE.test(key))) {
			named[key] = token.slice(eqIdx + 1);
		} else if (token) {
			positional.push(token);
		}
	});

	let slot = 0;
	first(positional, value => {
		let name = slots[slot];
		{
			const spin = (budget: number): Break | undefined => {
				if (!(name !== undefined && Object.hasOwn(named, name))) return BREAK;
				slot += 1;
				name = slots[slot];

				return budget === 0 ? undefined : spin(budget - 1);
			};
			unfold(() => spin(64));
		}
		if (name === undefined) return BREAK;
		named[name] = value;
		slot += 1;
	});
	return { ...named };
}

/** Declared required arguments that `args` does not supply with a non-empty value. */
export function missingRequiredPromptArguments(
	declared: readonly MCPPromptArgument[] | undefined,
	args: Record<string, string>,
): string[] {
	if (!declared) return [];
	return declared
		.filter(argument => argument.required && !(Object.hasOwn(args, argument.name) && args[argument.name].length > 0))
		.map(argument => argument.name);
}
