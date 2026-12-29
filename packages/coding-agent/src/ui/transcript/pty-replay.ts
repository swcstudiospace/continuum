/**
 * PTY output replayed on a headless terminal, read back as rows that keep
 * only the styles a transcript may show again (attributes and colors), so
 * cursor movement, `\r` progress lines and colors come out as a terminal
 * drew them.
 */
import { sanitizeText } from "@swcstudio/continuum-utils";
import type { BufferCell, Terminal } from "@swcstudio/continuum-utils/vterm";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

const RESET = "\x1b[0m";
const SGR = /\x1b\[([0-9;]*)m/g;
/** Scrollback the replay keeps: bounds memory and the expanded view. */
const SCROLLBACK_ROWS = 4096;
/** Rows a streaming run reads back (its tail window). */
const STREAMING_ROWS = 100;

let vterm: Promise<typeof Terminal> | undefined;

/** The headless terminal, loaded on the first replay so startup never evaluates it. */
function loadTerminal(): Promise<typeof Terminal> {
	vterm ??= import("@swcstudio/continuum-utils/vterm").then(module => module.Terminal);
	return vterm;
}

function colorCodes(codes: number[], cell: BufferCell, foreground: boolean): void {
	const rgb = foreground ? cell.isFgRGB() : cell.isBgRGB();
	const palette = foreground ? cell.isFgPalette() : cell.isBgPalette();
	if (!rgb && !palette) return;
	const color = foreground ? cell.getFgColor() : cell.getBgColor();
	codes.push(foreground ? 38 : 48);
	if (rgb) codes.push(2, (color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff);
	else codes.push(5, color);
}

/** The SGR re-establishing a cell's style ("" when plain). */
function cellSgr(cell: BufferCell): string {
	const codes: number[] = [];
	if (cell.isBold() !== 0) codes.push(1);
	if (cell.isDim() !== 0) codes.push(2);
	if (cell.isItalic() !== 0) codes.push(3);
	if (cell.isUnderline() !== 0) codes.push(4);
	if (cell.isInverse() !== 0) codes.push(7);
	if (cell.isStrikethrough() !== 0) codes.push(9);
	if (cell.isOverline() !== 0) codes.push(53);
	colorCodes(codes, cell, true);
	colorCodes(codes, cell, false);
	return codes.length > 0 ? `\x1b[${codes.join(";")}m` : "";
}

/** Whether SGR parameters only set attributes and colors (nothing a row could misuse). */
function safeSgr(codes: readonly number[]): boolean {
	let i = 0;
	{
		const spin2 = (budget: number): Returned<boolean> | Break | undefined => {
			if (!(i < codes.length)) return BREAK;
			const code = codes[i++];
			if (code === 1 || code === 2 || code === 3 || code === 4 || code === 7 || code === 9 || code === 53)
				return budget === 0 ? undefined : spin2(budget - 1);
			if (code !== 38 && code !== 48) return returning(false);
			const mode = codes[i++];
			if (mode === 5) {
				const color = codes[i++];
				if (color === undefined || color < 0 || color > 255) return returning(false);
				return budget === 0 ? undefined : spin2(budget - 1);
			}
			if (mode !== 2) return returning(false);
			{
				let cursor = 0;
				const spin = (channel: number, budget2: number): Returned<boolean> | Break | undefined => {
					if (!(channel < 3)) return BREAK;
					const color = codes[i++];
					if (color === undefined || color < 0 || color > 255) return returning(false);

					if (budget2 === 0) {
						cursor = channel + 1;
						return;
					}
					return spin(channel + 1, budget2 - 1);
				};
				{
					const walked = unfold(() => spin(cursor, 64));
					if (walked !== undefined && walked !== BREAK) return walked;
				}
			}

			return budget === 0 ? undefined : spin2(budget - 1);
		};
		{
			const walked1 = unfold(() => spin2(64));
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}
	return true;
}

/** A replayed row on `base` (the output color): resets fall back to it, unsafe styles drop. */
export function styleReplayedRow(row: string, base: string): string {
	let out = base;
	let offset = 0;
	let hasText = false;
	each(row.matchAll(SGR), match => {
		const at = match.index ?? 0;
		const text = sanitizeText(row.slice(offset, at));
		out += text;
		hasText ||= text.length > 0;
		const codes = match[1]!.split(";").map(Number);
		if (match[1] === "0") out += `${RESET}${base}`;
		else if (codes.length > 0 && codes.every(Number.isInteger) && safeSgr(codes)) out += match[0];
		offset = at + match[0].length;
	});
	const text = sanitizeText(row.slice(offset));
	out += text;
	hasText ||= text.length > 0;
	return hasText ? `${out}${RESET}` : "";
}

/** `terminal`'s rows `[start, end)` as styled text, trailing blanks dropped per row. */
function readRows(terminal: Terminal, start: number, end: number): string[] {
	const buffer = terminal.buffer.active;
	const cell = buffer.getNullCell();
	const rows: string[] = [];
	{
		let cursor2 = start;
		const spin5 = (index: number, budget3: number): Break | undefined => {
			if (!(index < end)) return BREAK;
			const line = buffer.getLine(index);
			if (!line) {
				rows.push("");
				{
					if (budget3 === 0) {
						cursor2 = index + 1;
						return;
					}
					return spin5(index + 1, budget3 - 1);
				}
			}
			const cells: { chars: string; sgr: string }[] = [];
			let last = -1;
			{
				let column = 0;
				const spin3 = (budget4: number): Break | undefined => {
					if (!(column < line.length)) return BREAK;
					const at = line.getCell(column, cell);
					if (!at) return BREAK;
					const chars = at.getChars();
					cells.push({ chars: chars || " ", sgr: cellSgr(at) });
					if (chars && chars !== " ") last = cells.length - 1;
					column += Math.max(1, at.getWidth());

					return budget4 === 0 ? undefined : spin3(budget4 - 1);
				};
				unfold(() => spin3(64));
			}
			let rendered = "";
			let style: string | undefined;
			{
				let cursor3 = 0;
				const spin4 = (i: number, budget5: number): Break | undefined => {
					if (!(i <= last)) return BREAK;
					const entry = cells[i]!;
					if (entry.sgr !== style) {
						rendered += `${RESET}${entry.sgr}`;
						style = entry.sgr;
					}
					rendered += entry.chars;

					if (budget5 === 0) {
						cursor3 = i + 1;
						return;
					}
					return spin4(i + 1, budget5 - 1);
				};
				unfold(() => spin4(cursor3, 64));
			}
			rows.push(rendered);

			if (budget3 === 0) {
				cursor2 = index + 1;
				return;
			}
			return spin5(index + 1, budget3 - 1);
		};
		unfold(() => spin5(cursor2, 64));
	}
	return rows;
}

/**
 * A PTY's bytes on a headless terminal. The terminal loads with the first
 * write; until then the replay reads as a blank screen.
 */
export class PtyReplay {
	#terminal: Terminal | undefined;
	readonly #ready: Promise<Terminal | undefined>;
	#cols: number;
	#rows: number;
	#disposed = false;

	constructor(viewport: { readonly cols: number; readonly rows: number }) {
		this.#cols = viewport.cols;
		this.#rows = viewport.rows;
		this.#ready = loadTerminal().then(Terminal => {
			if (this.#disposed) return undefined;
			this.#terminal = new Terminal({
				cols: this.#cols,
				rows: this.#rows,
				disableStdin: true,
				allowProposedApi: true,
				scrollback: SCROLLBACK_ROWS,
			});
			return this.#terminal;
		});
	}

	/** Feed bytes; resolves once they are applied (writes apply in call order). */
	async write(chunk: string): Promise<void> {
		const terminal = await this.#ready;
		if (!terminal || this.#disposed) return;
		const { promise, resolve } = Promise.withResolvers<void>();
		terminal.write(chunk, resolve);
		return promise;
	}

	/** The screen and scrollback as rows (`full`), or the streaming tail, trailing blank rows dropped. */
	rows(full: boolean): string[] {
		const terminal = this.#terminal;
		if (!terminal) return [];
		const buffer = terminal.buffer.active;
		const rows = readRows(terminal, full ? 0 : Math.max(0, buffer.length - STREAMING_ROWS), buffer.length);
		{
			const spin6 = (budget6: number): Break | undefined => {
				if (!(rows.length > 0 && rows[rows.length - 1] === "")) return BREAK;
				rows.pop();
				return budget6 === 0 ? undefined : spin6(budget6 - 1);
			};
			unfold(() => spin6(64));
		}
		return rows;
	}

	/** The visible screen (the viewport's rows, top to bottom; blank rows kept). */
	screen(): string[] {
		const terminal = this.#terminal;
		if (!terminal) return Array.from({ length: this.#rows }, () => "");
		const buffer = terminal.buffer.active;
		return readRows(terminal, buffer.viewportY, buffer.viewportY + terminal.rows);
	}

	/** Resize the screen (a live console follows its pane). */
	resize(cols: number, rows: number): void {
		if (cols === this.#cols && rows === this.#rows) return;
		this.#cols = cols;
		this.#rows = rows;
		this.#terminal?.resize(cols, rows);
	}

	/** Whether the cursor sits after text on its row, where a line prompt leaves it. */
	cursorAfterText(): boolean {
		return (this.#terminal?.buffer.active.cursorX ?? 0) > 0;
	}

	/** Whether the program switched the cursor keys to application mode (`DECCKM`). */
	applicationCursorKeys(): boolean {
		return this.#terminal?.modes.applicationCursorKeysMode ?? false;
	}

	dispose(): void {
		this.#disposed = true;
		this.#terminal?.dispose();
		this.#terminal = undefined;
	}
}
