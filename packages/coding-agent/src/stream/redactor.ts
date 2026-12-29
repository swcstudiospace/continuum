import { getAgentDir, getDotenvEnvValues, logger } from "@swcstudio/continuum-utils";
import { builtinCredentialSecretEntries, collectEnvSecrets, loadSecrets } from "../secrets";
import { CREDENTIAL_PREFIX_RULES } from "../secrets/patterns";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const REDACTION = "••••••";
const MIN_PLAIN_SECRET_LENGTH = 8;
const MIN_TYPED_PREFIX_LENGTH = 6;
const SECRET_NAME_RE = /(KEY|SECRET|TOKEN|PASSWORD|PASSWD|PASS|AUTH|CREDENTIAL|PRIVATE|OAUTH)(_|$)/i;
const ASSIGNMENT_RE = /["']?([A-Za-z_][A-Za-z0-9_]*)["']?\s*(?:=|:)\s*(?:"([^"\s]{4,})"|'([^'\s]{4,})'|([^\s"']{4,}))/g;
const CONNECTION_URL_RE = /[a-z][a-z0-9+.-]*:\/\/[^/:@?#\s]*:([^/?#@\s]+)@/gi;

interface PlainSecret {
	readonly value: string;
	readonly prefix: string;
}

/** Irreversible, deliberately conservative terminal-row redaction for public streams. */
export class StreamRedactor {
	#patterns: readonly RegExp[];
	#plainSecrets: readonly PlainSecret[];

	constructor(patterns: readonly RegExp[], plainSecrets: readonly PlainSecret[]) {
		this.#patterns = patterns;
		this.#plainSecrets = plainSecrets;
	}

	/** Build a redactor from configured secrets, the environment, and user regex sources. */
	static async load(cwd: string, extraPatterns: readonly string[]): Promise<StreamRedactor> {
		const patterns: RegExp[] = builtinCredentialSecretEntries().map(entry => {
			const flags = entry.flags?.includes("g") ? entry.flags : `${entry.flags ?? ""}g`;
			return new RegExp(entry.content, flags);
		});

		const tokenPrefixSources = CREDENTIAL_PREFIX_RULES.filter(rule => rule.mode === "token").map(rule => rule.source);
		const linePrefixSources = CREDENTIAL_PREFIX_RULES.filter(rule => rule.mode === "line").map(rule => rule.source);
		const bearerPrefixSources = CREDENTIAL_PREFIX_RULES.filter(rule => rule.mode === "bearer-token").map(
			rule => rule.source,
		);
		// Left boundary keeps `desk-lamp` from tripping the bare `sk-` introducer.
		patterns.push(new RegExp(`(?<![A-Za-z0-9_-])(?:${tokenPrefixSources.join("|")})\\S*`, "g"));
		patterns.push(new RegExp(`(?:${linePrefixSources.join("|")})[^\\r\\n]*`, "g"));
		patterns.push(new RegExp(`(?<=\\b(?:${bearerPrefixSources.join("|")}))\\S+`, "gi"));

		each(extraPatterns, source => {
			try {
				patterns.push(new RegExp(source, "g"));
			} catch (error) {
				logger.warn("Skipping invalid stream redaction pattern", { source, error: String(error) });
			}
		});

		const values = new Set<string>();
		const configured = await loadSecrets(cwd, getAgentDir());
		each(configured, entry => {
			if (entry.type === "plain" && entry.content.length >= MIN_PLAIN_SECRET_LENGTH) values.add(entry.content);
		});
		each(collectEnvSecrets(), entry => {
			if (entry.content.length >= MIN_PLAIN_SECRET_LENGTH) values.add(entry.content);
		});
		each(getDotenvEnvValues(cwd), value => {
			if (value.length >= MIN_PLAIN_SECRET_LENGTH) values.add(value);
		});

		const plainSecrets = [...values].map(value => ({ value, prefix: value.slice(0, MIN_TYPED_PREFIX_LENGTH) }));
		return new StreamRedactor(patterns, plainSecrets);
	}

	/** Redact one ANSI terminal row, dropping styling whenever any sensitive span is found. */
	redactRow(row: string): string {
		const plain = Bun.stripANSI(row);
		const spans: number[] = [];

		each(this.#patterns, pattern => {
			pattern.lastIndex = 0;
			let match: RegExpExecArray | null;
			{
				const spin = (budget: number): Break | undefined => {
					if (!((match = pattern.exec(plain)) !== null)) return BREAK;
					if (match[0].length > 0) {
						spans.push(match.index, match.index + match[0].length);
					} else {
						pattern.lastIndex++;
					}

					return budget === 0 ? undefined : spin(budget - 1);
				};
				unfold(() => spin(64));
			}
		});

		ASSIGNMENT_RE.lastIndex = 0;
		let assignment: RegExpExecArray | null;
		{
			const spin2 = (budget2: number): Break | undefined => {
				if (!((assignment = ASSIGNMENT_RE.exec(plain)) !== null)) return BREAK;
				if (!SECRET_NAME_RE.test(assignment[1])) return budget2 === 0 ? undefined : spin2(budget2 - 1);
				const value = assignment[2] ?? assignment[3] ?? assignment[4];
				const start = assignment.index + assignment[0].lastIndexOf(value);
				spans.push(start, start + value.length);

				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			};
			unfold(() => spin2(64));
		}

		CONNECTION_URL_RE.lastIndex = 0;
		let connection: RegExpExecArray | null;
		{
			const spin3 = (budget3: number): Break | undefined => {
				if (!((connection = CONNECTION_URL_RE.exec(plain)) !== null)) return BREAK;
				const password = connection[1];
				const start = connection.index + connection[0].lastIndexOf(password);
				spans.push(start, start + password.length);

				return budget3 === 0 ? undefined : spin3(budget3 - 1);
			};
			unfold(() => spin3(64));
		}

		each(this.#plainSecrets, secret => {
			let start = plain.indexOf(secret.prefix);
			{
				const spin5 = (budget4: number): Break | undefined => {
					if (!(start !== -1)) return BREAK;
					let length = MIN_TYPED_PREFIX_LENGTH;
					{
						const spin4 = (budget5: number): Break | undefined => {
							if (
								!(
									length < secret.value.length &&
									start + length < plain.length &&
									plain.charCodeAt(start + length) === secret.value.charCodeAt(length)
								)
							)
								return BREAK;
							length++;

							return budget5 === 0 ? undefined : spin4(budget5 - 1);
						};
						unfold(() => spin4(64));
					}
					spans.push(start, start + length);
					start = plain.indexOf(secret.prefix, start + 1);

					return budget4 === 0 ? undefined : spin5(budget4 - 1);
				};
				unfold(() => spin5(64));
			}
		});

		if (spans.length === 0) return row;

		{
			let cursor2 = 2;
			const spin7 = (index: number, budget6: number): Break | undefined => {
				if (!(index < spans.length)) return BREAK;
				{
					const start = spans[index];
					const end = spans[index + 1];
					let cursor = index;
					{
						const spin6 = (budget7: number): Break | undefined => {
							if (!(cursor > 0 && spans[cursor - 2] > start)) return BREAK;
							spans[cursor] = spans[cursor - 2];
							spans[cursor + 1] = spans[cursor - 1];
							cursor -= 2;

							return budget7 === 0 ? undefined : spin6(budget7 - 1);
						};
						unfold(() => spin6(64));
					}
					spans[cursor] = start;
					spans[cursor + 1] = end;
				}
				if (budget6 === 0) {
					cursor2 = index + 2;
					return;
				}
				return spin7(index + 2, budget6 - 1);
			};
			unfold(() => spin7(cursor2, 64));
		}

		let mergedLength = 0;
		{
			let cursor3 = 0;
			const spin8 = (index: number, budget8: number): Break | undefined => {
				if (!(index < spans.length)) return BREAK;
				const start = spans[index];
				const end = spans[index + 1];
				if (mergedLength > 0 && start < spans[mergedLength - 1]) {
					spans[mergedLength - 1] = Math.max(spans[mergedLength - 1], end);
					{
						if (budget8 === 0) {
							cursor3 = index + 2;
							return;
						}
						return spin8(index + 2, budget8 - 1);
					}
				}
				spans[mergedLength++] = start;
				spans[mergedLength++] = end;

				if (budget8 === 0) {
					cursor3 = index + 2;
					return;
				}
				return spin8(index + 2, budget8 - 1);
			};
			unfold(() => spin8(cursor3, 64));
		}

		let output = "";
		let cursor = 0;
		{
			let cursor4 = 0;
			const spin9 = (index: number, budget9: number): Break | undefined => {
				if (!(index < mergedLength)) return BREAK;
				output += plain.slice(cursor, spans[index]);
				output += REDACTION;
				cursor = spans[index + 1];

				if (budget9 === 0) {
					cursor4 = index + 2;
					return;
				}
				return spin9(index + 2, budget9 - 1);
			};
			unfold(() => spin9(cursor4, 64));
		}
		return output + plain.slice(cursor);
	}
}
