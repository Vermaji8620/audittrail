"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ApiError, ApiList } from "@/types";
import { readSession } from "@/services/session";
import { getVersion, subscribe } from "@/services/db";
import { API_DATA_CHANGED_EVENT, isApiError } from "@/services/http";
import { fetchCachedQuery, readCachedQuery, scopedQueryKey } from "@/services/queryCache";

/** Subscribes to workspace changes so every screen re-reads after any store action. */
export function useDataVersion() {
  return useSyncExternalStore(subscribe, getVersion, () => 0);
}

interface QueryState<T> { data?: T; error?: ApiError; loading: boolean; refreshing: boolean }

export function useQuery<T>(key: unknown[], fn: () => Promise<T>, opts: { enabled?: boolean } = {}) {
  const enabled = opts.enabled ?? true;
  const version = useDataVersion();
  const [state, setState] = useState<QueryState<T>>({ loading: enabled, refreshing: false });
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const session = readSession();
  const keyStr = scopedQueryKey(session, key);
  const hasData = useRef(false);
  const lastKey = useRef(keyStr);

  const run = useCallback(() => {
    const id = ++seq.current;
    const keyChanged = lastKey.current !== keyStr;
    lastKey.current = keyStr;
    const cached = readCachedQuery<T>(keyStr);
    if (cached) { hasData.current = true; setState({ data: cached.data, loading: false, refreshing: !cached.fresh, error: undefined }); }
    else setState((s) => ({ ...(keyChanged ? {} : s), loading: !hasData.current || keyChanged, refreshing: hasData.current && !keyChanged, error: undefined }));
    if (cached?.fresh) return;
    fetchCachedQuery(keyStr, () => fnRef.current(), true).then(
      (data) => { if (id === seq.current) { hasData.current = true; setState({ data, loading: false, refreshing: false }); } },
      (e) => { if (id === seq.current) setState((s) => ({ ...s, loading: false, refreshing: false, error: isApiError(e) ? e : { status: 500, code: "error", message: "Something went wrong." } })); },
    );
  }, [keyStr]);

  // refetch on key change immediately, on data change debounced
  useEffect(() => { if (enabled) run(); }, [enabled, run]);
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener(API_DATA_CHANGED_EVENT, run);
    return () => window.removeEventListener(API_DATA_CHANGED_EVENT, run);
  }, [enabled, run]);
  const firstVersion = useRef(version);
  useEffect(() => {
    if (!enabled || version === firstVersion.current) return;
    const t = setTimeout(run, 250);
    return () => clearTimeout(t);
  }, [version, enabled, run]);

  return { ...(lastKey.current === keyStr ? state : { loading: enabled, refreshing: false, data: undefined, error: undefined }), refetch: run };
}

export const PAGE_SIZE = 10;
export function usePagedQuery<T, TExtra extends object = {}>(key: unknown[], fetchPage: (page: number, pageSize: number) => Promise<ApiList<T> & TExtra>, opts: { enabled?: boolean } = {}) {
  const [pageCount, setPageCount] = useState(1);
  const baseKey = scopedQueryKey(readSession(), key);
  const baseRef = useRef(baseKey);
  if (baseRef.current !== baseKey) { baseRef.current = baseKey; }
  useEffect(() => { setPageCount(1); }, [baseKey]);
  const query = useQuery([...key, "loaded-pages", pageCount], async () => {
    const session = readSession();
    const pages = await Promise.all(Array.from({ length: pageCount }, (_, index) => {
      const page = index + 1;
      return fetchCachedQuery(scopedQueryKey(session, [...key, "page", page, PAGE_SIZE]), () => fetchPage(page, PAGE_SIZE));
    }));
    const first = pages[0];
    return { ...first, data: pages.flatMap((page) => page.data), meta: { page: pageCount, pageSize: PAGE_SIZE, total: first?.meta.total ?? 0 } } as ApiList<T> & TExtra;
  }, opts);
  const lastGood = useRef<{ key: string; data: ApiList<T> & TExtra } | null>(null);
  if (query.data) lastGood.current = { key: baseKey, data: query.data };
  const data = query.data ?? (lastGood.current?.key === baseKey ? lastGood.current.data : undefined);
  const hasMore = Boolean(data && data.data.length < data.meta.total);
  const loadMore = () => { if (hasMore && !query.loading) setPageCount((count) => count + 1); };
  return { ...query, data, hasMore, loadMore, loadingMore: query.loading && pageCount > 1 && Boolean(lastGood.current?.key === baseKey) };
}
