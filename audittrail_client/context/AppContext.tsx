"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Role, Session, Tenant, ThemePref, User } from "@/types";
import { getDb } from "@/services/db";
import { isExpired, onSession, readSession, touchSession, writeSession } from "@/services/session";
import { meApi, reportsApi } from "@/services/api";
import { useDataVersion } from "@/hooks/useApi";
import { availableMonths } from "@/lib/engine";
import { prefetchQuery } from "@/services/queryCache";

interface AppState {
  ready: boolean;
  session: Session | null;
  expired: boolean;
  user?: Omit<User, "password">;
  tenant?: Tenant;
  tenants: Tenant[];
  role?: Role;
  memberRole?: Role;
  viewingAs?: Role;
  switchOrganization: (tenantId: string) => Promise<Role>;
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
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<{ user: Omit<User, "password">; tenants: Tenant[]; role: Role; memberRole: Role } | null>(null);
  const [serverPeriods, setServerPeriods] = useState<Record<string, string[]>>({});
  const switchOrganization = useCallback(async (tenantId: string) => {
    try {
      const switched = await meApi.switchTenant(tenantId);
      const result = await meApi.get();
      const { session: refreshedSession, ...refreshedProfile } = result.data;
      if (refreshedSession.tenantId !== switched.data.tenantId || result.data.role !== switched.data.role) {
        throw new Error("Organization session did not match the selected membership.");
      }
      setProfile(refreshedProfile);
      writeSession({ ...refreshedSession, role: result.data.role });
      return result.data.role;
    } catch (error) {
      writeSession(null);
      setProfile(null);
      throw error;
    }
  }, []);
  useEffect(() => {
    getDb();
    meApi.get().then((result) => {
      const { session, ...rest } = result.data;
      setProfile(rest);
      writeSession({ ...session, role: result.data.role });
    }).catch(() => { writeSession(null); setProfile(null); }).finally(() => { setMounted(true); setAuthReady(true); });
  }, []);
  const session = useSyncExternalStore(onSession, readSessionSnapshot, serverSnapshot);
  const version = useDataVersion();
  useEffect(() => {
    const tenantId = session?.tenantId;
    if (!tenantId || !profile?.role || profile.role === "auditor") return;
    let active = true;
    prefetchQuery(session, ["report-periods", tenantId], () => reportsApi.periods()).then((result) => { if (active) setServerPeriods((current) => ({ ...current, [tenantId]: result.data })); }).catch(() => {});
    return () => { active = false; };
  }, [session?.tenantId, profile?.role]);
  useEffect(() => {
    let active = true;
    if (!session?.tenantId) { setProfile(null); return; }
    if (profile?.user.id === session.userId && profile.tenants.some((t) => t.id === session.tenantId)) return;
    meApi.get().then((result) => { if (active) setProfile(result.data); }).catch(() => {
      if (active) { setProfile(null); writeSession(null); }
    });
    return () => { active = false; };
  }, [session?.userId, session?.tenantId, profile]);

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
    const user = profile?.user;
    const tenants = profile?.tenants ?? [];
    const tenant = tenants.find((t) => t.id === session?.tenantId);
    const periods = serverPeriods[session?.tenantId ?? ""] ?? availableMonths(db);
    return { user, tenant, tenants, role: profile?.role, memberRole: profile?.memberRole, expired: session ? isExpired(session) : false, periods };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, session, profile, version, tick, serverPeriods]);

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
    ready: mounted && authReady && (!session?.tenantId || Boolean(profile?.user.id === session.userId && profile.tenants.some((t) => t.id === session.tenantId))),
    session,
    ...derived,
    viewingAs: session?.viewAsRole && derived.memberRole === "owner" ? session.viewAsRole : undefined,
    switchOrganization,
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
