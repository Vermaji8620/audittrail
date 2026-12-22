// Client session. In production this is an HTTP-only cookie issued by the backend; here it lives in localStorage.
import type { Role, Session } from "@/types";
import { SESSION_KEY, getDb } from "./db";

const listeners = new Set<() => void>();
let cached: Session | null | undefined;

export function readSession(): Session | null {
  if (cached !== undefined) return cached;
  if (typeof window === "undefined") return null;
  try { cached = JSON.parse(window.localStorage.getItem(SESSION_KEY) ?? "null"); } catch { cached = null; }
  return cached ?? null;
}
export function writeSession(s: Session | null) {
  cached = s;
  if (typeof window !== "undefined") {
    if (s) window.localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else window.localStorage.removeItem(SESSION_KEY);
  }
  listeners.forEach((l) => l());
}
export function onSession(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function sessionTimeoutMs(s: Session) {
  const settings = getDb().settings.find((x) => x.tenantId === s.tenantId);
  return (settings?.sessionTimeoutMinutes ?? 60) * 60000;
}
export function isExpired(s: Session, now = Date.now()) {
  return now - Date.parse(s.lastActivityAt) > sessionTimeoutMs(s);
}
let lastTouch = 0;
export function touchSession() {
  const s = readSession();
  if (!s || isExpired(s)) return;
  const now = Date.now();
  if (now - lastTouch < 15000) return;
  lastTouch = now;
  writeSession({ ...s, lastActivityAt: new Date(now).toISOString() });
}

/** Effective role for the session: the member role, or the role being previewed with "View as role". */
export function sessionRole(s: Session | null): Role | undefined {
  if (!s) return undefined;
  const u = getDb().users.find((x) => x.id === s.userId);
  const m = u?.memberships.find((x) => x.tenantId === s.tenantId);
  if (!m) return undefined;
  return s.viewAsRole && m.role === "owner" ? s.viewAsRole : m.role;
}
export function memberRole(s: Session | null): Role | undefined {
  if (!s) return undefined;
  return getDb().users.find((x) => x.id === s.userId)?.memberships.find((x) => x.tenantId === s.tenantId)?.role;
}
