import { errorMessage, getSSHConfigPath } from "@swcstudio/continuum-utils";
import { reset as resetCapabilities } from "../../capability";
import { addSSHHost, readSSHConfigFile, removeSSHHost, type SSHHostConfig } from "../../ssh/config-writer";
import { parseCommandArgs } from "../../utils/command-args";
import type { ParsedSlashCommand, SlashCommandResult, SlashCommandRuntime } from "../types";
import { type ConfigScope, commandConsumed, parseNamedScopeArgs, parseSubcommand, usage } from "./parse";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

interface ParsedSshAddArgs {
	name?: string;
	scope: ConfigScope;
	host?: SSHHostConfig;
}

const SSH_ADD_USAGE =
	"Usage: /ssh add <name> --host <host> [--user <user>] [--port <port>] [--key <keyPath>] [--scope project|user]";
const INVALID_PORT = "Invalid --port value. Must be an integer between 1 and 65535.";

function parseSshAddArgs(rest: string): ParsedSshAddArgs | { error: string } {
	const tokens = parseCommandArgs(rest);
	const parsed: ParsedSshAddArgs = { scope: "project" };
	const options: Partial<SSHHostConfig> = {};
	let index = 0;
	if (tokens.length > 0 && !tokens[0]!.startsWith("-")) {
		parsed.name = tokens[0];
		index = 1;
	}
	{
		const spin = (budget: number): Returned<ParsedSshAddArgs | { error: string }> | Break | undefined => {
			if (!(index < tokens.length)) return BREAK;
			const arg = tokens[index]!;
			const value = tokens[index + 1];
			if (arg === "--scope") {
				if (value !== "project" && value !== "user")
					return returning({ error: "Invalid --scope value. Use project or user." });
				parsed.scope = value;
				{
					index += 2;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			}
			const field =
				arg === "--host" ? "host" : arg === "--user" ? "username" : arg === "--key" ? "keyPath" : undefined;
			if (field) {
				if (!value) return returning({ error: `Missing value for ${arg}.` });
				options[field] = value;
			} else if (arg === "--port") {
				if (!value) return returning({ error: "Missing value for --port." });
				// `parseInt` accepts trailing garbage ("22oops" → 22): require digits only.
				const port = /^\d+$/.test(value) ? Number.parseInt(value, 10) : 0;
				if (port < 1 || port > 65535) return returning({ error: INVALID_PORT });
				options.port = port;
			} else {
				return returning({ error: `Unknown option: ${arg}` });
			}

			index += 2;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		{
			const walked = unfold(() => spin(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	const { host, username, port, keyPath } = options;
	if (host) {
		parsed.host = {
			host,
			...(username ? { username } : {}),
			...(port ? { port } : {}),
			...(keyPath ? { keyPath } : {}),
		};
	}
	return parsed;
}

const SSH_HELP_TEXT = [
	"SSH host management (ACP mode)",
	"  /ssh add <name> --host <host> [--user <user>] [--port <port>] [--key <keyPath>] [--scope project|user]",
	"  /ssh list                                       List configured SSH hosts",
	"  /ssh remove <name> [--scope project|user]       Remove an SSH host",
	"  /ssh help                                        Show this help",
].join("\n");

async function handleListCommand(runtime: SlashCommandRuntime): Promise<SlashCommandResult> {
	try {
		const [userConfig, projectConfig] = await Promise.all([
			readSSHConfigFile(getSSHConfigPath("user", runtime.cwd)),
			readSSHConfigFile(getSSHConfigPath("project", runtime.cwd)),
		]);
		// The capability loader resolves project before user: list project hosts first and
		// skip shadowed user duplicates, so a shared host shows under the scope in effect.
		const rows = new Map<string, string>();
		const scopes = [
			["project", projectConfig.hosts],
			["user", userConfig.hosts],
		] as const;
		each(scopes, ([scope, hosts]) => {
			each(forInKeys(hosts), name => {
				if (rows.has(name)) return;
				const config = hosts![name]!;
				rows.set(name, `${name} | ${config.host} | ${config.username ?? "-"} | ${config.port ?? 22} [${scope}]`);
			});
		});
		await runtime.output(rows.size === 0 ? "No SSH hosts configured." : [...rows.values()].join("\n"));
	} catch (err) {
		return usage(`Failed to list SSH hosts: ${errorMessage(err)}`, runtime);
	}
}

async function handleRemoveCommand(rest: string, runtime: SlashCommandRuntime): Promise<SlashCommandResult> {
	const parsed = parseNamedScopeArgs(rest.split(/\s+/).filter(Boolean));
	if (parsed.error) return usage(parsed.error, runtime);
	if (!parsed.name) return usage("Usage: /ssh remove <name> [--scope project|user]", runtime);
	try {
		await removeSSHHost(getSSHConfigPath(parsed.scope, runtime.cwd), parsed.name);
		resetCapabilities();
		await runtime.output(`Removed SSH host "${parsed.name}" from ${parsed.scope} config.`);
	} catch (err) {
		return usage(`Failed to remove SSH host: ${errorMessage(err)}`, runtime);
	}
}

async function handleAddCommand(rest: string, runtime: SlashCommandRuntime): Promise<SlashCommandResult> {
	if (!rest) return usage(SSH_ADD_USAGE, runtime);
	const parsed = parseSshAddArgs(rest);
	if ("error" in parsed) return usage(parsed.error, runtime);
	if (!parsed.name) return usage("Host name required. Usage: /ssh add <name> --host <host> ...", runtime);
	if (!parsed.host) return usage("--host is required. Usage: /ssh add <name> --host <host> ...", runtime);
	try {
		await addSSHHost(getSSHConfigPath(parsed.scope, runtime.cwd), parsed.name, parsed.host);
		resetCapabilities();
		await runtime.output(`Added SSH host "${parsed.name}" (${parsed.scope}).`);
	} catch (err) {
		return usage(`Failed to add SSH host: ${errorMessage(err)}`, runtime);
	}
}

/** ACP/text-mode `/ssh` handler. Shared by both dispatchers via the spec. */
export async function handleSshAcp(
	command: ParsedSlashCommand,
	runtime: SlashCommandRuntime,
): Promise<SlashCommandResult> {
	const { verb, rest } = parseSubcommand(command.args);
	switch (verb) {
		case "":
		case "help":
			await runtime.output(SSH_HELP_TEXT);
			return commandConsumed();
		case "list":
			return (await handleListCommand(runtime)) ?? commandConsumed();
		case "remove":
		case "rm":
			return (await handleRemoveCommand(rest, runtime)) ?? commandConsumed();
		case "add":
			return (await handleAddCommand(rest, runtime)) ?? commandConsumed();
		default:
			return usage(`Unknown /ssh subcommand: ${verb}. Use /ssh help for available subcommands.`, runtime);
	}
}
