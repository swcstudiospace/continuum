/**
 * The terminal backend: an in-process TSP renderer.
 *
 * Each frame paints the surface's regions with the kind painters and hands
 * the writer a {@link FramePlan}: settled `main` blocks retire into terminal
 * history exactly once, in order (only when the live tail no longer fits; a
 * streaming block's stable head may go ahead of it), the rest of `main` plus
 * `dock` form the mutable viewport, and `layer` nodes composite over it (or
 * take the alternate screen when fullscreen). A live tail taller than the
 * room is allocated: every unsettled block keeps a row, the newest take the
 * rest, a summary row stands for what does not fit. In the `fullscreen`
 * screen mode every frame is an alternate-screen frame instead: the dock is
 * pinned to the bottom and `main` scrolls above it in an app-owned window
 * (following its tail, or anchored to a block); nothing reaches history until
 * the shutdown flush. Replays (a lost display,
 * a block inserted above history, a streaming head whose history rows no
 * longer match) rewrite the ledger under a fresh id; {@link TermBackend.flush}
 * writes everything into history at shutdown. The protocol, its invariants and
 * how they map here: docs/tui-core-renderer.md.
 *
 * Input becomes the same events a Tern terminal sends: keys first offer
 * themselves to `onKey` handlers from the focused node up, then to the
 * focused kind's widget (an editor turns them into `edit` events); clicks
 * resolve through the last frame's hit regions.
 */
import { segmentGraphemes } from "@swcstudio/continuum-utils/graphemes";
import type {
	FramePlan,
	HistoryRowMark,
	InputEvent,
	MouseEvent,
	TerminalCapabilities,
	TerminalDriver,
} from "../driver/contract";
import { dropCutImages, holdsImage } from "../driver/images/anchor";
import { DEFAULT_CELL, layoutCell } from "../driver/images/fit";
import type { TerminalImages } from "../driver/images/store";
import { KITTY_PLACEHOLDER } from "../driver/images/kitty";
import { clipViewportImages, maskOverlayImages } from "../driver/images/viewport";
import { bubbleEvent, bubbleKey, bubblePaste, keypathOf, pathTo } from "../dispatch";
import type { KeyEvent } from "../events";
import type { ScrollRequest, UiNode } from "../node";
import {
	type Accessor,
	batch,
	computed,
	createRoot,
	effect,
	type Reactive,
	read,
	type Signal,
	signal,
	untrack,
} from "../reactive";
import { isSettled, type Surface } from "../surface";
import type { Theme } from "../theme/contract";
import { padTo, sliceColumns, truncate, visibleWidth } from "../text/width";
import {
	type Block,
	type Cell,
	DEFAULT_SPINNER_INTERVAL_MS,
	type Hit,
	type PaintEnvironment,
	type PaintImages,
	paintNode,
	type PointerHover,
	releasePaintCache,
} from "./paint";
import { plainTranscriptText } from "./transcript-cells";
import {
	type TranscriptDocument,
	type TranscriptEntry,
	type TranscriptIndex,
	transcriptIndex,
} from "./transcript-document";
import { TranscriptSearch } from "./transcript-search";
import { TranscriptPointer } from "./transcript-pointer";
import { type WidgetContext, widgetContext, widgetFor } from "./widgets";
import "./painters";
import {
	type Break,
	type Returned,
	BREAK,
	each,
	first as firstKernel,
	returning,
	unfold,
} from "@swcstudio/continuum-kernel/unfold";

/** Tick of a block drawing smooth motion (a shimmer sweep), ms. */
const SMOOTH_TICK_MS = 1000 / 20;

/**
 * Where a session draws: `inline` on the normal screen (settled blocks retire into terminal
 * history), or `fullscreen` on the alternate screen (`main` scrolls in an app-owned window above
 * the pinned dock; history is written only by the shutdown flush).
 */
export type ScreenMode = "inline" | "fullscreen";

/** Adjust the active transcript selection from the keyboard. */
export type SelectionMotion = "left" | "right" | "up" | "down" | "line-start" | "line-end" | "clear";

/** A terminal-only viewport action, not a native node scroll request. */
export type TranscriptScroll =
	| ScrollRequest["by"]
	| "half-up"
	| "half-down"
	| "previous-prompt"
	| "next-prompt"
	| number;

/** The top of the fullscreen transcript window: a `main` node and a row of its entry (separator rows first). */
interface ScrollAnchor {
	readonly node: UiNode;
	readonly row: number;
	/** Width at which `row` was last placed. */
	readonly width?: number;
	/** The reader's original position, not the start of a row it later reflows into. */
	readonly basis?: { readonly row: number; readonly rows: readonly string[] };
}

/** The fullscreen transcript window as the last frame drew it. */
interface SessionWindow {
	/** Its first row (the tail-following window's too, so scrolling starts from what is on screen). */
	readonly top: ScrollAnchor | undefined;
	/** Transcript rows on screen (the indicator row included). */
	readonly rows: number;
	readonly width: number;
	/** The wheel scrolls it: no modal sheet owns the pointer. */
	readonly wheel: boolean;
}

/** Options for replaying terminal scrollback from the current transcript. */
export interface ReplayOptions {
	/** Keep an inline dock that has already reached the bottom at the same terminal size. */
	readonly preserveDock?: boolean;
	/**
	 * The dock gave up rows for good (a dismissed panel): replay only if the next inline frame would
	 * hold them as blank rows over a dock at the bottom; the replay lets the dock leave the bottom.
	 */
	readonly ifHeld?: boolean;
}

/** Options of a {@link TermBackend}. */
export interface TermBackendOptions {
	readonly surface: Surface;
	readonly driver: TerminalDriver;
	readonly theme: Accessor<Theme>;
	/**
	 * Blank rows between two consecutive non-empty `main` blocks (the
	 * transcript's separator; compact runs pack with 0). Default 1.
	 */
	readonly separator?: (above: UiNode, below: UiNode) => number;
	/** Keys nothing on the focus path consumed (global shortcuts). Return true when handled. */
	readonly onKey?: (key: KeyEvent) => boolean;
	/** Sees every decoded input event before routing; true consumes it. */
	readonly intercept?: (event: InputEvent) => boolean;
	/** Shortest gap between frames, ms (a frame-rate cap; may change at runtime). Default 16. */
	readonly frameInterval?: Reactive<number>;
	/** Force OSC 8 hyperlinks on or off; undefined follows the terminal's capability. */
	readonly hyperlinks?: Accessor<boolean | undefined>;
	/** Allow OSC 66 sized text (Markdown H1) where the terminal draws it. Default: never. */
	readonly textSizing?: Accessor<boolean>;
	/**
	 * The terminal clock painters read (tests script it). Default: the wall
	 * clock, advanced on every animation tick.
	 */
	readonly clock?: Accessor<number>;
	/**
	 * Milliseconds per spinner frame (may change at runtime); 0 draws spinners still. The animation
	 * tick of terminal-clocked kinds runs at this interval when it is faster than
	 * {@link DEFAULT_SPINNER_INTERVAL_MS}, else at the default, so a slow or still spinner never slows
	 * other clock readers (pulses, strikes, progress slides). Default {@link DEFAULT_SPINNER_INTERVAL_MS}.
	 */
	readonly spinnerInterval?: Reactive<number>;
	/** Decorative motion off (blink, fade, pulse, sweeps): such kinds draw their still frame. Default false. */
	readonly reduceMotion?: Accessor<boolean>;
	/**
	 * Inline images painters draw (the process driver's `TerminalImages`).
	 * Absent: `image` nodes show their text fallback. The frame loop settles
	 * the budget through `driver.images`.
	 */
	readonly images?: PaintImages;
	/** Where the session draws (may change at runtime: frames follow it). Default `inline`. */
	readonly screen?: Accessor<ScreenMode>;
	/** Copy plain transcript text through the host's clipboard service. */
	readonly copySelection?: (text: string) => void;
	/** Copy non-empty fullscreen selections on release (default true). */
	readonly copyOnSelect?: Accessor<boolean>;
	/** Fullscreen wheel rows per report; 0 (default) follows the terminal's input velocity. */
	readonly wheelLines?: Accessor<number>;
	/** Reserve a fullscreen transcript column and show a scrollbar on overflow (default true). */
	readonly scrollbar?: Accessor<boolean>;
	/** Append the transcript to normal-screen history on a graceful fullscreen exit (default true). */
	readonly exitTranscript?: Accessor<boolean>;
	/** Whether a transcript node starts a semantic prompt. */
	readonly isPrompt?: (node: UiNode) => boolean;
	/**
	 * Mark replayed history rows again (OSC 133 prompt zones). Off where the terminal keeps the marks a
	 * scrollback clear erased, so each replay would add another set. Default true.
	 */
	readonly replayHistoryMarks?: Accessor<boolean>;
}

/** A history batch offered to the driver until it acknowledges the id. */
interface PendingBatch {
	readonly history: NonNullable<FramePlan["history"]>;
	/** Marks offered with this batch; they are spent only when the driver acknowledges it. */
	readonly marked?: ReadonlyMap<object, HistoryRowMark>;
	/** A replay that marks its rows again: once written, only its own marks are spent. */
	readonly remarked?: boolean;
	/** Live main nodes the batch writes whole (committed on acknowledgement). */
	readonly nodes: readonly UiNode[];
	/** The `main` list the batch was prepared from: a block added or removed prepares it again. */
	readonly main: readonly UiNode[];
	/**
	 * Live blocks painted to decide the batch, indexed from the commit frontier (`nodes` first): any
	 * repaint prepares it again, since a block that shrank or grew changes the pressure.
	 */
	readonly blocks: readonly (Block | undefined)[];
	/**
	 * For a replay, the blocks of `main` before the frontier that it writes again. A repaint of any
	 * of them prepares it again, so a prompt mark turned off meanwhile is not written.
	 */
	readonly replayed?: readonly Block[];
	/** Nodes whose own rows the batch writes (not only a separator): see {@link TermBackend.contentInHistory}. */
	readonly content: readonly UiNode[];
	/** A streaming node's stable head moved into history: its emitted rows after this batch. */
	readonly head?: { readonly node: UiNode; readonly rows: readonly string[]; readonly count: number };
	/** The last non-empty block whose rows this batch writes. */
	readonly last: UiNode | undefined;
	/** Columns the rows were painted at: a batch still unwritten at another width is prepared again. */
	readonly width: number;
	/** Rows the live tail had: a dock or screen height change prepares the batch again. */
	readonly capacity: number;
}

/**
 * The rows of a live node already in terminal history (a streaming head, a
 * settled block retired row by row): the first `count` of `rows`, painted at
 * `width`. Each frame checks the node still paints exactly those rows first;
 * a node that changed them anyway (a stable head that was not) replays
 * history. At another width the rows cannot match: the prefix is mapped by
 * its words instead ({@link remapEmitted}), and history keeps its old width.
 * The separator above the node went with the first write, even with no row.
 */
interface Emitted {
	readonly rows: readonly string[];
	readonly count: number;
	readonly width: number;
	/** The last block found to start with them. */
	verified: Block | undefined;
	/** At another width (a resize the driver does not replay, or not yet): the rows holding them there. */
	mapped?: { readonly width: number; readonly block: Block; readonly count: number };
}

/**
 * The inline viewport's place on screen at a size, as far as the backend can tell: `below` history
 * rows were written since the screen was last cleared or resized, and once those plus the viewport
 * reached the screen's height the viewport sits at its bottom (`bottom`), holding `rows` rows and
 * spanning `span` from its top (more when it shrank with no dock to pad it down).
 */
interface Pin {
	readonly width: number;
	readonly height: number;
	readonly below: number;
	readonly bottom: boolean;
	/** Survives intermediate frames in a resize burst until the writer rebuilds the normal screen. */
	readonly reachedBottom: boolean;
	readonly rows: number;
	readonly span: number;
}

/** Screen rows above an inline viewport at this size (0 without a pin that reaches it). */
function screenAbove(pin: Pin | undefined, width: number, height: number): number {
	if (!pin || pin.width !== width || pin.height !== height) return 0;
	return pin.bottom ? Math.max(0, height - pin.span) : pin.below;
}

interface Placed {
	readonly block: Block;
	/** Viewport row of the block's first row. */
	readonly top: number;
	/** Viewport column of the block's first column. */
	readonly left: number;
}

/**
 * The paint seam over a driver's image store: its rows, the layout cell (the
 * reported cell reshaped to the displayed cell's aspect), the raster cell
 * (the reported cell; a default until the terminal reports one), and whether
 * an image is still being prepared.
 */
export function driverImages(
	images: Pick<TerminalImages, "rows" | "pending">,
	capabilities: () => TerminalCapabilities,
): PaintImages {
	return {
		rows: (source, request) => images.rows(source, request),
		cell: () => {
			const caps = capabilities();
			return layoutCell(caps.cell ?? DEFAULT_CELL, caps.cellAspect);
		},
		rasterCell: () => capabilities().cell ?? DEFAULT_CELL,
		pending: () => images.pending(),
	};
}

const FULLSCREEN_KINDS: ReadonlySet<string> = new Set(["picker", "prefs"]);

function isFullscreen(node: UiNode): boolean {
	const props = node.props();
	if (node.kind === "picker") return !("modal" in props && props.modal === false);
	if (FULLSCREEN_KINDS.has(node.kind)) return true;
	return node.kind === "overlay" && "size" in props && props.size === "full";
}

/**
 * Columns a non-fullscreen overlay takes: its `size` fraction of the screen,
 * or the terminal-only `term.width` (`"full"`, or a cell count) for sheets
 * whose terminal look spans the screen while Tern sizes them itself.
 */
function overlayWidth(node: UiNode, columns: number): number {
	const props = node.props() as { size?: "sm" | "md" | "lg"; term?: { width?: unknown } };
	const fixed = props.term?.width;
	if (fixed === "full") return columns;
	if (typeof fixed === "number") return Math.max(1, Math.min(columns, Math.floor(fixed)));
	const size = props.size ?? "md";
	const fraction = size === "sm" ? 0.5 : size === "lg" ? 0.9 : 0.7;
	return Math.max(1, Math.min(columns, Math.round(columns * fraction)));
}

/**
 * The screen edge a layer node holds to (`top`, `bottom`, else centered): its
 * `anchor`, or the terminal-only `term.anchor` for sheets whose terminal look
 * sits elsewhere than Tern puts them.
 */
function layerAnchor(node: UiNode): string {
	const props = node.props() as { anchor?: unknown; term?: { anchor?: unknown } };
	if (typeof props.term?.anchor === "string") return props.term.anchor;
	return typeof props.anchor === "string" ? props.anchor : "center";
}

/** Overlay `block` onto `rows` at (`top`, `left`), cutting the rows underneath. */
function composite(
	rows: string[],
	block: Block,
	top: number,
	left: number,
	width: number,
	fullscreenSession: boolean,
): void {
	{
		let cursor2 = 0;
		const spin = (i: number, budget: number): Break | undefined => {
			if (!(i < block.rows.length)) return BREAK;
			const target = top + i;
			if (target < 0 || target >= rows.length) {
				if (budget === 0) {
					cursor2 = i + 1;
					return;
				}
				return spin(i + 1, budget - 1);
			}
			const base = padTo(rows[target] ?? "", width);
			const cell = block.rows[i]!;
			const cellWidth = visibleWidth(cell);
			const before = padTo(base, left);
			const afterStart = left + cellWidth;
			// The tail keeps the base row's cells right of the overlay.
			let after = "";
			if (afterStart < width) {
				const full = padTo(base, width);
				// Placeholder colors and diacritics are image coordinates, not decoration.
				after =
					fullscreenSession && full.includes(KITTY_PLACEHOLDER)
						? sliceColumns(full, afterStart, width)
						: sliceAfter(full, afterStart);
			}
			rows[target] = `${before}\x1b[0m${cell}\x1b[0m${after}`;

			if (budget === 0) {
				cursor2 = i + 1;
				return;
			}
			return spin(i + 1, budget - 1);
		};
		unfold(() => spin(cursor2, 64));
	}
}

function sliceAfter(text: string, column: number): string {
	// Re-measured by the writer; styles of the cut prefix are reset above.
	let col = 0;
	let index = 0;
	firstKernel(segmentGraphemes(Bun.stripANSI(text)), ({ segment }) => {
		if (col >= column) return BREAK;
		col += Bun.stringWidth(segment);
		index += segment.length;
	});
	return Bun.stripANSI(text).slice(index);
}

/** Whether `rows` start with the `count` rows of `emitted` in history. */
function startsWith(rows: readonly string[], emitted: readonly string[], count: number): boolean {
	if (rows !== emitted) {
		{
			const n = Math.min(count, rows.length);
			let i = 0;
			const spin2 = (budget2: number): Returned<boolean> | Break | undefined => {
				if (!(i < n)) return BREAK;
				if (rows[i] !== emitted[i]) return returning(false);
				i++;
				return budget2 === 0 ? undefined : spin2(budget2 - 1);
			};
			{
				const walked = unfold(() => spin2(64));
				if (walked !== undefined && walked !== BREAK) return walked.value;
			}
		}
	}
	// The one row a head may take back: the separator after its stable blocks, once its tail draws nothing
	// (a reference definition).
	return rows.length >= count || (rows.length === count - 1 && Bun.stripANSI(emitted[count - 1]!).trim() === "");
}

/** The letters and digits of `row` (borders, bullets, padding and wrapping are not content). */
function content(row: string): string {
	return Bun.stripANSI(row).replace(NOT_CONTENT, "");
}

const NOT_CONTENT = /[^\p{L}\p{N}]+/gu;

/**
 * Rows of `rows` (a block painted at a new width) that hold the `count` rows of `emitted` in history
 * (painted at the width they were written at), compared by their letters and digits, so a word or a
 * URL the old width broke across rows still matches. `exact`: the rows end where history does; else
 * the last row holds content on both sides (a cut inside a paragraph) and stays live, repeating its
 * history part once.
 */
function remapEmitted(
	rows: readonly string[],
	emitted: readonly string[],
	count: number,
): { readonly count: number; readonly exact: boolean } {
	let history = "";
	{
		let cursor3 = 0;
		const spin3 = (i: number, budget3: number): Break | undefined => {
			if (!(i < count)) return BREAK;
			history += content(emitted[i]!);
			if (budget3 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin3(i + 1, budget3 - 1);
		};
		unfold(() => spin3(cursor3, 64));
	}
	let matched = 0;
	let mapped = 0;
	{
		let cursor4 = 0;
		const spin4 = (row: number, budget4: number): Break | undefined => {
			if (!(row < rows.length && matched < history.length)) return BREAK;
			const own = content(rows[row]!);
			if (!history.startsWith(own, matched)) return BREAK;
			matched += own.length;
			mapped = row + 1;

			if (budget4 === 0) {
				cursor4 = row + 1;
				return;
			}
			return spin4(row + 1, budget4 - 1);
		};
		unfold(() => spin4(cursor4, 64));
	}
	// Content-free rows that ended the old prefix (a separator, a border) went with it.
	let trailing = 0;
	{
		const spin5 = (budget5: number): Break | undefined => {
			if (!(trailing < count && content(emitted[count - 1 - trailing]!) === "")) return BREAK;
			trailing++;
			return budget5 === 0 ? undefined : spin5(budget5 - 1);
		};
		unfold(() => spin5(64));
	}
	{
		const spin6 = (budget6: number): Break | undefined => {
			if (!(trailing > 0 && mapped < rows.length && content(rows[mapped]!) === "")) return BREAK;
			mapped++;
			trailing--;

			return budget6 === 0 ? undefined : spin6(budget6 - 1);
		};
		unfold(() => spin6(64));
	}
	return { count: mapped, exact: matched === history.length };
}

/** Map the reading row only if its visible text, or the text before its blank run, still matches. */
function remapReadingRow(before: readonly string[], row: number, after: readonly string[]): number | undefined {
	const ink = (line: string): string => plainTranscriptText(line).replace(/\s+/gu, "");
	let prefix = "";
	let point = 0;
	let gap = 0;
	{
		let cursor5 = 0;
		const spin7 = (i: number, budget7: number): Break | undefined => {
			if (!(i <= row)) return BREAK;
			const text = ink(before[i]!);
			if (text) {
				point = prefix.length;
				prefix += text;
				gap = 0;
			} else gap++;

			if (budget7 === 0) {
				cursor5 = i + 1;
				return;
			}
			return spin7(i + 1, budget7 - 1);
		};
		unfold(() => spin7(cursor5, 64));
	}
	if (!prefix) return undefined;
	let matched = 0;
	let mapped: number | undefined;
	{
		let cursor6 = 0;
		const spin9 = (i: number, budget8: number): Returned<number | undefined> | Break | undefined => {
			if (!(i < after.length)) return BREAK;
			const text = ink(after[i]!);
			const next = matched + text.length;
			if (!prefix.startsWith(next <= prefix.length ? text : text.slice(0, prefix.length - matched), matched))
				return returning(undefined);
			if (mapped === undefined && next > point) mapped = i;
			if (next >= prefix.length) {
				if (!gap) return returning(mapped);
				// Use the end of the preceding text, not its first wrapped row, to locate the gap.
				if (next !== prefix.length || i + gap >= after.length) return returning(undefined);
				{
					let cursor7 = 1;
					const spin8 = (j: number, budget9: number): Returned<number | undefined> | Break | undefined => {
						if (!(j <= gap)) return BREAK;
						if (ink(after[i + j]!)) return returning(undefined);

						if (budget9 === 0) {
							cursor7 = j + 1;
							return;
						}
						return spin8(j + 1, budget9 - 1);
					};
					{
						const walked1 = unfold(() => spin8(cursor7, 64));
						if (walked1 !== undefined && walked1 !== BREAK) return walked1;
					}
				}
				return returning(i + gap);
			}
			matched = next;

			if (budget8 === 0) {
				cursor6 = i + 1;
				return;
			}
			return spin9(i + 1, budget8 - 1);
		};
		{
			const walked2 = unfold(() => spin9(cursor6, 64));
			if (walked2 !== undefined && walked2 !== BREAK) return walked2.value;
		}
	}
	return undefined;
}

function placeReadingAnchor(
	anchor: ScrollAnchor,
	entry: TranscriptEntry,
	doc: TranscriptDocument,
	width: number,
): ScrollAnchor {
	if (anchor.width === width) return anchor;
	const row = Math.min(anchor.row, entry.size - 1);
	if (row <= entry.lead && !anchor.basis) return anchor;
	const rows = doc.lines(entry.node);
	const basis = anchor.basis;
	if (basis) {
		const mapped = remapReadingRow(basis.rows, basis.row, rows);
		if (mapped !== undefined) return { node: anchor.node, row: entry.lead + mapped, width, basis };
	}
	// If the old text no longer matches, keep the last displayed row and start from this paint.
	return { node: anchor.node, row, width, basis: { row: Math.max(0, row - entry.lead), rows } };
}

/** The first index of ascending `values` holding at least `value`. */
function lowerBound(values: readonly number[], value: number): number {
	let lo = 0;
	let hi = values.length;
	{
		const spin10 = (budget10: number): Break | undefined => {
			if (!(lo < hi)) return BREAK;
			const mid = (lo + hi) >>> 1;
			if (values[mid]! < value) lo = mid + 1;
			else hi = mid;

			return budget10 === 0 ? undefined : spin10(budget10 - 1);
		};
		unfold(() => spin10(64));
	}
	return lo;
}

/** Drop a fitted dock block's caches together with the child blocks it composes. */
function releasePaintTree(node: UiNode): void {
	releasePaintCache(node);
	each(node.children(), child => {
		releasePaintTree(child);
	});
}

/** See the module docs. */
export class TermBackend {
	readonly #surface: Surface;
	readonly #driver: TerminalDriver;
	readonly #options: TermBackendOptions;
	readonly #env: PaintEnvironment;
	// A content frame can absorb a tick in the same millisecond as the last sample. Clock readers
	// still have to run to renew their request for ticks, even if the wall time hasn't changed.
	readonly #clock: Signal<number> = signal(Date.now(), { equals: false });
	/** The hit under the pointer, from the last mouse report. */
	readonly #hover: Signal<PointerHover | null> = signal<PointerHover | null>(null);
	readonly #hyperlinks: Signal<boolean>;
	readonly #textSizing: Signal<boolean>;
	#tick: Timer | undefined;
	#tickDelay = 0;
	#inTick = false;
	#frameRequested = false;
	#frame: Timer | undefined;
	#lastFrame = 0;
	/** Main nodes whose rows are in terminal history: always a prefix of `main` (the commit frontier). */
	#committed = new Set<UiNode>();
	/** The checked list and its first live index, valid until the driver acknowledges history. */
	#frontierChecked: readonly UiNode[] | undefined;
	#frontierStart = 0;
	#pending: PendingBatch | undefined;
	/**
	 * Keys of marks written to terminal history, so a repaint never writes them twice. A replay
	 * clears that history or appends a new copy of it, so it marks the replayed rows again unless
	 * {@link TermBackendOptions.replayHistoryMarks} is off.
	 */
	#marked = new WeakSet<object>();
	/** The last non-empty main block with rows in history (what the first live block is separated from). */
	#historyTail: UiNode | undefined;
	/** Rows of live main nodes already moved into history (streaming heads), not repainted in the viewport. */
	readonly #emitted = new Map<UiNode, Emitted>();
	/** Main nodes with rows of their own in terminal history: a separator alone does not count. */
	readonly #withContent = new Set<UiNode>();
	/** Covering or `fittable` dock nodes composed at a fixed height while the dock overflowed, with the block composed (absent: natural). */
	readonly #dockFit = new WeakMap<UiNode, { readonly height: number; readonly block: Block }>();
	/** The next frame is the shutdown flush (see {@link flush}). */
	#flushing = false;
	/**
	 * Position of the inline viewport on the normal screen. A fullscreen frame leaves it in place.
	 * See {@link Pin} for the geometry carried across history rebuilds.
	 */
	#pin: Pin | undefined;
	/** Blocks the retirement in the frame being composed moves into history (separators may ask). */
	readonly #retiring = new Set<UiNode>();
	#nextPin: Pin | undefined;
	/** A {@link ReplayOptions.ifHeld} replay awaits the next inline frame's decision. */
	#releaseHeld = false;
	/** The owed replay releases a dock held at the bottom instead of keeping it there. */
	#unpin = false;
	#nextHistoryId = 1;
	#hits: { readonly hit: Hit; readonly top: number; readonly left: number }[] = [];
	/** Layer stack these hits were painted for; queued reports cannot click through a newly opened modal. */
	#hitLayer: readonly UiNode[] | undefined;
	/** The driver lost history: the next frame replays the committed ledger. */
	#replay = false;
	/** Fullscreen transcript window top; undefined while it follows the tail. */
	#anchor: ScrollAnchor | undefined;
	#search: TranscriptSearch | undefined;
	/** The fullscreen transcript window the last frame drew; undefined when none is on screen. */
	#window: SessionWindow | undefined;
	#index: TranscriptIndex | undefined;
	#pointer: TranscriptPointer | undefined;
	#pointerFocused = true;
	/** Nonmodal sheets and toasts cover transcript cells even where they have no widget hit. */
	readonly #pointerCovers: { top: number; bottom: number; left: number; right: number; firstHit: number }[] = [];
	/** Indices of the unsettled `main` nodes, ascending (recomputed when `main` or a settle mark changes). */
	readonly #unsettled: Accessor<readonly number[]>;
	#unsubscribe: (() => void)[] = [];
	/** Disposes the watcher of the last frame's reactive reads. */
	#disposeWatch: (() => void) | undefined;
	#running = false;

	constructor(options: TermBackendOptions) {
		this.#surface = options.surface;
		this.#driver = options.driver;
		this.#options = options;
		this.#hyperlinks = signal(options.driver.capabilities.hyperlinks);
		const terminalHyperlinks = this.#hyperlinks;
		const hyperlinks: Accessor<boolean> = options.hyperlinks
			? () => options.hyperlinks!() ?? terminalHyperlinks()
			: terminalHyperlinks;
		this.#unsettled = createRoot(() =>
			computed(() => {
				const main = options.surface.main();
				const out: number[] = [];
				{
					let cursor8 = 0;
					const spin11 = (i: number, budget11: number): Break | undefined => {
						if (!(i < main.length)) return BREAK;
						if (!isSettled(main[i]!)) out.push(i);
						if (budget11 === 0) {
							cursor8 = i + 1;
							return;
						}
						return spin11(i + 1, budget11 - 1);
					};
					unfold(() => spin11(cursor8, 64));
				}
				return out;
			}),
		);
		this.#textSizing = signal(options.driver.capabilities.textSizing);
		const terminalTextSizing = this.#textSizing;
		const allowTextSizing = options.textSizing;
		this.#env = {
			theme: options.theme,
			clock: smooth => {
				this.#scheduleTick(smooth === true);
				return (options.clock ?? this.#clock)();
			},
			focus: options.surface.focused,
			reduceMotion: options.reduceMotion ?? (() => false),
			spinnerInterval: () => read(options.spinnerInterval ?? DEFAULT_SPINNER_INTERVAL_MS),
			hover: this.#hover,
			hyperlinks,
			...(allowTextSizing ? { textSizing: () => allowTextSizing() && terminalTextSizing() } : {}),
			...(options.images ? { images: options.images } : {}),
		};
	}

	/** Start rendering and routing input on a started driver (the host owns the driver's lifecycle). */
	start(): void {
		if (this.#running) return;
		this.#running = true;
		this.#pointerFocused = true;
		this.#clock.set(Date.now());
		// Restarted (after a suspend): what the terminal holds is unknown, history is written again.
		this.#pin = undefined;
		if (this.#committed.size > 0 || this.#emitted.size > 0) this.#requestReplay();
		this.#unsubscribe.push(
			this.#driver.onInput(event => this.#routeInput(event, true)),
			this.#driver.onResize(() => this.requestRender()),
			this.#driver.onCapabilities(capabilities => {
				this.#hyperlinks.set(capabilities.hyperlinks);
				this.#textSizing.set(capabilities.textSizing);
				this.requestRender();
			}),
			this.#driver.onReplay(cause => {
				const pin = this.#pin;
				this.#pin =
					cause === "resize-rebuild" && pin?.reachedBottom
						? { ...pin, width: this.#driver.columns, height: this.#driver.rows, bottom: true }
						: undefined;
				// A batch still unwritten (a replay included) is prepared again for the new display.
				this.#replay = true;
				this.#pending = undefined;
				this.requestRender();
			}),
		);
		this.renderNow();
	}

	/** Stop rendering and routing input; the driver stays as it is. */
	stop(): void {
		if (!this.#running) return;
		this.#running = false;
		this.#leavePointerWindow();
		this.#closeSearch();
		clearTimeout(this.#frame);
		clearTimeout(this.#tick);
		this.#frame = undefined;
		this.#tick = undefined;
		this.#frameRequested = false;
		each(this.#unsubscribe.splice(0), off => {
			off();
		});
		this.#disposeWatch?.();
		this.#disposeWatch = undefined;
	}

	/**
	 * Graceful shutdown: one last frame writes the whole transcript into
	 * terminal history (every live `main` block as it is now, settled or not,
	 * after the ledger a pending replay still owes) and keeps the dock as the
	 * viewport. A driver that cannot write inline yet (mid-resize) writes it
	 * when it stops. Call it last, right before {@link stop}.
	 */
	flush(): void {
		if (!this.#running) return;
		if (this.#options.screen?.() === "fullscreen" && this.#options.exitTranscript?.() === false) return;
		// An unwritten batch was never written: the flush batch takes its rows (a replay stays owed).
		this.#pending = undefined;
		this.#flushing = true;
		try {
			this.renderNow();
		} finally {
			this.#flushing = false;
		}
	}

	/** Whether `node` has rows in terminal history (retired whole, or a streaming head), or a batch writing them. */
	retired(node: UiNode): boolean {
		if (this.#committed.has(node) || this.#emitted.has(node) || this.#retiring.has(node)) return true;
		const pending = this.#pending;
		return pending !== undefined && (pending.head?.node === node || pending.nodes.includes(node));
	}

	/** Clear and replay the screen, optionally keeping the dock of the same transcript anchored. */
	replayHistory(options?: ReplayOptions): void {
		if (options?.ifHeld) {
			this.#releaseHeld = true;
			this.requestRender();
			return;
		}
		const pin = this.#pin;
		this.#driver.resetDisplay();
		// resetDisplay invalidates this display synchronously; a fresh display starts without a pin.
		if (options?.preserveDock) this.#pin = pin;
	}

	/** Whether the driver acknowledged rows of `node`'s own content in history, not only the separator above it. */
	contentInHistory(node: UiNode): boolean {
		return this.#withContent.has(node);
	}

	/**
	 * Scroll the fullscreen transcript window: by `by` (a page is the window less one row), or by a
	 * row count (negative: up). Scrolling to the end follows the tail again. False when no window is
	 * on screen (inline mode, a fullscreen layer up): the caller's key goes elsewhere.
	 */
	scroll(by: TranscriptScroll): boolean {
		const view = this.#window;
		if (!this.#running || !view) return false;
		const page = Math.max(1, view.rows - 1);
		if (by === "previous-prompt" || by === "next-prompt") {
			const main = untrack(() => this.#surface.main());
			const top = this.#anchor ?? view.top;
			if (!top || !this.#options.isPrompt) return false;
			const step = by === "next-prompt" ? 1 : -1;
			let index = main.indexOf(top.node);
			if (step > 0 || top.row === 0) index += step;
			{
				const spin12 = (budget12: number): Break | undefined => {
					if (!(index >= 0 && index < main.length)) return BREAK;
					const node = main[index]!;
					if (!this.#options.isPrompt!(node)) {
						index += step;
						return budget12 === 0 ? undefined : spin12(budget12 - 1);
					}
					this.#anchor = { node, row: 0 };
					this.requestRender();
					return BREAK;
				};
				unfold(() => spin12(64));
			}
			return true;
		}
		if (by === "half-up" || by === "half-down")
			by = (by === "half-up" ? -1 : 1) * Math.max(1, Math.floor(view.rows / 2));
		const delta =
			typeof by === "number"
				? by
				: by === "page-up"
					? -page
					: by === "page-down"
						? page
						: by === "line-up"
							? -1
							: by === "line-down"
								? 1
								: 0;
		const doc = this.#index!.read();
		const maxTop = Math.max(0, doc.rows - view.rows);
		const origin = this.#anchor && doc.entry(this.#anchor.node);
		const from = origin ? origin.top + Math.min(this.#anchor!.row, origin.size - 1) : maxTop;
		this.#seek(by === "start" ? 0 : by === "end" ? maxTop : from + delta, doc);
		return true;
	}

	/** Open a terminal-local transcript search without moving focus or editing the composer's draft. */
	openSearch(): boolean {
		if (!this.#running || !this.#window || !this.#searchable()) return false;
		if (!this.#search) {
			this.#pointer?.reset();
			this.#search = new TranscriptSearch(this.#anchor, this.#surface.focused(), this.#env, field =>
				this.#widgetContext([field]),
			);
			this.requestRender();
		}
		return true;
	}

	#searchable(): boolean {
		if (this.#options.screen?.() !== "fullscreen") return false;
		if (this.#search && this.#search.owner !== this.#surface.focused()) return false;
		return !this.#surface
			.layer()
			.some(
				node =>
					isFullscreen(node) || (node.kind === "overlay" && (node.props() as { modal?: boolean }).modal === true),
			);
	}

	#closeSearch(accept = false): void {
		const search = this.#search;
		if (!search) return;
		this.#anchor = (accept ? search.selectedAnchor : undefined) ?? search.savedAnchor;
		search.dispose();
		this.#search = undefined;
	}

	#searchInput(event: InputEvent): boolean {
		const search = this.#search;
		if (!search) return false;
		if (!this.#searchable()) {
			this.#closeSearch();
			this.requestRender();
			return false;
		}
		if (
			event.type === "mouse" &&
			event.mouse.action === "press" &&
			event.mouse.row < (this.#window?.rows ?? 0) &&
			(event.mouse.button === "wheel-up" || event.mouse.button === "wheel-down")
		) {
			search.browse();
			this.#pointer?.input(event.mouse, event.mouse.row);
			return true;
		}
		if (
			event.type === "key" &&
			event.key.kind !== "release" &&
			(event.key.id === "pageUp" || event.key.id === "pageDown")
		) {
			search.browse();
			return this.scroll(event.key.id === "pageUp" ? "page-up" : "page-down");
		}
		const action = search.input(event);
		if (!action) return false;
		if (action !== "handled") {
			// The terminal may deliver the query, navigation and accept before a coalesced frame.
			if (action === "accept" && this.#frameRequested) this.renderNow();
			this.#closeSearch(action === "accept");
		}
		this.requestRender();
		return true;
	}

	/** Schedule a frame (coalesced, at most one per frame interval). */
	requestRender(): void {
		if (!this.#running || this.#frameRequested) return;
		this.#frameRequested = true;
		if (this.#inTick) return;
		const interval = untrack(() => read(this.#options.frameInterval ?? 16));
		const wait = Math.max(0, this.#lastFrame + interval - performance.now());
		this.#frame = setTimeout(() => this.renderNow(), wait);
	}

	/** Present the frame a change scheduled now instead of at its timer; nothing when none is pending. */
	presentPending(): void {
		if (this.#frameRequested) this.renderNow();
	}

	/** Paint and present a frame now. */
	renderNow(): void {
		if (!this.#running) return;
		if (this.#tick !== undefined) {
			// This frame carries the animation too. Drop the old watcher before updating the clock:
			// only the *new* visible blocks should repaint and ask for the next tick.
			clearTimeout(this.#tick);
			this.#tick = undefined;
			this.#disposeWatch?.();
			this.#disposeWatch = undefined;
			this.#clock.set(Date.now());
		}
		this.#present();
	}

	#present(): void {
		this.#frameRequested = false;
		clearTimeout(this.#frame);
		this.#frame = undefined;
		this.#lastFrame = performance.now();
		let plan = this.#composeWatched();
		// An image budget change after painting means the rows it painted are stale.
		{
			let cursor9 = 0;
			const spin13 = (pass: number, budget13: number): Break | undefined => {
				if (!(pass < 3 && this.#driver.images?.settle())) return BREAK;
				plan = this.#composeWatched();
				if (budget13 === 0) {
					cursor9 = pass + 1;
					return;
				}
				return spin13(pass + 1, budget13 - 1);
			};
			unfold(() => spin13(cursor9, 64));
		}
		const written = this.#driver.present(plan);
		// A frame whose history the driver did not write was not drawn inline either: the screen is as it was.
		if (!plan.history || written === plan.history.id) this.#pin = this.#nextPin;
		const pending = this.#pending;
		if (pending && written === pending.history.id) {
			const replay = pending.history.kind === "replay";
			if (pending.remarked) this.#marked = new WeakSet();
			if (pending.marked)
				each(pending.marked.keys(), key => {
					this.#marked.add(key);
				});
			if (replay) this.#withContent.clear();
			each(pending.content, node => {
				this.#withContent.add(node);
			});
			each(pending.nodes, node => {
				this.#committed.add(node);
				this.#emitted.delete(node);
			});
			const head = pending.head;
			if (head) {
				this.#emitted.set(head.node, {
					rows: head.rows,
					count: head.count,
					width: pending.width,
					verified: undefined,
				});
			}
			if (replay || pending.last) this.#historyTail = pending.last;
			this.#pending = undefined;
			this.#frontierChecked = undefined;
			if (replay) {
				this.#replay = false;
				this.#unpin = false;
			}
			// What became eligible while the batch waited retires in the next frame.
			this.requestRender();
		}
	}

	/**
	 * Compose while recording every reactive read (regions, focus, painted
	 * blocks, options): the first change to any of them schedules the next
	 * frame. Each frame replaces the previous frame's watcher.
	 */
	#composeWatched(): FramePlan {
		this.#disposeWatch?.();
		let plan: FramePlan | undefined;
		createRoot(dispose => {
			this.#disposeWatch = dispose;
			effect(() => {
				if (plan) untrack(() => this.requestRender());
				else plan = this.#compose();
			});
		});
		return plan!;
	}

	#scheduleTick(smooth: boolean): void {
		if (!this.#running || this.#options.clock) return;
		const delay = smooth
			? SMOOTH_TICK_MS
			: Math.min(untrack(this.#env.spinnerInterval) || DEFAULT_SPINNER_INTERVAL_MS, DEFAULT_SPINNER_INTERVAL_MS);
		if (this.#tick !== undefined) {
			if (this.#tickDelay <= delay) return;
			clearTimeout(this.#tick);
		}
		this.#tickDelay = delay;
		this.#tick = setTimeout(this.#onTick, delay);
	}

	readonly #onTick = (): void => {
		this.#tick = undefined;
		this.#inTick = true;
		try {
			// A clock read renews the tick even when equal output keeps the frame watcher clean.
			this.#clock.set(Date.now());
		} finally {
			this.#inTick = false;
		}
		if (this.#frameRequested) this.#present();
	};

	#paint(node: UiNode, width: number, height?: number): Block {
		return paintNode(this.#env, node, width, height);
	}

	/**
	 * The dock's blocks at `width`, first painted at their remembered heights. A covering or
	 * `fittable` block keeps its natural height while the dock fits; when it would not, the block
	 * gets the rows every other block actually takes (a fixed `cx.height`), so earlier ones shrink
	 * first. A fitted block whose room or contents changed is measured at its natural height again.
	 * Every height change repaints the subtree, so the painter's last run is the block composed on
	 * screen.
	 */
	#paintDock(width: number, height: number): Block[] {
		const nodes = this.#surface.dock();
		const blocks = nodes.map(node => this.#paint(node, width, this.#dockFit.get(node)?.height));
		let total = blocks.reduce((sum, block) => sum + block.rows.length, 0);
		const fittable = (candidate: Block) => Boolean(candidate.covering || candidate.fittable);
		{
			let i = 0;
			const spin14 = (budget14: number): Break | undefined => {
				if (!(i < blocks.length)) return BREAK;
				const node = nodes[i]!;
				const block = blocks[i]!;
				const fit = this.#dockFit.get(node);
				// A block that is no longer fittable still drops a height remembered from when it was.
				if (!fittable(block) && fit === undefined) {
					i++;
					return budget14 === 0 ? undefined : spin14(budget14 - 1);
				}
				// 0 when the rest of the dock fills the screen: a painter must draw nothing rather than a clipped row.
				const room = Math.max(0, height - (total - block.rows.length));
				if (fit === undefined ? block.rows.length <= room : room === fit.height && block === fit.block) {
					i++;
					return budget14 === 0 ? undefined : spin14(budget14 - 1);
				}
				let next = block;
				if (fit !== undefined) {
					releasePaintTree(node);
					next = this.#paint(node, width);
					this.#dockFit.delete(node);
				}
				if (fittable(next) && next.rows.length > room) {
					releasePaintTree(node);
					next = this.#paint(node, width, room);
					this.#dockFit.set(node, { height: room, block: next });
				}
				total += next.rows.length - block.rows.length;
				blocks[i] = next;

				i++;
				return budget14 === 0 ? undefined : spin14(budget14 - 1);
			};
			unfold(() => spin14(64));
		}
		return blocks;
	}

	/** History must be written again: the next frame prepares a replay (a batch not yet written is dropped). */
	#requestReplay(): void {
		this.#replay = true;
		this.#pending = undefined;
	}

	/**
	 * Committed blocks are a prefix of `main`. A block inserted above committed ones (or a reorder)
	 * breaks that: those become live again and history is replayed, so each is written once, in order.
	 */
	#checkFrontier(main: readonly UiNode[]): number {
		if (main === this.#frontierChecked) return this.#frontierStart;
		let start = 0;
		{
			const spin15 = (budget15: number): Break | undefined => {
				if (!(start < main.length && this.#committed.has(main[start]!))) return BREAK;
				start++;
				return budget15 === 0 ? undefined : spin15(budget15 - 1);
			};
			unfold(() => spin15(64));
		}
		this.#frontierChecked = main;
		this.#frontierStart = start;
		let stray = false;
		{
			let cursor10 = start;
			const spin16 = (i: number, budget16: number): Break | undefined => {
				if (!(i < main.length)) return BREAK;
				if (this.#committed.delete(main[i]!)) stray = true;
				if (budget16 === 0) {
					cursor10 = i + 1;
					return;
				}
				return spin16(i + 1, budget16 - 1);
			};
			unfold(() => spin16(cursor10, 64));
		}
		// History holds them in the order they were committed (the set's order).
		let i = 0;
		each(this.#committed, node => {
			if (main[i++] !== node) stray = true;
		});
		if (stray) this.#requestReplay();
		return start;
	}

	/**
	 * A streaming head must still paint the rows it put in history first. Another width (a resize
	 * without replay) or a stable head that changed after all means history does not hold what the
	 * viewport continues: it is replayed.
	 */
	#checkEmitted(main: readonly UiNode[], start: number, width: number, rowWise: boolean): void {
		{
			const walked3 = firstKernel(this.#emitted, ([node, emitted]) => {
				// Its rows in history follow the committed ones: anything else (removed, or a block inserted
				// above it) puts history out of order.
				if (main[start] !== node) {
					this.#requestReplay();
					return returning(undefined);
				}
				const block = this.#paint(node, width);
				if (block === emitted.verified) return;
				if (emitted.width !== width) {
					// A resize the driver does not replay (or not yet): history keeps the width it was written at,
					// and the record stays the one of that width (a burst back to it maps nothing).
					if (emitted.mapped?.width === width && emitted.mapped.block === block) return;
					const mapped = remapEmitted(block.rows, emitted.rows, emitted.count);
					// Whole blocks went to history when the driver keeps it at its width: they map exactly, or the
					// block changed and history no longer holds what the viewport continues.
					if (!mapped.exact && !rowWise) {
						this.#requestReplay();
						return returning(undefined);
					}
					emitted.mapped = { width, block, count: mapped.count };
					return;
				}
				if (!startsWith(block.rows, emitted.rows, emitted.count)) {
					this.#requestReplay();
					return returning(undefined);
				}
				emitted.verified = block;
			});
			if (walked3) return walked3.value;
		}
	}

	/**
	 * Share `capacity` rows among the live blocks `main[first + i]` (`live <= i < count`) whose rows
	 * overflow it, into `shown`: every active (unsettled) block keeps at least one row, the newest take
	 * the rest, settled blocks only what is left. When active blocks outnumber the rows the newest
	 * `capacity - 1` keep one each under a summary row; returns how many blocks that row stands for.
	 */
	#allocate(
		main: readonly UiNode[],
		first: number,
		live: number,
		count: number,
		capacity: number,
		shownRows: (i: number) => number,
		shown: number[],
	): number {
		const unsettled = this.#unsettled();
		const lo = lowerBound(unsettled, first + live);
		const hi = lowerBound(unsettled, first + count);
		// Active blocks with rows, newest first; one more than fit is enough to know a summary is due.
		const active: number[] = [];
		{
			let cursor11 = hi - 1;
			const spin17 = (u: number, budget17: number): Break | undefined => {
				if (!(u >= lo && active.length <= capacity)) return BREAK;
				const i = unsettled[u]! - first;
				if (shownRows(i) > 0) active.push(i);

				if (budget17 === 0) {
					cursor11 = u - 1;
					return;
				}
				return spin17(u - 1, budget17 - 1);
			};
			unfold(() => spin17(cursor11, 64));
		}
		let summary = 0;
		if (active.length > capacity) {
			// The blocks it stands for: the older active ones that draw something. Only the newest of them
			// are painted to tell (as many as the screen has rows, at least 16); older ones count as drawing.
			const oldest = active[capacity - 2] ?? count;
			active.length = capacity - 1;
			let u = lowerBound(unsettled, first + oldest) - 1;
			{
				let painted = 0;
				const spin18 = (budget18: number): Break | undefined => {
					if (!(u >= lo && painted < Math.max(capacity, 16))) return BREAK;
					if (shownRows(unsettled[u]! - first) > 0) summary++;

					(u--, painted++);
					return budget18 === 0 ? undefined : spin18(budget18 - 1);
				};
				unfold(() => spin18(64));
			}
			summary += u - lo + 1;
		}
		let left = capacity - (summary > 0 ? 1 : 0);
		let owed = active.length;
		{
			let i = count - 1,
				k = 0;
			const spin19 = (budget19: number): Break | undefined => {
				if (!(i >= live && left > 0)) return BREAK;
				const kept = k < active.length && active[k] === i;
				if (kept) {
					k++;
					owed--;
				}
				const room = left - owed;
				if (room <= 0) {
					// Only the rows owed to older active blocks are left: go straight to the next one.
					if (k >= active.length) return BREAK;
					i = active[k]! + 1;
					{
						i--;
						return budget19 === 0 ? undefined : spin19(budget19 - 1);
					}
				}
				if (!kept && !isSettled(main[first + i]!)) {
					i--;
					return budget19 === 0 ? undefined : spin19(budget19 - 1);
				}
				const rows = shownRows(i);
				if (rows === 0) {
					i--;
					return budget19 === 0 ? undefined : spin19(budget19 - 1);
				}
				shown[i] = Math.min(rows, room);
				left -= shown[i]!;

				i--;
				return budget19 === 0 ? undefined : spin19(budget19 - 1);
			};
			unfold(() => spin19(64));
		}
		return summary;
	}

	#compose(): FramePlan {
		const width = Math.max(1, this.#driver.columns);
		const height = Math.max(1, this.#driver.rows);
		const flush = this.#flushing;
		const hits: { hit: Hit; top: number; left: number }[] = [];
		let cursor = null as Cell | null;

		// The shutdown flush writes the transcript inline: transient layers are no part of it.
		const layer = flush ? [] : this.#surface.layer();
		if (this.#hitLayer !== layer) this.#pointer?.blur();
		this.#pointerCovers.length = 0;
		this.#hitLayer = layer;
		/** Draw a layer node over `rows` (centered, or at its `top`/`bottom` anchor). */
		const place = (rows: string[], node: UiNode): void => {
			// Modal sheets own the pointer everywhere, including their margins and non-interactive rows.
			if (node.kind === "overlay" && (node.props() as { modal?: boolean }).modal) hits.length = 0;
			const overlayCols = node.kind === "overlay" ? overlayWidth(node, width) : width;
			const block = this.#paint(node, overlayCols);
			const anchor = layerAnchor(node);
			{
				const spin20 = (budget20: number): Break | undefined => {
					if (!(rows.length < Math.min(height, block.rows.length))) return BREAK;
					rows.unshift("");
					return budget20 === 0 ? undefined : spin20(budget20 - 1);
				};
				unfold(() => spin20(64));
			}
			const top =
				anchor === "top"
					? 0
					: anchor === "bottom"
						? Math.max(0, rows.length - block.rows.length)
						: Math.max(0, Math.floor((rows.length - block.rows.length) / 2));
			const left = Math.max(0, Math.floor((width - overlayCols) / 2));
			if (this.#window)
				this.#pointerCovers.push({
					top,
					bottom: top + block.rows.length,
					left,
					right: left + overlayCols,
					firstHit: hits.length,
				});
			const fullscreenSession = !flush && screen === "fullscreen";
			const restore =
				fullscreenSession && this.#options.images
					? maskOverlayImages(rows, top, block.rows.length, left, overlayCols, this.#options.images.rasterCell().w)
					: undefined;
			composite(rows, block, top, left, width, fullscreenSession);
			restore?.();
			if (block.cursor) cursor = { row: top + block.cursor.row, col: left + block.cursor.col };
			each(block.hits ?? [], hit => {
				hits.push({ hit, top, left });
			});
		};
		const fullscreenAt = layer.findLastIndex(isFullscreen);
		const screen = this.#options.screen?.() ?? "inline";
		if (this.#search && (flush || !this.#searchable())) this.#closeSearch();
		if (fullscreenAt !== -1) {
			this.#leavePointerWindow();
			const block = this.#paint(layer[fullscreenAt]!, width, height);
			const rows = block.rows.slice(0, height);
			{
				const spin21 = (budget21: number): Break | undefined => {
					if (!(rows.length < height)) return BREAK;
					rows.push("");
					return budget21 === 0 ? undefined : spin21(budget21 - 1);
				};
				unfold(() => spin21(64));
			}
			cursor = block.cursor ?? null;
			each(block.hits ?? [], hit => {
				hits.push({ hit, top: 0, left: 0 });
			});
			// Sheets opened over a fullscreen layer (a help sheet over an app) draw on top of it.
			each(layer.slice(fullscreenAt + 1), node => {
				place(rows, node);
			});
			this.#hits = hits;
			// The normal screen stays as it was under the alternate one: the viewport keeps its place.
			this.#nextPin = this.#pin;
			return { viewport: [], cursor, fullscreen: rows };
		}
		if (screen === "fullscreen" && !flush) {
			const modal = layer.some(
				node => node.kind === "overlay" && (node.props() as { modal?: boolean }).modal === true,
			);
			if (modal) this.#pointer?.blur();
			const session = this.#composeSession(width, height, hits, !modal);
			cursor = session.cursor;
			each(layer, node => {
				place(session.rows, node);
			});
			this.#hits = hits;
			// The normal screen stays as it was under the alternate one.
			this.#nextPin = this.#pin;
			return { viewport: [], cursor, fullscreen: session.rows };
		}
		// Decided by the first inline frame: a fullscreen layer leaves the normal screen as it was.
		const release = this.#releaseHeld;
		this.#releaseHeld = false;
		if (this.#window) this.#leavePointerWindow();
		if (!flush) this.#anchor = undefined;

		const dock: Placed[] = [];
		let dockRows = 0;
		/** Dock rows drawn over the transcript (a completion popup): they take no room from `main`. */
		let covering = 0;
		each(this.#paintDock(width, height), block => {
			dock.push({ block, top: dockRows, left: 0 });
			dockRows += block.rows.length;
			covering += Math.min(block.covering ?? 0, block.rows.length);
		});

		// The committed prefix of main stays in history; the rest is live.
		const main = this.#surface.main();
		const start = this.#checkFrontier(main);
		const separator = this.#options.separator ?? (() => 1);
		// Whether a resize replays history at its new width (else blocks leave history whole: see below).
		const rowWise = this.#driver.replaysOnResize?.() ?? true;
		this.#checkEmitted(main, start, width, rowWise);
		const capacity = flush ? 0 : Math.max(0, height - dockRows + covering);
		// An unwritten batch is prepared again when anything that decided it changed: the geometry, the
		// blocks in `main`, or the rows of a block it painted (a replay it was stays owed).
		const offered = this.#pending;
		if (
			offered &&
			(offered.width !== width ||
				offered.capacity !== capacity ||
				offered.main !== main ||
				offered.blocks.some(
					(block, i) => block !== undefined && this.#paint(main[start + i]!, width).rows !== block.rows,
				) ||
				offered.replayed?.some((block, i) => this.#paint(main[i]!, width) !== block) ||
				(offered.replayed !== undefined &&
					(offered.remarked ?? false) !== (this.#options.replayHistoryMarks?.() ?? true)))
		) {
			this.#pending = undefined;
		}
		// A lost display gets the committed ledger back under a fresh id, followed by whatever retires
		// in the same frame; streaming heads start over (their stable rows go out again under pressure).
		let ledger: string[] | undefined;
		let ledgerLast: UiNode | undefined;
		const ledgerContent: UiNode[] = [];
		const ledgerBlocks: Block[] = [];
		let ledgerMarks: Map<object, HistoryRowMark> | undefined;
		let remark = false;
		if (this.#replay && !this.#pending) {
			this.#emitted.clear();
			this.#committed = new Set(main.slice(0, start));
			ledger = [];
			remark = this.#options.replayHistoryMarks?.() ?? true;
			{
				let cursor12 = 0;
				const spin23 = (i: number, budget22: number): Break | undefined => {
					if (!(i < start)) return BREAK;
					const node = main[i]!;
					const block = this.#paint(node, width);
					ledgerBlocks.push(block);
					if (block.rows.length === 0) {
						if (budget22 === 0) {
							cursor12 = i + 1;
							return;
						}
						return spin23(i + 1, budget22 - 1);
					}
					if (ledgerLast) {
						let cursor13 = separator(ledgerLast, node);
						const spin22 = (n: number, budget23: number): Break | undefined => {
							if (!(n > 0)) return BREAK;
							ledger!.push("");
							if (budget23 === 0) {
								cursor13 = n - 1;
								return;
							}
							return spin22(n - 1, budget23 - 1);
						};
						unfold(() => spin22(cursor13, 64));
					}
					const mark = block.historyMark;
					if (remark && mark && mark.row < block.rows.length && !ledgerMarks?.has(mark.key)) {
						(ledgerMarks ??= new Map()).set(mark.key, {
							row: ledger!.length + mark.row,
							before: mark.before,
							after: mark.after,
						});
					}
					each(block.rows, row => {
						ledger!.push(row);
					});
					ledgerContent.push(node);
					ledgerLast = node;

					if (budget22 === 0) {
						cursor12 = i + 1;
						return;
					}
					return spin23(i + 1, budget22 - 1);
				};
				unfold(() => spin23(cursor12, 64));
			}
		}
		const pending = this.#pending;
		const pendingHead = pending?.head;
		// Live main nodes are `main[first + i]`, `i < count`. A batch still being written to history
		// is not live; the blocks it writes are what the first live block is separated from.
		let first = start;
		let aboveLive = ledger
			? ledgerLast
			: pending
				? (pending.last ?? (pending.history.kind === "replay" ? undefined : this.#historyTail))
				: this.#historyTail;
		if (pending) {
			{
				let cursor14 = 0;
				const spin24 = (i: number, budget24: number): Break | undefined => {
					if (!(i < pending.nodes.length)) return BREAK;
					if (pending.blocks[i]!.rows.length > 0) aboveLive = pending.nodes[i];

					if (budget24 === 0) {
						cursor14 = i + 1;
						return;
					}
					return spin24(i + 1, budget24 - 1);
				};
				unfold(() => spin24(cursor14, 64));
			}
			first += pending.nodes.length;
		}
		const count = main.length - first;
		// Live blocks are painted (and so watched) only as the frame needs them: from the tail up
		// until the viewport is full, plus what retires. Blocks scrolled out of view above it cannot
		// change this frame (see the retirement note below), so their changes schedule none.
		const blocks: (Block | undefined)[] = [];
		const skips: (number | undefined)[] = [];
		const leads: (number | undefined)[] = [];
		const blockAt = (i: number): Block => (blocks[i] ??= this.#paint(main[first + i]!, width));
		// Rows of a live block already in history (a streaming head), not repainted in the viewport.
		const skipAt = (i: number): number => {
			let skip = skips[i];
			if (skip === undefined) {
				const node = main[first + i]!;
				const emitted = this.#emitted.get(node);
				skip = skips[i] =
					pendingHead?.node === node
						? pendingHead.count
						: !emitted
							? 0
							: emitted.width === width
								? emitted.count
								: (emitted.mapped?.count ?? emitted.count);
			}
			return skip;
		};
		// Blank rows separating a live block from the non-empty block above it (none once its head
		// is in history: that write carried them).
		const leadAt = (i: number): number => {
			let lead = leads[i];
			if (lead === undefined) {
				lead = 0;
				const node = main[first + i]!;
				const written = pendingHead?.node === node || this.#emitted.has(node);
				if (blockAt(i).rows.length > 0 && skipAt(i) === 0 && !written) {
					let above = aboveLive;
					{
						let cursor15 = i - 1;
						const spin25 = (j: number, budget25: number): Break | undefined => {
							if (!(j >= 0)) return BREAK;
							if (blockAt(j).rows.length > 0) {
								above = main[first + j];
								return BREAK;
							}

							if (budget25 === 0) {
								cursor15 = j - 1;
								return;
							}
							return spin25(j - 1, budget25 - 1);
						};
						unfold(() => spin25(cursor15, 64));
					}
					if (above) lead = separator(above, main[first + i]!);
				}
				leads[i] = lead;
			}
			return lead;
		};
		/** Rows a live block adds to the viewport: its rows not in history, after its lead. */
		const shownRows = (i: number): number => {
			const shown = Math.max(0, blockAt(i).rows.length - skipAt(i));
			return shown > 0 ? shown + leadAt(i) : 0;
		};
		// `boundary`: the last live block whose rows and those of every block after it overflow the
		// viewport (-1 when the whole live tail fits). Rows from `i` to the end exceed the capacity
		// exactly when `i <= boundary`: retirement asks nothing else of the blocks above it.
		// The shutdown flush retires every live block, settled or not (frozen as it is now).
		let boundary = flush ? count - 1 : -1;
		{
			let i = count - 1,
				rows = 0;
			const spin26 = (budget26: number): Break | undefined => {
				if (!(!flush && i >= 0)) return BREAK;
				rows += shownRows(i);
				if (rows > capacity) {
					boundary = i;
					return BREAK;
				}

				i--;
				return budget26 === 0 ? undefined : spin26(budget26 - 1);
			};
			unfold(() => spin26(64));
		}
		// Retire the settled prefix only while the live tail does not fit.
		let live = 0;
		let history: FramePlan["history"];
		// A settled block is final once painted with no image still being prepared: rows of a pending
		// image written to history now would stay blank, for history is never painted again.
		const final = (i: number): boolean => {
			if (!isSettled(main[first + i]!)) return false;
			blockAt(i);
			return !this.#options.images?.pending?.();
		};
		if (pending) {
			history = pending.history;
		} else if (boundary >= 0 || ledger) {
			const retired: UiNode[] = [];
			const content = ledgerContent;
			const rows: string[] = ledger ?? [];
			let last = ledgerLast;
			let marked = ledgerMarks;
			// Where the rows of a block this batch continues end in it (0: it continues none): its
			// earlier rows went out with an earlier batch, so an anchored image spanning that seam
			// has its first rows only where the screen still holds them (dropped below).
			let carriedEnd = 0;
			let originalRows: (string | undefined)[] | undefined;
			const appendRows = (block: Block, from: number, to: number): void => {
				const mark = block.historyMark;
				if (
					mark &&
					mark.row >= from &&
					mark.row < to &&
					(remark || !this.#marked.has(mark.key)) &&
					!marked?.has(mark.key)
				) {
					(marked ??= new Map()).set(mark.key, {
						row: rows.length + mark.row - from,
						before: mark.before,
						after: mark.after,
					});
				}
				{
					let cursor16 = from;
					const spin27 = (i: number, budget27: number): Break | undefined => {
						if (!(i < to)) return BREAK;
						rows.push(block.rows[i]!);
						if (budget27 === 0) {
							cursor16 = i + 1;
							return;
						}
						return spin27(i + 1, budget27 - 1);
					};
					unfold(() => spin27(cursor16, 64));
				}
			};
			/** Move the rest of block `live` into history: it is committed with the batch. */
			const retireWhole = (): void => {
				const node = main[first + live]!;
				const block = blockAt(live);
				const skip = skipAt(live);
				retired.push(node);
				if (block.rows.length > skip) {
					content.push(node);
					// The separator may depend on whether the block above retires (it just did, in this batch).
					leads[live] = undefined;
					{
						let cursor17 = leadAt(live);
						const spin28 = (i: number, budget28: number): Break | undefined => {
							if (!(i > 0)) return BREAK;
							rows.push("");
							if (budget28 === 0) {
								cursor17 = i - 1;
								return;
							}
							return spin28(i - 1, budget28 - 1);
						};
						unfold(() => spin28(cursor17, 64));
					}
					appendRows(block, skip, block.rows.length);
					if (skip > 0) carriedEnd = rows.length;
				}
				if (block.rows.length > 0) last = node;
				this.#retiring.add(node);
				live++;
			};
			// Settled blocks whose every row must leave retire whole; the shutdown flush retires everything.
			{
				const spin29 = (budget29: number): Break | undefined => {
					if (!(live < count && (flush || (live < boundary && final(live))))) return BREAK;
					retireWhole();
					return budget29 === 0 ? undefined : spin29(budget29 - 1);
				};
				unfold(() => spin29(64));
			}
			leads[live] = undefined;
			// The block the room ends in gives up only the rows that would scroll away: all of a settled
			// block's rows are final, a streaming one offers its stable head. The rest stays live (a
			// settled block still repaints them: a tool card collapses below the rows already in history).
			// A driver that keeps history at its old width on a resize (`preserve`, in-place) gets whole
			// blocks and whole stable heads when content overflows, which map exactly to the new width.
			let head: PendingBatch["head"];
			if (!flush && live < count && live <= boundary) {
				const node = main[first + live]!;
				const block = blockAt(live);
				const skip = skipAt(live);
				const settled = final(live);
				const stable = settled ? block.rows.length : block.stable;
				if (stable !== undefined && stable > skip) {
					let liveRows = 0;
					{
						let cursor18 = live;
						const spin30 = (i: number, budget30: number): Break | undefined => {
							if (!(i < count)) return BREAK;
							liveRows += shownRows(i);
							if (budget30 === 0) {
								cursor18 = i + 1;
								return;
							}
							return spin30(i + 1, budget30 - 1);
						};
						unfold(() => spin30(cursor18, 64));
					}
					// Only the pressure: the separator written with the first rows relieves it too (it may
					// alone; the block's rows then stay live).
					const lead = leadAt(live);
					const overflow = Math.max(0, liveRows - capacity - lead);
					const take = overflow === 0 ? 0 : rowWise ? Math.min(stable - skip, overflow) : stable - skip;
					if (settled && skip + take >= block.rows.length) retireWhole();
					else if (take > 0 || lead > 0) {
						{
							let cursor19 = lead;
							const spin31 = (i: number, budget31: number): Break | undefined => {
								if (!(i > 0)) return BREAK;
								rows.push("");
								if (budget31 === 0) {
									cursor19 = i - 1;
									return;
								}
								return spin31(i - 1, budget31 - 1);
							};
							unfold(() => spin31(cursor19, 64));
						}
						const stop = Math.min(skip + take, block.rows.length);
						appendRows(block, skip, stop);
						if (skip > 0) carriedEnd = rows.length;
						if (stop > skip) content.push(node);
						head = { node, rows: block.rows, count: stop };
						skips[live] = stop;
						leads[live] = 0;
						last = node;
					}
				}
			}
			// The screen rows above where this batch is written (the viewport's top before it): an
			// anchored image carried over from an earlier batch draws over its own rows only while
			// they reach that far down — past the top row its cursor-up clamps there and the image
			// lands over rows that are not its own. A pin of another size leaves nothing to reach.
			if (carriedEnd > 0) {
				dropCutImages(rows, 0, carriedEnd, screenAbove(this.#pin, width, height), (row, original) => {
					(originalRows ??= [])[row] = original;
				});
			}
			if (rows.length > 0 || ledger) {
				history = {
					id: this.#nextHistoryId++,
					rows,
					...(ledger ? { kind: "replay" } : {}),
					...(originalRows ? { originalRows } : {}),
					...(marked ? { marks: [...marked.values()] } : {}),
				};
				this.#pending = {
					history,
					...(remark ? { remarked: true } : {}),
					...(ledger ? { replayed: ledgerBlocks } : {}),
					nodes: retired,
					main,
					blocks,
					content,
					...(marked ? { marked } : {}),
					...(head ? { head } : {}),
					last,
					width,
					capacity,
				};
			} else {
				// Nothing to write: the blocks stay live (committed with the next batch that has rows).
				leads[live] = undefined;
			}
			this.#retiring.clear();
		}

		// Rows each live block shows. A live tail that fits shows whole; a taller one is allocated.
		const shown: number[] = [];
		let summary = 0;
		if (capacity > 0 && live < count) {
			let from = count;
			let used = 0;
			{
				const spin32 = (budget32: number): Break | undefined => {
					if (!(from > live && used < capacity)) return BREAK;
					used += shownRows(--from);
					return budget32 === 0 ? undefined : spin32(budget32 - 1);
				};
				unfold(() => spin32(64));
			}
			if (used <= capacity && from === live) {
				{
					let i = live;
					const spin33 = (budget33: number): Break | undefined => {
						if (!(i < count)) return BREAK;
						shown[i] = shownRows(i);
						i++;
						return budget33 === 0 ? undefined : spin33(budget33 - 1);
					};
					unfold(() => spin33(64));
				}
			} else {
				summary = this.#allocate(main, first, live, count, capacity, shownRows, shown);
			}
		}
		const viewport: string[] = [];
		/** Viewport rows of a block whose head is in history right above the viewport: its images may reach up there. */
		let joinedEnd = 0;
		if (summary > 0) {
			const theme = this.#options.theme();
			viewport.push(truncate(theme.fg("dim", `⋯ ${summary} more running`), width, ""));
		}
		{
			let cursor20 = live;
			const spin36 = (i: number, budget34: number): Break | undefined => {
				if (!(i < count)) return BREAK;
				const rows = shown[i] ?? 0;
				if (rows <= 0) {
					if (budget34 === 0) {
						cursor20 = i + 1;
						return;
					}
					return spin36(i + 1, budget34 - 1);
				}
				let block = blockAt(i);
				// The first block row shown: past the rows in history, and past what the allocation cuts.
				let from = skipAt(i);
				const content = block.rows.length - from;
				let lead = 0;
				if (rows >= content) lead = rows - content;
				else if (from === 0) {
					// Less room than the block takes: painted at that height (a tool's compact look), else its tail.
					block = this.#paint(main[first + i]!, width, rows);
					from = Math.max(0, block.rows.length - rows);
				} else from = block.rows.length - rows;
				{
					const spin34 = (budget35: number): Break | undefined => {
						if (!(lead > 0)) return BREAK;
						viewport.push("");
						lead--;
						return budget35 === 0 ? undefined : spin34(budget35 - 1);
					};
					unfold(() => spin34(64));
				}
				const start = viewport.length;
				const top = start - from;
				{
					let cursor21 = from;
					const spin35 = (row: number, budget36: number): Break | undefined => {
						if (!(row < block.rows.length)) return BREAK;
						viewport.push(block.rows[row]!);
						if (budget36 === 0) {
							cursor21 = row + 1;
							return;
						}
						return spin35(row + 1, budget36 - 1);
					};
					unfold(() => spin35(cursor21, 64));
				}
				// Block rows above `from` sit right above it only when they are in history and the block opens the
				// viewport; how many are still on screen is known once the viewport is placed (below).
				if (start === 0 && from === skipAt(i)) joinedEnd = viewport.length;
				else dropCutImages(viewport, start);
				if (block.cursor && block.cursor.row >= from && this.#surface.focused())
					cursor = { row: top + block.cursor.row, col: block.cursor.col };
				each(block.hits ?? [], hit => {
					if (hit.row >= from) hits.push({ hit, top, left: 0 });
				});

				if (budget34 === 0) {
					cursor20 = i + 1;
					return;
				}
				return spin36(i + 1, budget34 - 1);
			};
			unfold(() => spin36(cursor20, 64));
		}
		const clipped = Math.max(0, viewport.length - capacity);
		if (clipped > 0) {
			viewport.splice(0, clipped);
			dropCutImages(viewport, 0);
			joinedEnd = 0;
			if (cursor) cursor = cursor.row >= clipped ? { row: cursor.row - clipped, col: cursor.col } : null;
			each(hits, entry => {
				(entry as { top: number }).top -= clipped;
			});
		}
		// Once the viewport reached the bottom of the screen it keeps its height there when its content
		// shrinks: blank rows between the live main rows and the dock (no live rows: retirement and
		// allocation never count them) hold the dock at the bottom. A surface that stops holding its dock
		// (`holdDock`) lets it rise instead: the viewport keeps its top and the rows below it go blank.
		/** Screen rows under the viewport and its dock: a sheet anchors to the screen, so it may draw there. */
		let free = 0;
		if (!flush) {
			const pin = this.#pin;
			const resized = !pin || pin.width !== width || pin.height !== height;
			const replay = history?.kind === "replay";
			const fresh = resized || replay;
			const below = fresh ? 0 : pin.below;
			const written = history ? history.rows.length : 0;
			const natural = viewport.length + dockRows;
			// An internal replay starts at row zero. Keep a dock that already reached the bottom
			// there even if the replacement transcript is short, unless the replay releases it (a dismissed
			// panel). A display reset discards the pin.
			// A replay this frame already owes releases the dock itself.
			if (release && replay) this.#unpin = true;
			const pinned = !resized && pin.bottom && (!replay || (dockRows > 0 && !this.#unpin));
			const bottom = pinned || below + written + natural >= height;
			// History written under a viewport at the bottom scrolls it: the rows it covered shrink by as much.
			const holding = this.#surface.holdDock?.() ?? true;
			const hold = pinned && holding ? Math.min(height, (replay ? height : pin.rows) - written) : 0;
			if (bottom && dockRows > 0) {
				// Rows a dismissed panel vacated would stay blank until something grows into them:
				// replaying history moves the dock up against the transcript instead.
				if (release && !replay && viewport.length + dockRows < hold) {
					this.#requestReplay();
					this.#unpin = true;
					this.requestRender();
				}
				{
					const spin37 = (budget37: number): Break | undefined => {
						if (!(viewport.length + dockRows < hold)) return BREAK;
						viewport.push("");
						return budget37 === 0 ? undefined : spin37(budget37 - 1);
					};
					unfold(() => spin37(64));
				}
			}
			// The rows from the viewport's top down: a shrunk viewport keeps its top (only a held dock pads it down).
			const held = !fresh && pin.bottom ? Math.min(height, pin.span - written) : 0;
			const span = Math.max(viewport.length + dockRows, held);
			free = bottom
				? span - (viewport.length + dockRows)
				: Math.max(0, height - (below + written) - (viewport.length + dockRows));
			this.#nextPin = {
				width,
				height,
				below: below + written,
				bottom,
				reachedBottom: (bottom && dockRows > 0) || (pin?.reachedBottom ?? false),
				rows: viewport.length + dockRows,
				span,
			};
			if (joinedEnd > 0) dropCutImages(viewport, 0, joinedEnd, screenAbove(this.#nextPin, width, height));
		} else if (joinedEnd > 0) dropCutImages(viewport, 0, joinedEnd);
		const dockTop = viewport.length;
		each(dock, placed => {
			viewport.push(...placed.block.rows);
			if (placed.block.cursor)
				cursor = { row: dockTop + placed.top + placed.block.cursor.row, col: placed.block.cursor.col };
			each(placed.block.hits ?? [], hit => {
				hits.push({ hit, top: dockTop + placed.top, left: 0 });
			});
		});
		// Covering dock rows hide the live rows they draw over (still live: they come back when it closes).
		const hidden = covering > 0 ? Math.min(dockTop, viewport.length - height) : 0;
		if (hidden > 0) {
			viewport.splice(0, hidden);
			dropCutImages(viewport, 0, dockTop - hidden);
			if (cursor) cursor = cursor.row >= hidden ? { row: cursor.row - hidden, col: cursor.col } : null;
			each(hits, entry => {
				(entry as { top: number }).top -= hidden;
			});
		}

		if (layer.length > 0) {
			const spin38 = (budget38: number): Break | undefined => {
				if (!(free > 0)) return BREAK;
				viewport.push("");
				free--;
				return budget38 === 0 ? undefined : spin38(budget38 - 1);
			};
			unfold(() => spin38(64));
		}
		each(layer, node => {
			place(viewport, node);
		});
		this.#hits = hits;
		return { ...(history ? { history } : {}), viewport, cursor };
	}

	/** Copy selected fullscreen transcript text. False leaves the key available to the focused widget. */
	copySelection(): boolean {
		return this.#pointer?.copy() ?? false;
	}

	/** Adjust an existing selection without stealing navigation from the composer when none is active. */
	extendSelection(direction: SelectionMotion): boolean {
		if (!this.#pointer?.adjust(direction)) return false;
		this.requestRender();
		return true;
	}

	#leavePointerWindow(): void {
		this.#window = undefined;
		this.#pointer?.reset();
		this.#pointer = undefined;
		this.#index?.dispose();
		this.#index = undefined;
	}
	#seek(offset: number, doc = this.#index?.read()): void {
		if (!doc || !this.#window) return;
		const target = Math.max(0, Math.trunc(offset));
		const entry = target < doc.rows - this.#window.rows ? doc.at(target) : undefined;
		this.#anchor = entry
			? placeReadingAnchor({ node: entry.node, row: target - entry.top }, entry, doc, this.#window.width)
			: undefined;
		this.requestRender();
	}

	#sessionPointer(): TranscriptPointer {
		const options = this.#options;
		return (this.#pointer ??= new TranscriptPointer({
			available: () =>
				this.#running &&
				this.#pointerFocused &&
				!!this.#window?.wheel &&
				!this.#search &&
				this.#surface.layer() === this.#hitLayer &&
				this.#searchable(),
			document: () => this.#index!.read(),
			scroll: delta => this.scroll(delta),
			scrollTo: offset => this.#seek(offset),
			now: options.clock ?? (() => performance.now()),
			wheelLines: options.wheelLines ?? (() => 0),
			copyOnSelect: options.copyOnSelect ?? (() => true),
			copy: options.copySelection,
		}));
	}

	#document(width: number): TranscriptDocument {
		if (this.#index?.width !== width) {
			this.#index?.dispose();
			this.#index = transcriptIndex(
				width,
				this.#surface.main,
				node => this.#paint(node, width).rows,
				this.#options.separator ?? (() => 1),
			);
		}
		return this.#index.read();
	}

	/**
	 * The fullscreen session frame (before layers): the transcript window over the dock pinned to the
	 * bottom row. The window follows the tail, or starts at {@link #anchor} (clamped to the
	 * transcript; one that reaches the tail follows it again) with a row counting what is below it.
	 */
	#composeSession(
		screenWidth: number,
		height: number,
		hits: { hit: Hit; top: number; left: number }[],
		wheel: boolean,
	): { rows: string[]; cursor: Cell | null } {
		let cursor = null as Cell | null;
		const search = this.#search;
		const dock: Placed[] = [];
		let dockRows = search ? 1 : 0;
		each(search ? [] : this.#paintDock(screenWidth, height), block => {
			// Inline dock painters include breathing room between the ledger and controls.
			// On the fixed screen give leading, purely decorative blank rows back to the transcript.
			let skip = 0;
			if (!dockRows && block.rows[0] === "" && !block.covering && !block.rows.some(holdsImage)) {
				{
					const spin39 = (budget39: number): Break | undefined => {
						if (
							!(
								block.rows[skip] === "" &&
								block.cursor?.row !== skip &&
								!block.hits?.some(hit => hit.row <= skip && skip < hit.row + hit.height)
							)
						)
							return BREAK;
						skip++;
						return budget39 === 0 ? undefined : spin39(budget39 - 1);
					};
					unfold(() => spin39(64));
				}
			}
			dock.push({ block, top: dockRows - skip, left: 0 });
			dockRows += block.rows.length - skip;
		});
		const room = Math.max(0, height - dockRows);
		const main = this.#surface.main();
		const lane = screenWidth > 1 && (this.#options.scrollbar?.() ?? true);
		const width = lane ? screenWidth - 1 : screenWidth;
		const doc = this.#document(width);
		const size = (i: number): number => doc.entry(main[i]!)?.size ?? 0;

		if (search) {
			this.#anchor = search.reveal(main, i => this.#paint(main[i]!, width).rows, size, this.#anchor, room);
		}

		const maxTop = Math.max(0, doc.rows - room);
		const anchor = this.#anchor;
		const anchored = anchor && doc.entry(anchor.node);
		const placed = anchored && placeReadingAnchor(anchor, anchored, doc, width);
		const offset =
			room && anchored && placed ? Math.min(maxTop, anchored.top + Math.min(placed.row, anchored.size - 1)) : maxTop;
		const first = doc.at(offset);
		const index = first?.index ?? main.length;
		const skip = first ? offset - first.top : 0;
		const below = offset < maxTop ? maxTop - offset + 1 : 0; // The indicator replaces the last content row.
		this.#anchor =
			below && first
				? placed?.node === first.node && placed.row === skip
					? placed
					: placeReadingAnchor({ node: first.node, row: skip }, first, doc, width)
				: undefined;

		// The window: entry rows from the top down, the indicator taking its last row while anchored.
		const indicator = below > 0 && !lane && room > 1;
		const content = indicator ? room - 1 : room;
		const window: string[] = [];
		{
			let cursor22 = index;
			const spin41 = (i: number, budget40: number): Break | undefined => {
				if (!(i < main.length && window.length < content)) return BREAK;
				const rows = size(i);
				if (rows === 0) {
					if (budget40 === 0) {
						cursor22 = i + 1;
						return;
					}
					return spin41(i + 1, budget40 - 1);
				}
				const node = main[i]!;
				const block = this.#paint(node, width);
				const lead = rows - block.rows.length;
				// Window row of the block's first row (negative: cut above the window).
				const top = window.length + lead - (i === index ? skip : 0);
				{
					let cursor23 = i === index ? skip : 0;
					const spin40 = (r: number, budget41: number): Break | undefined => {
						if (!(r < rows && window.length < content)) return BREAK;
						const raw = r < lead ? "" : block.rows[r - lead]!;
						window.push(search ? search.highlight(node, r, raw) : raw);

						if (budget41 === 0) {
							cursor23 = r + 1;
							return;
						}
						return spin40(r + 1, budget41 - 1);
					};
					unfold(() => spin40(cursor23, 64));
				}
				if (this.#options.images) {
					const from = Math.max(0, -top);
					const to = Math.min(block.rows.length, content - top);
					clipViewportImages(window, top + from, block.rows, from, to, this.#options.images.rasterCell().h);
				}
				if (block.cursor && this.#surface.focused()) {
					const row = top + block.cursor.row;
					if (row >= 0 && row < window.length) cursor = { row, col: block.cursor.col };
				}
				each(block.hits ?? [], hit => {
					if (top + hit.row >= 0 && top + hit.row + hit.height <= window.length) hits.push({ hit, top, left: 0 });
				});

				if (budget40 === 0) {
					cursor22 = i + 1;
					return;
				}
				return spin41(i + 1, budget40 - 1);
			};
			unfold(() => spin41(cursor22, 64));
		}
		dropCutImages(window, 0);
		if (indicator) {
			const theme = this.#options.theme();
			window.push(truncate(theme.fg("dim", `↓ ${below} ${below === 1 ? "line" : "lines"} below`), width, ""));
		}
		{
			const spin42 = (budget42: number): Break | undefined => {
				if (!(window.length < room)) return BREAK;
				window.push("");
				return budget42 === 0 ? undefined : spin42(budget42 - 1);
			};
			unfold(() => spin42(64));
		}
		this.#window = {
			top: index < main.length ? { node: main[index]!, row: skip } : undefined,
			rows: room,
			width,
			wheel,
		};

		this.#sessionPointer().update(
			{
				doc,
				top: offset,
				rows: room,
				content: Math.min(content, doc.rows - offset),
				width,
				scrollbar: lane && room > 0 && doc.rows > room,
			},
			window,
			this.#options.theme(),
		);
		const rows = window;
		if (search) {
			const bar = search.bar(this.#driver.columns, room);
			rows.push(bar.text);
			return { rows, cursor: { row: room, col: bar.col } };
		}
		const dockTop = rows.length;
		each(dock, placed => {
			{
				let cursor24 = Math.max(0, -placed.top);
				const spin43 = (row: number, budget43: number): Break | undefined => {
					if (!(row < placed.block.rows.length)) return BREAK;
					rows.push(placed.block.rows[row]!);
					if (budget43 === 0) {
						cursor24 = row + 1;
						return;
					}
					return spin43(row + 1, budget43 - 1);
				};
				unfold(() => spin43(cursor24, 64));
			}
			if (placed.block.cursor)
				cursor = { row: dockTop + placed.top + placed.block.cursor.row, col: placed.block.cursor.col };
			each(placed.block.hits ?? [], hit => {
				hits.push({ hit, top: dockTop + placed.top, left: 0 });
			});
		});
		// A dock taller than the screen keeps its bottom rows (the editor).
		const over = rows.length - height;
		if (over > 0) {
			rows.splice(0, over);
			dropCutImages(rows, 0);
			if (cursor) cursor = cursor.row >= over ? { row: cursor.row - over, col: cursor.col } : null;
			each(hits, entry => {
				entry.top -= over;
			});
		}
		return { rows, cursor };
	}

	#regions(): UiNode[] {
		return [...this.#surface.layer(), ...this.#surface.dock(), ...this.#surface.main()];
	}

	#widgetContext(path: readonly UiNode[]): WidgetContext {
		return widgetContext(path, {
			focus: next => this.#surface.focus(next),
			pageRows: Math.max(1, this.#driver.rows - 2),
		});
	}

	/** Route `event` as if the terminal sent it (no interception). */
	dispatch(event: InputEvent): void {
		this.#routeInput(event, false);
	}

	#routeInput(event: InputEvent, intercept: boolean): void {
		if (!this.#running && this.#options.screen?.() === "fullscreen") return;
		if (event.type === "focus") {
			// A focus-in can arrive over a page or during a live screen-mode switch.
			this.#pointerFocused = event.focused;
			if (!event.focused && this.#window) this.clearHover();
		} else if (event.type === "mouse" && this.#window && !this.#acceptsMouse(event.mouse)) return;
		if (!this.#searchInput(event) && !(intercept && this.#options.intercept?.(event))) this.#onInput(event);
	}

	/**
	 * Fullscreen takes pointer input only while focused, except the wheel: terminals and multiplexers
	 * (e.g. Herdr) deliver it to the pane under the pointer regardless of keyboard focus, and it
	 * carries no gesture state a lost release could strand.
	 */
	#acceptsMouse(mouse: MouseEvent): boolean {
		if (this.#options.screen?.() !== "fullscreen") return false;
		return this.#pointerFocused || (mouse.action === "press" && mouse.button.startsWith("wheel-"));
	}

	#onInput(event: InputEvent): void {
		batch(() => {
			switch (event.type) {
				case "key":
					this.#onKey(event.key);
					break;
				case "paste": {
					const focused = this.#surface.focused();
					const path = focused ? pathTo(this.#regions(), focused) : [];
					if (bubblePaste(path, event.paste)) break;
					if (focused) widgetFor(focused)?.paste?.(focused, event.paste, this.#widgetContext(path));
					break;
				}
				case "mouse":
					this.#onMouse(event.mouse);
					break;
				default:
					break;
			}
		});
		this.requestRender();
	}

	#onKey(key: KeyEvent): void {
		const focused = this.#surface.focused();
		const path = focused ? pathTo(this.#regions(), focused) : [];
		if (bubbleKey(path, key)) return;
		if (focused && path.length > 0) {
			const widget = widgetFor(focused);
			if (widget?.key?.(focused, key, this.#widgetContext(path))) return;
		}
		this.#options.onKey?.(key);
	}

	#onMouse(mouse: MouseEvent): void {
		if (this.#surface.layer() !== this.#hitLayer) {
			this.clearHover();
			return;
		}
		const viewportRow = this.#driver.viewportRow ? this.#driver.viewportRow(mouse.row) : mouse.row;
		if (viewportRow === null) {
			this.clearHover();
			return;
		}
		const pointer =
			this.#window?.wheel && (!this.#hitLayer?.length || this.#searchable()) ? this.#pointer : undefined;
		if (pointer?.capture(mouse, viewportRow)) return;
		const cover =
			pointer &&
			this.#pointerCovers.findLast(
				rect =>
					viewportRow >= rect.top && viewportRow < rect.bottom && mouse.col >= rect.left && mouse.col < rect.right,
			);
		const firstHit = cover ? cover.firstHit : 0;
		// Unfocused, only wheel reports reach here and no motion follows, so a hover they set would stick.
		if (this.#pointerFocused || !this.#window) this.#trackHover(viewportRow, mouse.col, firstHit);
		{
			let i = this.#hits.length - 1;
			{
				const walked4 = unfold(() => {
					if (!(i >= firstHit)) return BREAK;
					const { hit, top, left } = this.#hits[i]!;
					const row = viewportRow - top - hit.row;
					const col = mouse.col - left - hit.col;
					if (row < 0 || col < 0 || row >= hit.height || col >= hit.width) {
						i--;
						return;
					}
					const path = pathTo(this.#regions(), hit.node);
					if (path.length === 0) {
						i--;
						return;
					}
					const widget = widgetFor(hit.node);
					if (widget?.mouse?.(hit.node, mouse, { row, col }, this.#widgetContext(path), hit)) {
						if (mouse.action === "press" && mouse.button === "left") pointer?.reset();
						return returning(undefined);
					}
					if (mouse.action === "press" && mouse.button === "left" && hit.act) {
						pointer?.reset();
						bubbleEvent(path, { type: "action", key: keypathOf(path), act: hit.act, mods: mouse.mods });
						return returning(undefined);
					}
					if (mouse.action === "press" && mouse.button === "left" && hit.item !== undefined) {
						pointer?.reset();
						bubbleEvent(path, { type: "select", key: keypathOf(path), item: hit.item });
						return returning(undefined);
					}

					i--;
				});
				if (walked4 !== undefined && walked4 !== BREAK) return walked4.value;
			}
		}
		if (pointer && !cover) {
			pointer.input(mouse, viewportRow);
		}
	}

	/** Point the hover state at the topmost hit under the pointer (painters band it via `cx.hovered`). */
	#trackHover(viewportRow: number, column: number, firstHit: number): void {
		let next = null as PointerHover | null;
		{
			let cursor25 = this.#hits.length - 1;
			const spin44 = (i: number, budget44: number): Break | undefined => {
				if (!(i >= firstHit)) return BREAK;
				const { hit, top, left } = this.#hits[i]!;
				const row = viewportRow - top - hit.row;
				const col = column - left - hit.col;
				if (row < 0 || col < 0 || row >= hit.height || col >= hit.width) {
					if (budget44 === 0) {
						cursor25 = i - 1;
						return;
					}
					return spin44(i - 1, budget44 - 1);
				}
				next = {
					node: hit.node,
					...(hit.item === undefined ? {} : { item: hit.item }),
					...(hit.act === undefined ? {} : { act: hit.act }),
				};
				return BREAK;
			};
			unfold(() => spin44(cursor25, 64));
		}
		const current = this.#hover.peek();
		if (current?.node === next?.node && current?.item === next?.item && current?.act === next?.act) return;
		this.#hover.set(next);
	}

	/** Forget the hit under the pointer (pointer tracking went off: no report would ever clear it). */
	clearHover(): void {
		if (this.#pointer?.blur()) this.requestRender();
		if (this.#hover.peek() !== null) this.#hover.set(null);
	}

	/** The paint environment (for previews rendering through the same caches). */
	get environment(): PaintEnvironment {
		return this.#env;
	}

	/** Whether any `main` rows reached terminal history (committed blocks or a streaming head). */
	get wroteHistory(): boolean {
		return this.#committed.size > 0 || this.#emitted.size > 0;
	}

	/** Whether a fullscreen transcript window is on screen and follows the tail (false while scrolled back). */
	get following(): boolean {
		return this.#window !== undefined && this.#anchor === undefined;
	}
}
