import type { Session } from "@/types";

const TTL_MS = 60_000;
type Entry = { value: unknown; expiresAt: number };
const values = new Map<string, Entry>();
const pending = new Map<string, Promise<unknown>>();
let generation = 0;

export function scopedQueryKey(session: Session | null, key: unknown[]) {
  return JSON.stringify([session?.tenantId ?? "anonymous", session?.userId ?? "anonymous", session?.role, session?.viewAsRole, key]);
}

export function readCachedQuery<T>(key: string) {
  const entry = values.get(key);
  return entry ? { data: entry.value as T, fresh: entry.expiresAt > Date.now() } : undefined;
}

export function fetchCachedQuery<T>(key: string, fetcher: () => Promise<T>, force = false): Promise<T> {
  const cached = values.get(key);
  if (!force && cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value as T);
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const startedAt = generation;
  const task = fetcher().then((value) => {
    if (startedAt === generation) values.set(key, { value, expiresAt: Date.now() + TTL_MS });
    return value;
  }).finally(() => {
    if (pending.get(key) === task) pending.delete(key);
  });
  pending.set(key, task);
  return task;
}

export function prefetchQuery<T>(session: Session | null, key: unknown[], fetcher: () => Promise<T>) {
  return fetchCachedQuery(scopedQueryKey(session, key), fetcher);
}

export function invalidateQueryCache() {
  generation++;
  values.clear();
  pending.clear();
}
