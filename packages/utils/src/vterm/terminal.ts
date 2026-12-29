import { segmentGraphemes } from "../graphemes";
import {
	BufferLine,
	type BufferState,
	BufferView,
	type CellAttributes,
	type CellData,
	DEFAULT_CELL_ATTRIBUTES,
	sharedBlankCell,
} from "./buffer";
import { type Break, type Returned, BREAK, each, returning, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Construction options supported by the headless virtual terminal. */
export interface TerminalOptions {
	cols?: number;
	rows?: number;
	scrollback?: number;
	/** Treat `\n` as `\r\n`, as xterm does: output that no PTY line discipline translated starts each line at column 0. */
	convertEol?: boolean;
	allowProposedApi?: boolean;
	disableStdin?: boolean;
}

/** Disposable event subscription. */
export interface Disposable {
	dispose(): void;
}

/** Observable terminal modes used by interactive input normalization. */
export interface TerminalModes {
	applicationCursorKeysMode: boolean;
}

/** Buffer collection exposed by the virtual terminal. */
export interface TerminalBuffers {
	readonly active: BufferView;
	readonly normal: BufferView;
	readonly alternate: BufferView;
}

interface SavedCursor {
	x: number;
	y: number;
	attrs: Readonly<CellAttributes>;
}

function createState(columns: number, rows: number): BufferState {
	return {
		lines: Array.from({ length: rows }, () => new BufferLine(columns)),
		baseY: 0,
		viewportY: 0,
		cursorX: 0,
		cursorY: 0,
	};
}

function sameAttributes(a: Readonly<CellAttributes>, b: Readonly<CellAttributes>): boolean {
	return (
		a.bold === b.bold &&
		a.dim === b.dim &&
		a.italic === b.italic &&
		a.underline === b.underline &&
		a.inverse === b.inverse &&
		a.strikethrough === b.strikethrough &&
		a.overline === b.overline &&
		a.fgMode === b.fgMode &&
		a.fg === b.fg &&
		a.bgMode === b.bgMode &&
		a.bg === b.bg
	);
}

/** Parses CSI parameters (`;`/`:` separated); null when the body holds anything but digits. */
function parseCsiParams(body: string): number[] | null {
	const params: number[] = [];
	let value = 0;
	{
		let cursor = 0;
		const spin = (index: number, budget: number): Returned<number[] | null> | Break | undefined => {
			if (!(index < body.length)) return BREAK;
			const code = body.charCodeAt(index);
			if (code >= 0x30 && code <= 0x39) value = value * 10 + (code - 0x30);
			else if (code === 0x3b || code === 0x3a) {
				params.push(value);
				value = 0;
			} else return returning(null);

			if (budget === 0) {
				cursor = index + 1;
				return;
			}
			return spin(index + 1, budget - 1);
		};
		{
			const walked = unfold(() => spin(cursor, 64));
			if (walked !== undefined && walked !== BREAK) return walked.value;
		}
	}
	params.push(value);
	return params;
}

/** Behavior-compatible reimplementation of @xterm/headless's used surface. */
export class Terminal {
	/** Current terminal column count. */
	cols: number;
	/** Current terminal row count. */
	rows: number;
	/** Normal, alternate, and active buffer views. */
	readonly buffer: TerminalBuffers;
	/** Currently active input modes. */
	readonly modes: TerminalModes = { applicationCursorKeysMode: false };

	#scrollback: number;
	readonly #convertEol: boolean;
	#normal: BufferState;
	#alternate: BufferState;
	#active: BufferState;
	#usingAlternate = false;
	// Renditions are immutable and shared by every cell printed with them;
	// SGR builds a new frozen object instead of mutating this one.
	#attrs: Readonly<CellAttributes> = DEFAULT_CELL_ATTRIBUTES;
	// Frozen printable-ASCII cells for #attrs, indexed by char code - 0x20.
	#asciiCells: CellData[] = [];
	#asciiCellsAttrs: Readonly<CellAttributes> | undefined;
	#scrollTop = 0;
	#scrollBottom: number;
	#originMode = false;
	#autowrap = true;
	#insertMode = false;
	#pendingWrap = false;
	#saved: SavedCursor | undefined;
	#alternateSaved: SavedCursor | undefined;
	#state: "ground" | "escape" | "csi" | "string" = "ground";
	#sequence = "";
	#stringEscape = false;
	#decoder = new TextDecoder();
	#dataListeners = new Set<(data: string) => void>();
	#disposed = false;

	constructor(options: TerminalOptions = {}) {
		this.cols = Math.max(2, Math.floor(options.cols ?? 80));
		this.rows = Math.max(1, Math.floor(options.rows ?? 24));
		this.#scrollback = Math.max(0, Math.floor(options.scrollback ?? 1_000));
		this.#convertEol = options.convertEol ?? false;
		this.#scrollBottom = this.rows - 1;
		this.#normal = createState(this.cols, this.rows);
		this.#alternate = createState(this.cols, this.rows);
		this.#active = this.#normal;
		const normal = new BufferView(() => this.#normal);
		const alternate = new BufferView(() => this.#alternate);
		const thisTerminal = this;
		this.buffer = {
			get active() {
				return thisTerminal.#usingAlternate ? alternate : normal;
			},
			normal,
			alternate,
		};
	}

	/** Parses terminal output and invokes the callback after the write is committed. */
	write(data: string | Uint8Array, callback?: () => void): void {
		if (this.#disposed) return;
		const text = typeof data === "string" ? data : this.#decoder.decode(data, { stream: true });
		this.#parse(text);
		if (callback) queueMicrotask(callback);
	}

	/**
	 * Drops the normal buffer's scrollback rows, leaving the screen, the cursor and the parser
	 * mid-sequence as they are. Not in xterm: a reader that copies rows out as they scroll off the
	 * screen calls it to keep the buffer from trimming rows it has not read.
	 */
	discardScrollback(): void {
		const normal = this.#normal;
		if (normal.baseY === 0) return;
		normal.lines = normal.lines.slice(normal.baseY);
		normal.baseY = 0;
		normal.viewportY = 0;
	}

	/** Changes the terminal grid and reflows wrapped normal-buffer lines. */
	resize(columns: number, rows: number): void {
		if (this.#disposed) return;
		const nextColumns = Math.max(2, Math.floor(columns));
		const nextRows = Math.max(1, Math.floor(rows));
		if (nextColumns === this.cols && nextRows === this.rows) return;
		this.#normal = this.#reflow(this.#normal, nextColumns, nextRows, true);
		this.#alternate = this.#reflow(this.#alternate, nextColumns, nextRows, false);
		this.cols = nextColumns;
		this.rows = nextRows;
		this.#scrollTop = 0;
		this.#scrollBottom = nextRows - 1;
		this.#active = this.#usingAlternate ? this.#alternate : this.#normal;
		this.#pendingWrap = this.#active.cursorX >= this.cols;
	}

	/** Subscribes to terminal-generated input replies. */
	onData(listener: (data: string) => void): Disposable {
		this.#dataListeners.add(listener);
		return { dispose: () => this.#dataListeners.delete(listener) };
	}

	/** Releases parser state and event listeners. */
	dispose(): void {
		this.#disposed = true;
		this.#dataListeners.clear();
	}

	#emitData(data: string): void {
		each(this.#dataListeners, listener => {
			listener(data);
		});
	}

	#parse(text: string): void {
		const length = text.length;
		let index = 0;
		{
			const spin3 = (budget2: number): Break | undefined => {
				if (!(index < length)) return BREAK;
				if (this.#state === "ground") {
					let end = index;
					{
						const spin2 = (budget3: number): Break | undefined => {
							if (!(end < length)) return BREAK;
							const code = text.charCodeAt(end);
							if (code < 0x20 || code === 0x7f) return BREAK;
							end++;

							return budget3 === 0 ? undefined : spin2(budget3 - 1);
						};
						unfold(() => spin2(64));
					}
					if (end > index) {
						this.#printRun(text, index, end);
						index = end;
						return budget2 === 0 ? undefined : spin3(budget2 - 1);
					}
					const char = text[index]!;
					index++;
					if (char === "\x1b") this.#state = "escape";
					else this.#handleControl(char);
					return budget2 === 0 ? undefined : spin3(budget2 - 1);
				}
				const code = text.codePointAt(index)!;
				const char = code > 0xffff ? text.slice(index, index + 2) : text[index]!;
				index += char.length;
				if (this.#state === "string") {
					if (this.#stringEscape && char === "\\") {
						this.#state = "ground";
						this.#stringEscape = false;
					} else if (char === "\x07") {
						this.#state = "ground";
						this.#stringEscape = false;
					} else {
						this.#stringEscape = char === "\x1b";
					}
					return budget2 === 0 ? undefined : spin3(budget2 - 1);
				}
				if (this.#state === "escape") {
					this.#handleEscape(char);
					return budget2 === 0 ? undefined : spin3(budget2 - 1);
				}
				if (char >= "@" && char <= "~") {
					this.#handleCsi(this.#sequence, char);
					this.#sequence = "";
					this.#state = "ground";
				} else if (char === "\x1b") {
					this.#state = "escape";
					this.#sequence = "";
				} else {
					this.#sequence += char;
				}

				return budget2 === 0 ? undefined : spin3(budget2 - 1);
			};
			unfold(() => spin3(64));
		}
	}

	/**
	 * Prints a run of non-control text. Printable ASCII is one cell wide and
	 * every boundary between two ASCII characters is a grapheme break, so ASCII
	 * stretches skip segmentation; the last ASCII character before non-ASCII text
	 * may start a cluster (combining mark, keycap) and goes to the segmenter.
	 */
	#printRun(text: string, start: number, end: number): void {
		let index = start;
		{
			const walked1 = unfold(() => {
				if (!(index < end)) return BREAK;
				{
					let asciiEnd = index;
					{
						const spin4 = (budget4: number): Break | undefined => {
							if (!(asciiEnd < end && text.charCodeAt(asciiEnd) < 0x80)) return BREAK;
							asciiEnd++;
							return budget4 === 0 ? undefined : spin4(budget4 - 1);
						};
						unfold(() => spin4(64));
					}
					if (asciiEnd < end && asciiEnd > index) asciiEnd--;
					{
						const spin5 = (budget5: number): Break | undefined => {
							if (!(index < asciiEnd)) return BREAK;
							this.#putAscii(text.charCodeAt(index));
							index++;
							return budget5 === 0 ? undefined : spin5(budget5 - 1);
						};
						unfold(() => spin5(64));
					}
					if (index >= end) return returning(undefined);
					// Segment up to the first break between two ASCII characters.
					let clusterEnd = index + 1;
					{
						const spin6 = (budget6: number): Break | undefined => {
							if (
								!(
									clusterEnd < end &&
									!(text.charCodeAt(clusterEnd) < 0x80 && text.charCodeAt(clusterEnd - 1) < 0x80)
								)
							)
								return BREAK;
							clusterEnd++;

							return budget6 === 0 ? undefined : spin6(budget6 - 1);
						};
						unfold(() => spin6(64));
					}
					each(segmentGraphemes(text.slice(index, clusterEnd)), part => {
						this.#print(part.segment);
					});
					index = clusterEnd;
				}
			});
			if (walked1 !== undefined && walked1 !== BREAK) return walked1.value;
		}
	}

	#handleControl(char: string): void {
		switch (char) {
			case "\b":
				this.#active.cursorX = Math.max(0, this.#active.cursorX - 1);
				this.#pendingWrap = false;
				break;
			case "\t": {
				const stop = Math.min(this.cols - 1, (Math.floor(this.#active.cursorX / 8) + 1) * 8);
				this.#active.cursorX = stop;
				this.#pendingWrap = false;
				break;
			}
			case "\n":
			case "\v":
			case "\f":
				if (this.#convertEol) this.#active.cursorX = 0;
				this.#lineFeed(false);
				break;
			case "\r":
				this.#active.cursorX = 0;
				this.#pendingWrap = false;
				break;
		}
	}

	#handleEscape(char: string): void {
		this.#state = "ground";
		switch (char) {
			case "[":
				this.#state = "csi";
				this.#sequence = "";
				break;
			case "]":
			case "P":
			case "_":
			case "^":
				this.#state = "string";
				this.#stringEscape = false;
				break;
			case "7":
				this.#saveCursor();
				break;
			case "8":
				this.#restoreCursor();
				break;
			case "D":
				this.#lineFeed(false);
				break;
			case "E":
				this.#active.cursorX = 0;
				this.#lineFeed(false);
				break;
			case "M":
				this.#reverseIndex();
				break;
			case "c":
				this.#reset();
				break;
		}
	}

	/**
	 * Dispatches a CSI sequence on its whole identifier (private prefix,
	 * intermediates, final), dropping the ones without a handler as xterm does:
	 * `CSI < u` pops the kitty keyboard stack rather than restoring the cursor,
	 * `CSI > 4;1 m` sets modifyOtherKeys rather than SGR, and `CSI 0 SP q` sets
	 * the cursor shape rather than anything this buffer models.
	 */
	#handleCsi(raw: string, final: string): void {
		const marker = raw.charCodeAt(0);
		// `<`, `=`, `>`, `?` open a private sequence family.
		const prefixed = marker >= 0x3c && marker <= 0x3f;
		// Null when intermediates or a misplaced private marker follow the parameters.
		const params = parseCsiParams(prefixed ? raw.slice(1) : raw);
		if (!params) return;
		const first = params[0] ?? 0;
		if (prefixed) {
			if (marker !== 0x3f) return;
			switch (final) {
				case "h":
				case "l":
					this.#setModes(params, true, final === "h");
					break;
				// DECSED/DECSEL: no cell is ever protected, so selective erase is plain erase.
				case "J":
					this.#eraseDisplay(first);
					break;
				case "K":
					this.#eraseLine(first);
					break;
			}
			return;
		}
		const amount = Math.max(1, first);
		switch (final) {
			case "A":
				this.#moveVertical(-amount);
				break;
			case "B":
			case "e":
				this.#moveVertical(amount);
				break;
			case "C":
			case "a":
				this.#active.cursorX = Math.min(this.cols - 1, this.#active.cursorX + amount);
				this.#pendingWrap = false;
				break;
			case "D":
				this.#active.cursorX = Math.max(0, this.#active.cursorX - amount);
				this.#pendingWrap = false;
				break;
			case "E":
				this.#moveVertical(amount);
				this.#active.cursorX = 0;
				break;
			case "F":
				this.#moveVertical(-amount);
				this.#active.cursorX = 0;
				break;
			case "G":
			case "`":
				this.#active.cursorX = Math.min(this.cols - 1, Math.max(0, amount - 1));
				this.#pendingWrap = false;
				break;
			case "H":
			case "f":
				this.#setCursor((params[0] || 1) - 1, (params[1] || 1) - 1);
				break;
			case "d":
				this.#setCursor((first || 1) - 1, this.#active.cursorX);
				break;
			case "J":
				this.#eraseDisplay(first);
				break;
			case "K":
				this.#eraseLine(first);
				break;
			case "L":
				this.#insertLines(amount);
				break;
			case "M":
				this.#deleteLines(amount);
				break;
			case "@":
				this.#insertCells(amount);
				break;
			case "P":
				this.#deleteCells(amount);
				break;
			case "X":
				this.#eraseCells(amount);
				break;
			case "S":
				{
					let cursor2 = 0;
					const spin7 = (index: number, budget7: number): Break | undefined => {
						if (!(index < amount)) return BREAK;
						this.#scrollUp();
						if (budget7 === 0) {
							cursor2 = index + 1;
							return;
						}
						return spin7(index + 1, budget7 - 1);
					};
					unfold(() => spin7(cursor2, 64));
				}
				break;
			case "T":
				{
					let cursor3 = 0;
					const spin8 = (index: number, budget8: number): Break | undefined => {
						if (!(index < amount)) return BREAK;
						this.#scrollDown();
						if (budget8 === 0) {
							cursor3 = index + 1;
							return;
						}
						return spin8(index + 1, budget8 - 1);
					};
					unfold(() => spin8(cursor3, 64));
				}
				break;
			case "m":
				this.#setRendition(params);
				break;
			case "r":
				this.#setScrollRegion(params);
				break;
			case "s":
				this.#saveCursor();
				break;
			case "u":
				this.#restoreCursor();
				break;
			case "h":
			case "l":
				this.#setModes(params, false, final === "h");
				break;
			case "n":
				if (first === 6) this.#emitData(`\x1b[${this.#active.cursorY + 1};${this.#active.cursorX + 1}R`);
				break;
			case "c":
				this.#emitData("\x1b[?1;2c");
				break;
		}
	}

	#print(grapheme: string): void {
		const width = Bun.stringWidth(grapheme);
		if (width === 0) {
			this.#appendCombining(grapheme);
			return;
		}
		const cellWidth = Math.min(2, width);
		this.#placeCell(Object.freeze({ chars: grapheme, width: cellWidth, attrs: this.#attrs }), cellWidth);
	}

	#putAscii(code: number): void {
		if (this.#asciiCellsAttrs !== this.#attrs) {
			this.#asciiCells = [];
			this.#asciiCellsAttrs = this.#attrs;
		}
		const slot = code - 0x20;
		let cell = this.#asciiCells[slot];
		if (!cell) {
			cell = Object.freeze({ chars: String.fromCharCode(code), width: 1, attrs: this.#attrs });
			this.#asciiCells[slot] = cell;
		}
		this.#placeCell(cell, 1);
	}

	#placeCell(cell: CellData, width: number): void {
		if (this.#pendingWrap || (width === 2 && this.#active.cursorX === this.cols - 1)) {
			if (!this.#autowrap) {
				this.#active.cursorX = this.cols - width;
			} else {
				this.#lineFeed(true);
				this.#active.cursorX = 0;
			}
		}
		const line = this.#currentLine();
		const column = Math.min(this.#active.cursorX, this.cols - 1);
		if (this.#insertMode) this.#shiftCells(line, column, width);
		this.#clearWideAt(line, column);
		line.cells[column] = cell;
		if (width === 2 && column + 1 < this.cols) {
			line.cells[column + 1] = Object.freeze({ chars: "", width: 0, attrs: cell.attrs });
		}
		this.#active.cursorX = column + width;
		this.#pendingWrap = this.#active.cursorX >= this.cols;
	}

	#appendCombining(mark: string): void {
		let column = this.#active.cursorX - 1;
		let row = this.#active.baseY + this.#active.cursorY;
		if (column < 0 && row > 0) {
			row -= 1;
			column = this.cols - 1;
		}
		const line = this.#active.lines[row];
		if (!line) return;
		{
			const spin9 = (budget9: number): Break | undefined => {
				if (!(column >= 0 && line.cells[column]?.width === 0)) return BREAK;
				column--;
				return budget9 === 0 ? undefined : spin9(budget9 - 1);
			};
			unfold(() => spin9(64));
		}
		const cell = line.cells[column];
		// Cells are frozen and may be shared; replace instead of mutating.
		if (cell?.chars)
			line.cells[column] = Object.freeze({ chars: cell.chars + mark, width: cell.width, attrs: cell.attrs });
	}

	#lineFeed(wrapped: boolean): void {
		this.#pendingWrap = false;
		if (this.#active.cursorY === this.#scrollBottom) {
			this.#scrollUp();
		} else if (this.#active.cursorY < this.rows - 1) {
			this.#active.cursorY += 1;
		}
		if (wrapped) this.#currentLine().isWrapped = true;
	}

	#scrollUp(): void {
		const top = this.#active.baseY + this.#scrollTop;
		const bottom = this.#active.baseY + this.#scrollBottom;
		if (this.#scrollTop === 0 && this.#scrollBottom === this.rows - 1 && !this.#usingAlternate) {
			const followedBottom = this.#active.viewportY === this.#active.baseY;
			this.#active.lines.push(new BufferLine(this.cols, this.#attrs));
			const capacity = this.rows + this.#scrollback;
			if (this.#active.lines.length > capacity) this.#active.lines.splice(0, this.#active.lines.length - capacity);
			this.#active.baseY = Math.max(0, this.#active.lines.length - this.rows);
			if (followedBottom) this.#active.viewportY = this.#active.baseY;
			else this.#active.viewportY = Math.min(this.#active.viewportY, this.#active.baseY);
			return;
		}
		this.#active.lines.splice(top, 1);
		this.#active.lines.splice(bottom, 0, new BufferLine(this.cols, this.#attrs));
	}

	#scrollDown(): void {
		const top = this.#active.baseY + this.#scrollTop;
		const bottom = this.#active.baseY + this.#scrollBottom;
		this.#active.lines.splice(bottom, 1);
		this.#active.lines.splice(top, 0, new BufferLine(this.cols, this.#attrs));
	}

	#reverseIndex(): void {
		if (this.#active.cursorY === this.#scrollTop) this.#scrollDown();
		else this.#active.cursorY = Math.max(this.#scrollTop, this.#active.cursorY - 1);
		this.#pendingWrap = false;
	}

	#currentLine(): BufferLine {
		return this.#active.lines[this.#active.baseY + this.#active.cursorY]!;
	}

	#moveVertical(delta: number): void {
		const top = this.#originMode ? this.#scrollTop : 0;
		const bottom = this.#originMode ? this.#scrollBottom : this.rows - 1;
		this.#active.cursorY = Math.min(bottom, Math.max(top, this.#active.cursorY + delta));
		this.#pendingWrap = false;
	}

	#setCursor(row: number, column: number): void {
		const top = this.#originMode ? this.#scrollTop : 0;
		const bottom = this.#originMode ? this.#scrollBottom : this.rows - 1;
		this.#active.cursorY = Math.min(bottom, Math.max(top, row + top));
		this.#active.cursorX = Math.min(this.cols - 1, Math.max(0, column));
		this.#pendingWrap = false;
	}

	#eraseDisplay(mode: number): void {
		if (mode === 3 && !this.#usingAlternate) {
			this.#active.lines = this.#active.lines.slice(this.#active.baseY);
			this.#active.baseY = 0;
			this.#active.viewportY = 0;
			return;
		}
		if (mode === 2) {
			{
				let row = 0;
				const spin10 = (budget10: number): Break | undefined => {
					if (!(row < this.rows)) return BREAK;
					this.#active.lines[this.#active.baseY + row] = new BufferLine(this.cols, this.#attrs);
					row++;
					return budget10 === 0 ? undefined : spin10(budget10 - 1);
				};
				unfold(() => spin10(64));
			}
			return;
		}
		if (mode === 0) {
			this.#eraseRange(this.#currentLine(), this.#active.cursorX, this.cols);
			{
				let row = this.#active.cursorY + 1;
				const spin11 = (budget11: number): Break | undefined => {
					if (!(row < this.rows)) return BREAK;
					this.#active.lines[this.#active.baseY + row] = new BufferLine(this.cols, this.#attrs);
					row++;
					return budget11 === 0 ? undefined : spin11(budget11 - 1);
				};
				unfold(() => spin11(64));
			}
		} else if (mode === 1) {
			{
				let row = 0;
				const spin12 = (budget12: number): Break | undefined => {
					if (!(row < this.#active.cursorY)) return BREAK;
					this.#active.lines[this.#active.baseY + row] = new BufferLine(this.cols, this.#attrs);
					row++;
					return budget12 === 0 ? undefined : spin12(budget12 - 1);
				};
				unfold(() => spin12(64));
			}
			this.#eraseRange(this.#currentLine(), 0, this.#active.cursorX + 1);
		}
	}

	#eraseLine(mode: number): void {
		const line = this.#currentLine();
		if (mode === 0) this.#eraseRange(line, this.#active.cursorX, this.cols);
		else if (mode === 1) this.#eraseRange(line, 0, this.#active.cursorX + 1);
		else if (mode === 2) this.#eraseRange(line, 0, this.cols);
	}

	#eraseRange(line: BufferLine, start: number, end: number): void {
		const blank = sharedBlankCell(this.#attrs);
		{
			let column = Math.max(0, start);
			const spin13 = (budget13: number): Break | undefined => {
				if (!(column < Math.min(this.cols, end))) return BREAK;
				line.cells[column] = blank;
				column++;
				return budget13 === 0 ? undefined : spin13(budget13 - 1);
			};
			unfold(() => spin13(64));
		}
		this.#repairWideCells(line);
	}

	#insertLines(count: number): void {
		if (this.#active.cursorY < this.#scrollTop || this.#active.cursorY > this.#scrollBottom) return;
		const start = this.#active.baseY + this.#active.cursorY;
		const bottom = this.#active.baseY + this.#scrollBottom;
		{
			let cursor4 = 0;
			const spin14 = (index: number, budget14: number): Break | undefined => {
				if (!(index < Math.min(count, bottom - start + 1))) return BREAK;
				this.#active.lines.splice(bottom, 1);
				this.#active.lines.splice(start, 0, new BufferLine(this.cols, this.#attrs));

				if (budget14 === 0) {
					cursor4 = index + 1;
					return;
				}
				return spin14(index + 1, budget14 - 1);
			};
			unfold(() => spin14(cursor4, 64));
		}
	}

	#deleteLines(count: number): void {
		if (this.#active.cursorY < this.#scrollTop || this.#active.cursorY > this.#scrollBottom) return;
		const start = this.#active.baseY + this.#active.cursorY;
		const bottom = this.#active.baseY + this.#scrollBottom;
		{
			let cursor5 = 0;
			const spin15 = (index: number, budget15: number): Break | undefined => {
				if (!(index < Math.min(count, bottom - start + 1))) return BREAK;
				this.#active.lines.splice(start, 1);
				this.#active.lines.splice(bottom, 0, new BufferLine(this.cols, this.#attrs));

				if (budget15 === 0) {
					cursor5 = index + 1;
					return;
				}
				return spin15(index + 1, budget15 - 1);
			};
			unfold(() => spin15(cursor5, 64));
		}
	}

	#insertCells(count: number): void {
		const line = this.#currentLine();
		this.#shiftCells(line, this.#active.cursorX, count);
		this.#repairWideCells(line);
	}

	#shiftCells(line: BufferLine, column: number, count: number): void {
		// Inserting more than a row's worth only pushes everything past the edge.
		const blank = sharedBlankCell(this.#attrs);
		const blanks = Array.from({ length: Math.min(count, this.cols) }, () => blank);
		line.cells.splice(column, 0, ...blanks);
		line.cells.length = this.cols;
	}

	#deleteCells(count: number): void {
		const line = this.#currentLine();
		line.cells.splice(this.#active.cursorX, count);
		const blank = sharedBlankCell(this.#attrs);
		{
			const spin16 = (budget16: number): Break | undefined => {
				if (!(line.cells.length < this.cols)) return BREAK;
				line.cells.push(blank);
				return budget16 === 0 ? undefined : spin16(budget16 - 1);
			};
			unfold(() => spin16(64));
		}
		this.#repairWideCells(line);
	}

	#eraseCells(count: number): void {
		this.#eraseRange(this.#currentLine(), this.#active.cursorX, this.#active.cursorX + count);
	}

	#clearWideAt(line: BufferLine, column: number): void {
		const width = line.cells[column]?.width;
		if (width === 0 && column > 0) line.cells[column - 1] = sharedBlankCell(this.#attrs);
		if (width === 2 && column + 1 < this.cols) line.cells[column + 1] = sharedBlankCell(this.#attrs);
	}

	#repairWideCells(line: BufferLine): void {
		{
			let column = 0;
			const spin17 = (budget17: number): Break | undefined => {
				if (!(column < this.cols)) return BREAK;
				const cell = line.cells[column]!;
				if (cell.width === 0 && (column === 0 || line.cells[column - 1]?.width !== 2))
					line.cells[column] = sharedBlankCell(this.#attrs);
				if (cell.width === 2 && (column === this.cols - 1 || line.cells[column + 1]?.width !== 0))
					line.cells[column] = sharedBlankCell(this.#attrs);

				column++;
				return budget17 === 0 ? undefined : spin17(budget17 - 1);
			};
			unfold(() => spin17(64));
		}
	}

	#setRendition(values: number[]): void {
		const params = values.length === 0 ? [0] : values;
		// Copy-on-write: cells keep referencing the previous rendition object.
		const attrs: CellAttributes = { ...this.#attrs };
		{
			let index = 0;
			const spin18 = (budget18: number): Break | undefined => {
				if (!(index < params.length)) return BREAK;
				const code = params[index] ?? 0;
				if (code === 0) Object.assign(attrs, DEFAULT_CELL_ATTRIBUTES);
				else if (code === 1) attrs.bold = true;
				else if (code === 2) attrs.dim = true;
				else if (code === 3) attrs.italic = true;
				else if (code === 4 || code === 21) attrs.underline = true;
				else if (code === 7) attrs.inverse = true;
				else if (code === 9) attrs.strikethrough = true;
				else if (code === 22) {
					attrs.bold = false;
					attrs.dim = false;
				} else if (code === 23) attrs.italic = false;
				else if (code === 24) attrs.underline = false;
				else if (code === 27) attrs.inverse = false;
				else if (code === 29) attrs.strikethrough = false;
				else if (code === 53) attrs.overline = true;
				else if (code === 55) attrs.overline = false;
				else if (code >= 30 && code <= 37) {
					attrs.fgMode = 1;
					attrs.fg = code - 30;
				} else if (code >= 40 && code <= 47) {
					attrs.bgMode = 1;
					attrs.bg = code - 40;
				} else if (code >= 90 && code <= 97) {
					attrs.fgMode = 1;
					attrs.fg = code - 82;
				} else if (code >= 100 && code <= 107) {
					attrs.bgMode = 1;
					attrs.bg = code - 92;
				} else if (code === 39) attrs.fgMode = 0;
				else if (code === 49) attrs.bgMode = 0;
				else if (code === 38 || code === 48) {
					const foreground = code === 38;
					const mode = params[index + 1];
					if (mode === 5 && params[index + 2] !== undefined) {
						if (foreground) {
							attrs.fgMode = 1;
							attrs.fg = params[index + 2]! & 0xff;
						} else {
							attrs.bgMode = 1;
							attrs.bg = params[index + 2]! & 0xff;
						}
						index += 2;
					} else if (mode === 2 && params[index + 4] !== undefined) {
						const color =
							((params[index + 2]! & 0xff) << 16) |
							((params[index + 3]! & 0xff) << 8) |
							(params[index + 4]! & 0xff);
						if (foreground) {
							attrs.fgMode = 2;
							attrs.fg = color;
						} else {
							attrs.bgMode = 2;
							attrs.bg = color;
						}
						index += 4;
					}
				}

				index++;
				return budget18 === 0 ? undefined : spin18(budget18 - 1);
			};
			unfold(() => spin18(64));
		}
		if (sameAttributes(attrs, this.#attrs)) return;
		this.#attrs = sameAttributes(attrs, DEFAULT_CELL_ATTRIBUTES) ? DEFAULT_CELL_ATTRIBUTES : Object.freeze(attrs);
	}

	#setScrollRegion(params: number[]): void {
		const top = Math.max(0, (params[0] || 1) - 1);
		const bottom = Math.min(this.rows - 1, (params[1] || this.rows) - 1);
		if (top >= bottom) return;
		this.#scrollTop = top;
		this.#scrollBottom = bottom;
		this.#setCursor(0, 0);
	}

	#setModes(params: number[], privateMode: boolean, enabled: boolean): void {
		each(params, mode => {
			if (!privateMode && mode === 4) this.#insertMode = enabled;
			else if (privateMode && mode === 1) this.modes.applicationCursorKeysMode = enabled;
			else if (privateMode && mode === 6) {
				this.#originMode = enabled;
				this.#setCursor(0, 0);
			} else if (privateMode && mode === 7) this.#autowrap = enabled;
			else if (privateMode && (mode === 47 || mode === 1047 || mode === 1049)) {
				if (enabled) this.#enterAlternate(mode === 1049);
				else this.#leaveAlternate(mode === 1049);
			} else if (privateMode && mode === 1048) {
				if (enabled) this.#saveCursor();
				else this.#restoreCursor();
			}
		});
	}

	#saveCursor(): void {
		this.#saved = { x: this.#active.cursorX, y: this.#active.cursorY, attrs: this.#attrs };
	}

	#restoreCursor(): void {
		if (!this.#saved) return;
		this.#active.cursorX = Math.min(this.cols - 1, this.#saved.x);
		this.#active.cursorY = Math.min(this.rows - 1, this.#saved.y);
		this.#attrs = this.#saved.attrs;
		this.#pendingWrap = false;
	}

	#enterAlternate(saveCursor: boolean): void {
		if (this.#usingAlternate) return;
		if (saveCursor) this.#alternateSaved = { x: this.#normal.cursorX, y: this.#normal.cursorY, attrs: this.#attrs };
		this.#alternate = createState(this.cols, this.rows);
		this.#active = this.#alternate;
		this.#usingAlternate = true;
		this.#scrollTop = 0;
		this.#scrollBottom = this.rows - 1;
		this.#pendingWrap = false;
	}

	#leaveAlternate(restoreCursor: boolean): void {
		if (!this.#usingAlternate) return;
		this.#active = this.#normal;
		this.#usingAlternate = false;
		if (restoreCursor && this.#alternateSaved) {
			this.#normal.cursorX = this.#alternateSaved.x;
			this.#normal.cursorY = this.#alternateSaved.y;
			this.#attrs = this.#alternateSaved.attrs;
		}
		this.#scrollTop = 0;
		this.#scrollBottom = this.rows - 1;
		this.#pendingWrap = false;
	}

	#reset(): void {
		this.#attrs = DEFAULT_CELL_ATTRIBUTES;
		this.#normal = createState(this.cols, this.rows);
		this.#alternate = createState(this.cols, this.rows);
		this.#usingAlternate = false;
		this.#active = this.#normal;
		this.#scrollTop = 0;
		this.#scrollBottom = this.rows - 1;
		this.#originMode = false;
		this.#autowrap = true;
		this.#insertMode = false;
		this.#pendingWrap = false;
		this.modes.applicationCursorKeysMode = false;
	}

	#reflow(state: BufferState, columns: number, rows: number, retainHistory: boolean): BufferState {
		const absoluteCursor = state.baseY + state.cursorY;
		const groups: Array<{ cells: CellData[]; cursorOffset?: number }> = [];
		{
			let cursor6 = 0;
			const spin20 = (row: number, budget19: number): Break | undefined => {
				if (!(row < state.lines.length)) return BREAK;
				const line = state.lines[row]!;
				if (!line.isWrapped || groups.length === 0) groups.push({ cells: [] });
				const group = groups.at(-1)!;
				const used =
					line.isWrapped || state.lines[row + 1]?.isWrapped ? line.cells.length : this.#usedColumns(line);
				if (row === absoluteCursor) group.cursorOffset = group.cells.length + state.cursorX;
				// Cells are immutable, so the reflowed grid reuses them.
				{
					let cursor7 = 0;
					const spin19 = (column: number, budget20: number): Break | undefined => {
						if (!(column < used)) return BREAK;
						group.cells.push(line.cells[column]!);
						if (budget20 === 0) {
							cursor7 = column + 1;
							return;
						}
						return spin19(column + 1, budget20 - 1);
					};
					unfold(() => spin19(cursor7, 64));
				}

				if (budget19 === 0) {
					cursor6 = row + 1;
					return;
				}
				return spin20(row + 1, budget19 - 1);
			};
			unfold(() => spin20(cursor6, 64));
		}
		const lines: BufferLine[] = [];
		let cursorAbsolute = 0;
		let cursorX = 0;
		each(groups, group => {
			const start = lines.length;
			if (group.cells.length === 0) lines.push(new BufferLine(columns));
			else {
				let source = 0;
				{
					const spin22 = (budget21: number): Break | undefined => {
						if (!(source < group.cells.length)) return BREAK;
						const line = new BufferLine(columns);
						line.isWrapped = source > 0;
						let target = 0;
						{
							const spin21 = (budget22: number): Break | undefined => {
								if (!(source < group.cells.length && target < columns)) return BREAK;
								const cell = group.cells[source]!;
								if (cell.width === 0) {
									source++;
									return budget22 === 0 ? undefined : spin21(budget22 - 1);
								}
								if (cell.width === 2 && target === columns - 1) return BREAK;
								line.cells[target] = cell;
								if (cell.width === 2)
									line.cells[target + 1] = Object.freeze({ chars: "", width: 0, attrs: cell.attrs });
								target += cell.width;
								source += cell.width;

								return budget22 === 0 ? undefined : spin21(budget22 - 1);
							};
							unfold(() => spin21(64));
						}
						lines.push(line);

						return budget21 === 0 ? undefined : spin22(budget21 - 1);
					};
					unfold(() => spin22(64));
				}
			}
			if (group.cursorOffset !== undefined) {
				const offset = group.cursorOffset;
				const onBoundary = offset > 0 && offset % columns === 0;
				cursorAbsolute = start + Math.floor(offset / columns) - Number(onBoundary);
				cursorX = onBoundary ? columns - 1 : offset % columns;
			}
		});
		{
			const spin23 = (budget23: number): Break | undefined => {
				if (
					!(
						lines.length > rows &&
						cursorAbsolute < lines.length - 1 &&
						!lines.at(-1)!.isWrapped &&
						this.#usedColumns(lines.at(-1)!) === 0
					)
				)
					return BREAK;
				lines.pop();

				return budget23 === 0 ? undefined : spin23(budget23 - 1);
			};
			unfold(() => spin23(64));
		}
		{
			const spin24 = (budget24: number): Break | undefined => {
				if (!(lines.length < rows)) return BREAK;
				lines.push(new BufferLine(columns));
				return budget24 === 0 ? undefined : spin24(budget24 - 1);
			};
			unfold(() => spin24(64));
		}
		const capacity = rows + (retainHistory ? this.#scrollback : 0);
		const removed = Math.max(0, lines.length - capacity);
		if (removed > 0) lines.splice(0, removed);
		cursorAbsolute = Math.max(0, cursorAbsolute - removed);
		const baseY = Math.max(0, lines.length - rows);
		return {
			lines,
			baseY,
			viewportY: baseY,
			cursorX,
			cursorY: Math.min(rows - 1, Math.max(0, cursorAbsolute - baseY)),
		};
	}

	#usedColumns(line: BufferLine): number {
		{
			let cursor8 = line.cells.length - 1;
			const spin25 = (column: number, budget25: number): Returned<number> | Break | undefined => {
				if (!(column >= 0)) return BREAK;
				const cell = line.cells[column]!;
				if (cell.chars || cell.width === 0) return returning(column + 1);

				if (budget25 === 0) {
					cursor8 = column - 1;
					return;
				}
				return spin25(column - 1, budget25 - 1);
			};
			{
				const walked2 = unfold(() => spin25(cursor8, 64));
				if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
			}
		}
		return 0;
	}
}
