/**
 * `meter`: a value drawn as a bar (with stacked parts and marks), a ring
 * glyph or a block row, then `label / total`. Thresholds turn the fill to
 * warning or error.
 */
import type { TspMeterProps, TspTone } from "@swcstudio/continuum-wire";
import { definePainter, type PaintContext } from "../paint";
import { lineBlock } from "./badge";
import { styledText } from "./layout";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

const TRACK_CELLS: Readonly<Record<string, number>> = { sm: 8, md: 16, lg: 24 };
const RING = ["○", "◔", "◑", "◕", "●"];
const BLOCK_ON = "▰";
const BLOCK_OFF = "▱";
const FILL = "█";
const EMPTY = "░";
const WAVE_BLOCKS = [" ", "▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;

function clamp(value: number): number {
	return Math.min(1, Math.max(0, value));
}

/** Resample normalized 0–1 `peaks` into `rows` stacked Unicode eighth-block rows of width `cols`. */
export function waveRows(peaks: readonly number[], cols: number, rows = 1): string[] {
	const steps = WAVE_BLOCKS.length - 1;
	const out = Array.from({ length: rows }, () => "");
	{
		let cursor = 0;
		const spin3 = (col: number, budget: number): Break | undefined => {
			if (!(col < cols)) return BREAK;
			const start = Math.floor((col * peaks.length) / cols);
			const end = Math.max(start + 1, Math.floor(((col + 1) * peaks.length) / cols));
			let peak = 0;
			{
				let cursor2 = start;
				const spin = (j: number, budget2: number): Break | undefined => {
					if (!(j < end && j < peaks.length)) return BREAK;
					const v = clamp(peaks[j]!);
					if (v > peak) peak = v;

					if (budget2 === 0) {
						cursor2 = j + 1;
						return;
					}
					return spin(j + 1, budget2 - 1);
				};
				unfold(() => spin(cursor2, 64));
			}
			const height = Math.max(1, Math.round(peak * rows * steps));
			{
				let row = 0;
				const spin2 = (budget3: number): Break | undefined => {
					if (!(row < rows)) return BREAK;
					const above = (rows - row - 1) * steps;
					out[row] += WAVE_BLOCKS[Math.max(0, Math.min(steps, height - above))];

					row++;
					return budget3 === 0 ? undefined : spin2(budget3 - 1);
				};
				unfold(() => spin2(64));
			}

			if (budget === 0) {
				cursor = col + 1;
				return;
			}
			return spin3(col + 1, budget - 1);
		};
		unfold(() => spin3(cursor, 64));
	}
	return out;
}

function wavePeaks(cx: PaintContext, props: TspMeterProps & { tone?: TspTone }, cells: number): string {
	const [line = ""] = waveRows(props.peaks!, cells, 1);
	return cx.theme.style(fillTone(props), line);
}

function fillTone(props: TspMeterProps & { tone?: TspTone }): string {
	const value = props.value ?? 0;
	if (props.thresholds?.bad !== undefined && value >= props.thresholds.bad) return "error";
	if (props.thresholds?.warn !== undefined && value >= props.thresholds.warn) return "warning";
	return props.tone ?? "accent";
}

function bar(cx: PaintContext, props: TspMeterProps & { tone?: TspTone }, cells: number): string {
	const tokens: string[] = Array.from({ length: cells }, () => "");
	const glyphs: string[] = Array.from({ length: cells }, () => EMPTY);
	if (props.parts && props.parts.length > 0) {
		let start = 0;
		each(props.parts, part => {
			const end = Math.min(cells, Math.round((start + clamp(part.value)) * cells));
			const from = Math.round(start * cells);
			{
				let i = from;
				const spin4 = (budget4: number): Break | undefined => {
					if (!(i < end)) return BREAK;
					glyphs[i] = part.hatch ? "▒" : FILL;
					tokens[i] = part.token ?? "accent";

					i++;
					return budget4 === 0 ? undefined : spin4(budget4 - 1);
				};
				unfold(() => spin4(64));
			}
			start += clamp(part.value);
		});
	} else if (props.value !== null) {
		const filled = Math.round(clamp(props.value) * cells);
		const tone = fillTone(props);
		{
			let i = 0;
			const spin5 = (budget5: number): Break | undefined => {
				if (!(i < filled)) return BREAK;
				glyphs[i] = FILL;
				tokens[i] = tone;

				i++;
				return budget5 === 0 ? undefined : spin5(budget5 - 1);
			};
			unfold(() => spin5(64));
		}
	}
	each(props.marks ?? [], mark => {
		const at = Math.min(cells - 1, Math.max(0, Math.round(clamp(mark.at) * cells)));
		glyphs[at] = (mark.icon && cx.theme.symbols.icon(mark.icon)) || "│";
		tokens[at] = mark.tone ?? "muted";
	});
	let out = "";
	{
		let cursor3 = 0;
		const spin6 = (i: number, budget6: number): Break | undefined => {
			if (!(i < cells)) return BREAK;
			out += cx.theme.style(tokens[i] || "dim", glyphs[i]!);
			if (budget6 === 0) {
				cursor3 = i + 1;
				return;
			}
			return spin6(i + 1, budget6 - 1);
		};
		unfold(() => spin6(cursor3, 64));
	}
	return out;
}

definePainter("meter", (node, cx) => {
	const props = node.props() as TspMeterProps & { tone?: TspTone };
	let gauge: string;
	if (props.style === "ring") {
		const index = props.value === null ? 0 : Math.round(clamp(props.value) * (RING.length - 1));
		gauge = cx.theme.style(props.value === null ? "dim" : fillTone(props), RING[index]!);
	} else if (props.style === "blocks") {
		const steps = props.steps ?? TRACK_CELLS[props.size ?? "sm"]!;
		const on = props.value === null ? 0 : Math.round(clamp(props.value) * steps);
		gauge =
			cx.theme.style(fillTone(props), BLOCK_ON.repeat(on)) + cx.theme.style("dim", BLOCK_OFF.repeat(steps - on));
	} else if (props.style === "wave" && props.peaks && props.peaks.length > 0) {
		const cells = Math.max(1, Math.min(TRACK_CELLS[props.size ?? "md"]!, cx.width));
		gauge = wavePeaks(cx, props, cells);
	} else {
		const cells = Math.max(1, Math.min(TRACK_CELLS[props.size ?? "md"]!, cx.width));
		gauge = bar(cx, props, cells);
	}
	const label = styledText(cx.theme, props.label);
	const total = styledText(cx.theme, props.total);
	const text = label && total ? `${label}${cx.theme.style("dim", "/")}${total}` : label || total;
	return lineBlock(text ? `${gauge} ${text}` : gauge, cx);
});
