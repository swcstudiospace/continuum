import { extractFlatShellCommandSegments, tokenizeShellSegments } from "./shell-tokenize";
import { type Break, type Returned, BREAK, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const SHELL_EXPANSION = /[$`~*?[\]{}<>]/;
const BARE_SAFE = /^[A-Za-z0-9_./:@%+=,-]+$/;

function shellQuote(value: string): string {
	return BARE_SAFE.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

function rewriteSegment(text: string, continuumCmd: readonly string[]): string | undefined {
	if (SHELL_EXPANSION.test(text)) return undefined;
	const tokenLists = tokenizeShellSegments(text);
	if (tokenLists.length !== 1) return undefined;
	const tokens = tokenLists[0];
	if (tokens[0] !== "git") return undefined;

	let index = 1;
	let cwd: string | undefined;
	if (tokens[index] === "-C") {
		cwd = tokens[index + 1];
		if (!cwd) return undefined;
		index += 2;
	}
	if (tokens[index] !== "worktree" || tokens[index + 1] !== "add") return undefined;
	index += 2;

	let branch: [flag: string, name: string] | undefined;
	let detach = false;
	let quiet = false;
	let flagsEnded = false;
	const positionals: string[] = [];
	{
		const spin = (budget: number): Returned<string | undefined> | Break | undefined => {
			if (!(index < tokens.length)) return BREAK;
			const token = tokens[index++];
			if (flagsEnded || !token.startsWith("-")) positionals.push(token);
			else if (token === "--") flagsEnded = true;
			else if (token === "-b" || token === "-B") {
				const value = tokens[index++];
				if (branch || !value) return returning(undefined);
				branch = [token, value];
			} else if (token === "--detach" || token === "-d") detach = true;
			else if (token === "-q" || token === "--quiet") quiet = true;
			else return returning(undefined);

			return budget === 0 ? undefined : spin(budget - 1);
		};
		{
			const walked = unfold(() => spin(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	if (positionals.length < 1 || positionals.length > 2) return undefined;

	const argv = [...continuumCmd, "worktree", "add"];
	if (cwd) argv.push("-C", cwd);
	if (branch) argv.push(...branch);
	if (detach) argv.push("--detach");
	if (quiet) argv.push("-q");
	argv.push("--", ...positionals);
	return argv.map(shellQuote).join(" ");
}

/** Route supported `git worktree add` segments through continuum (clone-first materialization); anything else is left to git. */
export function rewriteGitWorktreeAdd(command: string, continuumCmd: readonly string[]): string {
	const segments = extractFlatShellCommandSegments(command);
	if (segments.length === 0 || segments.some(segment => segment.pipedStdin)) return command;

	let cursor = 0;
	let result = "";
	{
		const walked1 = first(segments, (segment): Returned<string> | undefined => {
			const start = command.indexOf(segment.text, cursor);
			if (start < 0) return returning(command);
			result += command.slice(cursor, start);
			result += rewriteSegment(segment.text, continuumCmd) ?? segment.text;
			cursor = start + segment.text.length;
		});
		if (walked1) return walked1.value;
	}
	return result + command.slice(cursor);
}
