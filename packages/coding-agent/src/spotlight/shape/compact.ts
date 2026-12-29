/**
 * Lossless compaction of data dumps: JSON (including pretty JSON cut mid-value) and Python reprs as `key: value`
 * lines and `(N rows) a|b|c` tables, CSV quotes stripped, fixed-width columns as `|`-delimited cells when the columns
 * line up (their padding collapsed otherwise). Every transform applies only where it makes the text shorter.
 */

/** A number whose source spelling `JSON.stringify` would not preserve (`9007199254740993`, `1.0`), kept as-is. */
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first,
	forInKeys,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

interface RawJson {
	readonly rawJSON: string;
}

declare global {
	interface JSON {
		rawJSON(text: string): RawJson;
		isRawJSON(value: unknown): value is RawJson;
	}
}

type Scalar = null | boolean | number | string | RawJson;
type Json = Scalar | Json[] | { [key: string]: Json };

const rawJson = JSON.rawJSON;
const isRaw = JSON.isRawJSON;
const isObj = (v: Json): v is { [key: string]: Json } =>
	v !== null && typeof v === "object" && !Array.isArray(v) && !isRaw(v);
const isScalar = (v: Json): v is Scalar => v === null || typeof v !== "object" || isRaw(v);

/** Appends `items` one by one: a dump's rendered tables can be too long to spread into one call. */
function pushAll(out: string[], items: readonly string[]): void {
	each(items, item => {
		out.push(item);
	});
}

/** A record whose every value is a scalar. */
function isFlat(o: { [key: string]: Json }): boolean {
	{
		const walked = first(forInKeys(o), (k): Returned<boolean> | undefined => {
			if (!isScalar(o[k])) return returning(false);
		});
		if (walked) return walked.value;
	}
	return true;
}

/** Scalar as a table cell: bare unless ambiguous. */
function cell(v: Json): string {
	if (typeof v !== "string") return JSON.stringify(v);
	if (v === "" || /[|\n\r\t]|^\s|\s$/.test(v) || /^(null|true|false|-?\d[\d.eE+-]*)$/.test(v))
		return JSON.stringify(v);
	return v;
}

/** Long strings with newlines (DDL, messages) collapse whitespace runs to one space. */
function inlineString(v: string): string {
	return v.includes("\n") ? v.replace(/\s*\n\s*/g, " ") : v;
}

function render(v: Json, indent: string): string[] {
	if (isScalar(v)) return [`${indent}${typeof v === "string" ? inlineString(v) : JSON.stringify(v)}`];
	if (Array.isArray(v)) {
		if (v.length === 0) return [`${indent}[]`];
		if (v.every(isScalar)) return [`${indent}${JSON.stringify(v)}`];
		if (v.every(x => Array.isArray(x) && x.every(isScalar))) {
			return [`${indent}(${v.length} rows)`, ...v.map(row => `${indent}${(row as Json[]).map(cell).join("|")}`)];
		}
		if (v.every(isObj)) {
			const objs = v as { [key: string]: Json }[];
			const seen = new Set<string>();
			each(objs, o => {
				each(forInKeys(o), k => {
					seen.add(k);
				});
			});
			const keys = [...seen];
			if (objs.every(isFlat)) {
				return [
					`${indent}(${objs.length} rows) ${keys.join("|")}`,
					...objs.map(
						o =>
							`${indent}${keys.map(k => (k in o ? cell(typeof o[k] === "string" ? inlineString(o[k] as string) : o[k]) : "")).join("|")}`,
					),
				];
			}
		}
		const out: string[] = [];
		each(v, x => {
			const lines = render(x, `${indent}  `);
			lines[0] = `${indent}- ${lines[0].slice(indent.length + 2)}`;
			pushAll(out, lines);
		});
		return out;
	}
	const out: string[] = [];
	each(forInKeys(v), k => {
		const x = v[k];
		if (isScalar(x)) out.push(`${indent}${k}: ${typeof x === "string" ? inlineString(x) : JSON.stringify(x)}`);
		else if (Array.isArray(x) && x.every(isScalar)) out.push(`${indent}${k}: ${JSON.stringify(x)}`);
		else {
			const lines = render(x, `${indent}  `);
			if (lines.length === 1) out.push(`${indent}${k}: ${lines[0].trim()}`);
			else {
				out.push(`${indent}${k}:`);
				pushAll(out, lines);
			}
		}
	});
	return out.length ? out : [`${indent}{}`];
}

/** ASCII that strict JSON allows outside strings: whitespace, punctuation, number chars, letters of true/false/null. */
const JSON_BARE = new Uint8Array(128);
each(' \t\n\r{}[]:,"0123456789+-.eEtrufalsn', c => {
	JSON_BARE[c.charCodeAt(0)] = 1;
});

/** A JSON string's characters and closing quote, matched from just past its opening quote. */
// eslint-disable-next-line no-control-regex -- JSON strings cannot hold raw control characters.
const STRING_TAIL = /[^"\\\x00-\x1f]*(?:\\[^][^"\\\x00-\x1f]*)*"/y;

/**
 * Index just past the strict-JSON array/object opening at `start`, or -1 when the text there can't be one: unbalanced
 * or mismatched brackets, a bare non-JSON character, a raw control character in a string. Any end it returns is the
 * matching bracket's. A scan settles every bracket it opens on the way into `ends`, so nested blocks are never rescanned.
 */
function jsonEnd(text: string, start: number, ends: Map<number, number>): number {
	const known = ends.get(start);
	if (known !== undefined) return known;
	const stack: number[] = [];
	let i = start;
	// Returns the value's end, BREAK where it cannot be JSON, or `undefined` to scan on.
	const scan = (budget: number): number | Break | undefined => {
		if (i >= text.length) return BREAK;
		const c = text.charCodeAt(i);
		if (c === 0x22) {
			STRING_TAIL.lastIndex = i + 1;
			if (!STRING_TAIL.test(text)) return BREAK;
			i = STRING_TAIL.lastIndex - 1;
		} else if (c === 0x7b || c === 0x5b) stack.push(i);
		else if (c === 0x7d || c === 0x5d) {
			// `{` + 2 is `}`, `[` + 2 is `]`.
			if (text.charCodeAt(stack[stack.length - 1]) + 2 !== c) return BREAK;
			ends.set(stack.pop()!, i + 1);
			if (stack.length === 0) return i + 1;
		} else if (c >= 128 || !JSON_BARE[c]) return BREAK;
		i++;
		return budget === 0 ? undefined : scan(budget - 1);
	};
	const found = unfold(() => scan(64));
	if (found !== BREAK) return found;
	each(stack, open => {
		ends.set(open, -1);
	});
	return -1;
}

/** Python repr (single quotes, None/True/False, tuples) → JSON text, or undefined when it isn't a plain literal. */
function pyToJson(src: string): string | undefined {
	let out = "";
	{
		let i = 0;
		const spin2 = (budget: number): Returned<string | undefined> | Break | undefined => {
			if (!(i < src.length)) return BREAK;
			const c = src[i];
			if (c === "'" || c === '"') {
				let s = "";
				let j = i + 1;
				{
					const spin = (budget2: number): Break | undefined => {
						if (!(j < src.length && src[j] !== c)) return BREAK;
						if (src[j] === "\\") {
							const n = src[++j];
							s += n === "n" ? "\n" : n === "t" ? "\t" : n;
						} else s += src[j];

						j++;
						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
				if (j >= src.length) return returning(undefined);
				out += JSON.stringify(s);
				i = j;
			} else if (c === "(") out += "[";
			else if (c === ")") out += "]";
			else if (/[A-Za-z_]/.test(c)) {
				const word = /^[A-Za-z_][A-Za-z_0-9.]*/.exec(src.slice(i))?.[0] ?? c;
				if (word === "None") out += "null";
				else if (word === "True") out += "true";
				else if (word === "False") out += "false";
				else if (/^(nan|inf)$/i.test(word)) out += JSON.stringify(word);
				else return returning(undefined);
				i += word.length - 1;
			} else out += c;

			i++;
			return budget === 0 ? undefined : spin2(budget - 1);
		};
		{
			const walked1 = unfold(() => spin2(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return out.replace(/,\s*([\]}])/g, "$1");
}

function parseJson(text: string): Json {
	return JSON.parse(text, (_key: string, value: Json, ctx?: { source?: string }) =>
		typeof value === "number" && ctx?.source && String(value) !== ctx.source ? rawJson(ctx.source) : value,
	);
}

function tryParse(text: string, py: boolean): Json | undefined {
	try {
		return parseJson(text);
	} catch {
		if (!py) return undefined;
		const converted = pyToJson(text);
		if (converted === undefined) return undefined;
		try {
			return parseJson(converted);
		} catch {
			return undefined;
		}
	}
}

/** Worth rendering: holds records/rows (not a lone scalar), and the render is under 80% of the original. */
function compactValue(value: Json, original: string): string[] | undefined {
	if (!isObj(value) && !Array.isArray(value)) return undefined;
	const lines = render(value, "");
	return lines.join("\n").length < original.length * 0.8 ? lines : undefined;
}

/**
 * Every JSON / Python-literal block of `text` densified: multi-line JSON blocks over 300 chars, runs of 3+ one-line
 * flat dicts, one-line JSON or reprs on lines over 300 chars. `strict` (file reads) converts only multi-line JSON.
 */
export function densify(text: string, strict: boolean): { text: string; blocks: number } {
	const lines = text.split("\n");
	const out: string[] = [];
	let blocks = 0;
	const starts: number[] = [];
	const ends = new Map<number, number>();
	let off = 0;
	each(lines, line => {
		starts.push(off);
		off += line.length + 1;
	});
	{
		let i = 0;
		const spin5 = (budget3: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const line = lines[i];
			const trimmed = line.trimEnd();
			if (trimmed.endsWith("{") || trimmed.endsWith("[")) {
				const open = starts[i] + trimmed.length - 1;
				const end = jsonEnd(text, open, ends);
				if (end > 0 && end - open > 300) {
					const src = text.slice(open, end);
					const value = tryParse(src, false);
					const rendered = value === undefined ? undefined : compactValue(value, src);
					if (rendered) {
						blocks++;
						const prefix = trimmed.slice(0, -1).trimEnd();
						if (prefix) out.push(prefix);
						pushAll(out, rendered);
						let j = i;
						{
							const spin3 = (budget4: number): Break | undefined => {
								if (!(j + 1 < lines.length && starts[j + 1] < end)) return BREAK;
								j++;
								return budget4 === 0 ? undefined : spin3(budget4 - 1);
							};
							unfold(() => spin3(64));
						}
						const rest = text.slice(end, starts[j] + lines[j].length).trim();
						if (rest) out.push(rest);
						i = j;
						{
							i++;
							return budget3 === 0 ? undefined : spin5(budget3 - 1);
						}
					}
				}
			}
			if (!strict && /^\s*\{/.test(line)) {
				const run: { [key: string]: Json }[] = [];
				let j = i;
				{
					const spin4 = (budget5: number): Break | undefined => {
						if (!(j < lines.length && /^\s*\{.*\}\s*$/.test(lines[j]))) return BREAK;
						const value = tryParse(lines[j].trim(), true);
						if (value === undefined || !isObj(value) || !isFlat(value)) return BREAK;
						run.push(value);

						j++;
						return budget5 === 0 ? undefined : spin4(budget5 - 1);
					};
					unfold(() => spin4(64));
				}
				const rendered = run.length >= 3 ? compactValue(run, lines.slice(i, j).join("\n")) : undefined;
				if (rendered) {
					blocks++;
					pushAll(out, rendered);
					i = j - 1;
					{
						i++;
						return budget3 === 0 ? undefined : spin5(budget3 - 1);
					}
				}
			}
			if (!strict && line.length > 300) {
				const at = line.search(/[[{]/);
				if (at >= 0) {
					const src = line.slice(at).trim();
					const value = tryParse(src, true);
					const rendered = value === undefined ? undefined : compactValue(value, src);
					if (rendered) {
						blocks++;
						const prefix = line.slice(0, at).trimEnd();
						if (prefix) out.push(prefix);
						pushAll(out, rendered);
						{
							i++;
							return budget3 === 0 ? undefined : spin5(budget3 - 1);
						}
					}
				}
			}
			out.push(line);

			i++;
			return budget3 === 0 ? undefined : spin5(budget3 - 1);
		};
		unfold(() => spin5(64));
	}
	return { text: out.join("\n"), blocks };
}

/**
 * Pretty JSON the command itself cut mid-value, closed after its last complete nested value so `densify` can
 * tabulate the complete part; the incomplete tail stays as printed, after a note. Nothing is dropped.
 */
function salvageTruncated(text: string): string {
	const lines = text.split("\n");
	const out: string[] = [];
	{
		let i = 0;
		const spin9 = (budget6: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const line = lines[i];
			out.push(line);
			if (!/^\S/.test(line) || !/[{[]$/.test(line.trimEnd()) || !/^\s+\S/.test(lines[i + 1] ?? "")) {
				i++;
				return budget6 === 0 ? undefined : spin9(budget6 - 1);
			}
			let j = i + 1;
			{
				const spin6 = (budget7: number): Break | undefined => {
					if (!(j < lines.length && /^\s/.test(lines[j]))) return BREAK;
					j++;
					return budget7 === 0 ? undefined : spin6(budget7 - 1);
				};
				unfold(() => spin6(64));
			}
			if ((j < lines.length && /^[}\]]/.test(lines[j])) || j - i < 20) {
				i++;
				return budget6 === 0 ? undefined : spin9(budget6 - 1);
			}
			{
				let cursor = j - 1;
				const spin8 = (k: number, budget8: number): Break | undefined => {
					if (!(k > i)) return BREAK;
					if (!/^\s+[}\]],?$/.test(lines[k])) {
						if (budget8 === 0) {
							cursor = k - 1;
							return;
						}
						return spin8(k - 1, budget8 - 1);
					}
					const head = [line, ...lines.slice(i + 1, k), lines[k].replace(/,$/, "")].join("\n");
					const stack: string[] = [];
					let quote = false;
					{
						let c = 0;
						const spin7 = (budget9: number): Break | undefined => {
							if (!(c < head.length)) return BREAK;
							const ch = head[c];
							if (quote) {
								if (ch === "\\") c++;
								else if (ch === '"') quote = false;
							} else if (ch === '"') quote = true;
							else if (ch === "{") stack.push("}");
							else if (ch === "[") stack.push("]");
							else if (ch === "}" || ch === "]") stack.pop();

							c++;
							return budget9 === 0 ? undefined : spin7(budget9 - 1);
						};
						unfold(() => spin7(64));
					}
					const open = line.search(/[{[]\s*$/);
					const repaired = `${head}\n${stack.reverse().join("\n")}`;
					try {
						JSON.parse(repaired.slice(open));
					} catch {
						{
							if (budget8 === 0) {
								cursor = k - 1;
								return;
							}
							return spin8(k - 1, budget8 - 1);
						}
					}
					out.pop();
					pushAll(out, repaired.split("\n"));
					out.push(
						"[the command's own output stops mid-value here (cut by the command, not by this display); the incomplete rest follows exactly as printed:]",
					);
					pushAll(out, lines.slice(k + 1, j));
					i = j - 1;
					return BREAK;
				};
				unfold(() => spin8(cursor, 64));
			}

			i++;
			return budget6 === 0 ? undefined : spin9(budget6 - 1);
		};
		unfold(() => spin9(64));
	}
	return out.join("\n");
}

interface LineBlock {
	start: number;
	/** Exclusive. */
	end: number;
	delim?: string;
}

/** Longest run of ≥ `minRun` lines where `ok` holds; -1s when none. */
function longestRun(lines: readonly string[], ok: (line: string) => boolean, minRun: number): LineBlock {
	let best = { start: -1, end: -1 };
	let start = -1;
	{
		let cursor2 = 0;
		const spin10 = (i: number, budget10: number): Break | undefined => {
			if (!(i <= lines.length)) return BREAK;
			if (i < lines.length && ok(lines[i])) {
				if (start < 0) start = i;
			} else if (start >= 0) {
				if (i - start >= minRun && i - start > best.end - best.start) best = { start, end: i };
				start = -1;
			}

			if (budget10 === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin10(i + 1, budget10 - 1);
		};
		unfold(() => spin10(cursor2, 64));
	}
	return best;
}

const delimCount = (line: string, delim: string) => (line.match(delim === "\t" ? /\t/g : /,/g) ?? []).length;

/** CSV/TSV: ≥ 6 lines with the same delimiter count (≥ 2), no leading whitespace. */
function csvBlock(lines: readonly string[]): LineBlock | undefined {
	let best: LineBlock | undefined;
	each(["\t", ","], delim => {
		const run = longestRun(lines, l => delimCount(l, delim) >= 2 && !/^\s/.test(l), 6);
		if (run.start < 0) return;
		const count = delimCount(lines[run.start], delim);
		if (lines.slice(run.start, run.end).some(l => delimCount(l, delim) !== count)) return;
		if (!best || run.end - run.start > best.end - best.start) best = { ...run, delim };
	});
	return best;
}

/** Fixed-width table: ≥ 8 lines whose 2+-space gaps sit at consistent columns (pandas, psql, `column`). */
function alignedBlock(lines: readonly string[]): LineBlock | undefined {
	const run = longestRun(
		lines,
		l => (l.match(/\S {2,}\S/g) ?? []).length >= 2 && (l.match(/ {2,}/g) ?? []).length >= 2,
		8,
	);
	if (run.start < 0) return undefined;
	const positions: number[] = [];
	{
		let cursor3 = run.start;
		const spin11 = (i: number, budget11: number): Break | undefined => {
			if (!(i < run.end)) return BREAK;
			each(lines[i].matchAll(/ {2,}/g), m => {
				positions.push(m.index ?? 0);
			});
			if (budget11 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin11(i + 1, budget11 - 1);
		};
		unfold(() => spin11(cursor3, 64));
	}
	if (!positions.length) return undefined;
	const counts = new Map<number, number>();
	each(positions, p => {
		counts.set(p, (counts.get(p) ?? 0) + 1);
	});
	let covered = 0;
	each(positions, p => {
		let best = 0;
		each(counts, ([c, n]) => {
			if (Math.abs(c - p) <= 2 && n > best) best = n;
		});
		if (best >= (run.end - run.start) * 0.6) covered++;
	});
	if (covered < positions.length * 0.7) return undefined;
	let suspicious = 0;
	{
		let cursor4 = run.start;
		const spin12 = (i: number, budget12: number): Break | undefined => {
			if (!(i < run.end)) return BREAK;
			if (/[.;:]$/.test(lines[i].trim()) || (lines[i].match(/[{}]/g) ?? []).length > 2) suspicious++;

			if (budget12 === 0) {
				cursor4 = i + 1;
				return;
			}
			return spin12(i + 1, budget12 - 1);
		};
		unfold(() => spin12(cursor4, 64));
	}
	if (suspicious > (run.end - run.start) * 0.3) return undefined;
	return run;
}

/** Printable ASCII: one character per display column, so string indices are columns. */
const ASCII_LINE = /^[\x20-\x7e]*$/;

/** `[start, end)` columns of `line`'s non-space runs. */
function tokenRuns(line: string): [number, number][] {
	const runs: [number, number][] = [];
	{
		let i = 0;
		const spin14 = (budget13: number): Break | undefined => {
			if (!(i < line.length)) return BREAK;
			{
				if (line[i] === " ") {
					i++;
					return budget13 === 0 ? undefined : spin14(budget13 - 1);
				}
				const start = i;
				{
					const spin13 = (budget14: number): Break | undefined => {
						if (!(i < line.length && line[i] !== " ")) return BREAK;
						i++;
						return budget14 === 0 ? undefined : spin13(budget14 - 1);
					};
					unfold(() => spin13(64));
				}
				runs.push([start, i]);
			}
			i++;
			return budget13 === 0 ? undefined : spin14(budget13 - 1);
		};
		unfold(() => spin14(64));
	}
	return runs;
}

/**
 * The rows of a printable-ASCII fixed-width block as `|`-delimited cells, or undefined when its columns cannot be told
 * apart without moving a value out of its column (or it holds other characters, whose display width varies). A boundary
 * is a run of 2+ columns blank on every row, so each row gets one separator per boundary and an empty cell stays in its
 * column (`02||bb|cc`); padding blank on every row before the first value is every row's empty first cell
 * (`|aa|bb|cc`). A row's first value may start inside its cell, but only when it is left-aligned there or right-aligned
 * against the cell's edge; every later value must start at a cell edge, and one row must fill every cell but a leading
 * empty one: a row that overflows its column, or padding that only some rows share, would otherwise put values in the
 * wrong cells.
 */
function alignedCells(block: readonly string[]): string[] | undefined {
	let width = 0;
	{
		const walked2 = first(block, (line): Returned<string[] | undefined> | undefined => {
			if (!ASCII_LINE.test(line)) return returning(undefined);
			width = Math.max(width, line.length);
		});
		if (walked2) return walked2.value;
	}
	const blank = new Uint8Array(width).fill(1);
	each(block, line => {
		{
			let i = 0;
			const spin15 = (budget15: number): Break | undefined => {
				if (!(i < line.length)) return BREAK;
				if (line[i] !== " ") blank[i] = 0;
				i++;
				return budget15 === 0 ? undefined : spin15(budget15 - 1);
			};
			unfold(() => spin15(64));
		}
	});
	const boundaries: [number, number][] = [];
	{
		let c = 0;
		const spin17 = (budget16: number): Break | undefined => {
			if (!(c < width)) return BREAK;
			{
				if (!blank[c]) {
					c++;
					return budget16 === 0 ? undefined : spin17(budget16 - 1);
				}
				const start = c;
				{
					const spin16 = (budget17: number): Break | undefined => {
						if (!(c < width && blank[c])) return BREAK;
						c++;
						return budget17 === 0 ? undefined : spin16(budget17 - 1);
					};
					unfold(() => spin16(64));
				}
				if (c < width && c - start >= 2) boundaries.push([start, c]);
			}
			c++;
			return budget16 === 0 ? undefined : spin17(budget16 - 1);
		};
		unfold(() => spin17(64));
	}
	if (!boundaries.length) return undefined;
	// Leading padding is every row's empty first cell, so no row can have a value in that cell.
	const leading = boundaries[0][0] === 0;
	const edges = new Set(boundaries.map(([, end]) => end));
	const cellStarts = [0, ...boundaries.map(([, end]) => end)];
	const cellEnds = boundaries.map(([start]) => start);
	let fullest = 0;
	{
		let cursor5 = 0;
		const spin20 = (i: number, budget18: number): Returned<string[] | undefined> | Break | undefined => {
			if (!(i < block.length)) return BREAK;
			const runs = tokenRuns(block[i]);
			{
				let cursor6 = 1;
				const spin18 = (k: number, budget19: number): Returned<string[] | undefined> | Break | undefined => {
					if (!(k < runs.length)) return BREAK;
					if (!edges.has(runs[k][0])) return returning(undefined);
					if (budget19 === 0) {
						cursor6 = k + 1;
						return;
					}
					return spin18(k + 1, budget19 - 1);
				};
				{
					const walked3 = unfold(() => spin18(cursor6, 64));
					if (walked3 !== undefined && walked3 !== BREAK) return walked3;
				}
			}
			if (runs.length) {
				// The first value has no separator before it: anchor it to its cell's left or right edge, so padding that
				// puts it in a later cell (`aa|bb|cc`, an empty first cell) cannot be read as the first cell's own value.
				const [start, end] = runs[0];
				let cell = cellStarts.length - 1;
				{
					const spin19 = (budget20: number): Break | undefined => {
						if (!(cell > 0 && cellStarts[cell] > start)) return BREAK;
						cell--;
						return budget20 === 0 ? undefined : spin19(budget20 - 1);
					};
					unfold(() => spin19(64));
				}
				if (start !== cellStarts[cell] && end !== cellEnds[cell]) return returning(undefined);
			}
			fullest = Math.max(fullest, runs.length);

			if (budget18 === 0) {
				cursor5 = i + 1;
				return;
			}
			return spin20(i + 1, budget18 - 1);
		};
		{
			const walked4 = unfold(() => spin20(cursor5, 64));
			if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
		}
	}
	if (fullest !== boundaries.length + (leading ? 0 : 1)) return undefined;
	return block.map(line => {
		let row = "";
		let from = 0;
		each(boundaries, ([start, end]) => {
			row += `${line.slice(from, start).trim()}|`;
			from = end;
		});
		return row + line.slice(from).trim();
	});
}

/** numpy array body: ≥ 5 lines of only digits, brackets, dots and padding. */
function numarrayBlock(lines: readonly string[]): LineBlock | undefined {
	const run = longestRun(
		lines,
		l => l.length > 10 && /^[\s[\].,eE+\-\d]*$/.test(l) && /\d/.test(l) && / {2,}/.test(l),
		5,
	);
	return run.start < 0 ? undefined : run;
}

const csvFields = (line: string, delim: string) =>
	line
		.split(delim)
		.map(f =>
			f.length >= 2 && f.startsWith('"') && f.endsWith('"') && !f.slice(1, -1).includes('"') ? f.slice(1, -1) : f,
		);

/**
 * The lossless view of an output: truncated JSON salvaged, JSON/reprs densified, CSV quotes stripped, fixed-width
 * columns to `|`-delimited cells when they line up (their padding collapsed otherwise; when it saves ≥ 20% of the block
 * and > 100 chars), numeric-array padding to one space (> 100 chars).
 */
export function losslessView(output: string): string {
	const lines = densify(salvageTruncated(output), false).text.split("\n");
	const csv = csvBlock(lines);
	if (csv) {
		const delim = csv.delim ?? ",";
		{
			let i = csv.start;
			const spin21 = (budget21: number): Break | undefined => {
				if (!(i < csv.end)) return BREAK;
				const stripped = csvFields(lines[i], delim).join(delim);
				if (stripped.length < lines[i].length) lines[i] = stripped;

				i++;
				return budget21 === 0 ? undefined : spin21(budget21 - 1);
			};
			unfold(() => spin21(64));
		}
	}
	const aligned = alignedBlock(lines);
	if (aligned && (!csv || aligned.start >= csv.end || csv.start >= aligned.end)) {
		const block = lines.slice(aligned.start, aligned.end);
		const compacted = alignedCells(block) ?? block.map(l => l.trimEnd().replace(/ {2,}/g, "|"));
		const before = block.join("\n").length;
		const saved = before - compacted.join("\n").length;
		if (saved >= 0.2 * before && saved > 100) compacted.forEach((l, k) => (lines[aligned.start + k] = l));
	}
	const num = numarrayBlock(lines);
	if (num) {
		const block = lines.slice(num.start, num.end);
		const collapsed = block.map(l => l.replace(/ {2,}/g, " ").trimEnd());
		if (block.join("\n").length - collapsed.join("\n").length > 100) {
			collapsed.forEach((l, k) => (lines[num.start + k] = l));
		}
	}
	return lines.join("\n");
}
