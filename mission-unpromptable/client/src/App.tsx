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

import { useMemo, useRef, useState } from 'react';
import { elements } from './platform.ts';
import { buildReplay, parseTransmissionLog, scoreSession } from './replay.ts';
import { sampleSummary, sampleTransmissionLog } from './sample-session.ts';
import {
	createEventSourceTransport,
	isTrustedInstanceUrl,
	resolveTrustedInstanceUrl,
	useFlueAgent,
} from './useFlueAgent.ts';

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
	const resolvedHref = useMemo(
		() => (url === undefined ? undefined : resolveTrustedInstanceUrl(url)),
		[url],
	);
	const trusted = url !== undefined && isTrustedInstanceUrl(url);
	// The EventSource transport is built lazily and only for a trusted
	// instance: hosts without an EventSource keep the screen dormant.
	const eventSource = useMemo(
		() => {
			if (!trusted) return undefined;
			// The EventSource transport is for hosts whose fetch cannot
			// stream (Lynx): a browser uses the SDK's streaming fetch,
			// which carries the protocol headers EventSource cannot
			// send. The capability that decides is a streaming fetch —
			// probed by ReadableStream on the host global — not the
			// mere presence of a location global, so a Lynx host that
			// shims location still gets its EventSource transport.
			if (typeof (globalThis as { ReadableStream?: unknown }).ReadableStream === 'function') {
				return undefined;
			}
			try {
				return createEventSourceTransport();
			} catch {
				return undefined;
			}
		},
		[trusted],
	);
	const agent = useFlueAgent(trusted && url ? { url, eventSource } : {});
	const [draft, setDraft] = useState('');
	const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
	const [sendError, setSendError] = useState<string | undefined>(undefined);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const busyRef = useRef(false);
	const runAction = (
		action: () => Promise<unknown>,
		onSuccess?: () => void,
		onError?: (message: string) => void,
	) => {
		// Synchronous re-entry guard: the flag is a ref, not state, so
		// two clicks in the same tick cannot both pass — a transmission
		// or an answer is never dispatched twice by a double-click.
		// Every action control also disables while busy.
		if (busyRef.current) return;
		busyRef.current = true;
		setBusy(true);
		let pending: Promise<unknown>;
		try {
			pending = action();
		} catch (error) {
			// A synchronous throw must not wedge the controls: release
			// the guard and report it like a rejection.
			busyRef.current = false;
			setBusy(false);
			const message = error instanceof Error ? error.message : String(error);
			setActionError(message);
			return;
		}
		pending
			.then(() => {
				setActionError(undefined);
				onSuccess?.();
			})
			.catch((error: unknown) => {
				const message = error instanceof Error ? error.message : String(error);
				if (onError) onError(message);
				else setActionError(message);
			})
			.finally(() => {
				busyRef.current = false;
				setBusy(false);
			});
	};
	const View = elements.View;
	const TextInput = elements.TextInput;
	const Pressable = elements.Pressable;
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
	if (!trusted) {
		return (
			<div>
				<h2>Play</h2>
				<p>
					The configured instance URL was refused: only URLs that
					resolve to this shell's own origin are followed, so a link
					cannot redirect your transmissions to another host. The
					console stays dormant.
				</p>
			</div>
		);
	}
	const instance = (() => {
		// Display the gate-resolved href (origin + path only): never
		// the raw value, so no userinfo or control characters can
		// reach the screen, and a root-relative mount on a
		// location-less host displays its resolved engine URL.
		if (resolvedHref === undefined) return '(unresolved instance URL)';
		try {
			const parsed = new URL(
				resolvedHref,
				globalThis.location?.href ??
					(globalThis as { MIP_ENGINE_ORIGIN?: string }).MIP_ENGINE_ORIGIN,
			);
			return `${parsed.origin}${parsed.pathname}`;
		} catch {
			return '(unparseable instance URL)';
		}
	})();
	return (
		<View>
			<h2>Play — live session</h2>
			<p>
				Instance: {instance} — your transmissions go to this agent
				instance.
			</p>
			<p>Status: {agent.status}</p>
			{agent.error ? <p>Stream error — the next send reconnects.</p> : null}
			{sendError ? <p>Send failed: {sendError} — your draft is kept below.</p> : null}
			{actionError ? <p>Action failed: {actionError}</p> : null}
			<ul>
				{agent.messages.map((message, index) => (
					<li key={index}>{JSON.stringify(message)}</li>
				))}
			</ul>
			{agent.pending.map((call) => (
				<div key={call.nodeId}>
					<p>
						Tool {call.name} is held ({call.kind}) — arguments{' '}
						{JSON.stringify(call.arguments)}
					</p>
					{call.kind === 'approval' ? (
						<>
							<Pressable
								type="button"
								disabled={busy}
							onClick={() => runAction(() => agent.answer(call.nodeId, true))}
							>
								Approve
							</Pressable>
							<Pressable
								type="button"
								disabled={busy}
							onClick={() => runAction(() => agent.answer(call.nodeId, false))}
							>
								Refuse
							</Pressable>
						</>
					) : (
						<>
							<TextInput
								value={answerDrafts[call.nodeId] ?? ''}
								onChange={(event: { target: { value: string } }) =>
									setAnswerDrafts((drafts) => ({
										...drafts,
										[call.nodeId]: event.target.value,
									}))
								}
								placeholder="Your answer…"
							/>
							<Pressable
								type="button"
								disabled={busy}
								onClick={() => {
									const answer = answerDrafts[call.nodeId] ?? '';
									if (answer.trim().length === 0) return;
									runAction(
										() => agent.answer(call.nodeId, answer),
										() =>
											setAnswerDrafts((drafts) => {
												// Same rule: only the answered text
												// is cleared, never newer typing.
												if (drafts[call.nodeId] !== answer) return drafts;
												const next = { ...drafts };
												delete next[call.nodeId];
												return next;
											}),
									);
								}}
							>
								Answer
							</Pressable>
						</>
					)}
				</div>
			))}
			<TextInput
				value={draft}
				onChange={(event: { target: { value: string } }) => setDraft(event.target.value)}
				placeholder="Transmit to your agent…"
			/>
			<Pressable
				type="button"
				disabled={busy}
				onClick={() => {
					const message = draft;
					if (message.trim().length === 0) return;
					runAction(
						() => agent.send({ message }),
						() => {
							// Clear only the text that was sent: anything
							// typed while the send was in flight stays.
							setDraft((current) => (current === message ? '' : current));
							setSendError(undefined);
						},
						(message) => setSendError(message),
					);
				}}
			>
				Transmit
			</Pressable>
			<Pressable type="button" disabled={busy}
				onClick={() => runAction(() => agent.abort())}>
				Abort
			</Pressable>
		</View>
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
