import type { Role, Session } from "@/types";
import { invalidateQueryCache } from "./queryCache";

const listeners = new Set<() => void>();
let cached: Session | null = null;

export function readSession() { return cached; }
export function writeSession(session: Session | null) {
  if (!session || (cached && (cached.userId !== session.userId || cached.tenantId !== session.tenantId))) invalidateQueryCache();
  cached = session;
  listeners.forEach((listener) => listener());
}
export function onSession(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function sessionTimeoutMs(_session: Session) { return 60 * 60 * 1000; }
export function isExpired(session: Session, now = Date.now()) { return now - Date.parse(session.lastActivityAt) > sessionTimeoutMs(session); }
export function touchSession() { /* The backend refreshes server-side idle activity on authenticated requests. */ }
export function sessionRole(session: Session | null): Role | undefined { return session?.viewAsRole ?? session?.role; }
export function memberRole(session: Session | null): Role | undefined { return session?.role; }
