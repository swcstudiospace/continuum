/**
 * `eval` (aliases: js, python, notebook) — code cells executed in the
 * persistent kernel (py/js/rb/jl). Args arrive either as the modern single-cell
 * flat shape (`language`/`code`/`title`/`timeout`/`reset`), a legacy `cells`
 * array, or a legacy framed `input` string (`*** Cell`, `*** Begin LANG`,
 * `===== info =====`); all render as discrete highlighted cells. When the result
 * carries typed per-cell details, each cell's output is interleaved beneath its code.
 */
import { splitAroundViews } from "@swcstudio/continuum-utils/view-split";
import type { ReactNode } from "react";
import { Markdown } from "../../components/transcript/Markdown";
import { Badges, CodeBlock, InvalidArg, Note, Output, ResultImages, ResultText } from "../parts";
import type { ToolRenderer, ToolRenderProps } from "../types";
import { argsDigest, detailsRecord, isRecord, normalizeWs, num, str, truncate } from "../util";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

interface EvalCell {
	lang: string;
	title: string;
	/** Display attributes, e.g. "t=60s", "rst". */
	attrs: string[];
	code: string;
}

const HLJS_LANG: Record<string, string> = {
	py: "python",
	js: "javascript",
	ts: "typescript",
	rb: "ruby",
	jl: "julia",
};

/** Map an eval language token to its canonical short id, or null when unknown. */
function evalLangAlias(token: string | undefined): string | null {
	const t = (token ?? "").toUpperCase();
	if (t === "PY" || t === "PYTHON" || t === "IPY" || t === "IPYTHON") return "py";
	if (t === "JS" || t === "JAVASCRIPT") return "js";
	if (t === "TS" || t === "TYPESCRIPT") return "ts";
	if (t === "RB" || t === "RUBY") return "rb";
	if (t === "JL" || t === "JULIA") return "jl";
	return null;
}

/** Tokenize a `*** Cell` header attribute list, preserving quoted segments. */
function tokenizeCellAttrs(input: string): string[] {
	const tokens: string[] = [];
	let i = 0;
	{
		const spin4 = (budget: number): Break | undefined => {
			if (!(i < input.length)) return BREAK;
			{
				const spin = (budget2: number): Break | undefined => {
					if (!(i < input.length && /\s/.test(input[i]))) return BREAK;
					i++;
					return budget2 === 0 ? undefined : spin(budget2 - 1);
				};
				unfold(() => spin(64));
			}
			if (i >= input.length) return BREAK;
			let tok = "";
			{
				const spin3 = (budget3: number): Break | undefined => {
					if (!(i < input.length && !/\s/.test(input[i]))) return BREAK;
					const ch = input[i];
					if (ch === '"' || ch === "'") {
						tok += ch;
						i++;
						{
							const spin2 = (budget4: number): Break | undefined => {
								if (!(i < input.length && input[i] !== ch)) return BREAK;
								tok += input[i];
								i++;

								return budget4 === 0 ? undefined : spin2(budget4 - 1);
							};
							unfold(() => spin2(64));
						}
						if (i < input.length) {
							tok += input[i];
							i++;
						}
					} else {
						tok += ch;
						i++;
					}

					return budget3 === 0 ? undefined : spin3(budget3 - 1);
				};
				unfold(() => spin3(64));
			}
			tokens.push(tok);

			return budget === 0 ? undefined : spin4(budget - 1);
		};
		unfold(() => spin4(64));
	}
	return tokens;
}

/** Canonical `*** Cell <attrs>` framing. */
function parseEvalCellsCell(text: string): EvalCell[] {
	const CELL = /^\*{2,}\s*Cell\b\s*(.*)$/i;
	const END = /^\*{2,}\s*End\b.*$/i;
	const ATTR = /^([a-zA-Z][\w-]*)(?::(?:"([^"]*)"|'([^']*)'|(.*)))?$/;
	const DUR = /^\d+(?:ms|s|m)?$/;
	const ID_KEYS = ["id", "title", "name", "cell", "file", "label"];
	const T_KEYS = ["t", "timeout", "duration", "time"];
	const RST_KEYS = ["rst", "reset"];
	const lines = text.split("\n");
	if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
	const cells: EvalCell[] = [];
	let i = 0;
	{
		const spin5 = (budget5: number): Break | undefined => {
			if (!(i < lines.length && lines[i].trim() === "")) return BREAK;
			i++;
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		unfold(() => spin5(64));
	}
	{
		const spin9 = (budget6: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const m = CELL.exec(lines[i]);
			if (!m) {
				i++;
				return budget6 === 0 ? undefined : spin9(budget6 - 1);
			}
			const tokens = tokenizeCellAttrs(m[1] ?? "");
			let lang: string | null = null;
			let title = "";
			const attrs: string[] = [];
			let bareReset = false;
			const titleParts: string[] = [];
			each(tokens, tok => {
				if (RST_KEYS.includes(tok.toLowerCase())) {
					bareReset = true;
					return;
				}
				const am = ATTR.exec(tok);
				if (am && tok.includes(":")) {
					const key = am[1].toLowerCase();
					const value = am[2] ?? am[3] ?? am[4] ?? "";
					const lc = evalLangAlias(key);
					if (lc) {
						if (!lang) lang = lc;
						if (!title && value) title = value;
						return;
					}
					if (ID_KEYS.includes(key)) {
						if (!title) title = value;
						return;
					}
					if (T_KEYS.includes(key)) {
						attrs.push(`t=${value}`);
						return;
					}
					if (RST_KEYS.includes(key)) attrs.push("rst");
					return;
				}
				const lc = evalLangAlias(tok);
				if (lc && !lang) {
					lang = lc;
					return;
				}
				if (DUR.test(tok)) {
					attrs.push(`t=${tok}`);
					return;
				}
				titleParts.push(tok);
			});
			if (!title && titleParts.length > 0) title = titleParts.join(" ");
			if (bareReset) attrs.push("rst");
			i++;
			const codeLines: string[] = [];
			{
				const spin6 = (budget7: number): Break | undefined => {
					if (!(i < lines.length)) return BREAK;
					if (END.test(lines[i])) {
						i++;
						return BREAK;
					}
					if (CELL.test(lines[i])) return BREAK;
					codeLines.push(lines[i]);
					i++;

					return budget7 === 0 ? undefined : spin6(budget7 - 1);
				};
				unfold(() => spin6(64));
			}
			{
				const spin7 = (budget8: number): Break | undefined => {
					if (!(codeLines.length > 0 && codeLines[codeLines.length - 1].trim() === "")) return BREAK;
					codeLines.pop();
					return budget8 === 0 ? undefined : spin7(budget8 - 1);
				};
				unfold(() => spin7(64));
			}
			cells.push({ lang: lang ?? "py", title, attrs, code: codeLines.join("\n") });
			{
				const spin8 = (budget9: number): Break | undefined => {
					if (!(i < lines.length && lines[i].trim() === "")) return BREAK;
					i++;
					return budget9 === 0 ? undefined : spin8(budget9 - 1);
				};
				unfold(() => spin8(64));
			}

			return budget6 === 0 ? undefined : spin9(budget6 - 1);
		};
		unfold(() => spin9(64));
	}
	return cells;
}

/** Older `*** Begin LANG` / `*** Title:` / `*** End` framing. */
function parseEvalCellsBegin(text: string): EvalCell[] {
	const BEGIN = /^\*{2,}\s*Begin\b\s*(\S+)?\s*$/i;
	const END = /^\*{2,}\s*End\b.*$/i;
	const TITLE = /^\*{2,}\s*Title\s*:\s*(.+?)\s*$/i;
	const TIMEOUT = /^\*{2,}\s*Timeout\s*:\s*(\S+)\s*$/i;
	const RESET = /^\*{2,}\s*Reset\s*$/i;
	const lines = text.split("\n");
	if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
	const cells: EvalCell[] = [];
	let i = 0;
	{
		const spin10 = (budget10: number): Break | undefined => {
			if (!(i < lines.length && lines[i].trim() === "")) return BREAK;
			i++;
			return budget10 === 0 ? undefined : spin10(budget10 - 1);
		};
		unfold(() => spin10(64));
	}
	{
		const spin15 = (budget11: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const beginMatch = BEGIN.exec(lines[i]);
			if (!beginMatch) {
				i++;
				return budget11 === 0 ? undefined : spin15(budget11 - 1);
			}
			const lang = evalLangAlias(beginMatch[1]) ?? "py";
			i++;
			let title = "";
			const attrs: string[] = [];
			{
				const spin11 = (budget12: number): Break | undefined => {
					if (!(i < lines.length)) return BREAK;
					const tm = TITLE.exec(lines[i]);
					if (tm) {
						if (!title) title = tm[1];
						i++;
						return budget12 === 0 ? undefined : spin11(budget12 - 1);
					}
					const to = TIMEOUT.exec(lines[i]);
					if (to) {
						attrs.push(`t=${to[1]}`);
						i++;
						return budget12 === 0 ? undefined : spin11(budget12 - 1);
					}
					if (RESET.test(lines[i])) {
						attrs.push("rst");
						i++;
						return budget12 === 0 ? undefined : spin11(budget12 - 1);
					}
					return BREAK;
				};
				unfold(() => spin11(64));
			}
			const codeLines: string[] = [];
			{
				const spin12 = (budget13: number): Break | undefined => {
					if (!(i < lines.length)) return BREAK;
					if (END.test(lines[i])) {
						i++;
						return BREAK;
					}
					if (BEGIN.test(lines[i])) return BREAK;
					codeLines.push(lines[i]);
					i++;

					return budget13 === 0 ? undefined : spin12(budget13 - 1);
				};
				unfold(() => spin12(64));
			}
			{
				const spin13 = (budget14: number): Break | undefined => {
					if (!(codeLines.length > 0 && codeLines[codeLines.length - 1].trim() === "")) return BREAK;
					codeLines.pop();
					return budget14 === 0 ? undefined : spin13(budget14 - 1);
				};
				unfold(() => spin13(64));
			}
			cells.push({ lang, title, attrs, code: codeLines.join("\n") });
			{
				const spin14 = (budget15: number): Break | undefined => {
					if (!(i < lines.length && lines[i].trim() === "")) return BREAK;
					i++;
					return budget15 === 0 ? undefined : spin14(budget15 - 1);
				};
				unfold(() => spin14(64));
			}

			return budget11 === 0 ? undefined : spin15(budget11 - 1);
		};
		unfold(() => spin15(64));
	}
	return cells;
}

/** Oldest `===== info =====` bar framing; bare code becomes one python cell. */
function parseEvalCellsLegacy(input: string): EvalCell[] {
	const HEADER = /^={5,}\s*(.*?)\s*={5,}\s*$/;
	const lines = input.split("\n");
	const cells: EvalCell[] = [];
	let inheritedLang = "py";
	let current: EvalCell | null = null;
	each(lines, line => {
		const m = HEADER.exec(line);
		if (m) {
			if (current) cells.push(current);
			const info = m[1] ?? "";
			let lang = inheritedLang;
			let title = "";
			const langMatch = info.match(/^(py|js|ts|rb|jl)(?::"([^"]*)")?/);
			if (langMatch) {
				lang = langMatch[1];
				if (langMatch[2]) title = langMatch[2];
			}
			if (!title) {
				const idMatch = info.match(/id:"([^"]*)"/);
				if (idMatch) title = idMatch[1];
			}
			inheritedLang = lang;
			const attrs: string[] = [];
			const tMatch = info.match(/(?:^|\s)t:(\S+)/);
			if (tMatch) attrs.push(`t=${tMatch[1]}`);
			if (/(?:^|\s)rst(?:\s|$)/.test(info)) attrs.push("rst");
			current = { lang, title, attrs, code: "" };
		} else {
			if (!current) current = { lang: inheritedLang, title: "", attrs: [], code: "" };
			current.code += (current.code ? "\n" : "") + line;
		}
	});
	if (current) cells.push(current);
	return cells.map(c => ({ ...c, code: c.code.replace(/\s+$/, "") }));
}

function parseEvalCells(input: string): EvalCell[] {
	if (/^\*{2,}\s*Cell\b/im.test(input)) return parseEvalCellsCell(input);
	if (/^\*{2,}\s*Begin\b/im.test(input)) return parseEvalCellsBegin(input);
	return parseEvalCellsLegacy(input);
}

/** Cells from either arg shape; `name` disambiguates legacy alias tools. */
function cellsFromArgs(args: Record<string, unknown>, name: string): EvalCell[] {
	const raw = args.cells;
	if (Array.isArray(raw)) {
		const out: EvalCell[] = [];
		each(raw, item => {
			if (!isRecord(item)) return;
			const attrs: string[] = [];
			const timeout = num(item.timeout);
			if (timeout !== null) attrs.push(`t=${timeout}s`);
			if (item.reset === true) attrs.push("rst");
			out.push({
				lang: evalLangAlias(str(item.language) ?? undefined) ?? "py",
				title: str(item.title) ?? "",
				attrs,
				code: str(item.code) ?? "",
			});
		});
		return out;
	}
	const input = str(args.input);
	if (input !== null) return parseEvalCells(input).filter(c => c.code !== "" || c.title !== "");
	const code = str(args.code);
	if (code !== null) {
		const attrs: string[] = [];
		const timeout = num(args.timeout);
		if (timeout !== null) attrs.push(`t=${timeout}s`);
		if (args.reset === true) attrs.push("rst");
		const lang = evalLangAlias(str(args.language) ?? undefined) ?? (name === "js" ? "js" : "py");
		return [{ lang, title: str(args.title) ?? "", attrs, code }];
	}
	return [];
}

/** Per-cell execution result from `result.details.cells` (typed by the tool). */
interface DetailCell {
	index: number;
	title: string;
	code: string;
	lang: string | null;
	output: string;
	status: string;
	durationMs: number | null;
	exitCode: number | null;
	views: EvalViewEntry[];
}

interface EvalTableColumn {
	head: string;
	numeric: boolean;
}

/** A pretty view of part of a cell's printed output (mirrors the tool's `EvalView`). */
type EvalView =
	| { kind: "table"; columns: EvalTableColumn[]; rows: string[][] }
	| { kind: "json"; value: unknown }
	| { kind: "markdown"; text: string };

interface EvalViewEntry {
	text: string;
	view: EvalView;
}

function viewOf(raw: unknown): EvalView | null {
	if (!isRecord(raw)) return null;
	switch (raw.kind) {
		case "table": {
			if (!Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return null;
			const columns: EvalTableColumn[] = [];
			{
				const walked = firstKernel(raw.columns, (col): Returned<EvalView | null> | undefined => {
					if (!isRecord(col) || typeof col.head !== "string") return returning(null);
					columns.push({ head: col.head, numeric: col.numeric === true });
				});
				if (walked) return walked.value;
			}
			const rows: string[][] = [];
			{
				const walked1 = firstKernel(raw.rows, (row): Returned<EvalView | null> | undefined => {
					if (!Array.isArray(row)) return returning(null);
					rows.push(row.map(cell => (typeof cell === "string" ? cell : String(cell))));
				});
				if (walked1) return walked1.value;
			}
			return { kind: "table", columns, rows };
		}
		case "json":
			return "value" in raw ? { kind: "json", value: raw.value } : null;
		case "markdown":
			return typeof raw.text === "string" ? { kind: "markdown", text: raw.text } : null;
		default:
			return null;
	}
}

function viewsOf(raw: unknown): EvalViewEntry[] {
	if (!Array.isArray(raw)) return [];
	const out: EvalViewEntry[] = [];
	each(raw, item => {
		if (!isRecord(item) || typeof item.text !== "string") return;
		const view = viewOf(item.view);
		if (view) out.push({ text: item.text, view });
	});
	return out;
}

function jsonText(value: unknown): string {
	try {
		return JSON.stringify(value, null, 2) ?? String(value);
	} catch {
		return String(value);
	}
}

function ViewBlock({ view }: { view: EvalView }): ReactNode {
	switch (view.kind) {
		case "table":
			return (
				<div className="tr-md">
					<table>
						<thead>
							<tr>
								{view.columns.map((col, c) => (
									<th key={`h${c}`} style={col.numeric ? { textAlign: "right" } : undefined}>
										{col.head}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{view.rows.map((row, r) => (
								<tr key={`r${r}`}>
									{row.map((cell, c) => (
										<td key={`c${c}`} style={view.columns[c]?.numeric ? { textAlign: "right" } : undefined}>
											{cell}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			);
		case "json":
			return <Output text={jsonText(view.value)} lang="json" variant="code" maxLines={12} />;
		case "markdown":
			return <Markdown text={view.text} />;
	}
}

function CellOutput({ cell }: { cell: DetailCell }): ReactNode {
	const error = cell.status === "error";
	const parts = splitAroundViews(cell.output, cell.views);
	return parts.map((part, i) =>
		part.kind === "text" ? (
			<Output key={`p${i}`} text={part.text} maxLines={12} error={error} />
		) : (
			<ViewBlock key={`p${i}`} view={part.view} />
		),
	);
}

function detailCellsOf(details: Record<string, unknown> | null): DetailCell[] {
	const raw = details?.cells;
	if (!Array.isArray(raw)) return [];
	const out: DetailCell[] = [];
	{
		let cursor = 0;
		const spin16 = (i: number, budget16: number): Break | undefined => {
			if (!(i < raw.length)) return BREAK;
			const item: unknown = raw[i];
			if (!isRecord(item)) {
				if (budget16 === 0) {
					cursor = i + 1;
					return;
				}
				return spin16(i + 1, budget16 - 1);
			}
			const language = str(item.language);
			out.push({
				index: num(item.index) ?? i,
				title: str(item.title) ?? "",
				code: str(item.code) ?? "",
				lang: language !== null ? (evalLangAlias(language) ?? "py") : null,
				output: str(item.output) ?? "",
				status: str(item.status) ?? "",
				durationMs: num(item.durationMs),
				exitCode: num(item.exitCode),
				views: viewsOf(item.views),
			});

			if (budget16 === 0) {
				cursor = i + 1;
				return;
			}
			return spin16(i + 1, budget16 - 1);
		};
		unfold(() => spin16(cursor, 64));
	}
	return out;
}

function renderCells(args: Record<string, unknown>, name: string, detailCells: DetailCell[]): EvalCell[] {
	const cells = cellsFromArgs(args, name);
	if (cells.length > 0) return cells;
	return detailCells.map(c => ({ lang: c.lang ?? "py", title: c.title, attrs: [], code: c.code }));
}

function Summary({ name, args, result }: ToolRenderProps): ReactNode {
	const cells = renderCells(args, name, detailCellsOf(detailsRecord(result)));
	if (cells.length === 0) return <span className="tv-muted">{argsDigest(args)}</span>;
	const first = cells[0];
	const label = first.title || normalizeWs(first.code.split("\n").find(l => l.trim() !== "") ?? "");
	const langs = [...new Set(cells.map(c => c.lang))];
	return (
		<>
			{label && <span>{truncate(label, 72)}</span>}
			<Badges items={[cells.length > 1 ? `${cells.length} cells` : null, ...langs]} />
		</>
	);
}

function Body({ name, args, result }: ToolRenderProps): ReactNode {
	const details = detailsRecord(result);
	const detailCells = detailCellsOf(details);
	const cells = renderCells(args, name, detailCells);

	if (cells.length === 0) {
		const badArgs = !Array.isArray(args.cells) && str(args.input) === null && str(args.code) === null;
		return (
			<>
				{badArgs && <InvalidArg what="cells" />}
				<ResultImages result={result} />
				<ResultText result={result} maxLines={12} />
			</>
		);
	}

	const notice = str(details?.notice);

	return (
		<>
			<div className="tv-cells">
				{cells.map((cell, i) => {
					const dc = detailCells.find(c => c.index === i) ?? detailCells[i];
					const titleParts: string[] = [];
					if (cell.title) titleParts.push(cell.title);
					titleParts.push(cell.lang);
					titleParts.push(...cell.attrs);
					if (dc) {
						if (dc.durationMs !== null) {
							const ms = dc.durationMs;
							titleParts.push(ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`);
						}
						if (dc.status === "error")
							titleParts.push(dc.exitCode !== null ? `error (exit ${dc.exitCode})` : "error");
					}
					return (
						<div className="tv-cell" key={`c${i}`}>
							<CodeBlock code={cell.code} lang={HLJS_LANG[cell.lang] ?? null} title={titleParts.join(" · ")} />
							{dc && dc.output !== "" && <CellOutput cell={dc} />}
						</div>
					);
				})}
			</div>
			{notice && <Note>{notice}</Note>}
			<ResultImages result={result} />
			{detailCells.length === 0 && <ResultText result={result} maxLines={12} />}
		</>
	);
}

export const evalRenderer: ToolRenderer = { Summary, Body };
