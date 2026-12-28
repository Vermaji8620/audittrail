"use client";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import { LogoMark, Wordmark } from "@/components/brand/Logo";
import { LedgerBackground } from "@/components/brand/LedgerBackground";
import { Avatar, Badge, Button, IconButton, Kbd, Select, cx } from "@/components/ui";
import { Menu, Modal, useToast } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { NAV, SEGMENT_LABEL } from "./nav";
import { canOpen, ROLE_LABEL, ROLES } from "@/lib/permissions";
import { authApi, meApi, notificationsApi } from "@/services/api";
import { useQuery } from "@/hooks/useApi";
import { monthPeriod } from "@/lib/engine";
import { fmtRelative } from "@/utils/format";
import { CommandPalette } from "./CommandPalette";

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const { viewingAs, tenants, switchOrganization } = useApp();
  const { push } = useToast();

  useEffect(() => { try { setCollapsed(localStorage.getItem("audittrail.sidebar") === "collapsed"); } catch { /* ignore */ } }, []);
  const toggleCollapsed = () => setCollapsed((c) => { try { localStorage.setItem("audittrail.sidebar", c ? "open" : "collapsed"); } catch { /* ignore */ } return !c; });
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  useEffect(() => { if (switchingTo?.startsWith("/") && pathname === switchingTo) setSwitchingTo(null); }, [pathname, switchingTo]);

  const switchTenant = async (id: string) => {
    setSwitchingTo("switching");
    try {
      const nextRole = await switchOrganization(id);
      const destination = nextRole === "auditor" ? "/audits" : nextRole === "cloud_engineer" ? "/findings" : "/dashboard";
      if (pathname === destination) setSwitchingTo(null);
      else { setSwitchingTo(destination); router.replace(destination); }
      push({ tone: "success", title: `Switched to ${tenants.find((t) => t.id === id)?.name}` });
    } catch {
      setSwitchingTo(null);
      push({ tone: "error", title: "Couldn't switch organization" });
    }
  };

  // scan workers run in the browser in this build

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      if (e.key === "?" && !(e.target as HTMLElement).closest("input,textarea,select,[contenteditable]")) { setHelpOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (switchingTo) return (
    <div className="grid min-h-screen place-items-center bg-canvas px-6" role="status" aria-live="polite">
      <div className="text-center">
        <LogoMark size={36} />
        <p className="mt-4 text-sm font-medium text-ink-700">Switching organization…</p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-popover">Skip to content</a>
      <aside className={cx("hidden shrink-0 border-r border-line bg-surface transition-[width] duration-300 ease-out lg:block print:hidden", collapsed ? "w-[72px]" : "w-[252px]")}>
        <div className="sticky top-0 h-screen"><Sidebar collapsed={collapsed} onToggle={toggleCollapsed} onSwitchTenant={switchTenant} /></div>
      </aside>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-[60] lg:hidden">
            <motion.div className="absolute inset-0 bg-ink-900/40 dark:bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside role="dialog" aria-modal="true" aria-label="Navigation" className="absolute left-0 top-0 h-full w-[280px] border-r border-line bg-surface shadow-popover"
              initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
              <Sidebar collapsed={false} onClose={() => setMobileOpen(false)} onSwitchTenant={switchTenant} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setMobileOpen(true)} onSearch={() => setPaletteOpen(true)} onHelp={() => setHelpOpen(true)} />
        {viewingAs && <ViewAsBanner />}
        <main id="main" className="relative min-w-0 flex-1">
          <LedgerBackground />
          <div className="relative mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</div>
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

function Sidebar({ collapsed, onToggle, onClose, onSwitchTenant }: { collapsed: boolean; onToggle?: () => void; onClose?: () => void; onSwitchTenant: (id: string) => void }) {
  const pathname = usePathname();
  const { role, tenant, tenants } = useApp();
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => canOpen(role, i.href)) })).filter((g) => g.items.length);
  return (
    <nav aria-label="Main" className="flex h-full flex-col">
      <div className={cx("flex items-center gap-2 px-4 pb-3 pt-4", collapsed && "justify-center px-2")}>
        <Link href={role === "auditor" ? "/audits" : "/dashboard"} className="flex items-center gap-2.5 no-underline" aria-label="AuditTrail home">
          <LogoMark size={30} />
          {!collapsed && <Wordmark className="text-[18px]" />}
        </Link>
        {onClose && <IconButton icon="x" label="Close navigation" size={32} className="ml-auto" onClick={onClose} />}
      </div>
      <div className={cx("px-3 pb-2", collapsed && "px-2")}>
        <Menu label="Switch organization" align="start" width={260}
          items={tenants.map((t) => ({ label: t.name, checked: t.id === tenant?.id, onSelect: () => t.id !== tenant?.id && onSwitchTenant(t.id) }))}
          trigger={({ toggle, ref, props }) => (
            <button ref={ref} type="button" onClick={toggle} {...props} title={tenant?.name} aria-label={`Organization: ${tenant?.name}. Switch organization`}
              className={cx("flex w-full items-center gap-2.5 rounded-[10px] border border-line bg-canvas p-2 text-left transition-colors hover:border-line-strong", collapsed && "justify-center p-1.5")}>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-secondary-100 text-[12px] font-bold text-ink-900 dark:bg-secondary-200">{tenant?.initials}</span>
              {!collapsed && (<span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-ink-900">{tenant?.name}</span><span className="block truncate text-[12px] text-ink-500">{role ? ROLE_LABEL[role] : ""}</span></span>)}
              {!collapsed && <Icon name="chevron-down" size={16} className="text-ink-500" />}
            </button>
          )} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {groups.map((g) => (
          <div key={g.group} className="mt-3">
            {!collapsed ? <div className="px-3 pb-1 text-[12px] font-semibold uppercase tracking-wider text-ink-500">{g.group}</div> : <div className="mx-3 mb-2 border-t border-line" aria-hidden="true" />}
            <ul className="flex flex-col gap-0.5">
              {g.items.map((it) => {
                const active = pathname === it.href || pathname.startsWith(it.href + "/");
                return (
                  <li key={it.href} className="relative">
                    {active && <motion.span layoutId={onClose ? "nav-active-m" : "nav-active"} className="absolute inset-0 rounded-[9px] bg-brand-50" transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} />}
                    {active && <motion.span layoutId={onClose ? "nav-bar-m" : "nav-bar"} className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-primary" transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} />}
                    <Link href={it.href} aria-current={active ? "page" : undefined} title={collapsed ? it.label : undefined}
                      className={cx("relative flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-sm no-underline transition-colors", active ? "font-semibold text-accent-text" : "text-ink-700 hover:bg-canvas hover:text-ink-900", collapsed && "justify-center px-2")}>
                      <Icon name={it.icon} size={18} />
                      {collapsed ? <span className="sr-only">{it.label}</span> : <span className="truncate">{it.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {onToggle && (
        <div className="border-t border-line p-3">
          <button type="button" onClick={onToggle} aria-expanded={!collapsed} className={cx("flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-[13px] text-ink-500 hover:bg-canvas hover:text-ink-900", collapsed && "justify-center px-2")}>
            <Icon name="sidebar" size={18} />{collapsed ? <span className="sr-only">Expand sidebar</span> : "Collapse sidebar"}
          </button>
        </div>
      )}
    </nav>
  );
}

function Header({ onMenu, onSearch, onHelp }: { onMenu: () => void; onSearch: () => void; onHelp: () => void }) {
  const pathname = usePathname();
  const { tenant, period, periods, setPeriod, role } = useApp();
  const segs = pathname.split("/").filter(Boolean);
  // "controls" is a path segment without a page of its own, so it isn't shown as a crumb
  const crumbs = segs.map((s, i) => ({ seg: s, label: SEGMENT_LABEL[s] ?? decodeURIComponent(s).replace(/^[A-Z0-9-]+:/, ""), href: "/" + segs.slice(0, i + 1).join("/") })).filter((c) => c.seg !== "controls");
  return (
    <header className="sticky top-0 z-40 flex flex-wrap items-center gap-2 border-b border-line bg-surface/95 px-3 py-2.5 backdrop-blur sm:px-5 print:hidden">
      <IconButton icon="menu" label="Open navigation" className="lg:hidden" onClick={onMenu} />
      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm text-ink-500 md:flex">
        <span className="truncate">{tenant?.name}</span>
        {crumbs.map((c, i) => (
          <span key={c.href} className="flex min-w-0 items-center gap-1.5">
            <Icon name="chevron" size={14} className="opacity-60" />
            {i === crumbs.length - 1 ? <span aria-current="page" className="truncate font-medium text-ink-900">{c.label}</span> : <Link href={c.href} className="truncate text-ink-500 no-underline hover:text-ink-900">{c.label}</Link>}
          </span>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <button type="button" onClick={onSearch} aria-label="Search records and pages" className="flex h-9 items-center gap-2 rounded-[9px] border border-line bg-canvas px-2.5 text-[13px] text-ink-500 transition-colors hover:border-line-strong sm:w-64">
          <Icon name="search" size={16} /><span className="hidden flex-1 truncate whitespace-nowrap text-left sm:inline">Search</span><span className="hidden sm:inline"><Kbd>Ctrl K</Kbd></span>
        </button>
        {role !== "auditor" && periods.length > 0 && (
          <div className="hidden w-[170px] sm:block">
            <Select aria-label="Reporting period" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {periods.map((p) => <option key={p} value={p}>{monthPeriod(p).label}</option>)}
            </Select>
          </div>
        )}
        <Notifications />
        <ThemeMenu />
        <IconButton icon="help" label="Help and shortcuts" className="hidden sm:inline-grid" onClick={onHelp} />
        <AccountMenu />
      </div>
      {role !== "auditor" && periods.length > 0 && (
        <div className="w-full sm:hidden">
          <Select aria-label="Reporting period" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periods.map((p) => <option key={p} value={p}>{monthPeriod(p).label}</option>)}
          </Select>
        </div>
      )}
    </header>
  );
}

function Notifications() {
  const { tenant, user, role } = useApp();
  const { data } = useQuery(["notifications", tenant?.id, user?.id, role], () => notificationsApi.list());
  const items = data?.data ?? [];
  const unread = items.filter((n) => !n.read).length;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const openItem = async (id: string, href?: string) => { await notificationsApi.markRead(id); setOpen(false); if (href) router.push(href); };
  return (
    <div className="relative" ref={ref}>
      <IconButton icon="bell" label={`Notifications${unread ? `, ${unread} unread` : ""}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)} />
      {unread > 0 && <span aria-hidden="true" className="tnum pointer-events-none absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger-700 px-1 text-[11px] font-bold text-white dark:bg-danger-600 dark:text-canvas">{unread > 9 ? "9+" : unread}</span>}
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label="Notifications" className="notification-popover absolute right-0 top-[calc(100%+6px)] z-[70] w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-xl border border-line bg-surface shadow-popover"
            initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }}>
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold">Notifications</h2>
              {unread > 0 && <Badge tone="brand">{unread} unread</Badge>}
              <button type="button" className="ml-auto text-[13px] font-medium text-accent-text hover:underline disabled:opacity-50" disabled={!unread} onClick={() => notificationsApi.markAllRead()}>Mark all read</button>
            </div>
            <ul className="max-h-[420px] overflow-y-auto">
              {items.length === 0 && <li className="px-4 py-8 text-center text-sm text-ink-500">You're all caught up.</li>}
              {items.slice(0, 12).map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => openItem(n.id, n.href)} className="flex w-full gap-3 border-b border-line px-4 py-3 text-left transition-colors hover:bg-canvas">
                    <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink-900">{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</span>
                      <span className="block truncate text-[13px] text-ink-500">{n.body}</span>
                      <span className="block text-[12px] text-ink-500">{fmtRelative(n.at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Link href="/notifications" onClick={() => setOpen(false)} className="block px-4 py-2.5 text-center text-[13px] font-medium text-accent-text no-underline hover:bg-canvas">View all notifications</Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ThemeMenu() {
  const { theme, setTheme, resolvedTheme } = useApp();
  return (
    <Menu label="Theme" width={180}
      items={[
        { label: "Light", icon: "sun", checked: theme === "light", onSelect: () => setTheme("light") },
        { label: "Dark", icon: "moon", checked: theme === "dark", onSelect: () => setTheme("dark") },
        { label: "System", icon: "monitor", checked: theme === "system", onSelect: () => setTheme("system") },
      ]}
      trigger={({ toggle, ref, props }) => <IconButton ref={ref} icon={resolvedTheme === "dark" ? "moon" : "sun"} label={`Theme: ${theme}`} onClick={toggle} {...props} />} />
  );
}

function AccountMenu() {
  const { user, memberRole, viewingAs } = useApp();
  const router = useRouter();
  const { push } = useToast();
  const signOut = useCallback(async () => { await authApi.signOut(); router.push("/sign-in"); }, [router]);
  const viewAs = async (r: (typeof ROLES)[number] | null) => {
    try { await meApi.viewAs(r); push({ tone: "info", title: r ? `Viewing as ${ROLE_LABEL[r]}` : "Back to your own view" }); router.push(r === "auditor" ? "/audits" : "/dashboard"); }
    catch { push({ tone: "error", title: "Couldn't change the view" }); }
  };
  if (!user) return null;
  return (
    <Menu label="Account" width={260}
      header={<div className="border-b border-line px-3 pb-2.5 pt-1.5"><p className="truncate text-sm font-semibold">{user.name}</p><p className="truncate text-[12px] text-ink-500">{user.email}</p></div>}
      items={[
        { label: "Profile and preferences", icon: "users", href: "/profile", onSelect: () => router.push("/profile") },
        ...(memberRole === "owner" ? [
          { label: "", divider: true },
          ...ROLES.filter((r) => r !== "owner").map((r) => ({ label: `View as ${ROLE_LABEL[r]}`, icon: "user-switch" as const, checked: viewingAs === r, onSelect: () => viewAs(viewingAs === r ? null : r) })),
          ...(viewingAs ? [{ label: "Stop viewing as role", icon: "x" as const, onSelect: () => viewAs(null) }] : []),
        ] : []),
        { label: "", divider: true },
        { label: "Sign out", icon: "logout", onSelect: signOut },
      ]}
      trigger={({ toggle, ref, props }) => (
        <button ref={ref} type="button" onClick={toggle} {...props} aria-label={`Account menu for ${user.name}`} className="rounded-full transition-transform active:scale-95"><Avatar name={user.name} size={34} /></button>
      )} />
  );
}

function ViewAsBanner() {
  const { viewingAs } = useApp();
  const router = useRouter();
  if (!viewingAs) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-warning-600/30 bg-warning-50 px-5 py-2 text-sm text-warning-700 print:hidden" role="status">
      <Icon name="eye" size={18} />
      <span className="text-ink-900">You're viewing AuditTrail as a <b>{ROLE_LABEL[viewingAs]}</b>. Actions are limited to what that role can do.</span>
      <Button size="sm" className="ml-auto" onClick={async () => { await meApi.viewAs(null); router.push("/dashboard"); }}>Return to your view</Button>
    </div>
  );
}

function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows: [string, string][] = [["Ctrl / Cmd + K", "Search records and pages"], ["?", "Open this help"], ["Esc", "Close dialogs and menus"], ["Tab / Shift + Tab", "Move between controls"]];
  const terms: [string, string][] = [
    ["Finding", "A failing check result for one resource. It resolves automatically when a later scan passes."],
    ["Remediation applied", "An engineer ran the generated fix. The next scan of that account verifies it."],
    ["Risk accepted", "An approved exception pauses work on the finding until it expires."],
    ["Framework score", "The average, across assessed controls, of the share of each control's checks that pass."],
    ["Evidence coverage", "Controls with current evidence. Automated evidence goes stale after 30 days; manual after a year."],
  ];
  return (
    <Modal open={open} onClose={onClose} title="Help" description="Keyboard shortcuts and how AuditTrail calculates things." size="lg">
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold">Keyboard shortcuts</h3>
          <dl className="flex flex-col gap-2">{rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-3 text-sm"><dt><Kbd>{k}</Kbd></dt><dd className="text-ink-700">{v}</dd></div>)}</dl>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold">Terms</h3>
          <dl className="flex flex-col gap-3">{terms.map(([k, v]) => <div key={k}><dt className="text-sm font-medium">{k}</dt><dd className="text-[13px] text-ink-700">{v}</dd></div>)}</dl>
        </div>
      </div>
    </Modal>
  );
}
