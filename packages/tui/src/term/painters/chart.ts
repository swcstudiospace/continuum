/**
 * `chart`: series drawn with block glyphs.
 *
 * - `spark`: one row of eighth blocks (`▁`…`█`), one cell per value; a longer
 *   series is squeezed to the width by bucket means.
 * - `bars`: a column per value, `size` rows tall (`sm` 3, `md` 5, `lg` 8),
 *   filled in eighths; `marks` draw a dashed line where a bar leaves room.
 * - `heatmap`: one shaded cell per intensity (`░▒▓█`), row labels on the left
 *   and column labels above.
 * - `scatter`: not drawn in cells; only its `summary` shows.
 *
 * Values run from `min` (default 0) to `max` (default the largest value or
 * mark); a value's `tone` colors its cell, else the chart's `token`. A
 * `summary` follows as a muted line.
 */
import type { TspChartProps, TspTone } from "@swcstudio/continuum-wire";
import { padTo, truncate, visibleWidth } from "../../text/width";
import type { Theme } from "../../theme/contract";
import { type Block, definePainter, EMPTY_BLOCK } from "../paint";
import { styledText } from "./layout";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Eighth-block glyphs, lowest first. */
export const SPARK_LEVELS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;

/** How {@link sparkline} draws values. */
export interface SparkOptions {
	/** Low end of the domain (default 0). */
	readonly min?: number;
	/** High end of the domain (default the largest value, at least `min`). */
	readonly max?: number;
	/** What a missing value draws (default a space). */
	readonly gap?: string;
	/** Style one glyph by its value and its share of the domain (0–1). */
	readonly style?: (glyph: string, value: number, fraction: number) => string;
}

/** A value that draws: finite. */
function present(value: number | null | undefined): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

/** The level glyph index of a share of the domain. */
function levelOf(fraction: number): number {
	return Math.min(SPARK_LEVELS.length - 1, Math.max(0, Math.floor(fraction * SPARK_LEVELS.length)));
}

/** The share of `[min, max]` `value` covers, clamped to 0–1 (0 when the domain is empty). */
function fractionOf(value: number, min: number, max: number): number {
	if (!(max > min)) return 0;
	return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** One row of eighth blocks, one per value; missing values (`undefined`, `null`, NaN) draw `gap`. */
export function sparkline(values: readonly (number | null | undefined)[], options: SparkOptions = {}): string {
	const min = options.min ?? 0;
	let max = options.max;
	if (max === undefined) {
		max = min;
		each(values, value => {
			if (present(value) && value > max!) max = value;
		});
	}
	const gap = options.gap ?? " ";
	let out = "";
	each(values, value => {
		if (!present(value)) {
			out += gap;
			return;
		}
		const fraction = fractionOf(value, min, max!);
		const glyph = SPARK_LEVELS[levelOf(fraction)]!;
		out += options.style ? options.style(glyph, value, fraction) : glyph;
	});
	return out;
}

/** A timed sample. */
export interface SparkPoint {
	readonly at: number;
	readonly value: number;
}

/**
 * `points` between `since` and `now` (ms) as `width` buckets of equal time,
 * each the largest value that fell in it; empty buckets are `undefined`.
 */
export function peakBuckets(
	points: readonly SparkPoint[],
	since: number,
	now: number,
	width: number,
): (number | undefined)[] {
	const cells = Math.max(0, Math.floor(width));
	const out: (number | undefined)[] = Array.from({ length: cells }, () => undefined);
	const span = now - since;
	if (cells === 0 || !(span > 0)) return out;
	each(points, point => {
		if (point.at < since || point.at > now) return;
		const cell = Math.min(cells - 1, Math.floor(((point.at - since) / span) * cells));
		const held = out[cell];
		if (held === undefined || point.value > held) out[cell] = point.value;
	});
	return out;
}

type Series = NonNullable<TspChartProps["series"]>;

/** The series squeezed into `width` cells: each cell the largest of its share, with that value's tone. */
function fitSeries(series: Series, width: number): Series {
	if (series.length <= width) return series;
	const out: { value: number; tone?: TspTone }[] = [];
	{
		let cursor = 0;
		const spin2 = (cell: number, budget: number): Break | undefined => {
			if (!(cell < width)) return BREAK;
			const start = Math.floor((cell * series.length) / width);
			const end = Math.max(start + 1, Math.floor(((cell + 1) * series.length) / width));
			let best = series[start]!;
			{
				let cursor2 = start + 1;
				const spin = (i: number, budget2: number): Break | undefined => {
					if (!(i < end)) return BREAK;
					if (series[i]!.value > best.value) best = series[i]!;
					if (budget2 === 0) {
						cursor2 = i + 1;
						return;
					}
					return spin(i + 1, budget2 - 1);
				};
				unfold(() => spin(cursor2, 64));
			}
			out.push(best.tone === undefined ? { value: best.value } : { value: best.value, tone: best.tone });

			if (budget === 0) {
				cursor = cell + 1;
				return;
			}
			return spin2(cell + 1, budget - 1);
		};
		unfold(() => spin2(cursor, 64));
	}
	return out;
}

/** The domain of a bars/spark chart. */
function domainOf(props: TspChartProps, series: Series): { min: number; max: number } {
	const min = props.min ?? 0;
	let max = props.max;
	if (max === undefined) {
		max = min;
		each(series, item => {
			if (present(item.value) && item.value > max!) max = item.value;
		});
		each(props.marks ?? [], mark => {
			if (mark.value > max!) max = mark.value;
		});
	}
	return { min, max };
}

function colorize(theme: Theme, props: TspChartProps, tone: TspTone | undefined, text: string): string {
	const style = tone ?? props.token;
	return style ? theme.style(style, text) : text;
}

const BAR_ROWS = { sm: 3, md: 5, lg: 8 } as const;

function paintSpark(props: TspChartProps, theme: Theme, width: number): string[] {
	const series = fitSeries(props.series ?? [], width);
	const { min, max } = domainOf(props, series);
	let row = "";
	each(series, item => {
		const glyph = present(item.value) ? SPARK_LEVELS[levelOf(fractionOf(item.value, min, max))]! : " ";
		row += colorize(theme, props, item.tone, glyph);
	});
	return [row];
}

function paintBars(props: TspChartProps, theme: Theme, width: number): string[] {
	const series = fitSeries(props.series ?? [], width);
	if (series.length === 0) return [];
	const { min, max } = domainOf(props, series);
	const height = BAR_ROWS[props.size ?? "md"];
	const eighths = series.map(item =>
		present(item.value) ? Math.round(fractionOf(item.value, min, max) * height * 8) : 0,
	);
	const markRows = new Set(
		(props.marks ?? []).map(
			mark => height - 1 - Math.min(height - 1, Math.floor(fractionOf(mark.value, min, max) * height)),
		),
	);
	const rows: string[] = [];
	{
		let cursor3 = 0;
		const spin4 = (row: number, budget3: number): Break | undefined => {
			if (!(row < height)) return BREAK;
			const floor = (height - 1 - row) * 8;
			let out = "";
			{
				let cursor4 = 0;
				const spin3 = (i: number, budget4: number): Break | undefined => {
					if (!(i < series.length)) return BREAK;
					const fill = Math.min(8, Math.max(0, eighths[i]! - floor));
					if (fill === 0) out += markRows.has(row) ? theme.fg("muted", "┄") : " ";
					else out += colorize(theme, props, series[i]!.tone, SPARK_LEVELS[fill - 1]!);

					if (budget4 === 0) {
						cursor4 = i + 1;
						return;
					}
					return spin3(i + 1, budget4 - 1);
				};
				unfold(() => spin3(cursor4, 64));
			}
			rows.push(out);

			if (budget3 === 0) {
				cursor3 = row + 1;
				return;
			}
			return spin4(row + 1, budget3 - 1);
		};
		unfold(() => spin4(cursor3, 64));
	}
	return rows;
}

const SHADES = ["░", "▒", "▓", "█"] as const;

function paintHeatmap(props: TspChartProps, theme: Theme, width: number): string[] {
	const cells = props.cells ?? [];
	const labels = props.rows ?? [];
	const labelWidth = labels.reduce((widest, label) => Math.max(widest, visibleWidth(label)), 0);
	const lead = labelWidth > 0 ? labelWidth + 1 : 0;
	const columns = Math.max(0, width - lead);
	const rows: string[] = [];
	if (props.cols && props.cols.length > 0) {
		let head = "";
		each(props.cols, ({ at, label }) => {
			if (at < visibleWidth(head) || at >= columns) return;
			head = padTo(head, at) + label;
		});
		rows.push(theme.fg("muted", " ".repeat(lead) + truncate(head, columns)));
	}
	cells.forEach((line, index) => {
		let out = labelWidth > 0 ? `${theme.fg("muted", padTo(labels[index] ?? "", labelWidth))} ` : "";
		each(line.slice(0, columns), value => {
			out += present(value)
				? colorize(
						theme,
						props,
						undefined,
						SHADES[Math.min(SHADES.length - 1, Math.floor(Math.min(1, Math.max(0, value)) * SHADES.length))]!,
					)
				: " ";
		});
		rows.push(out);
	});
	return rows;
}

definePainter("chart", (node, cx): Block => {
	const props = node.props() as TspChartProps;
	const width = Math.max(1, cx.width);
	const rows =
		props.kind === "spark"
			? paintSpark(props, cx.theme, width)
			: props.kind === "bars"
				? paintBars(props, cx.theme, width)
				: props.kind === "scatter"
					? []
					: paintHeatmap(props, cx.theme, width);
	if (props.summary !== undefined)
		rows.push(truncate(cx.theme.fg("muted", styledText(cx.theme, props.summary)), width));
	return rows.length === 0 ? EMPTY_BLOCK : { rows };
});
