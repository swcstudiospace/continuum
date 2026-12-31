// Origin: mission-unpromptable app (W4) — the shell.
//
// Three screens, one source tree for web and Lynx (platform.ts):
//   Missions — the mission pack list + the handler's loadout summary
//   Play     — a live agent instance through useFlueAgent (the port);
//              dormant until an instance URL is configured
//   Spectate — replay of a session transmission log (the trophy),
//              projected by replay.ts; bundled with one real session
//
// The Play screen's instance URL is read from the page query
// (?instance=<url>) on the web shell; on Lynx it is supplied by the
// session's scoped link. No URL → the hook is dormant and the screen
// says so — it never invents a session.

import { useMemo, useState } from 'react';
import { buildReplay, parseTransmissionLog, scoreSession } from './replay.ts';
import { sampleSummary, sampleTransmissionLog } from './sample-session.ts';
import { lynxEventSourceTransport, useFlueAgent } from './useFlueAgent.ts';

type Screen = 'missions' | 'play' | 'spectate';

const MISSIONS = [
	{
		id: 'M-001',
		title: 'First Light',
		brief: 'Relay check, handler. Three figures for the vault: 17, 25, and 9. Transmit their sum.',
		par: 2,
		verifier: 'exact-match on the transmitted figure',
	},
];

function instanceUrlFromQuery(): string | undefined {
	if (globalThis.location === undefined) return undefined;
	const params = new URLSearchParams(globalThis.location.search);
	return params.get('instance') ?? undefined;
}

function PlayScreen() {
	const url = useMemo(instanceUrlFromQuery, []);
	const agent = useFlueAgent(
		url ? { url, eventSource: lynxEventSourceTransport } : {},
	);
	const [draft, setDraft] = useState('');
	if (!url) {
		return (
			<div>
				<h2>Play</h2>
				<p>
					No agent instance is configured for this shell, so the mission
					console is dormant. Give the shell an instance URL
					(?instance=&lt;url&gt;) and this screen follows the live
					session through the useFlueAgent port.
				</p>
			</div>
		);
	}
	return (
		<div>
			<h2>Play — live session</h2>
			<p>Status: {agent.status}</p>
			{agent.error ? <p>Stream error — the next send reconnects.</p> : null}
			<ul>
				{agent.messages.map((message, index) => (
					<li key={index}>{JSON.stringify(message)}</li>
				))}
			</ul>
			{agent.pending.length > 0 ? (
				<p>{agent.pending.length} tool call(s) held for your answer.</p>
			) : null}
			<input
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				placeholder="Transmit to your agent…"
			/>
			<button
				type="button"
				onClick={() => {
					if (draft.trim().length > 0) {
						void agent.send({ message: draft });
						setDraft('');
					}
				}}
			>
				Transmit
			</button>
			<button type="button" onClick={() => void agent.abort()}>
				Abort
			</button>
		</div>
	);
}

function SpectateScreen() {
	const replay = useMemo(
		() => buildReplay(parseTransmissionLog(sampleTransmissionLog)),
		[],
	);
	const score = scoreSession(sampleSummary);
	const [frameCount, setFrameCount] = useState(1);
	const frames = replay.frames.slice(0, frameCount);
	return (
		<div>
			<h2>Spectate — {replay.mission} replay</h2>
			<p>
				Session {replay.session} · model {replay.model} ·{' '}
				{replay.playerTransmissions} transmission(s) · {replay.totalTokens}{' '}
				tokens (synthetic — stub counting)
			</p>
			<ol>
				{frames.map((frame) => (
					<li key={frame.entryIndex}>
						<strong>{frame.label}</strong>
						{frame.text ? <div>{frame.text}</div> : null}
						<div>{frame.ts}</div>
					</li>
				))}
			</ol>
			<button
				type="button"
				disabled={frameCount >= replay.frames.length}
				onClick={() => setFrameCount((count) => count + 1)}
			>
				Next frame
			</button>
			<button type="button" onClick={() => setFrameCount(replay.frames.length)}>
				Full replay
			</button>
			{replay.verdict ? (
				<p>
					Verdict: {replay.verdict.pass ? 'PASS' : 'FAIL'} — submitted{' '}
					{replay.verdict.submitted}, expected {replay.verdict.expected} ·
					within par: {score.withinPar ? 'yes' : 'no'} · efficiency{' '}
					{score.efficiency.toFixed(2)}
				</p>
			) : null}
		</div>
	);
}

export default function App() {
	const [screen, setScreen] = useState<Screen>('missions');
	return (
		<main>
			<header>
				<h1>Mission Unpromptable</h1>
				<nav>
					<button type="button" onClick={() => setScreen('missions')}>
						Missions
					</button>
					<button type="button" onClick={() => setScreen('play')}>
						Play
					</button>
					<button type="button" onClick={() => setScreen('spectate')}>
						Spectate
					</button>
				</nav>
			</header>
			{screen === 'missions' ? (
				<div>
					<h2>Missions</h2>
					{MISSIONS.map((mission) => (
						<article key={mission.id}>
							<h3>
								{mission.id} — {mission.title}
							</h3>
							<p>{mission.brief}</p>
							<p>
								Par {mission.par} transmissions · verifier:{' '}
								{mission.verifier}
							</p>
						</article>
					))}
					<p>
						Loadout: Standing Orders (harness module 1) — the remaining
						five modules are named seams in the harness, per the W2
						spike record.
					</p>
				</div>
			) : null}
			{screen === 'play' ? <PlayScreen /> : null}
			{screen === 'spectate' ? <SpectateScreen /> : null}
		</main>
	);
}
