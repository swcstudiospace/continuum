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
 *   given — after normalisation: the value is stripped of leading
 *   C0 controls and spaces and embedded tab/newlines (the same
 *   preprocessing WHATWG parsing applies), so a control-prefixed
 *   foreign URL is seen as the foreign URL it is and refused unless
 *   its host is loopback or matches the host's configured engine
 *   origin (MIP_ENGINE_ORIGIN on the host global). A root-relative
 *   agent-mount path is trusted on the host's own mount, and the
 *   hook resolves it against the configured engine origin.
 * - Credentials in the URL (userinfo) are always refused: the SDK
 *   concatenates subpaths onto the URL, and userinfo would leak or
 *   misroute.
 * The hook hands the SDK the parser-normalised href, never the raw
 * string, so what was validated is byte-for-byte what is fetched.
 * The Play screen displays the accepted instance before any send.
 */
export function isTrustedInstanceUrl(url: string): boolean {
	return resolveTrustedInstanceUrl(url) !== undefined;
}

/** The host-configured engine origin for location-less hosts (Lynx). */
function engineOrigin(): string | undefined {
	return (globalThis as unknown as { MIP_ENGINE_ORIGIN?: string }).MIP_ENGINE_ORIGIN;
}

/**
 * The configured engine origin as a parsed http(s) URL, or undefined
 * when it is unset, malformed, relative, or non-http(s): a bad
 * configured origin makes the gate refuse, never throw.
 */
function engineOriginUrl(): URL | undefined {
	const configured = engineOrigin();
	if (configured === undefined) return undefined;
	try {
		const parsed = new URL(configured);
		return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : undefined;
	} catch {
		return undefined;
	}
}

const AGENT_MOUNT = /^\/api\/agents\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/?$/;

/**
 * Resolve an instance URL to the exact href the SDK may use, or
 * refuse it (undefined). See isTrustedInstanceUrl for the policy;
 * returning the normalised href — never the raw input — keeps the
 * validated bytes and the fetched bytes identical.
 */
export function resolveTrustedInstanceUrl(url: string): string | undefined {
	// WHATWG URL preprocessing, applied explicitly so normalisation
	// is part of the gate rather than a parser side effect: strip
	// leading and trailing C0 controls and spaces, and remove every
	// embedded tab and newline.
	const cleaned = url
		.replace(/^[\u0000-\u0020]+/, '')
		.replace(/[\u0000-\u0020]+$/, '')
		.replace(/[\t\n\r]/g, '');
	if (cleaned.includes('\\')) return undefined;
	const base = globalThis.location?.href;
	if (base === undefined && cleaned.startsWith('/') && !cleaned.startsWith('//') && engineOriginUrl() !== undefined) {
		// Root-relative on a location-less host: trusted only as an
		// agent mount, and only once the hook can resolve it against
		// the configured engine origin.
		// Resolve dot segments explicitly: the mount regex admits
		// literal '.' and '..' as segment characters, so a path like
		// /api/agents/../agents/<A>/<id> must not pass as a mount —
		// only the parser-normalised form is compared.
		const segments = cleaned.split('/').filter((segment) => segment !== '' && segment !== '.');
		if (segments.includes('..')) return undefined;
		const normalisedPath = `/${segments.join('/')}`;
		return AGENT_MOUNT.test(normalisedPath) ? normalisedPath : undefined;
	}
	let parsed: URL;
	let baseOrigin: string | undefined;
	try {
		parsed = base === undefined ? new URL(cleaned) : new URL(cleaned, base);
		baseOrigin = base === undefined ? undefined : new URL(base).origin;
	} catch {
		return undefined;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
	if (parsed.username !== '' || parsed.password !== '') return undefined;
	// No query or fragment: the SDK appends subpaths (/answer, /abort,
	// /submissions/...) to the instance URL by concatenation, so a ? or
	// # would swallow them and strand the request at the instance root.
	if (parsed.search !== '' || parsed.hash !== '') return undefined;
	if (!AGENT_MOUNT.test(parsed.pathname)) return undefined;
	if (baseOrigin !== undefined) {
		return parsed.origin === baseOrigin ? parsed.href : undefined;
	}
	// Location-less host: the value must name the engine itself.
	// A configured engine origin is authoritative — when one is set,
	// only it is trusted (loopback included only if it IS the
	// configured origin). Loopback is trusted only with no configured
	// origin, i.e. the engine on the same device as the shell.
	const configured = engineOriginUrl();
	if (configured !== undefined) {
		return parsed.origin === configured.origin ? parsed.href : undefined;
	}
	const loopback =
		parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
	return loopback ? parsed.href : undefined;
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
		// The client is built on the gate's normalised href, never the
		// raw string: what was validated is what is fetched. A
		// root-relative mount on a location-less host resolves against
		// the host-configured engine origin.
		const resolved = resolveTrustedInstanceUrl(options.url);
		if (resolved === undefined) return undefined;
		const origin = engineOriginUrl();
		const href = resolved.startsWith('/')
			? origin === undefined
				? undefined
				: new URL(resolved, origin).href
			: resolved;
		if (href === undefined) return undefined;
		return createSiClient({ url: href, eventSource: options.eventSource });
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
