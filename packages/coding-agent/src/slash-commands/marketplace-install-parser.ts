import { type Break, type Returned, BREAK, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const USAGE = "Usage: /marketplace install [--force] [--scope user|project] <name@marketplace>";

export interface MarketplaceInstallArgs {
	force: boolean;
	scope: "user" | "project";
	installSpec: string;
}

/**
 * Parse the argument string following `/marketplace install`.
 *
 * Returns either the parsed args or an `{ error }` object whose message is
 * suitable for direct display to the user via `ctx.showStatus`.
 *
 * Accepted flags (any order):
 *   --force                 Force-reinstall even if already installed
 *   --scope user|project    Installation scope (default: user)
 *
 * Exactly one positional argument is required: `name@marketplace`.
 */
export function parseMarketplaceInstallArgs(rest: string): MarketplaceInstallArgs | { error: string } {
	const tokens = rest.split(/\s+/).filter(Boolean);
	let force = false;
	let scope: "user" | "project" = "user";
	let installSpec = "";

	{
		let i = 0;
		const spin = (budget: number): Returned<MarketplaceInstallArgs | { error: string }> | Break | undefined => {
			if (!(i < tokens.length)) return BREAK;
			if (tokens[i] === "--force") {
				force = true;
			} else if (tokens[i] === "--scope" && i + 1 < tokens.length && !tokens[i + 1].startsWith("-")) {
				const s = tokens[++i];
				if (s === "user" || s === "project") {
					scope = s;
				} else {
					return returning({ error: `Invalid --scope value: "${s}". Must be "user" or "project".` });
				}
			} else if (tokens[i] === "--scope") {
				// --scope with no value, or next token is another flag
				return returning({ error: '--scope requires a value: "user" or "project".' });
			} else if (tokens[i].startsWith("-")) {
				return returning({ error: `Unknown flag: "${tokens[i]}". ${USAGE}` });
			} else {
				if (installSpec) {
					return returning({ error: `Unexpected argument: "${tokens[i]}". ${USAGE}` });
				}
				installSpec = tokens[i];
			}

			i++;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		{
			const walked = unfold(() => spin(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}

	if (!installSpec.includes("@")) {
		return { error: USAGE };
	}

	return { force, scope, installSpec };
}

// ── Shared scope+id parser for uninstall / upgrade / enable / disable ───────

export interface PluginScopeArgs {
	pluginId: string;
	scope?: "user" | "project";
}

/**
 * Parse `[--scope user|project] <plugin>` for commands that accept one plugin ID.
 * Scope applies to marketplace installs; npm plugin toggles are global.
 *
 * Returns parsed args or `{ error }` ready for `ctx.showStatus`.
 */
export function parsePluginScopeArgs(rest: string, usageHint: string): PluginScopeArgs | { error: string } {
	const tokens = rest.split(/\s+/).filter(Boolean);
	let scope: "user" | "project" | undefined;
	let pluginId = "";

	{
		let i = 0;
		const spin2 = (budget2: number): Returned<PluginScopeArgs | { error: string }> | Break | undefined => {
			if (!(i < tokens.length)) return BREAK;
			if (tokens[i] === "--scope" && i + 1 < tokens.length && !tokens[i + 1].startsWith("-")) {
				const s = tokens[++i];
				if (s === "user" || s === "project") {
					scope = s;
				} else {
					return returning({ error: `Invalid --scope value: "${s}". Must be "user" or "project".` });
				}
			} else if (tokens[i] === "--scope") {
				return returning({ error: '--scope requires a value: "user" or "project".' });
			} else if (tokens[i].startsWith("-")) {
				return returning({ error: `Unknown flag: "${tokens[i]}". ${usageHint}` });
			} else if (pluginId) {
				return returning({ error: `Unexpected argument: "${tokens[i]}". ${usageHint}` });
			} else {
				pluginId = tokens[i];
			}

			i++;
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		{
			const walked1 = unfold(() => spin2(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}

	if (!pluginId) {
		return { error: usageHint };
	}

	return { pluginId, scope };
}
