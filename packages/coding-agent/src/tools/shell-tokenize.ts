/**
 * Conservative shell command tokenizer shared by the bash approval-pattern
 * matcher, the gh-cache invalidator, and the session anonymizer.
 *
 * Splits a bash command into independent command segments, each a list of word
 * tokens. Handles single/double-quoted strings, backslash escapes, and the
 * standard operators (`;`, `&&`, `||`, `|`, `&`, `(`, `)`, newlines) as segment
 * boundaries so callers treat the pieces as independent command sequences.
 *
 * It is deliberately not a full POSIX parser — heredocs, command substitution,
 * and arithmetic expansion are out of scope; callers fall through when they
 * cannot find the structure they need.
 */
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

export function tokenizeShellSegments(command: string): string[][] {
	const segments: string[][] = [];
	let current: string[] = [];
	each(lexShellCommand(command), token => {
		if (token.kind === "word") {
			// Empty quoted words (`''`) carry no argument text.
			if (token.value.length > 0) current.push(token.value);
		} else if (/[\n;&|()]/.test(token.raw) && current.length > 0) {
			segments.push(current);
			current = [];
		}
	});
	if (current.length > 0) segments.push(current);
	return segments;
}

/**
 * One lexical piece of a shell command: a word, or the whitespace/operator run between words.
 * `literal` is false when the word holds a `$` or backtick the shell may expand, or a `<`/`>` it
 * reads as a redirection; quoting or escaping that makes the character plain text keeps it true.
 */
export type ShellToken =
	| { kind: "word"; raw: string; value: string; literal: boolean }
	| { kind: "separator"; raw: string };

/**
 * Lex a command into words and separators with their source text, so callers can rewrite words
 * and reassemble the command. Word boundaries match {@link tokenizeShellSegments}: `value` is the
 * quote/escape-removed word, `raw` its verbatim spelling; separators are runs of spaces, tabs, and
 * the operator characters `\n ; & | ( )`.
 */
export function lexShellCommand(command: string): ShellToken[] {
	const tokens: ShellToken[] = [];
	let value = "";
	let literal = true;
	let wordStart = -1;
	let separatorStart = -1;
	let inSingle = false;
	let inDouble = false;
	const startWord = (index: number) => {
		if (wordStart >= 0) return;
		if (separatorStart >= 0) {
			tokens.push({ kind: "separator", raw: command.slice(separatorStart, index) });
			separatorStart = -1;
		}
		wordStart = index;
	};
	const endWord = (index: number) => {
		if (wordStart < 0) return;
		tokens.push({ kind: "word", raw: command.slice(wordStart, index), value, literal });
		value = "";
		literal = true;
		wordStart = -1;
	};
	{
		let i = 0;
		const spin = (budget: number): Break | undefined => {
			if (!(i < command.length)) return BREAK;
			const ch = command[i];
			if (inSingle) {
				if (ch === "'") inSingle = false;
				else value += ch;
				{
					i++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			}
			if (inDouble) {
				if (ch === "\\" && i + 1 < command.length) {
					const next = command[i + 1];
					if (next === '"' || next === "\\" || next === "$" || next === "`") {
						value += next;
						i++;
						{
							i++;
							return budget === 0 ? undefined : spin(budget - 1);
						}
					}
				}
				if (ch === '"') {
					inDouble = false;
				} else {
					if (ch === "$" || ch === "`") literal = false;
					value += ch;
				}
				{
					i++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			}
			if (
				ch === " " ||
				ch === "\t" ||
				ch === "\n" ||
				ch === ";" ||
				ch === "&" ||
				ch === "|" ||
				ch === "(" ||
				ch === ")"
			) {
				endWord(i);
				if (separatorStart < 0) separatorStart = i;
				{
					i++;
					return budget === 0 ? undefined : spin(budget - 1);
				}
			}
			startWord(i);
			if (ch === "'") {
				inSingle = true;
			} else if (ch === '"') {
				inDouble = true;
			} else if (ch === "\\" && i + 1 < command.length) {
				value += command[i + 1];
				i++;
			} else {
				if (ch === "$" || ch === "`" || ch === "<" || ch === ">") literal = false;
				value += ch;
			}

			i++;
			return budget === 0 ? undefined : spin(budget - 1);
		};
		unfold(() => spin(64));
	}
	endWord(command.length);
	if (separatorStart >= 0) tokens.push({ kind: "separator", raw: command.slice(separatorStart) });
	return tokens;
}

const SHELL_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/u;
const SHELL_ASSIGNMENT_NAME = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/u;

/** Whether `word` begins with a POSIX shell variable assignment prefix (`NAME=` or `NAME+=`). */
export function isShellEnvironmentAssignment(word: string): boolean {
	return SHELL_ASSIGNMENT.test(word);
}

/** Finds the end of a shell word, respecting quotes and escapes; returns null for incomplete syntax. */
function skipShellWord(command: string, start: number): number | null {
	let inSingle = false;
	let inDouble = false;
	{
		let i = start;
		const spin2 = (budget2: number): Returned<number | null> | Break | undefined => {
			if (!(i < command.length)) return BREAK;
			const ch = command[i];
			if (inSingle) {
				if (ch === "'") inSingle = false;
				{
					i++;
					return budget2 === 0 ? undefined : spin2(budget2 - 1);
				}
			}
			if (inDouble) {
				if (ch === "\\") {
					if (i + 1 >= command.length) return returning(null);
					i++;
					{
						i++;
						return budget2 === 0 ? undefined : spin2(budget2 - 1);
					}
				}
				if (ch === '"') inDouble = false;
				{
					i++;
					return budget2 === 0 ? undefined : spin2(budget2 - 1);
				}
			}
			if (ch === "'") {
				inSingle = true;
				{
					i++;
					return budget2 === 0 ? undefined : spin2(budget2 - 1);
				}
			}
			if (ch === '"') {
				inDouble = true;
				{
					i++;
					return budget2 === 0 ? undefined : spin2(budget2 - 1);
				}
			}
			if (ch === "\\") {
				if (i + 1 >= command.length) return returning(null);
				i++;
				{
					i++;
					return budget2 === 0 ? undefined : spin2(budget2 - 1);
				}
			}
			if (ch === " " || ch === "\t") return returning(i);

			i++;
			return budget2 === 0 ? undefined : spin2(budget2 - 1);
		};
		{
			const walked = unfold(() => spin2(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return inSingle || inDouble ? null : command.length;
}

/**
 * Removes leading `NAME=value` (or `NAME+=value`) assignments without interpreting shell syntax.
 * When `allowName` is supplied, every leading assignment variable name must satisfy it or `null` is returned.
 */
export function withoutLeadingEnvironmentAssignments(
	command: string,
	allowName?: (name: string) => boolean,
): string | null {
	let index = 0;
	let foundAssignment = false;
	{
		const spin4 = (budget3: number): Returned<string | null> | Break | undefined => {
			if (!(index < command.length)) return BREAK;
			{
				const spin3 = (budget4: number): Break | undefined => {
					if (!(command[index] === " " || command[index] === "\t")) return BREAK;
					index++;
					return budget4 === 0 ? undefined : spin3(budget4 - 1);
				};
				unfold(() => spin3(64));
			}
			const match = SHELL_ASSIGNMENT_NAME.exec(command.slice(index));
			if (!match) return BREAK;
			if (allowName && !allowName(match[1])) return returning(null);
			const wordEnd = skipShellWord(command, index + match[0].length);
			if (wordEnd === null) return returning(null);
			foundAssignment = true;
			index = wordEnd;

			return budget3 === 0 ? undefined : spin4(budget3 - 1);
		};
		{
			const walked1 = unfold(() => spin4(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	if (!foundAssignment) return null;
	const commandWithoutAssignments = command.slice(index).trimStart();
	if (commandWithoutAssignments.length === 0 || SHELL_ASSIGNMENT.test(commandWithoutAssignments)) return null;
	return commandWithoutAssignments;
}

/**
 * A flat shell command segment with the context needed to decide interception.
 *
 * @see extractFlatShellCommandSegments
 */
interface FlatShellCommandSegment {
	/** Original segment text with quoting and escaping preserved. */
	text: string;
	/**
	 * True when this segment consumes the previous stage's stdout via an
	 * unquoted `|` or `|&`. Blank and comment-only continuation lines preserve
	 * the pending pipe state. Such a stage reads piped stdin, so path-based
	 * dedicated tools (read/grep/glob) cannot replace it. `||`, `;`, `&`, and
	 * `&&` start an independent command and leave this false.
	 */
	pipedStdin: boolean;
}

/**
 * Returns the flat shell command segments with the original text of each. Unlike
 * `tokenizeShellSegments`, this preserves quoting and escaping so the results
 * are safe to match against user-configured regular expressions, and flags
 * segments that receive piped stdin.
 *
 * The extractor deliberately declines to split syntax whose execution context
 * cannot be determined with this small scanner (heredocs, command substitution,
 * backticks, grouping, and malformed quoting). Callers must still check the
 * complete input in that case.
 */
export function extractFlatShellCommandSegments(command: string): FlatShellCommandSegment[] {
	const segments: FlatShellCommandSegment[] = [];
	let segmentStart = 0;
	let inSingle = false;
	let inDouble = false;
	let atWordStart = true;
	let currentPiped = false;

	const pushSegment = (end: number): boolean => {
		const segment = command.slice(segmentStart, end).trim();
		if (segment.length === 0) return false;
		segments.push({ text: segment, pipedStdin: currentPiped });
		return true;
	};

	{
		let i = 0;
		const spin5 = (budget5: number): Returned<FlatShellCommandSegment[]> | Break | undefined => {
			if (!(i < command.length)) return BREAK;
			const ch = command[i];
			if (inSingle) {
				if (ch === "'") inSingle = false;
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}
			if (inDouble) {
				if (ch === "\\") {
					if (i + 1 >= command.length) return returning([]);
					i++;
					{
						i++;
						return budget5 === 0 ? undefined : spin5(budget5 - 1);
					}
				}
				if (ch === '"') {
					inDouble = false;
					{
						i++;
						return budget5 === 0 ? undefined : spin5(budget5 - 1);
					}
				}
				if (ch === "`" || (ch === "$" && command[i + 1] === "(")) return returning([]);
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}

			if (ch === "'") {
				inSingle = true;
				atWordStart = false;
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}
			if (ch === '"') {
				inDouble = true;
				atWordStart = false;
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}
			if (ch === "\\") {
				if (i + 1 >= command.length) return returning([]);
				i++;
				atWordStart = false;
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}
			if (
				ch === "`" ||
				ch === "(" ||
				ch === ")" ||
				(ch === "$" && command[i + 1] === "(") ||
				(ch === "$" && command[i + 1] === "{") ||
				(ch === "<" && command[i + 1] === "<") ||
				((ch === "{" || ch === "}") &&
					atWordStart &&
					(command[i + 1] === undefined || /[ \t\n;]/.test(command[i + 1])))
			) {
				return returning([]);
			}
			if (ch === "#" && atWordStart) {
				const pushed = pushSegment(i);
				const newline = command.indexOf("\n", i + 1);
				if (newline === -1) return returning(segments);
				i = newline;
				segmentStart = newline + 1;
				atWordStart = true;
				// Preserve a pending pipe through a comment-only continuation.
				if (pushed) currentPiped = false;
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}
			const isRedirectionOperatorCharacter =
				ch === "|"
					? command[i - 1] === ">"
					: ch === "&"
						? command[i - 1] === ">" || command[i - 1] === "<" || command[i + 1] === ">"
						: false;
			if ((ch === "\n" || ch === ";" || ch === "|" || ch === "&") && !isRedirectionOperatorCharacter) {
				const pushed = pushSegment(i);
				const doubled = (ch === "|" || ch === "&") && command[i + 1] === ch;
				const pipeStderr = ch === "|" && command[i + 1] === "&";
				if (doubled || pipeStderr) i++;
				// `|` and `|&` pipe into the next segment. Blank continuation
				// lines preserve that pending state; all other operators reset it.
				if (pushed || ch !== "\n") currentPiped = ch === "|" && !doubled;
				segmentStart = i + 1;
				atWordStart = true;
				{
					i++;
					return budget5 === 0 ? undefined : spin5(budget5 - 1);
				}
			}
			atWordStart = ch === " " || ch === "\t";

			i++;
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		{
			const walked2 = unfold(() => spin5(64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}

	if (inSingle || inDouble) return [];
	pushSegment(command.length);
	return segments;
}

/**
 * Shell metacharacters that end an unquoted `cd` target token. A redirect,
 * extra argument, or any operator in this set means the leading construct is
 * more than a bare `cd <path>`, so extraction must bail.
 */
const CD_TARGET_TERMINATORS: Record<string, true> = {
	" ": true,
	"\t": true,
	"\n": true,
	"\r": true,
	"&": true,
	"|": true,
	";": true,
	"<": true,
	">": true,
	"(": true,
	")": true,
};

const CD_TARGET_EXPANSION_CHARS = "$`()*?[]{}";

/**
 * Parses a leading `cd <path> && ...` or `cd <path>; ...` prefix so the bash
 * tool can route the target through its structured `cwd` parameter when the
 * model omits it.
 *
 * Returns the single path token (quotes and backslash escapes resolved to their
 * literal value), the command remainder after the separator, and which
 * separator it was, or `null` when the command does not begin with exactly
 * `cd`, one path token, and a top-level `&&` or `;`. The scanner deliberately
 * bails on anything else in the prefix — redirects (`cd /tmp 2>/dev/null && ...`),
 * extra arguments, or paths needing shell expansion (`$`, backticks, `(`) —
 * leaving the whole command for the shell instead of absorbing shell syntax
 * into `cwd`.
 */
export function extractLeadingCdTarget(command: string): { path: string; rest: string; separator: "&&" | ";" } | null {
	const prefix = /^cd[ \t]+/.exec(command);
	if (!prefix) return null;
	let i = prefix[0].length;
	const hasUnquotedLeadingTilde = command[i] === "~";
	let path = "";
	let inSingle = false;
	let inDouble = false;
	{
		const spin6 = (
			budget6: number,
		): Returned<{ path: string; rest: string; separator: "&&" | ";" } | null> | Break | undefined => {
			if (!(i < command.length)) return BREAK;
			const ch = command[i];
			if (inSingle) {
				if (ch === "'") {
					inSingle = false;
					{
						i++;
						return budget6 === 0 ? undefined : spin6(budget6 - 1);
					}
				}
				path += ch;
				{
					i++;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
			}
			if (inDouble) {
				if (ch === "\\" && i + 1 < command.length) {
					const next = command[i + 1];
					// A line continuation crosses the first physical line. Leave it to
					// the shell rather than turning the escaped newline into cwd text.
					if (next === "\n" || next === "\r") return returning(null);
					if (next === '"' || next === "\\" || next === "$" || next === "`") {
						path += next;
						i++;
						{
							i++;
							return budget6 === 0 ? undefined : spin6(budget6 - 1);
						}
					}
				}
				if (ch === '"') {
					inDouble = false;
					{
						i++;
						return budget6 === 0 ? undefined : spin6(budget6 - 1);
					}
				}
				if (ch === "$" || ch === "`") return returning(null);
				path += ch;
				{
					i++;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
			}
			if (ch === "'") {
				inSingle = true;
				{
					i++;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
			}
			if (ch === '"') {
				inDouble = true;
				{
					i++;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
			}
			if (ch === "\\" && i + 1 < command.length) {
				// Preserve shell line-continuation semantics by declining extraction.
				if (command[i + 1] === "\n" || command[i + 1] === "\r") return returning(null);
				path += command[i + 1];
				i++;
				{
					i++;
					return budget6 === 0 ? undefined : spin6(budget6 - 1);
				}
			}
			if (CD_TARGET_EXPANSION_CHARS.includes(ch)) return returning(null);
			if (CD_TARGET_TERMINATORS[ch]) return BREAK;
			path += ch;

			i++;
			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		{
			const walked3 = unfold(() => spin6(64));
			if (walked3 !== undefined && walked3 !== BREAK) return walked3.value;
		}
	}
	// Unterminated quote or empty target: leave the command for the shell.
	if (inSingle || inDouble || path.length === 0) return null;
	// These operands depend on shell directory-stack state rather than naming a
	// literal directory, even when their spelling was quoted.
	if (path === "-" || /^[+-]\d+$/.test(path)) return null;
	// Only the current user's home is resolved outside the shell. A named-user
	// (or other special) tilde prefix needs the shell's own expansion rules.
	if (hasUnquotedLeadingTilde && path !== "~" && !path.startsWith("~/")) return null;
	// Skip inter-token whitespace, then require a top-level `&&` or `;` (a single
	// `&`, `||`, `|`, a `case` terminator `;;`/`;&`, or a redirect all mean this
	// is not a bare `cd <path>`).
	{
		const spin7 = (budget7: number): Break | undefined => {
			if (!(command[i] === " " || command[i] === "\t")) return BREAK;
			i++;
			return budget7 === 0 ? undefined : spin7(budget7 - 1);
		};
		unfold(() => spin7(64));
	}
	let separator: "&&" | ";";
	if (command[i] === "&" && command[i + 1] === "&") {
		separator = "&&";
	} else if (command[i] === ";" && command[i + 1] !== ";" && command[i + 1] !== "&") {
		separator = ";";
	} else {
		return null;
	}
	i += separator.length;
	{
		const spin8 = (budget8: number): Break | undefined => {
			if (!(command[i] === " " || command[i] === "\t")) return BREAK;
			i++;
			return budget8 === 0 ? undefined : spin8(budget8 - 1);
		};
		unfold(() => spin8(64));
	}
	return { path, rest: command.slice(i), separator };
}

/**
 * Reads one shell-style word from the start of `text`: quoted and unquoted
 * runs concatenate as a shell would (`a"b c"d` → `ab cd`), quoting/escaping
 * follows the same rules as {@link tokenizeShellSegments} (no escapes inside
 * single quotes; `\"`, `\\`, `\$`, `` \` `` inside double quotes; backslash
 * escapes the next character when unquoted), and the word ends at the first
 * unquoted whitespace character (space, tab, `\n`, or `\r`) or the end of
 * the string.
 *
 * Shared so callers reading one quoted flag value (`/loop --until "…"`) do not
 * each maintain their own `indexOf`-based quote scanner, which breaks on an
 * escaped instance of the closing delimiter.
 *
 * Returns `undefined` when `text` is empty or all leading whitespace, and
 * `"unterminated"` for an unclosed quote.
 */
export function readShellWord(text: string): { value: string; rest: string } | "unterminated" | undefined {
	let i = 0;
	{
		const spin9 = (budget9: number): Break | undefined => {
			if (!(i < text.length && /[ \t\n\r]/.test(text[i]))) return BREAK;
			i++;
			return budget9 === 0 ? undefined : spin9(budget9 - 1);
		};
		unfold(() => spin9(64));
	}
	if (i >= text.length) return undefined;

	let value = "";
	let inSingle = false;
	let inDouble = false;
	{
		const spin10 = (budget10: number): Break | undefined => {
			if (!(i < text.length)) return BREAK;
			const ch = text[i];
			if (inSingle) {
				if (ch === "'") {
					inSingle = false;
					{
						i++;
						return budget10 === 0 ? undefined : spin10(budget10 - 1);
					}
				}
				value += ch;
				{
					i++;
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				}
			}
			if (inDouble) {
				if (ch === "\\" && i + 1 < text.length) {
					const next = text[i + 1];
					if (next === '"' || next === "\\" || next === "$" || next === "`") {
						value += next;
						i++;
						{
							i++;
							return budget10 === 0 ? undefined : spin10(budget10 - 1);
						}
					}
				}
				if (ch === '"') {
					inDouble = false;
					{
						i++;
						return budget10 === 0 ? undefined : spin10(budget10 - 1);
					}
				}
				value += ch;
				{
					i++;
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				}
			}
			if (ch === "'") {
				inSingle = true;
				{
					i++;
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				}
			}
			if (ch === '"') {
				inDouble = true;
				{
					i++;
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				}
			}
			if (ch === "\\" && i + 1 < text.length) {
				value += text[i + 1];
				i++;
				{
					i++;
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				}
			}
			if (/[ \t\n\r]/.test(ch)) return BREAK;
			value += ch;

			i++;
			return budget10 === 0 ? undefined : spin10(budget10 - 1);
		};
		unfold(() => spin10(64));
	}
	if (inSingle || inDouble) return "unterminated";
	return { value, rest: text.slice(i).trim() };
}
