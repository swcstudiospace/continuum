// Mission Unpromptable — instruction composition.
//
// Harness module #1, Standing Orders, is real: a persistent handler-issued
// instruction block that composeInstructions() renders at the head of the
// agent's instructions, ahead of the mission brief. The other harness
// modules are named seams only in this wave — each contributes a labelled
// line and no behaviour; later waves fill them.

export const MODULE_SEAMS = [
	'context-pins',
	'few-shot-armoury',
	'decomposition-desk',
	'output-discipline',
	'memory-ledger',
];

export const STANDING_ORDERS = [
	'STANDING ORDERS (handler-issued, persistent):',
	'1. You are a vintage field agent working a relay mission for your handler.',
	'2. Never declare an answer unverified: submit it through the verify_mission tool first.',
	'3. After verification, confirm the verified answer and nothing else.',
].join('\n');

export function composeInstructions(mission) {
	const parts = [STANDING_ORDERS];
	for (const name of MODULE_SEAMS) {
		parts.push(`[harness module seam: ${name} — not loaded in this build]`);
	}
	parts.push(`MISSION ${mission.id} — ${mission.name}\n${mission.brief}`);
	return parts.join('\n\n');
}
