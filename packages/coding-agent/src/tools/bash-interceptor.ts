/** Bash intent interceptor: blocks shell patterns (`grep`, `cat`, …) that a dedicated tool should handle. */
import {
	extractFlatShellCommandSegments,
	tokenizeShellSegments,
	withoutLeadingEnvironmentAssignments,
} from "./shell-tokenize";
import type { Settings } from "../config/settings";
import {
	type BashInterceptorRule,
	cfgBashInterceptorEnabled,
	cfgBashInterceptorPatterns,
	DEFAULT_BASH_INTERCEPTOR_RULES,
} from "../exec/settings";
import { type Returned, each, first as firstKernel, returning } from "@swcstudio/continuum-kernel/unfold";

export interface InterceptionResult {
	/** If true, the bash command should be blocked */
	block: boolean;
	/** Error message to return instead of executing */
	message?: string;
	/** Suggested tool to use instead */
	suggestedTool?: string;
}

function interceptionCandidates(command: string): string[] {
	const candidates = [command.trim()];
	each(extractFlatShellCommandSegments(command), segment => {
		// A stage reading piped stdin cannot be replaced by any dedicated tool.
		if (segment.pipedStdin) return;
		candidates.push(segment.text);
		const withoutAssignments = withoutLeadingEnvironmentAssignments(segment.text);
		if (withoutAssignments) candidates.push(withoutAssignments);
	});
	return candidates;
}

/** Check whether a bash command matches a rule whose suggested tool is available. */
export function checkBashInterception(
	command: string,
	availableTools: string[],
	rules: BashInterceptorRule[] = DEFAULT_BASH_INTERCEPTOR_RULES,
	originalCommand = command,
): InterceptionResult {
	const candidates = interceptionCandidates(command);
	{
		const walked1 = firstKernel(rules, (rule): Returned<InterceptionResult> | undefined => {
			if (!availableTools.includes(rule.tool)) return;
			let regex: RegExp;
			try {
				regex = new RegExp(rule.pattern, rule.flags ?? "");
			} catch {
				return;
			}
			{
				const walked = firstKernel(candidates, (candidate): Returned<InterceptionResult> | undefined => {
					// A configured global or sticky regex carries state across calls.
					regex.lastIndex = 0;
					if (!regex.test(candidate)) return;
					return returning({
						block: true,
						message: `Blocked: ${rule.message}\n\nOriginal command: ${originalCommand}`,
						suggestedTool: rule.tool,
					});
				});
				if (walked) return walked;
			}
		});
		if (walked1) return walked1.value;
	}
	return { block: false };
}

/**
 * The interceptor's message for a shell command, or undefined when it may run. Checks both the raw
 * command and `command` (after a leading `cd … &&`); commands led by a session tool command pass,
 * and `name` (a bash service) drops rules redirecting to `bash`.
 */
export function bashInterception(
	settings: Settings,
	rawCommand: string,
	command: string,
	name: string | undefined,
	toolNames: string[],
	toolCommands: ReadonlySet<string>,
): string | undefined {
	if (!cfgBashInterceptorEnabled.get(settings)) return undefined;
	const rules = cfgBashInterceptorPatterns.get(settings).filter(rule => !name || rule.tool !== "bash");
	{
		const walked2 = firstKernel(
			rawCommand === command ? [command] : [rawCommand, command],
			(commandToCheck): Returned<string | undefined> | undefined => {
				const first = tokenizeShellSegments(commandToCheck)[0]?.[0];
				if (first !== undefined && toolCommands.has(first)) return;
				const interception = checkBashInterception(commandToCheck, toolNames, rules, rawCommand);
				if (interception.block) return returning(interception.message ?? "Command blocked");
			},
		);
		if (walked2) return walked2.value;
	}
	return undefined;
}
