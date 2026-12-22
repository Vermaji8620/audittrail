"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Role, Session, Tenant, ThemePref, User } from "@/types";
import { getDb } from "@/services/db";
import { isExpired, memberRole, onSession, readSession, sessionRole, touchSession, writeSession } from "@/services/session";
import { useDataVersion } from "@/hooks/useApi";
import { availableMonths } from "@/lib/engine";

interface AppState {
  ready: boolean;
  session: Session | null;
  expired: boolean;
  user?: User;
  tenant?: Tenant;
  tenants: Tenant[];
  role?: Role;
  memberRole?: Role;
  viewingAs?: Role;
  period: string;
  periods: string[];
  setPeriod: (k: string) => void;
  theme: ThemePref;
  resolvedTheme: "light" | "dark";
  setTheme: (t: ThemePref) => void;
  reduceMotion: boolean;
  setReduceMotion: (v: boolean) => void;
}

const Ctx = createContext<AppState | null>(null);
const THEME_KEY = "audittrail.theme";
const MOTION_KEY = "audittrail.reduce-motion";

function readSessionSnapshot() { return readSession(); }
function serverSnapshot() { return null; }

export function AppProvider({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { getDb(); setMounted(true); }, []);
  const session = useSyncExternalStore(onSession, readSessionSnapshot, serverSnapshot);
  const version = useDataVersion();

  // theme
  const [theme, setThemeState] = useState<ThemePref>("system");
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => {
    try { setThemeState((localStorage.getItem(THEME_KEY) as ThemePref) || "system"); } catch { /* ignore */ }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const resolvedTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;
  useEffect(() => {
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
  }, [resolvedTheme]);
  const setTheme = useCallback((t: ThemePref) => {
    setThemeState(t);
    try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
  }, []);

  const [reduceMotion, setReduceMotionState] = useState(false);
  useEffect(() => { try { setReduceMotionState(localStorage.getItem(MOTION_KEY) === "1"); } catch { /* ignore */ } }, []);
  useEffect(() => { document.documentElement.classList.toggle("reduce-motion", reduceMotion); }, [reduceMotion]);
  const setReduceMotion = useCallback((v: boolean) => { setReduceMotionState(v); try { localStorage.setItem(MOTION_KEY, v ? "1" : "0"); } catch { /* ignore */ } }, []);

  // activity keeps the session alive
  useEffect(() => {
    const on = () => touchSession();
    window.addEventListener("pointerdown", on);
    window.addEventListener("keydown", on);
    return () => { window.removeEventListener("pointerdown", on); window.removeEventListener("keydown", on); };
  }, []);
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 20000); return () => clearInterval(t); }, []);

  const derived = useMemo(() => {
    if (!mounted) return { user: undefined, tenant: undefined, tenants: [] as Tenant[], role: undefined, memberRole: undefined, expired: false, periods: [] as string[] };
    const db = getDb();
    const user = session ? db.users.find((u) => u.id === session.userId) : undefined;
    const tenants = user ? db.tenants.filter((t) => user.memberships.some((m) => m.tenantId === t.id)) : [];
    const tenant = session ? db.tenants.find((t) => t.id === session.tenantId) : undefined;
    return { user, tenant, tenants, role: sessionRole(session), memberRole: memberRole(session), expired: session ? isExpired(session) : false, periods: availableMonths(db) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, session, version, tick]);

  // apply the signed-in user's saved preferences once per user
  const [prefUser, setPrefUser] = useState<string | null>(null);
  useEffect(() => {
    if (derived.user && prefUser !== derived.user.id) {
      setPrefUser(derived.user.id);
      if (derived.user.preferences.theme && localStorage.getItem(THEME_KEY) === null) setTheme(derived.user.preferences.theme);
      if (derived.user.preferences.reduceMotion) setReduceMotion(true);
    }
  }, [derived.user, prefUser, setTheme, setReduceMotion]);

  // period per tenant; default to the latest period with data
  const [periodMap, setPeriodMap] = useState<Record<string, string>>({});
  const tenantId = derived.tenant?.id ?? "";
  const period = periodMap[tenantId] && derived.periods.includes(periodMap[tenantId]) ? periodMap[tenantId] : derived.periods[0] ?? "";
  const setPeriod = useCallback((k: string) => setPeriodMap((m) => ({ ...m, [tenantId]: k })), [tenantId]);

  const value: AppState = {
    ready: mounted,
    session,
    ...derived,
    viewingAs: session?.viewAsRole && derived.memberRole === "owner" ? session.viewAsRole : undefined,
    period,
    setPeriod,
    theme,
    resolvedTheme,
    setTheme,
    reduceMotion,
    setReduceMotion,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}

export function clearSession() { writeSession(null); }
