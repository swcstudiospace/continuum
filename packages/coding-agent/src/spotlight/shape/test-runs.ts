/**
 * Test and lint runs become failures plus summary: failure sections, failure detail
 * with context, summary, diff and `path:line:col` lines and the tail stay; every other run of 3+ lines becomes one
 * counted marker into the saved full log. Kept lines are structure (`s`), short runs between them shown as context
 * (`c`), the noise folded (`f`).
 */
import type { SpotlightReason } from "../../tools/details/spotlight";
import { alignedTo, bump, noteWhy, type Run, shifted } from "./run";
import { type LineRun, readCall, rebasePeaks, type SourcePeak } from "./view";
import { type Break, BREAK, each, unfold } from "@swcstudio/continuum-kernel/unfold";

/** Shorter logs are shown as printed. */
const MIN_LINES = 40;
/** Shaping must hide at least this share of the lines. */
const MIN_HIDDEN = 0.3;
const BEFORE = 2;
const AFTER = 6;
const TAIL = 8;

const FAIL_LINE =
	/\b(FAIL(?:ED|URE|S)?|ERRORS?|Error|Errno|Exception|Traceback|assert(?:ion)?|Expected|Received|expected|received|panicked|Timeout|timed out)\b|[×✗✕●]|^E\s|^>\s|^\s+at\s|\.(?:py|ts|tsx|js):\d+|\berror TS\d+:/;
const SUMMARY_LINE =
	/\b\d+\s+(?:passed|failed|skipped|errors?|xfailed|warnings?|tests?)\b|^\s*\d+ (?:pass|fail|skip|todo)$|Test Files|^\s*Tests\s+\d|Duration|^=+.*=+$|exit code/i;
const KEEP_LINE = /^(?:diff --git|@@|\+\+\+|---)|:\d+:\d+:|^\[exit code/;

/** Which lines of a test log stay; undefined when the log is too short or shaping would hide too little. */
function keptLines(lines: readonly string[], peaks?: readonly SourcePeak[]): Uint8Array | undefined {
	if (lines.length < MIN_LINES) return undefined;
	const keep = new Uint8Array(lines.length);
	let inFail = false;
	{
		let i = 0;
		const spin3 = (budget: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			const l = lines[i];
			if (/^=+ (FAILURES|ERRORS) =+$|⎯+ Failed Tests|^FAIL\s|^\s*FAIL\s/.test(l)) inFail = true;
			if (/^=+ (short test summary|warnings summary|\d+ (passed|failed))|^\s*Test Files\s|^\s*Tests\s+\d/.test(l)) {
				inFail = false;
			}
			if (/short test summary/.test(l)) {
				{
					let k = i;
					const spin = (budget2: number): Break | undefined => {
						if (!(k < lines.length && !/^=+ \d+/.test(lines[k - 1] ?? ""))) return BREAK;
						keep[k] = 1;
						k++;
						return budget2 === 0 ? undefined : spin(budget2 - 1);
					};
					unfold(() => spin(64));
				}
			}
			if (inFail || KEEP_LINE.test(l) || SUMMARY_LINE.test(l)) keep[i] = 1;
			if (FAIL_LINE.test(l) && !/^\s*[✓√✔]/.test(l) && !/\bPASS(ED)?\b/.test(l) && !/Warning\b/.test(l)) {
				{
					let k = Math.max(0, i - BEFORE);
					const spin2 = (budget3: number): Break | undefined => {
						if (!(k <= Math.min(lines.length - 1, i + AFTER))) return BREAK;
						keep[k] = 1;
						k++;
						return budget3 === 0 ? undefined : spin2(budget3 - 1);
					};
					unfold(() => spin2(64));
				}
			}

			i++;
			return budget === 0 ? undefined : spin3(budget - 1);
		};
		unfold(() => spin3(64));
	}
	{
		let i = Math.max(0, lines.length - TAIL);
		const spin4 = (budget4: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			keep[i] = 1;
			i++;
			return budget4 === 0 ? undefined : spin4(budget4 - 1);
		};
		unfold(() => spin4(64));
	}
	each(peaks ?? [], p => {
		keep.fill(1, p.head, p.headEnd + 1);
		keep.fill(1, Math.max(0, p.line - 1), p.line + 2);
	});
	let hidden = 0;
	{
		let i = 0;
		const spin6 = (budget5: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			{
				if (keep[i]) {
					i++;
					return budget5 === 0 ? undefined : spin6(budget5 - 1);
				}
				let j = i;
				{
					const spin5 = (budget6: number): Break | undefined => {
						if (!(j < lines.length && !keep[j])) return BREAK;
						j++;
						return budget6 === 0 ? undefined : spin5(budget6 - 1);
					};
					unfold(() => spin5(64));
				}
				if (j - i > 2) hidden += j - i;
				i = j;
			}
			return budget5 === 0 ? undefined : spin6(budget5 - 1);
		};
		unfold(() => spin6(64));
	}
	return hidden >= MIN_HIDDEN * lines.length ? keep : undefined;
}

/** A test log cut to failures plus summary, gaps pointing into the saved log; undefined when not worth it. */
export async function shapeTestRun(run: Run, text: string, peaks?: SourcePeak[]): Promise<string | undefined> {
	const lines = text.split("\n");
	const keep = keptLines(lines, peaks);
	if (!keep) return undefined;
	const log = await run.sink.save(text, run.input.tool);
	const out: string[] = [];
	const folds: LineRun[] | undefined = peaks?.length ? [] : undefined;
	const why = Array.from<SpotlightReason>({ length: lines.length }).fill("s");
	let hidden = 0;
	{
		let i = 0;
		const spin9 = (budget7: number): Break | undefined => {
			if (!(i < lines.length)) return BREAK;
			{
				if (keep[i]) {
					out.push(lines[i++]);
					return budget7 === 0 ? undefined : spin9(budget7 - 1);
				}
				let j = i;
				{
					const spin7 = (budget8: number): Break | undefined => {
						if (!(j < lines.length && !keep[j])) return BREAK;
						j++;
						return budget8 === 0 ? undefined : spin7(budget8 - 1);
					};
					unfold(() => spin7(64));
				}
				if (j - i <= 2) {
					why.fill("c", i, j);
					{
						const spin8 = (budget9: number): Break | undefined => {
							if (!(i < j)) return BREAK;
							out.push(lines[i++]);
							return budget9 === 0 ? undefined : spin8(budget9 - 1);
						};
						unfold(() => spin8(64));
					}
					return budget7 === 0 ? undefined : spin9(budget7 - 1);
				}
				why.fill("f", i, j);
				folds?.push({ from: i, to: j - 1 });
				out.push(`… [${j - i} lines: ${readCall(log, i + 1, j)}]`);
				hidden += j - i;
				i = j;
			}
			return budget7 === 0 ? undefined : spin9(budget7 - 1);
		};
		unfold(() => spin9(64));
	}
	// Until another step rewrites it, the log is the result's own text: its lines are base lines from the first.
	noteWhy(run, text === run.input.text ? shifted(0) : alignedTo(run, lines), why);
	if (peaks && folds) rebasePeaks(peaks, folds);
	bump(run, "testShaped");
	bump(run, "testHiddenLines", hidden);
	return out.join("\n");
}
