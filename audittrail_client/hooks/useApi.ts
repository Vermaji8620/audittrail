"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ApiError } from "@/types";
import { readSession } from "@/services/session";
import { getVersion, subscribe } from "@/services/db";
import { API_DATA_CHANGED_EVENT, isApiError } from "@/services/http";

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
  const keyStr = JSON.stringify([session?.tenantId, session?.userId, session?.role, key]);
  const hasData = useRef(false);
  const lastKey = useRef(keyStr);

  const run = useCallback(() => {
    const id = ++seq.current;
    const keyChanged = lastKey.current !== keyStr;
    lastKey.current = keyStr;
    setState((s) => ({ ...(keyChanged ? {} : s), loading: !hasData.current || keyChanged, refreshing: hasData.current && !keyChanged, error: undefined }));
    fnRef.current().then(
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
