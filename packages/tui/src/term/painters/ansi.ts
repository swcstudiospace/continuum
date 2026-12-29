/**
 * `ansi`: raw terminal output (a command's stdout) as rows.
 *
 * The text is replayed on a small line screen first, so what a terminal
 * would show is what the rows show: `\r` returns to the line start and later
 * text overwrites it (progress bars), `\b` steps back, `CSI K` erases, cursor
 * moves (`CSI A/B/C/D/G/E/F`) address earlier lines. SGR and OSC 8 links are
 * kept per cell; other controls are dropped.
 *
 * Collapsed, `preview.lines` clamps the rows (the tail when `follow`), with a
 * dim count of the rows left out.
 */
import { segmentGraphemes } from "@swcstudio/continuum-utils/graphemes";
import type { TspAnsiProps } from "@swcstudio/continuum-wire";
import { escapeLength } from "@swcstudio/continuum-utils/ansi-escape";
import { SgrState, sgrParams } from "../../text/ansi";
import { replaceTabs, visibleWidth, wrap } from "../../text/width";
import { type Block, definePainter, EMPTY_BLOCK, type PaintContext } from "../paint";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

interface ScreenCell {
	readonly ch: string;
	/** SGR re-establishing the cell's style ("" when plain). */
	readonly style: string;
	/** OSC 8 target ("" when none). */
	readonly link: string;
	/** Cells the character covers (0 for the trailing half of a wide character). */
	readonly width: number;
}

const BLANK: ScreenCell = { ch: " ", style: "", link: "", width: 1 };

/** Whether the text needs the line screen (anything beyond SGR, OSC 8 and newlines). */
function needsScreen(text: string): boolean {
	if (text.includes("\r") || text.includes("\b")) return true;
	{
		let i = text.indexOf("\x1b");
		const spin = (budget: number): Returned<boolean> | Break | undefined => {
			if (!(i !== -1)) return BREAK;
			const length = escapeLength(text, i);
			if (length === 0) {
				i = text.indexOf("\x1b", i + 1);
				return budget === 0 ? undefined : spin(budget - 1);
			}
			const sequence = text.slice(i, i + length);
			if (sgrParams(sequence) !== undefined || sequence.startsWith("\x1b]8;")) {
				i = text.indexOf("\x1b", i + 1);
				return budget === 0 ? undefined : spin(budget - 1);
			}
			return returning(true);
		};
		{
			const walked = unfold(() => spin(64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	return false;
}

/** OSC 8 target of a hyperlink sequence ("" closes the link). */
function linkTarget(sequence: string): string {
	const body = sequence.slice(4).replace(/\x07$|\x1b\\$/, "");
	const semi = body.indexOf(";");
	return semi === -1 ? "" : body.slice(semi + 1);
}

/**
 * The lines `text` leaves on a terminal: overwrites, erases and cursor moves
 * applied, styles kept. Trailing blanks of each line are dropped.
 */
export function ansiLines(text: string): string[] {
	const source = replaceTabs(text.replace(/\r\n/g, "\n"));
	if (!needsScreen(source)) return source.split("\n");
	const lines: ScreenCell[][] = [[]];
	let row = 0;
	let col = 0;
	const sgr = new SgrState();
	let style = "";
	let link = "";
	const line = (): ScreenCell[] => {
		{
			const spin2 = (budget2: number): Break | undefined => {
				if (!(lines.length <= row)) return BREAK;
				lines.push([]);
				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			};
			unfold(() => spin2(64));
		}
		return lines[row]!;
	};
	const put = (ch: string): void => {
		const cells = line();
		const width = Math.max(0, visibleWidth(ch));
		if (width === 0) {
			const prev = cells[col - 1];
			if (prev) cells[col - 1] = { ...prev, ch: prev.ch + ch };
			return;
		}
		{
			const spin3 = (budget3: number): Break | undefined => {
				if (!(cells.length < col)) return BREAK;
				cells.push(BLANK);
				return budget3 === 0 ? undefined : spin3(budget3 - 1);
			};
			unfold(() => spin3(64));
		}
		// Overwriting half of a wide character blanks its other half.
		if (cells[col]?.width === 0 && col > 0) cells[col - 1] = BLANK;
		if (cells[col + width - 1]?.width === 2 || cells[col + width]?.width === 0) {
			{
				let i = col + width;
				const spin4 = (budget4: number): Break | undefined => {
					if (!(cells[i]?.width === 0)) return BREAK;
					cells[i] = BLANK;
					i++;
					return budget4 === 0 ? undefined : spin4(budget4 - 1);
				};
				unfold(() => spin4(64));
			}
		}
		cells[col] = { ch, style, link, width };
		{
			let i = 1;
			const spin5 = (budget5: number): Break | undefined => {
				if (!(i < width)) return BREAK;
				cells[col + i] = { ch: "", style, link, width: 0 };
				i++;
				return budget5 === 0 ? undefined : spin5(budget5 - 1);
			};
			unfold(() => spin5(64));
		}
		col += width;
	};
	const csi = (sequence: string): void => {
		const final = sequence[sequence.length - 1]!;
		const params = sequence.slice(2, -1);
		const n = Number.parseInt(params, 10);
		const count = Number.isNaN(n) || n === 0 ? 1 : n;
		const cells = line();
		switch (final) {
			case "K": {
				const mode = Number.isNaN(n) ? 0 : n;
				if (mode === 0) cells.length = Math.min(cells.length, col);
				else if (mode === 1) {
					let i = 0;
					const spin6 = (budget6: number): Break | undefined => {
						if (!(i <= col && i < cells.length)) return BREAK;
						cells[i] = BLANK;
						i++;
						return budget6 === 0 ? undefined : spin6(budget6 - 1);
					};
					unfold(() => spin6(64));
				} else cells.length = 0;
				break;
			}
			case "J":
				if ((Number.isNaN(n) ? 0 : n) === 0) {
					cells.length = Math.min(cells.length, col);
					lines.length = row + 1;
				}
				break;
			case "A":
				row = Math.max(0, row - count);
				break;
			case "B":
				row += count;
				break;
			case "C":
				col += count;
				break;
			case "D":
				col = Math.max(0, col - count);
				break;
			case "G":
				col = count - 1;
				break;
			case "E":
				row += count;
				col = 0;
				break;
			case "F":
				row = Math.max(0, row - count);
				col = 0;
				break;
		}
	};
	let i = 0;
	{
		const spin7 = (budget7: number): Break | undefined => {
			if (!(i < source.length)) return BREAK;
			const code = source.charCodeAt(i);
			if (code === 0x1b) {
				const length = escapeLength(source, i);
				if (length > 0) {
					const sequence = source.slice(i, i + length);
					const params = sgrParams(sequence);
					if (params !== undefined) {
						sgr.apply(params);
						style = sgr.open();
					} else if (sequence.startsWith("\x1b]8;")) link = linkTarget(sequence);
					else if (sequence.startsWith("\x1b[")) csi(sequence);
					i += length;
					return budget7 === 0 ? undefined : spin7(budget7 - 1);
				}
			}
			if (source[i] === "\n") {
				row++;
				col = 0;
				line();
				i++;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			}
			if (source[i] === "\r") {
				col = 0;
				i++;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			}
			if (source[i] === "\b") {
				col = Math.max(0, col - 1);
				i++;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			}
			if (code < 0x20 || code === 0x7f) {
				i++;
				return budget7 === 0 ? undefined : spin7(budget7 - 1);
			}
			let end = source.indexOf("\x1b", i);
			each(["\n", "\r", "\b"], stop => {
				const at = source.indexOf(stop, i);
				if (at !== -1 && (end === -1 || at < end)) end = at;
			});
			const run = source.slice(i, end === -1 ? source.length : end);
			each(segmentGraphemes(run), ({ segment }) => {
				const c = segment.charCodeAt(0);
				if (c < 0x20 || c === 0x7f) return;
				put(segment);
			});
			i += run.length;

			return budget7 === 0 ? undefined : spin7(budget7 - 1);
		};
		unfold(() => spin7(64));
	}
	return lines.map(serialize);
}

/** A screen line as styled text. */
function serialize(cells: readonly ScreenCell[]): string {
	let end = cells.length;
	{
		const spin8 = (budget8: number): Break | undefined => {
			if (!(end > 0 && cells[end - 1] === BLANK)) return BREAK;
			end--;
			return budget8 === 0 ? undefined : spin8(budget8 - 1);
		};
		unfold(() => spin8(64));
	}
	let out = "";
	let style = "";
	let link = "";
	{
		let cursor = 0;
		const spin9 = (i: number, budget9: number): Break | undefined => {
			if (!(i < end)) return BREAK;
			const cell = cells[i]!;
			if (cell.width === 0) {
				if (budget9 === 0) {
					cursor = i + 1;
					return;
				}
				return spin9(i + 1, budget9 - 1);
			}
			if (cell.style !== style) {
				out += `\x1b[0m${cell.style}`;
				style = cell.style;
			}
			if (cell.link !== link) {
				out += `\x1b]8;;${cell.link}\x1b\\`;
				link = cell.link;
			}
			out += cell.ch;

			if (budget9 === 0) {
				cursor = i + 1;
				return;
			}
			return spin9(i + 1, budget9 - 1);
		};
		unfold(() => spin9(cursor, 64));
	}
	if (link) out += "\x1b]8;;\x1b\\";
	if (style) out += "\x1b[0m";
	return out;
}

/** Rows a collapsed `ansi` node shows, by its preview. */
function clamp(rows: string[], props: TspAnsiProps, cx: PaintContext): string[] {
	const preview = props.preview;
	if (preview === undefined || preview === "auto" || rows.length <= preview.lines) return rows;
	const hidden = rows.length - preview.lines;
	const note = cx.theme.fg("dim", `… ${hidden} more lines`);
	return props.follow ? [note, ...rows.slice(-preview.lines)] : [...rows.slice(0, preview.lines), note];
}

function paintAnsi(node: { props(): unknown }, cx: PaintContext): Block {
	const props = node.props() as TspAnsiProps;
	const text = props.text ?? "";
	if (text === "") return EMPTY_BLOCK;
	const rows: string[] = [];
	each(ansiLines(text.replace(/\n+$/, "")), line => {
		rows.push(...(line === "" ? [""] : wrap(line, cx.width)));
	});
	return { rows: clamp(rows, props, cx) };
}

definePainter("ansi", paintAnsi);
