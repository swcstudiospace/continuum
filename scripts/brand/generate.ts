#!/usr/bin/env bun
/**
 * Regenerate every Continuum brand asset from `brand.ts`.
 *
 * Needs `inkscape` (rasterising, and turning tagline text into paths) and the Inter font.
 *
 *   bun scripts/brand/generate.ts
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { $ } from "bun";
import {
	MARK_BOX,
	MARK_LENGTH,
	MARK_PATH,
	MARK_STROKE,
	ONE_LINER,
	PALETTE,
	TAGLINE,
	WORDMARK_ASCENT,
	WORDMARK_DESCENT,
	WORDMARK_STROKE,
	WORDMARK_WIDTH,
	wordmark,
} from "./brand";

const ROOT = path.resolve(import.meta.dir, "../..");
const FONT = "Inter";

function svg(width: number, height: number, body: string, viewBox = `0 0 ${width} ${height}`): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" role="img" aria-label="Continuum">
${body}
</svg>
`;
}

/** The brand gradient, top-left to bottom-right of the given box. */
function gradient(
	id: string,
	x: number,
	y: number,
	width: number,
	height: number,
	stops: readonly string[] = [PALETTE.ember, PALETTE.pulse, PALETTE.iris],
): string {
	const marks = stops.map((color, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${color}"/>`).join("");
	return `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x}" y1="${y}" x2="${x + width}" y2="${y + height}">${marks}</linearGradient></defs>`;
}

const MARK_GRADIENT = gradient("mark", MARK_BOX.x, MARK_BOX.y, MARK_BOX.width, MARK_BOX.height);

interface PulseOptions {
	/** Seconds per lap; omit for a still pulse. */
	readonly lap?: number;
}

/** A comet on the lemniscate: a soft tail with a bright head, laid out in percentages of a lap. */
function pulse(stroke: number, { lap }: PulseOptions): string {
	const units = (percent: number): number => Number(((percent / 100) * MARK_LENGTH).toFixed(2));
	const layer = (dash: number, start: number, width: number, opacity: number): string => {
		const offset = -units(start);
		const animate = lap
			? `<animate attributeName="stroke-dashoffset" from="${offset}" to="${(offset - MARK_LENGTH).toFixed(2)}" dur="${lap}s" repeatCount="indefinite"/>`
			: "";
		return `<path d="${MARK_PATH}" fill="none" stroke="${PALETTE.paper}" stroke-opacity="${opacity}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="${units(dash)} ${units(100 - dash)}" stroke-dashoffset="${offset}">${animate}</path>`;
	};
	return `${layer(14, 8, stroke * 0.55, 0.3)}${layer(6, 16, stroke * 0.45, 0.6)}${layer(0.5, 21.5, stroke * 0.55, 1)}`;
}

/** The lemniscate in mark coordinates; needs {@link MARK_GRADIENT} in the document. */
function mark(stroke: number = MARK_STROKE, comet?: PulseOptions): string {
	const curve = `<path d="${MARK_PATH}" fill="none" stroke="url(#mark)" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>`;
	return comet ? curve + pulse(stroke, comet) : curve;
}

/** {@link mark} with its painted box's left edge at `x` and its centre line at `cy`. */
function placedMark(x: number, cy: number, scale: number, comet?: PulseOptions): string {
	return `<g transform="translate(${(x - MARK_BOX.x * scale).toFixed(2)} ${(cy - 30 * scale).toFixed(2)}) scale(${scale})">${mark(MARK_STROKE, comet)}</g>`;
}

/**
 * Bands of light flowing towards each other. Each line is a resting wave with a brighter
 * streak running along it, so a still frame already reads as a current.
 */
function currents(width: number, baselines: readonly number[], amplitude: number, moving: boolean): string {
	const half = 180;
	const waves = Math.ceil(width / half) + 2;
	/** Dash period of the streaks, and the distance one animation cycle moves them. */
	const period = 520;
	return baselines
		.map((y, i) => {
			const start = -half + ((i * 67) % half);
			const d = `M${start - half} ${y}q${half / 2} ${-amplitude} ${half} 0${`t${half} 0`.repeat(waves)}`;
			const offset = (i * 197) % period;
			const animate = moving
				? `<animate attributeName="stroke-dashoffset" from="${offset}" to="${offset + (i % 2 === 0 ? -period : period)}" dur="${9 + i * 2}s" repeatCount="indefinite"/>`
				: "";
			return `<path d="${d}" fill="none" stroke="url(#flow)" stroke-width="1" stroke-opacity="0.22"/><path d="${d}" fill="none" stroke="url(#flow)" stroke-width="2" stroke-linecap="round" stroke-opacity="0.7" stroke-dasharray="150 ${period - 150}" stroke-dashoffset="${offset}">${animate}</path>`;
		})
		.join("");
}

/** Inter text centred on (x, baseline), as outlines so it renders without the font. */
async function outlinedText(
	tmp: string,
	text: string,
	x: number,
	baseline: number,
	size: number,
	paint: string,
): Promise<string> {
	const source = path.join(tmp, "text.svg");
	await Bun.write(
		source,
		svg(
			10,
			10,
			`<text x="${x}" y="${baseline}" text-anchor="middle" font-family="${FONT}" font-weight="500" font-size="${size}">${text}</text>`,
		),
	);
	const converted =
		await $`inkscape ${source} --export-text-to-path --export-plain-svg --export-type=svg --export-filename=-`
			.quiet()
			.text();
	const outlines = Array.from(converted.matchAll(/\sd="([^"]+)"/g), match => match[1]);
	if (outlines.length === 0) throw new Error(`inkscape produced no outlines for ${JSON.stringify(text)}`);
	return `<path fill="${paint}" d="${outlines.join(" ")}"/>`;
}

/** Mark and wordmark side by side, x-heights centred on `cy`. Returns the painted width too. */
function lockup(
	x: number,
	cy: number,
	markScale: number,
	wordScale: number,
	gap: number,
	paint: string,
	comet?: PulseOptions,
): string {
	const wordX = x + MARK_BOX.width * markScale + gap + (WORDMARK_STROKE / 2) * wordScale;
	return placedMark(x, cy, markScale, comet) + wordmark(wordX, cy + 20 * wordScale, wordScale, paint);
}

function lockupWidth(markScale: number, wordScale: number, gap: number): number {
	return MARK_BOX.width * markScale + gap + (WORDMARK_WIDTH + WORDMARK_STROKE) * wordScale;
}

async function banner(tmp: string): Promise<string> {
	const [width, height] = [1280, 360];
	const [markScale, wordScale, gap] = [2.5, 1.5, 52];
	const x = (width - lockupWidth(markScale, wordScale, gap)) / 2;
	const wordCentre = x + MARK_BOX.width * markScale + gap + ((WORDMARK_WIDTH + WORDMARK_STROKE) * wordScale) / 2;
	return svg(
		width,
		height,
		[
			MARK_GRADIENT,
			gradient("flow", 0, 0, width, 0),
			`<rect width="${width}" height="${height}" rx="20" fill="${PALETTE.ink}"/>`,
			currents(width, [34, 52], 14, true),
			currents(width, [296, 314, 332], 22, true),
			lockup(x, 160, markScale, wordScale, gap, PALETTE.paper, { lap: 4 }),
			await outlinedText(tmp, TAGLINE, wordCentre, 250, 32, PALETTE.mist),
		].join("\n"),
	);
}

function docHeader(): string {
	const [width, height] = [1280, 150];
	const [markScale, wordScale, gap] = [1.1, 0.7, 26];
	const x = (width - lockupWidth(markScale, wordScale, gap)) / 2;
	return svg(
		width,
		height,
		[
			MARK_GRADIENT,
			gradient("flow", 0, 0, width, 0),
			`<rect width="${width}" height="${height}" rx="14" fill="${PALETTE.ink}"/>`,
			currents(width, [120, 134], 9, true),
			lockup(x, 68, markScale, wordScale, gap, PALETTE.paper, { lap: 6 }),
		].join("\n"),
	);
}

/** Social and Open Graph card: the stacked identity, centred. */
async function card(tmp: string, width: number, height: number): Promise<string> {
	const markScale = 2.8;
	const wordScale = 1.45;
	const cx = width / 2;
	return svg(
		width,
		height,
		[
			MARK_GRADIENT,
			gradient("flow", 0, 0, width, 0),
			`<rect width="${width}" height="${height}" fill="${PALETTE.ink}"/>`,
			currents(width, [36, 58], 16, false),
			currents(width, [height - 68, height - 48, height - 28], 22, false),
			placedMark(cx - (MARK_BOX.width * markScale) / 2, 178, markScale, {}),
			wordmark(cx - (WORDMARK_WIDTH * wordScale) / 2, 366, wordScale, PALETTE.paper),
			await outlinedText(tmp, TAGLINE, cx, 448, 40, PALETTE.paper),
			await outlinedText(tmp, ONE_LINER, cx, 502, 23, PALETTE.mist),
		].join("\n"),
	);
}

/** Transparent lockup; the wordmark keeps to Pulse → Iris, which hold contrast on light and dark. */
function lockupSvg(): string {
	const [markScale, wordScale, gap, pad] = [1.4, 1, 26, 8];
	const width = Math.ceil(lockupWidth(markScale, wordScale, gap) + pad * 2);
	const height = Math.ceil(Math.max(MARK_BOX.height * markScale, WORDMARK_ASCENT + WORDMARK_DESCENT) + pad * 2);
	// Centre line of the x-height, chosen so the ascender and the mark both clear the padding.
	const cy = pad + Math.max((MARK_BOX.height * markScale) / 2, WORDMARK_ASCENT - 20 * wordScale);
	return svg(
		width,
		height,
		[
			MARK_GRADIENT,
			gradient("word", 0, -40, WORDMARK_WIDTH, 40, [PALETTE.pulse, PALETTE.iris]),
			lockup(pad, cy, markScale, wordScale, gap, "url(#word)"),
		].join("\n"),
	);
}

function markSvg(): string {
	const pad = 2;
	const width = MARK_BOX.width + pad * 2;
	const height = MARK_BOX.height + pad * 2;
	return svg(
		width * 4,
		height * 4,
		MARK_GRADIENT + mark(MARK_STROKE, { lap: 4 }),
		`${MARK_BOX.x - pad} ${MARK_BOX.y - pad} ${width} ${height}`,
	);
}

/** Square app icon. Below 48px the pulse is dropped and the stroke thickened to stay legible. */
function icon(size: number): string {
	const small = size < 48;
	const stroke = small ? 17 : 13;
	const scale = small ? 1 : 0.92;
	const body = [
		MARK_GRADIENT,
		`<rect width="128" height="128" rx="28" fill="${PALETTE.ink}"/>`,
		`<g transform="translate(${64 - 60 * scale} ${64 - 30 * scale}) scale(${scale})">${mark(stroke, small ? undefined : {})}</g>`,
	].join("\n");
	return svg(size, size, body, "0 0 128 128");
}

async function raster(tmp: string, source: string, width: number, height: number): Promise<Uint8Array> {
	const input = path.join(tmp, "raster.svg");
	const output = path.join(tmp, "raster.png");
	await Bun.write(input, source);
	await $`inkscape ${input} --export-type=png --export-width=${width} --export-height=${height} --export-filename=${output}`.quiet();
	return Bun.file(output).bytes();
}

/** An ICO container of PNG-compressed icons, one per size. */
function ico(sizes: readonly number[], images: readonly Uint8Array[]): Uint8Array {
	const header = Buffer.alloc(6 + 16 * sizes.length);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(sizes.length, 4);
	sizes.reduce((offset, size, i) => {
		const entry = 6 + 16 * i;
		// A zero byte means 256.
		header.writeUInt8(size % 256, entry);
		header.writeUInt8(size % 256, entry + 1);
		header.writeUInt16LE(1, entry + 4);
		header.writeUInt16LE(32, entry + 6);
		header.writeUInt32LE(images[i].length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		return offset + images[i].length;
	}, header.length);
	return Buffer.concat([header, ...images]);
}

/** Run `task` over `items` one at a time: the tasks share the scratch files. */
function inSeries<T, R>(items: readonly T[], task: (item: T) => Promise<R>): Promise<R[]> {
	return items.reduce<Promise<R[]>>(async (done, item) => {
		const results = await done;
		results.push(await task(item));
		return results;
	}, Promise.resolve([]));
}

async function generate(tmp: string): Promise<void> {
	const out = (file: string, data: string | Uint8Array): Promise<number> => Bun.write(path.join(ROOT, file), data);
	const iconAt = (size: number): Promise<Uint8Array> => raster(tmp, icon(size), size, size);

	await out("assets/brand/banner.svg", await banner(tmp));
	await out("assets/brand/doc-header.svg", docHeader());
	await out("assets/brand/mark.svg", markSvg());
	await out("assets/brand/lockup.svg", lockupSvg());
	await out("assets/brand/social-preview.png", await raster(tmp, await card(tmp, 1280, 640), 1280, 640));
	await out("assets/icon.svg", icon(512));

	const og = await raster(tmp, await card(tmp, 1200, 630), 1200, 630);
	await out("packages/collab-web/public/og-image.png", og);
	await out("site/public/og-image.png", og);

	const pngs: readonly (readonly [string, number])[] = [
		...[16, 32, 48, 128].map(size => [`packages/browser-relay/extension/icons/continuum-${size}.png`, size] as const),
		...["packages/collab-web/public", "site/public"].flatMap(dir => [
			...[16, 32, 180, 192, 512].map(size => [`${dir}/favicon-${size}x${size}.png`, size] as const),
			[`${dir}/favicon.png`, 256] as const,
		]),
	];
	await inSeries(pngs, async ([file, size]) => out(file, await iconAt(size)));
	await out("packages/collab-web/public/favicon.svg", icon(64));
	await out("site/public/favicon.svg", icon(64));

	const icos: readonly (readonly [string, readonly number[]])[] = [
		["packages/collab-web/public/favicon.ico", [16, 32, 48, 64]],
		["site/public/favicon.ico", [16, 32, 48, 64]],
		["packages/stats/src/client/favicon.ico", [16, 32, 48, 64]],
		["packages/coding-agent/assets/continuum.ico", [16, 20, 24, 32, 40, 48, 64, 256]],
	];
	await inSeries(icos, async ([file, sizes]) => out(file, ico(sizes, await inSeries(sizes, iconAt))));
}

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "continuum-brand-"));
try {
	await generate(tmp);
} finally {
	await fs.rm(tmp, { recursive: true, force: true });
}
