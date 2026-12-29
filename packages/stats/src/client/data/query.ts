/**
 * `useQuery`: cached, live-revalidating data fetching for dashboard pages, on
 * TanStack Query.
 *
 * - Results are cached per key for the page session, so revisiting a page or
 *   a range renders instantly from memory. Multi-MB detail payloads (traces,
 *   request details) are capped to a few inactive entries each.
 * - A key change keeps the previous key's data on screen (`stale: true`) until
 *   the new data lands, so charts morph instead of flashing skeletons.
 * - Every cached entry remembers the live data version it was fetched at
 *   (see `useLiveVersion`); when the version advances, enabled queries refetch
 *   in the background, throttled so a burst of ingest batches costs one request.
 * - Identical keys share one in-flight request; it is aborted once no enabled
 *   query waits for it any more.
 * - Fetchers receive the cached data for their key, so conditional requests
 *   can resolve to that same object; an unchanged reference does not re-render.
 */

import { toError } from "@swcstudio/continuum-utils/type-guards";
import {
	notifyManager,
	type Query,
	QueryClient,
	type QueryKey,
	useQuery as useCachedQuery,
} from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { each } from "@swcstudio/continuum-kernel/unfold";
import { currentLiveVersion, useLiveVersion } from "./live";

/** Minimum spacing between live-driven refetches of one query. */
const LIVE_REFETCH_THROTTLE_MS = 1500;

/** Cached entries kept per kind of key once nothing shows them. */
const DEFAULT_LIMIT = 128;
const LIMITS: Readonly<Record<string, number>> = {
	/** Full session traces: MBs each. */
	trace: 4,
	/** Request detail payloads (full prompts and responses). */
	request: 16,
};

/** Handed to every fetcher. */
export interface QueryFetchContext {
	/** Aborted once no query waits for this request any more. */
	signal: AbortSignal;
}

/**
 * Loads one key's data. `previous` is the cached data for this key, for
 * conditional revalidation; `undefined` on first load. It is a separate
 * parameter so fetchers that ignore it still let `T` be inferred from their
 * return type.
 */
export type QueryFetcher<T> = (context: QueryFetchContext, previous: T | undefined) => Promise<T>;

export interface QueryOptions {
	/** Only enabled queries fetch; hidden (kept-alive) pages pass `false`. Default true. */
	enabled?: boolean;
	/** Additionally refetch on this interval while enabled and the tab is visible. */
	pollMs?: number;
}

export interface QueryResult<T> {
	/** Data for the current key, or the previous key's data while it loads. */
	data: T | null;
	error: Error | null;
	/** Nothing to show yet (first load of this query). */
	loading: boolean;
	/** `data` belongs to a previous key; the current key is still loading. */
	stale: boolean;
	/** A background request is in flight. */
	refreshing: boolean;
	/** When the shown data was fetched. */
	updatedAt: number | null;
	refetch: () => void;
}

// Results reach React in the same task as the response, not on a later timer.
notifyManager.setScheduler(queueMicrotask);

const client = new QueryClient({
	defaultOptions: {
		queries: {
			// Freshness is the live data version's to decide, not the clock's or the window's.
			staleTime: Number.POSITIVE_INFINITY,
			gcTime: Number.POSITIVE_INFINITY,
			refetchOnMount: false,
			refetchOnWindowFocus: false,
			refetchOnReconnect: false,
			retry: false,
			// The server is local: a browser that reports itself offline can still reach it.
			networkMode: "always",
			structuralSharing: false,
		},
	},
});

/**
 * For each cached query: the live data version of its last fetch, and when that
 * fetch started. A failed fetch keeps its stamp, so it is retried only once the
 * version moves; an abandoned one gives the stamp back.
 */
const fetched = new WeakMap<Query, { version: number; at: number }>();

function findQuery(queryKey: QueryKey): Query | undefined {
	return client.getQueryCache().find({ queryKey, exact: true });
}

/** Drops the least recently updated entries of `kind` that no query shows. */
function evict(kind: unknown): void {
	const limit = (typeof kind === "string" ? LIMITS[kind] : undefined) ?? DEFAULT_LIMIT;
	const cache = client.getQueryCache();
	const idle = cache
		.findAll({ queryKey: [kind] })
		.filter(query => query.getObserversCount() === 0)
		.sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
	each(idle.slice(limit), query => {
		cache.remove(query);
	});
}

export function useQuery<T>(key: readonly unknown[], fetcher: QueryFetcher<T>, options?: QueryOptions): QueryResult<T> {
	const keyString = JSON.stringify(key);
	const enabled = options?.enabled ?? true;
	const version = useLiveVersion(enabled);
	const lastShown = useRef<{ key: string; data: T; updatedAt: number } | null>(null);

	const query = useCachedQuery<T>(
		{
			queryKey: key,
			queryFn: async ({ signal }) => {
				const self = findQuery(key);
				const prior = self && fetched.get(self);
				const stamp = { version: currentLiveVersion(), at: Date.now() };
				const abandon = () => {
					if (self) fetched.set(self, { version: prior?.version ?? -1, at: stamp.at });
				};
				if (self) fetched.set(self, stamp);
				signal.addEventListener("abort", abandon, { once: true });
				const data = await fetcher({ signal }, client.getQueryData<T>(key)).finally(() => {
					signal.removeEventListener("abort", abandon);
				});
				evict(key[0]);
				return data;
			},
			enabled,
			// A hidden page stops observing, so a request nothing else waits for is aborted.
			subscribed: enabled,
			refetchInterval: enabled && options?.pollMs ? options.pollMs : false,
		},
		client,
	);

	const { data, dataUpdatedAt, isFetching } = query;

	// Revalidate when the live version has moved past the one the cached data was fetched at.
	useEffect(() => {
		if (!enabled || isFetching) return;
		const cached = findQuery(JSON.parse(keyString) as unknown[]);
		// A query without data or error is about to be fetched by its observer.
		if (!cached || (cached.state.data === undefined && !cached.state.error)) return;
		const last = fetched.get(cached);
		if (last && last.version >= version) return;
		const revalidate = () => {
			cached.fetch().catch(() => {});
		};
		const wait = cached.state.data === undefined || !last ? 0 : last.at + LIVE_REFETCH_THROTTLE_MS - Date.now();
		if (wait <= 0) {
			revalidate();
			return;
		}
		const timer = setTimeout(revalidate, wait);
		return () => clearTimeout(timer);
	}, [keyString, enabled, version, isFetching, dataUpdatedAt]);

	const { refetch: refetchQuery } = query;
	const refetch = useCallback(() => {
		refetchQuery({ cancelRefetch: false }).catch(() => {});
	}, [refetchQuery]);

	if (data !== undefined) lastShown.current = { key: keyString, data, updatedAt: dataUpdatedAt };
	const shown = lastShown.current;
	const error = query.error ? toError(query.error) : null;

	return {
		data: shown?.data ?? null,
		error,
		loading: !shown && !error,
		stale: !!shown && shown.key !== keyString,
		refreshing: isFetching,
		updatedAt: shown?.updatedAt ?? null,
		refetch,
	};
}
