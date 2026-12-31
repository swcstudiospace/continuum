// Origin: mission-unpromptable app (W4) — the ReactLynx port of
// @superintelligence-ai/react's useSiAgent.
//
// Why this exists (ARCHITECTURE.md §1.3, §6): @flue/react does not port
// to Lynx. The hook there is one function over useSyncExternalStore +
// the SDK conversation store, so the port re-implements exactly that
// binding — nothing else — against @superintelligence-ai/sdk directly:
//
//   - React's useSyncExternalStore is host-agnostic; Lynx's background
//     thread runs the full React runtime, so the binding is unchanged.
//   - The SDK client is transport-injected: on Lynx, the view stream
//     rides the background thread's EventSource (fetch + EventSource
//     are the documented background-thread APIs; Lynx core has no
//     WebSocket, and the protocol needs none). The transport is built
//     lazily by createEventSourceTransport() — never at module load.
//   - No DOM global is touched anywhere in this file: a relative URL
//     stays dormant until the host supplies an origin, exactly like
//     the original's server-rendering dormancy.
//
// Element mapping for the Lynx renderer lives in platform.ts; state
// and protocol live here and in the SDK, shared by every shell.

import {
	createConversation,
	createSiClient,
	fromEventSource,
	type ConversationSnapshot,
	type ConversationStore,
	type EventSourceTransport,
	type SiClient,
} from '@superintelligence-ai/sdk';
import { useMemo, useSyncExternalStore } from 'react';

export interface UseFlueAgentOptions {
	/**
	 * URL of one agent instance: wherever the application mounts the
	 * agent's routes plus the instance id (`/api/agents/MissionAgent/<id>`).
	 * Omit (together with `client`) to keep the hook dormant.
	 */
	url?: string;
	/** A configured client; takes precedence over `url`. Memoize it. */
	client?: SiClient;
	/**
	 * The view-stream transport. On Lynx this is the host EventSource
	 * transport (see `createEventSourceTransport` below); on the web
	 * the SDK's streaming fetch is the default and this stays unset.
	 */
	eventSource?: EventSourceTransport;
}

export interface UseFlueAgentResult extends ConversationSnapshot {
	send: ConversationStore['send'];
	abort: ConversationStore['abort'];
	answer: ConversationStore['answer'];
	loadEarlier: ConversationStore['loadEarlier'];
}

const dormantView: ConversationSnapshot = {
	view: undefined,
	messages: [],
	pending: [],
	hasEarlier: false,
	status: 'idle',
	error: undefined,
};
const getDormantView = (): ConversationSnapshot => dormantView;
const subscribeDormant = () => () => {};
const dormantSend = async (): Promise<never> => {
	throw new Error('[mip] useFlueAgent() cannot send without an agent instance url');
};
const dormantAnswer = async (): Promise<never> => {
	throw new Error('[mip] useFlueAgent() cannot answer without an agent instance url');
};
const dormantAbort = async () => ({ aborted: false });
const dormantLoadEarlier = async () => {};

/** Tested without `URL`: not every host has a complete one. */
function isAbsoluteUrl(url: string): boolean {
	return /^[a-z][a-z\d+.-]*:/i.test(url);
}

/**
 * An instance URL is only ever followed when the platform URL parser
 * itself resolves it — against the shell's own origin — to an http(s)
 * URL on that same origin. The check deliberately parses with `URL`
 * instead of pattern-matching the raw string: WHATWG resolution
 * strips leading C0 controls and spaces, removes embedded tab and
 * newline characters, and treats backslashes as slashes, so string
 * checks classify values like "\\evil.example/x", " //evil.example/x"
 * or "\thttp://evil.example/x" as relative while the parser (and
 * fetch/EventSource) resolve them cross-origin. Parsing first makes
 * the gate and the resolution agree by construction.
 *
 * Consequences, all deliberate:
 * - The path must be an agent mount, /api/agents/<Agent>/<instanceId>:
 *   the console only ever talks to agent instances, so even a
 *   same-origin link cannot point it at an unrelated service, and the
 *   Play screen displays the full instance path before any send.
 * - Relative URLs resolve onto the shell's origin: trusted.
 * - Foreign http(s) hosts: refused; the hook stays dormant.
 * - Loopback is NOT special-cased: a loopback instance is followed
 *   only when the shell itself is served from that loopback origin
 *   (the local dev flow). A link on a public shell cannot select a
 *   loopback agent on the visitor's machine.
 * - Non-http(s) schemes and unparseable values: refused.
 * - Hosts with no location global (Lynx): the instance arrives via
 *   the host's own scoped link, never a web page's query string, so
 *   a self-contained absolute http(s) agent-mount URL is trusted as
 *   given; a root-relative agent-mount path is trusted on the host's
 *   own mount. Parser-normalised forms (stripped controls, backslash
 *   protocol-relative) surface as absolute URLs with a foreign host
 *   only when they carry one — and on Lynx they are the host's own
 *   supplied value, not a third party's link.
 * The Play screen displays the accepted instance before any send.
 */
export function isTrustedInstanceUrl(url: string): boolean {
	const base = globalThis.location?.href;
	if (
		base === undefined &&
		url.startsWith('/') &&
		!url.startsWith('//') &&
		!url.includes('\\') &&
		/^\/api\/agents\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/?$/.test(url)
	) {
		return true;
	}
	let parsed: URL;
	try {
		parsed = base === undefined ? new URL(url) : new URL(url, base);
	} catch {
		return false;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
	// No query or fragment: the SDK appends subpaths (/answer, /abort,
	// /submissions/...) to the instance URL by concatenation, so a ? or
	// # would swallow them and strand the request at the instance root.
	if (parsed.search !== '' || parsed.hash !== '') return false;
	if (!/^\/api\/agents\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname)) return false;
	if (base === undefined) {
		// No base to resolve against: a value the parser took as an
		// absolute URL (host present) is the host-supplied scoped link;
		// a root-relative agent-mount path names the host's own mount.
		// WHATWG parsing without a base leaves a root-relative input
		// unparsed (it throws above), so that form is recognised here
		// on the raw value, before parsing is attempted for it.
		if (parsed.host !== '') return true;
		return false;
	}
	return parsed.origin === new URL(base).origin;
}

/**
 * The Lynx view-stream transport: the SDK's own EventSource adapter
 * over the host's EventSource class — the SDK names `lynx.EventSource`
 * explicitly as a web-like EventSource its adapter covers. Resolved
 * lazily, on first use: hosts without a global EventSource (SSR/Node,
 * or Lynx hosts that expose it only as `lynx.EventSource`) must be
 * able to import this module without a ReferenceError, so the class
 * is looked up inside the factory, never at module load. Custom
 * headers are not sent by a web-like EventSource, so the stream is
 * authenticated the way the server expects for event sources
 * (cookie / scoped session token in the instance URL).
 */
export function createEventSourceTransport(): EventSourceTransport {
	const host = globalThis as unknown as {
		EventSource?: unknown;
		lynx?: { EventSource?: unknown };
	};
	const source = host.EventSource ?? host.lynx?.EventSource;
	if (source === undefined) {
		throw new Error('[mip] this host exposes no EventSource (global or lynx.*)');
	}
	return fromEventSource(source as Parameters<typeof fromEventSource>[0]);
}

/** Follow one agent instance's conversation and send messages into it. */
export function useFlueAgent(options: UseFlueAgentOptions = {}): UseFlueAgentResult {
	const client = useMemo(() => {
		if (options.client) return options.client;
		if (options.url === undefined) return undefined;
		if (!isTrustedInstanceUrl(options.url)) return undefined;
		// A relative URL needs a host origin; without one (Lynx has no
		// location global) the hook stays dormant until an absolute
		// instance URL is supplied.
		if (globalThis.location === undefined && !isAbsoluteUrl(options.url)) return undefined;
		return createSiClient({ url: options.url, eventSource: options.eventSource });
	}, [options.client, options.url, options.eventSource]);
	// The conversation follows its stream only while subscribed, so
	// creating one during render opens nothing.
	const conversation = useMemo(() => (client ? createConversation(client) : undefined), [client]);
	const view = useSyncExternalStore(
		conversation?.subscribe ?? subscribeDormant,
		conversation?.getSnapshot ?? getDormantView,
		conversation?.getSnapshot ?? getDormantView,
	);
	return {
		...view,
		send: conversation?.send ?? dormantSend,
		abort: conversation?.abort ?? dormantAbort,
		answer: conversation?.answer ?? dormantAnswer,
		loadEarlier: conversation?.loadEarlier ?? dormantLoadEarlier,
	};
}
