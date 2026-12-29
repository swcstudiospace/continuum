import { isRecord, readLines } from "@swcstudio/continuum-utils";
import { forAwait } from "@swcstudio/continuum-kernel/unfold";
import { emit, end, generateAsync } from "@swcstudio/continuum-kernel/generate";

/** A non-empty string field of a foreign record. */
export function stringField(record: Record<string, unknown>, key: string): string | undefined {
	const value = record[key];
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** A finite number field of a foreign record, 0 when absent. */
export function numberField(record: Record<string, unknown>, key: string): number {
	const value = record[key];
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Epoch milliseconds from a numeric or date-string foreign timestamp. */
export function timestampMs(value: unknown, fallback: number): number {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const parsed = Date.parse(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return fallback;
}

/** One readable object record from a foreign JSONL transcript. */
export interface ForeignJsonRecord {
	readonly value: Record<string, unknown>;
	readonly line: number;
}

/** Stream valid object records while tolerating malformed or truncated lines; a `.zst` file is read through zstd. */
export function readForeignJsonRecords(filePath: string): AsyncGenerator<ForeignJsonRecord> {
	const decoder = new TextDecoder();
	let lines: AsyncGenerator<Uint8Array> | undefined;
	let line = 0;
	// The file opens on the first read, not when the sequence is created.
	const open = () => {
		const file = Bun.file(filePath).stream();
		return readLines(filePath.endsWith(".zst") ? file.pipeThrough(new DecompressionStream("zstd")) : file);
	};
	return generateAsync<ForeignJsonRecord>(
		async () => {
			lines ??= open();
			const next = await lines.next();
			if (next.done) return end();
			line += 1;
			try {
				const value: unknown = JSON.parse(decoder.decode(next.value));
				if (isRecord(value)) return emit({ value, line });
			} catch {
				// A partially-written line must not hide the readable transcript prefix.
			}
		},
		() => lines?.return(undefined),
	);
}

/** Read every valid object record from a foreign JSONL transcript. */
export async function collectForeignJsonRecords(filePath: string): Promise<ForeignJsonRecord[]> {
	const records: ForeignJsonRecord[] = [];
	await forAwait(readForeignJsonRecords(filePath), async record => {
		records.push(record);
	});
	return records;
}
