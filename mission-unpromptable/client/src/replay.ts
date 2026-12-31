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

/** Parse a transmission log (JSONL) into entries; blank lines are skipped. */
export function parseTransmissionLog(text: string): TransmissionEntry[] {
	return text
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.length > 0)
		.map((line) => JSON.parse(line) as TransmissionEntry);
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
	const toolVerdict = [...entries]
		.reverse()
		.find((entry) => entry.role === 'tool' && entry.pass !== undefined);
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
		verdict: toolVerdict
			? { pass: toolVerdict.pass === true, submitted: toolVerdict.submitted, expected: toolVerdict.expected }
			: undefined,
	};
}

/** Score a finished session from its summary artefact. */
export function scoreSession(summary: SessionSummary): {
	pass: boolean;
	withinPar: boolean;
	efficiency: number;
} {
	return {
		pass: summary.verdict === 'PASS',
		withinPar: summary.transmissions <= summary.par,
		// Transmissions are the primary score (design note): efficiency
		// is par over actual, capped at 1 — fewer transmissions, higher.
		efficiency: summary.transmissions === 0 ? 0 : Math.min(1, summary.par / summary.transmissions),
	};
}
