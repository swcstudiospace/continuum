import type { AsyncJobType } from "./job-manager";
import type { EvalLanguage } from "../tools/details/eval";
import { type Break, type Returned, BREAK, first, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const MAX_TOKENS = 2;
const MAX_TOKEN_CHARS = 14;
const MAX_UNWRAP_DEPTH = 2;

const SHELL_PREAMBLE: Record<string, true> = {
	cd: true,
	pushd: true,
	popd: true,
	export: true,
	unset: true,
	set: true,
	shopt: true,
	ulimit: true,
	umask: true,
	source: true,
	".": true,
	true: true,
	":": true,
};

const SHELL_KEYWORDS: Record<string, true> = {
	for: true,
	while: true,
	until: true,
	if: true,
	case: true,
	select: true,
	function: true,
	"{": true,
	"[": true,
	"[[": true,
};

const SHELL_INTERPRETERS: Record<string, true> = {
	sh: true,
	bash: true,
	zsh: true,
	dash: true,
	ksh: true,
};

const RUN_SUBCOMMAND_SKIP: Record<string, true> = {
	bun: true,
	npm: true,
	pnpm: true,
	yarn: true,
	uv: true,
	deno: true,
	just: true,
	mise: true,
	pixi: true,
	poetry: true,
	pdm: true,
	rye: true,
};

/** Common pre-subcommand flags whose next token is a flag value, not the subcommand. */
const VALUE_FLAGS: Record<string, true> = {
	"-C": true,
	"-f": true,
	"-F": true,
	"-p": true,
	"-P": true,
	"-d": true,
	"-c": true,
	"-H": true,
	"-n": true,
	"-w": true,
	"-r": true,
	"-o": true,
	"-i": true,
	"-e": true,
	"--cwd": true,
	"--dir": true,
	"--directory": true,
	"--prefix": true,
	"--manifest-path": true,
	"--project": true,
	"--file": true,
	"--config": true,
	"--namespace": true,
	"--context": true,
	"--profile": true,
	"--package": true,
	"--filter": true,
	"--workspace-dir": true,
};

const ENV_VALUE_FLAGS: Record<string, true> = { "-u": true, "-C": true, "-S": true };
const SUDO_VALUE_FLAGS: Record<string, true> = {
	"-u": true,
	"-g": true,
	"-C": true,
	"-p": true,
	"-h": true,
	"-r": true,
	"-t": true,
};
const TIMEOUT_VALUE_FLAGS: Record<string, true> = { "-k": true, "-s": true };
const IONICE_VALUE_FLAGS: Record<string, true> = { "-c": true, "-n": true };
const STDBUF_VALUE_FLAGS: Record<string, true> = { "-i": true, "-o": true, "-e": true };

const TITLE_STOP_WORDS: Record<string, true> = {
	a: true,
	an: true,
	the: true,
	of: true,
	in: true,
	on: true,
	to: true,
	for: true,
	and: true,
	or: true,
	with: true,
	from: true,
	by: true,
	at: true,
	is: true,
	be: true,
};

const SCRIPT_EXTENSIONS =
	/\.(?:(?:test|spec)\.(?:[cm]?[jt]sx?)|[cm]?[jt]sx?|py|rs|go|sh|bash|zsh|rb|pl|exe|cmd|bat|c|cc|cpp|h|json|ya?ml|toml|md|txt|log|sql|html|css)$/i;
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const PURE_NUMBER_OR_DURATION = /^\d+(?:\.\d+)?(?:ms|[smhd])?$/i;
const REDIR_OPERATOR = /^(?:\d*&?>{1,2}|\d*<{1,3})$/;
const INLINE_REDIR = /^(?:\d*&?>{1,2}|\d*<{1,3})\S/;
const UNSAFE_ARG_CHARS = /[\s${}[\]()*?|;&<>`'"\\^]/;

interface ShellToken {
	readonly value: string;
	readonly quoted: boolean;
}

/** Split a shell string into simple-command token arrays on unquoted control operators. */
function splitShellSegments(command: string): ShellToken[][] {
	const segments: ShellToken[][] = [];
	let current: ShellToken[] = [];
	let buf = "";
	let hasToken = false;
	let quoted = false;
	let quote: "'" | '"' | null = null;

	const flushToken = () => {
		if (!hasToken) return;
		current.push({ value: buf, quoted });
		buf = "";
		hasToken = false;
		quoted = false;
	};

	const flushSegment = () => {
		flushToken();
		if (current.length > 0) {
			segments.push(current);
			current = [];
		}
	};

	{
		let i = 0;
		const spin2 = (budget: number): Break | undefined => {
			if (!(i < command.length)) return BREAK;
			const ch = command[i]!;
			const next = command[i + 1];

			if (quote === "'") {
				if (ch === "'") quote = null;
				else buf += ch;
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (quote === '"') {
				if (ch === "\\" && next !== undefined) {
					buf += next;
					i += 1;
				} else if (ch === '"') {
					quote = null;
				} else {
					buf += ch;
				}
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}

			if (ch === "\\" && next === "\n") {
				i += 1;
				flushToken();
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (ch === "\\" && next !== undefined) {
				buf += next;
				hasToken = true;
				i += 1;
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (ch === "'" || ch === '"') {
				quote = ch;
				hasToken = true;
				quoted = true;
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (ch === "#" && !hasToken) {
				{
					const spin = (budget2: number): Break | undefined => {
						if (!(i < command.length && command[i] !== "\n")) return BREAK;
						i += 1;
						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
				flushSegment();
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (ch === "\n" || ch === ";") {
				flushSegment();
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (ch === "&" || ch === "|") {
				if (ch === "&" && (buf.endsWith(">") || buf.endsWith("<") || next === ">")) {
					buf += ch;
					hasToken = true;
					{
						i++;
						return budget === 0 ? undefined : spin2(budget - 1);
					}
				}
				flushSegment();
				if (next === ch) i += 1;
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if ((ch === "(" || ch === ")") && !hasToken) {
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			if (/\s/.test(ch)) {
				flushToken();
				{
					i++;
					return budget === 0 ? undefined : spin2(budget - 1);
				}
			}
			buf += ch;
			hasToken = true;

			i++;
			return budget === 0 ? undefined : spin2(budget - 1);
		};
		unfold(() => spin2(64));
	}
	flushSegment();
	return segments;
}

/** Drop redirection operators and their target filenames from a simple command. */
function stripRedirections(tokens: readonly ShellToken[]): ShellToken[] {
	const result: ShellToken[] = [];
	{
		let i = 0;
		const spin3 = (budget3: number): Break | undefined => {
			if (!(i < tokens.length)) return BREAK;
			const token = tokens[i]!;
			if (!token.quoted && REDIR_OPERATOR.test(token.value)) {
				i += 1;
				{
					i++;
					return budget3 === 0 ? undefined : spin3(budget3 - 1);
				}
			}
			if (!token.quoted && INLINE_REDIR.test(token.value)) {
				{
					i++;
					return budget3 === 0 ? undefined : spin3(budget3 - 1);
				}
			}
			result.push(token);

			i++;
			return budget3 === 0 ? undefined : spin3(budget3 - 1);
		};
		unfold(() => spin3(64));
	}
	return result;
}

/** Split an arbitrary word into bounded lowercase ASCII alphanumeric slug tokens. */
function splitSlugTokens(text: string): string[] {
	return text
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(part => part.length > 0)
		.map(part => part.slice(0, MAX_TOKEN_CHARS));
}

function basenameStem(raw: string): string {
	const trimmed = raw.replace(/\/+$/, "");
	const slash = trimmed.lastIndexOf("/");
	const base = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
	return base.replace(SCRIPT_EXTENSIONS, "");
}

function isSimplePreamble(tokens: readonly ShellToken[]): boolean {
	let i = 0;
	{
		const spin4 = (budget4: number): Break | undefined => {
			if (!(i < tokens.length && !tokens[i]!.quoted && ENV_ASSIGNMENT.test(tokens[i]!.value))) return BREAK;
			i += 1;
			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		unfold(() => spin4(64));
	}
	if (i >= tokens.length) return true;
	return Object.hasOwn(SHELL_PREAMBLE, tokens[i]!.value);
}

/** Unwrap leading env assignments and transparent command wrappers (`env`, `timeout`, `sudo`, `bash -c`, ...). */
function unwrapCommand(tokens: readonly ShellToken[], depth: number): ShellToken[] {
	let i = 0;
	{
		const spin13 = (budget5: number): Returned<ShellToken[]> | Break | undefined => {
			if (!(i < tokens.length)) return BREAK;
			const tok = tokens[i]!;
			if (!tok.quoted && (ENV_ASSIGNMENT.test(tok.value) || tok.value === "!")) {
				i += 1;
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}
			const name = basenameStem(tok.value);

			if (name === "env") {
				i += 1;
				{
					const spin5 = (budget6: number): Break | undefined => {
						if (!(i < tokens.length)) return BREAK;
						const arg = tokens[i]!;
						if (!arg.quoted && ENV_ASSIGNMENT.test(arg.value)) {
							i += 1;
						} else if (Object.hasOwn(ENV_VALUE_FLAGS, arg.value)) {
							i += 2;
						} else if (arg.value.startsWith("-")) {
							i += 1;
						} else {
							return BREAK;
						}

						return budget6 === 0 ? undefined : spin5(budget6 - 1);
					};
					unfold(() => spin5(64));
				}
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}

			if (name === "timeout") {
				i += 1;
				{
					const spin6 = (budget7: number): Break | undefined => {
						if (!(i < tokens.length && tokens[i]!.value.startsWith("-"))) return BREAK;
						if (Object.hasOwn(TIMEOUT_VALUE_FLAGS, tokens[i]!.value)) i += 2;
						else i += 1;

						return budget7 === 0 ? undefined : spin6(budget7 - 1);
					};
					unfold(() => spin6(64));
				}
				if (i < tokens.length) i += 1;
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}

			if (name === "nice") {
				i += 1;
				{
					const spin7 = (budget8: number): Break | undefined => {
						if (!(i < tokens.length && tokens[i]!.value.startsWith("-"))) return BREAK;
						if (tokens[i]!.value === "-n") i += 2;
						else i += 1;

						return budget8 === 0 ? undefined : spin7(budget8 - 1);
					};
					unfold(() => spin7(64));
				}
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}

			if (name === "ionice") {
				i += 1;
				{
					const spin8 = (budget9: number): Break | undefined => {
						if (!(i < tokens.length && tokens[i]!.value.startsWith("-"))) return BREAK;
						if (Object.hasOwn(IONICE_VALUE_FLAGS, tokens[i]!.value)) i += 2;
						else i += 1;

						return budget9 === 0 ? undefined : spin8(budget9 - 1);
					};
					unfold(() => spin8(64));
				}
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}

			if (name === "stdbuf") {
				i += 1;
				{
					const spin9 = (budget10: number): Break | undefined => {
						if (!(i < tokens.length && tokens[i]!.value.startsWith("-"))) return BREAK;
						if (Object.hasOwn(STDBUF_VALUE_FLAGS, tokens[i]!.value)) i += 2;
						else i += 1;

						return budget10 === 0 ? undefined : spin9(budget10 - 1);
					};
					unfold(() => spin9(64));
				}
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}

			if (name === "sudo") {
				i += 1;
				{
					const spin10 = (budget11: number): Break | undefined => {
						if (!(i < tokens.length && tokens[i]!.value.startsWith("-"))) return BREAK;
						if (Object.hasOwn(SUDO_VALUE_FLAGS, tokens[i]!.value)) i += 2;
						else i += 1;

						return budget11 === 0 ? undefined : spin10(budget11 - 1);
					};
					unfold(() => spin10(64));
				}
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}

			if (
				name === "nohup" ||
				name === "setsid" ||
				name === "time" ||
				name === "command" ||
				name === "exec" ||
				name === "unbuffer" ||
				name === "caffeinate"
			) {
				i += 1;
				{
					const spin11 = (budget12: number): Break | undefined => {
						if (!(i < tokens.length && tokens[i]!.value.startsWith("-"))) return BREAK;
						i += 1;
						return budget12 === 0 ? undefined : spin11(budget12 - 1);
					};
					unfold(() => spin11(64));
				}
				return budget5 === 0 ? undefined : spin13(budget5 - 1);
			}

			if (depth < MAX_UNWRAP_DEPTH && Object.hasOwn(SHELL_INTERPRETERS, name)) {
				let j = i + 1;
				let inlineScript: string | undefined;
				{
					const spin12 = (budget13: number): Break | undefined => {
						if (!(j < tokens.length && tokens[j]!.value.startsWith("-"))) return BREAK;
						const flag = tokens[j]!.value;
						if (/^-[a-zA-Z]*c$/.test(flag)) {
							inlineScript = tokens[j + 1]?.value;
							return BREAK;
						}
						j += 1;

						return budget13 === 0 ? undefined : spin12(budget13 - 1);
					};
					unfold(() => spin12(64));
				}
				if (inlineScript !== undefined) {
					const inner = firstCommandTokens(inlineScript, depth + 1);
					if (inner.length > 0) return returning(inner);
				}
			}

			return BREAK;
		};
		{
			const walked = unfold(() => spin13(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return tokens.slice(i);
}

function firstCommandTokens(command: string, depth: number): ShellToken[] {
	const segments = splitShellSegments(command)
		.map(stripRedirections)
		.filter(seg => seg.length > 0);
	{
		const walked1 = first(segments, (segment): Returned<ShellToken[]> | undefined => {
			if (isSimplePreamble(segment)) return;
			const unwrapped = unwrapCommand(segment, depth);
			if (unwrapped.length > 0) return returning(unwrapped);
		});
		if (walked1) return walked1.value;
	}
	return [];
}

function extractSecondaryToken(cmd: string, args: readonly ShellToken[], primary: string): string | undefined {
	let i = 0;
	let skippedRun = false;

	{
		const spin14 = (budget14: number): Returned<string | undefined> | Break | undefined => {
			if (!(i < args.length)) return BREAK;
			const token = args[i]!;
			const raw = token.value;
			if (raw === "--") {
				i += 1;
				return budget14 === 0 ? undefined : spin14(budget14 - 1);
			}
			if (!token.quoted && raw.startsWith("+") && raw.length > 1) {
				i += 1;
				return budget14 === 0 ? undefined : spin14(budget14 - 1);
			}
			if (raw.startsWith("-")) {
				if (Object.hasOwn(VALUE_FLAGS, raw)) i += 2;
				else i += 1;
				return budget14 === 0 ? undefined : spin14(budget14 - 1);
			}
			if (!skippedRun && raw === "run" && Object.hasOwn(RUN_SUBCOMMAND_SKIP, cmd) && i + 1 < args.length) {
				skippedRun = true;
				i += 1;
				return budget14 === 0 ? undefined : spin14(budget14 - 1);
			}
			if (
				raw.length === 0 ||
				raw.includes("://") ||
				raw.includes("=") ||
				UNSAFE_ARG_CHARS.test(raw) ||
				PURE_NUMBER_OR_DURATION.test(raw) ||
				/^s\/.+\//.test(raw)
			) {
				return returning(undefined);
			}
			const source = raw.includes("/") || SCRIPT_EXTENSIONS.test(raw) ? basenameStem(raw) : raw;
			const candidate = splitSlugTokens(source)[0];
			if (!candidate || PURE_NUMBER_OR_DURATION.test(candidate) || candidate === primary) {
				return returning(undefined);
			}
			return returning(candidate);
		};
		{
			const walked2 = unfold(() => spin14(64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return undefined;
}

/**
 * Derive a 1-to-2 token lowercase kebab slug from a shell command (e.g. `cargo-build`, `bun-test`, `sleep`).
 * Falls back to `"sh"` for shell control constructs and `"bash"` when no command tokens survive.
 */
export function deriveBashJobSlug(command: string): string {
	const tokens = firstCommandTokens(command, 0);
	if (tokens.length === 0) return "bash";

	const rawCmd = tokens[0]!.value;
	if (!tokens[0]!.quoted && Object.hasOwn(SHELL_KEYWORDS, rawCmd)) return "sh";

	const cmdStem = basenameStem(rawCmd);
	const primaryParts = splitSlugTokens(cmdStem);
	if (primaryParts.length === 0) return "sh";
	if (primaryParts.length >= MAX_TOKENS) return primaryParts.slice(0, MAX_TOKENS).join("-");

	const primary = primaryParts[0]!;
	const secondary = extractSecondaryToken(primary, tokens.slice(1), primary);
	return secondary ? `${primary}-${secondary}` : primary;
}

/** Derive a 1-to-2 token lowercase kebab slug from a short human title or label. */
export function deriveTextSlug(text: string): string {
	const raw = splitSlugTokens(text);
	const filtered = raw.filter(word => !Object.hasOwn(TITLE_STOP_WORDS, word));
	const words = filtered.length > 0 ? filtered : raw;
	const chosen: string[] = [];
	first(words, word => {
		if (chosen.includes(word)) return;
		chosen.push(word);
		if (chosen.length === MAX_TOKENS) return BREAK;
	});
	return chosen.join("-");
}

/** Derive a 1-to-2 token slug for an `eval` job from its optional title and language (`eval-py` / `eval-js`). */
export function deriveEvalJobSlug(title: string | undefined, language: EvalLanguage): string {
	const fromTitle = title ? deriveTextSlug(title) : "";
	return fromTitle || `eval-${language === "python" ? "py" : "js"}`;
}

/** Normalize a caller-supplied slug hint to a URL-safe, widget-safe 1-to-2 token identifier. */
export function sanitizeJobSlug(slug: string | undefined): string | undefined {
	if (!slug) return undefined;
	const parts = splitSlugTokens(slug).slice(0, MAX_TOKENS);
	return parts.length > 0 ? parts.join("-") : undefined;
}

/** Derive the default base slug for an auto-named managed job. */
export function deriveJobSlug(type: AsyncJobType, label: string, command?: string): string {
	if (type === "bash") return deriveBashJobSlug(command ?? label);
	return deriveTextSlug(label) || type;
}
