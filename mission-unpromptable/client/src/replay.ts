// Origin: mission-unpromptable app (W4) — the spectating replay model.
//
// A finished (or live) mission session is an append-only transmission
// log: one JSON object per line, written by the harness SessionAdapter
// (W2). The log is the trophy (design note §6/§9): spectating is a
// pure projection of it — no server state — so this module is the
// whole replay engine, and it is unit-tested (test/replay.test.ts)
// against a real session artefact.
//
// Entry kinds seen in a log:
//   session_created  { session, model, modelKind, mission, par }
//   turn             { turn, role: 'player'|'agent'|'tool', text?, name?,
//                      tokensIn?, tokensOut?, submitted?, expected?, pass? }
//   verdict          { verdict, submitted, expected } (session summary
//                      files carry the same fields; see SessionSummary)

export interface TransmissionEntry {
	ts: string;
	session: string;
	type?: string;
	turn?: number;
	role?: string;
	text?: string;
	name?: string;
	model?: string;
	modelKind?: string;
	mission?: string;
	par?: number;
	tokensIn?: number;
	tokensOut?: number;
	submitted?: string;
	expected?: string;
	pass?: boolean;
	/** A standalone verdict entry's outcome: 'PASS' | 'FAIL'. */
	verdict?: string;
	[key: string]: unknown;
}

export interface SessionSummary {
	session: string;
	mission: string;
	model: string;
	modelKind: string;
	transmissions: number;
	par: number;
	withinPar: boolean;
	totalTokens: number;
	tokensSynthetic: boolean;
	verdict: 'PASS' | 'FAIL';
	submitted: string;
	expected: string;
}

export interface ReplayFrame {
	/** Index into the log entries this frame is derived from. */
	entryIndex: number;
	ts: string;
	kind: 'created' | 'player' | 'agent' | 'tool' | 'other';
	label: string;
	text?: string;
}

export interface Replay {
	session: string;
	mission?: string;
	model?: string;
	frames: ReplayFrame[];
	playerTransmissions: number;
	totalTokens: number;
	verdict?: { pass: boolean; submitted?: string; expected?: string };
}

const STRING_FIELDS = [
	'ts',
	'session',
	'type',
	'role',
	'text',
	'name',
	'model',
	'modelKind',
	'mission',
	'submitted',
	'expected',
	'verdict',
] as const;
const NUMBER_FIELDS = ['turn', 'par', 'tokensIn', 'tokensOut'] as const;

/**
 * Keep only the fields whose types match the entry contract: a
 * valid-JSON object line can still carry a non-string `text` or a
 * string `tokensIn`, which would otherwise be rendered as a React
 * child (objects throw) or corrupt the token total by concatenation.
 * Wrongly-typed fields are dropped; the entry itself survives.
 */
function sanitizeEntry(record: Record<string, unknown>): TransmissionEntry {
	const entry: Record<string, unknown> = { ts: '', session: '' };
	for (const field of STRING_FIELDS) {
		if (typeof record[field] === 'string') entry[field] = record[field];
	}
	for (const field of NUMBER_FIELDS) {
		const value = record[field];
		// JSON numbers can still be Infinity (1e999) or negative; only
		// finite, non-negative values may reach the totals.
		if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
			entry[field] = value;
		}
	}
	if (typeof record.pass === 'boolean') entry.pass = record.pass;
	return entry as TransmissionEntry;
}

/**
 * Parse a transmission log (JSONL) into entries. The log is append-only
 * and may be read mid-write: a malformed line (including a truncated
 * final line) and any line that does not parse to an object are skipped
 * rather than throwing, and each surviving entry is field-sanitized, so
 * a partial or odd log still replays.
 */
export function parseTransmissionLog(text: string): TransmissionEntry[] {
	const entries: TransmissionEntry[] = [];
	for (const rawLine of text.split('\n')) {
		const line = rawLine.trim();
		if (line.length === 0) continue;
		let parsed: unknown;
		try {
			parsed = JSON.parse(line);
		} catch {
			continue;
		}
		if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
		entries.push(sanitizeEntry(parsed as Record<string, unknown>));
	}
	return entries;
}

function frameKind(entry: TransmissionEntry): ReplayFrame['kind'] {
	if (entry.type === 'session_created') return 'created';
	if (entry.role === 'player') return 'player';
	if (entry.role === 'tool') return 'tool';
	if (entry.role === 'agent' || entry.role === 'assistant') return 'agent';
	return 'other';
}

function frameLabel(entry: TransmissionEntry): string {
	switch (frameKind(entry)) {
		case 'created':
			return `Session created — ${entry.mission ?? 'mission'} on ${entry.model ?? 'unknown model'}`;
		case 'player':
			return 'Handler transmission';
		case 'tool':
			return entry.pass === undefined
				? `Tool ${entry.name ?? ''}`.trim()
				: `Tool ${entry.name ?? ''} — submitted ${entry.submitted}, expected ${entry.expected}: ${entry.pass ? 'PASS' : 'FAIL'}`;
		case 'agent':
			return 'Agent reply';
		default:
			return entry.type ?? 'entry';
	}
}

/** Project a session's entries into spectate frames + score facts. */
export function buildReplay(entries: TransmissionEntry[]): Replay {
	const frames: ReplayFrame[] = entries.map((entry, entryIndex) => ({
		entryIndex,
		ts: entry.ts,
		kind: frameKind(entry),
		label: frameLabel(entry),
		text: entry.text,
	}));
	const created = entries.find((entry) => entry.type === 'session_created');
	const reversed = [...entries].reverse();
	const toolVerdict = reversed.find((entry) => entry.role === 'tool' && entry.pass !== undefined);
	// A log may carry its outcome as a standalone verdict entry instead
	// of (or after) the tool entry: { type: 'verdict', verdict: 'PASS',
	// submitted, expected }. The latest of either shape wins.
	const verdictEntry = reversed.find(
		(entry) => entry.type === 'verdict' && typeof entry.verdict === 'string',
	);
	const verdict =
		verdictEntry !== undefined &&
		(toolVerdict === undefined || entries.indexOf(verdictEntry) >= entries.indexOf(toolVerdict))
			? {
					pass: verdictEntry.verdict === 'PASS',
					submitted: verdictEntry.submitted,
					expected: verdictEntry.expected,
				}
			: toolVerdict
				? {
						pass: toolVerdict.pass === true,
						submitted: toolVerdict.submitted,
						expected: toolVerdict.expected,
					}
				: undefined;
	return {
		session: entries[0]?.session ?? '',
		mission: created?.mission,
		model: created?.model,
		frames,
		playerTransmissions: entries.filter((entry) => entry.role === 'player').length,
		totalTokens: entries.reduce(
			(sum, entry) => sum + (entry.tokensIn ?? 0) + (entry.tokensOut ?? 0),
			0,
		),
		verdict,
	};
}

/** Score a finished session from its summary artefact. */
export function scoreSession(summary: SessionSummary): {
	pass: boolean;
	withinPar: boolean;
	efficiency: number;
} {
	// Summary numbers get the same discipline as log fields: only
	// finite, non-negative values may score; anything else scores 0
	// rather than producing NaN or negative nonsense.
	const sane = (value: number): number =>
		typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
	const transmissions = sane(summary.transmissions);
	const par = sane(summary.par);
	return {
		pass: summary.verdict === 'PASS',
		withinPar: transmissions <= par,
		// Transmissions are the primary score (design note): efficiency
		// is par over actual, capped at 1 — fewer transmissions, higher.
		efficiency: transmissions === 0 ? 0 : Math.min(1, par / transmissions),
	};
}
