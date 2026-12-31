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
 * An instance URL is only ever followed when it names an http(s)
 * endpoint the operator configured: same-origin relative URLs (the
 * shell's own deployment), loopback, or a page on the same origin as
 * the shell. Anything else — a foreign host, a non-http(s) scheme, a
 * protocol-relative URL — is refused and the hook stays dormant, so a
 * crafted `?instance=` link cannot redirect a handler's transmissions
 * (or the view stream's credentials) to an attacker-chosen endpoint.
 * The Play screen displays the accepted origin before any send.
 */
export function isTrustedInstanceUrl(url: string): boolean {
	if (url.startsWith('//')) return false;
	if (!isAbsoluteUrl(url)) return true;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return false;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
	if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]') {
		return true;
	}
	return globalThis.location !== undefined && parsed.origin === globalThis.location.origin;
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
