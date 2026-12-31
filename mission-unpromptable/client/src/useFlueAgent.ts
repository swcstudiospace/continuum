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
//     WebSocket, and the protocol needs none).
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
	 * transport (see `lynxEventSourceTransport` below); on the web the
	 * SDK's streaming fetch is the default and this stays unset.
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
 * The Lynx view-stream transport: the SDK's own EventSource adapter
 * over the host's global EventSource class — the SDK names
 * `lynx.EventSource` explicitly as a web-like EventSource its
 * adapter covers. Define this once, outside any component. Custom
 * headers are not sent by a web-like EventSource, so the stream is
 * authenticated the way the server expects for event sources
 * (cookie / scoped session token in the instance URL).
 */
export const lynxEventSourceTransport: EventSourceTransport = fromEventSource(
	EventSource as unknown as Parameters<typeof fromEventSource>[0],
);

/** Follow one agent instance's conversation and send messages into it. */
export function useFlueAgent(options: UseFlueAgentOptions = {}): UseFlueAgentResult {
	const client = useMemo(() => {
		if (options.client) return options.client;
		if (options.url === undefined) return undefined;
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
