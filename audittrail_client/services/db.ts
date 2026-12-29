// In-browser workspace store. Stands in for the backend database.
// Persists to localStorage under a versioned key. Only services/* may import this module.
import type { AuditLogEntry, Database, Notification, Role } from "@/types";
import { DB_VERSION, generateSeed } from "@/data/seed";
import { invalidateQueryCache } from "./queryCache";

export const STORAGE_KEY = `audittrail.workspace.v${DB_VERSION}`;
export const SESSION_KEY = "audittrail.session.v1";

let db: Database | null = null;
let version = 0;
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function hasWindow() { return typeof window !== "undefined"; }

export function getDb(): Database {
  if (db) return db;
  if (hasWindow()) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Database;
        if (parsed.version === DB_VERSION) db = parsed;
      }
    } catch { /* corrupted or unavailable storage: reseed */ }
  }
  if (!db) {
    db = generateSeed(new Date());
    persistNow();
  }
  runMaintenance(db);
  return db;
}

function persistNow() {
  if (!hasWindow() || !db) return;
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch { /* quota exceeded: keep in memory */ }
}
function schedulePersist() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 150);
}

export function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function getVersion() { return version; }
function emit() { version++; listeners.forEach((l) => l()); }

export function nextId(prefix: string, pad = 4) {
  const d = getDb();
  d.counters[prefix] = (d.counters[prefix] ?? 0) + 1;
  return `${prefix}-${String(d.counters[prefix]).padStart(pad, "0")}`;
}

export interface AuditSpec { tenantId: string; actorId: string; action: string; entity: string; summary: string }
export interface NotifySpec { tenantId: string; title: string; body: string; href?: string; kind: Notification["kind"]; roles?: Role[]; userIds?: string[]; excludeUserId?: string }

/** Every change goes through here: apply the mutation, write the audit entry, fan out notifications, persist. */
export function commit<T>(fn: (d: Database) => T, audit?: AuditSpec | AuditSpec[], notify?: NotifySpec | NotifySpec[]): T {
  const d = getDb();
  const result = fn(d);
  const now = new Date().toISOString();
  for (const a of ([] as AuditSpec[]).concat(audit ?? [])) {
    const entry: AuditLogEntry = { id: nextId("LOG", 6), at: now, ...a };
    d.auditLog.unshift(entry);
  }
  for (const n of ([] as NotifySpec[]).concat(notify ?? [])) {
    const recipients = d.users.filter((u) => u.status === "active" && u.id !== n.excludeUserId && (
      n.userIds ? n.userIds.includes(u.id) : u.memberships.some((m) => m.tenantId === n.tenantId && (!n.roles || n.roles.includes(m.role)))
    ));
    for (const u of recipients) {
      d.notifications.unshift({ id: nextId("NTF"), tenantId: n.tenantId, userId: u.id, at: now, title: n.title, body: n.body, href: n.href, read: false, kind: n.kind });
    }
  }
  persistNow();
  invalidateQueryCache();
  emit();
  return result;
}

if (typeof window !== "undefined") {
  // flush any pending write before the page goes away
  window.addEventListener("pagehide", () => persistNow());
}

/** Expire risk exceptions whose end date has passed and return their findings to Open. */
export function runMaintenance(d: Database) {
  const now = Date.now();
  let changed = false;
  for (const e of d.exceptions) {
    if (e.status === "approved" && Date.parse(e.expiresAt) <= now) {
      e.status = "expired";
      changed = true;
      for (const f of d.findings.filter((x) => e.findingIds.includes(x.id) && x.status === "risk_accepted")) {
        f.status = "open";
        f.history.push({ at: e.expiresAt, by: "system", type: "exception", text: `Risk exception ${e.id} expired. Finding returned to Open.` });
      }
      d.auditLog.unshift({ id: `LOG-${String((d.counters.LOG = (d.counters.LOG ?? 0) + 1)).padStart(6, "0")}`, tenantId: e.tenantId, at: new Date().toISOString(), actorId: "system", action: "exception.expired", entity: e.id, summary: `Risk exception ${e.id} expired.` });
    }
  }
  if (changed) schedulePersist();
}

/** Replace the whole workspace with freshly generated records. */
export function resetWorkspace() {
  db = generateSeed(new Date());
  persistNow();
  emit();
}

/** Restore the default records for the seeded organizations, keeping people and organizations created here. */
export function restoreDefaultRecords() {
  const current = getDb();
  const fresh = generateSeed(new Date());
  const seededTenantIds = new Set(fresh.tenants.map((t) => t.id));
  const extraTenants = current.tenants.filter((t) => !seededTenantIds.has(t.id));
  const extraUsers = current.users.filter((u) => !fresh.users.some((f) => f.email === u.email));
  const keep = <T extends { tenantId: string }>(arr: T[]) => arr.filter((x) => !seededTenantIds.has(x.tenantId));
  db = {
    ...fresh,
    counters: Object.fromEntries(Object.keys({ ...fresh.counters, ...current.counters }).map((k) => [k, Math.max(fresh.counters[k] ?? 0, current.counters[k] ?? 0)])),
    tenants: [...fresh.tenants, ...extraTenants],
    users: [...fresh.users, ...extraUsers],
    accounts: [...fresh.accounts, ...keep(current.accounts)],
    resources: [...fresh.resources, ...keep(current.resources)],
    scans: [...fresh.scans, ...keep(current.scans)],
    findings: [...fresh.findings, ...keep(current.findings)],
    remediations: [...keep(current.remediations)],
    exceptions: [...fresh.exceptions, ...keep(current.exceptions)],
    evidence: [...fresh.evidence, ...keep(current.evidence)],
    packages: [...fresh.packages, ...keep(current.packages)],
    auditLog: [...fresh.auditLog, ...keep(current.auditLog)],
    notifications: [...fresh.notifications, ...keep(current.notifications)],
    settings: [...fresh.settings, ...keep(current.settings)],
    reports: [...keep(current.reports)],
    disabledChecks: { ...current.disabledChecks, ...fresh.disabledChecks },
  };
  persistNow();
  emit();
}
