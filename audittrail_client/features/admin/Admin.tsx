"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Avatar, Badge, Button, Callout, Card, CardHeader, ErrorState, Field, Input, LoadMore, Mono, PageSkeleton, Segmented, Select, Toggle, cx } from "@/components/ui";
import { ConfirmDialog, Modal, useToast } from "@/components/ui/overlays";
import { Icon } from "@/components/icons/Icon";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { useAction } from "@/hooks/useAction";
import { useUnsavedGuard } from "@/hooks/useForms";
import { ROLE_DESC, ROLE_LABEL, ROLES } from "@/lib/permissions";
import { activityApi, meApi, notificationsApi, passwordRules, settingsApi, usersApi } from "@/services/api";
import { PasswordRules } from "@/features/auth/AuthLayout";
import { copyText } from "@/utils/export";
import { fmtDateTime, fmtRelative, isoDay } from "@/utils/format";
import type { AuditLogEntry, FrameworkKey, Role, TenantSettings } from "@/types";

// ---------------------------------------------------------------- activity
type LRow = AuditLogEntry & { actorName: string };
export function ActivityPage() {
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["activity"], (page, size) => activityApi.list(page, size));
  const [area, setArea] = useState("");
  const [actor, setActor] = useState("");
  const rows = useMemo(() => (data?.data ?? []).filter((l) => (!area || l.action.startsWith(area + ".")) && (!actor || l.actorId === actor)), [data, area, actor]);
  const actors = useMemo(() => [...new Map((data?.data ?? []).map((l) => [l.actorId, l.actorName])).entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)), [data]);
  const cols = useMemo<Col<LRow>[]>(() => [
    { id: "at", accessorKey: "at", header: "When", cell: ({ row }) => <span className="flex flex-col"><span>{fmtDateTime(row.original.at)}</span><span className="text-[12px] text-ink-500">{fmtRelative(row.original.at)}</span></span> },
    { id: "actorName", accessorKey: "actorName", header: "Who" },
    { id: "action", accessorKey: "action", header: "Action", cell: ({ row }) => <Mono className="text-[12px]">{row.original.action}</Mono> },
    { id: "entity", accessorKey: "entity", header: "Record", cell: ({ row }) => <Mono>{row.original.entity}</Mono> },
    { id: "summary", accessorKey: "summary", header: "Summary" },
  ], []);
  return (
    <PageTransition>
      <PageHeader title="Activity" description="An append-only history of every change in this organization: who did what, to which record, and when." crop="activity" />
      {error && !data ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Card>
          <DataTable caption="Activity log" data={rows} columns={cols} getRowId={(r) => r.id} loading={loading && !data} searchPlaceholder="Search activity" pageSize={10} initialSort={[{ id: "at", desc: true }]}
            toolbar={<>
              <FilterSelect label="Area" value={area} onChange={setArea} options={["finding", "scan", "account", "remediation", "exception", "evidence", "package", "report", "user", "settings", "check"].map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))} />
              <FilterSelect label="Person" value={actor} onChange={setActor} options={actors} />
            </>}
            csv={{ fileName: `activity-${isoDay()}.csv`, headers: ["ID", "Time", "Actor", "Action", "Record", "Summary"], row: (l) => [l.id, l.at, l.actorName, l.action, l.entity, l.summary] }} />
          <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
        </Card>
      )}
    </PageTransition>
  );
}

// ---------------------------------------------------------------- notifications
export function NotificationsPage() {
  const { data, loading, error, refetch } = useQuery(["notifications"], () => notificationsApi.list());
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const items = (data?.data ?? []).filter((n) => filter === "all" || !n.read);
  if (loading && !data) return <PageSkeleton variant="list" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  return (
    <PageTransition>
      <PageHeader title="Notifications" description="Assignments, approvals, scan results and shared packages for you in this organization." crop="activity"
        actions={<><Segmented label="Show" value={filter} onChange={setFilter} options={[{ id: "all", label: "All" }, { id: "unread", label: "Unread" }]} /><Button icon="check-sm" onClick={() => notificationsApi.markAllRead()} disabled={!data?.data.some((n) => !n.read)}>Mark all read</Button></>} />
      <Card>
        <ul className="divide-y divide-line">
          {items.length === 0 && <li className="px-5 py-10 text-center text-sm text-ink-500">{filter === "unread" ? "No unread notifications." : "No notifications yet."}</li>}
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={async () => { await notificationsApi.markRead(n.id); if (n.href) router.push(n.href); }} className="flex w-full items-start gap-3 px-5 py-3.5 text-left hover:bg-canvas">
                <span className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-line-strong" : "bg-primary")} aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</span><span className="block text-[13px] text-ink-700">{n.body}</span></span>
                <span className="shrink-0 text-[12px] text-ink-500">{fmtRelative(n.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </PageTransition>
  );
}

// ---------------------------------------------------------------- users
type URow = { id: string; name: string; email: string; title: string; status: string; lastActiveAt?: string; role: Role; auditorFirm?: string; isSelf: boolean };
export function UsersPage() {
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["users"], (page, size) => usersApi.list(page, size));
  const { run, pending } = useAction();
  const { push } = useToast();
  const [invite, setInvite] = useState(false);
  const [form, setForm] = useState({ email: "", name: "", role: "security_engineer" as Role });
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState("");
  const [deactivate, setDeactivate] = useState<URow | null>(null);
  const rows = useMemo(() => (data?.data ?? []).filter((u) => !roleFilter || u.role === roleFilter), [data, roleFilter]);
  const cols = useMemo<Col<URow>[]>(() => [
    { id: "name", accessorKey: "name", header: "Person", cell: ({ row }) => <span className="flex items-center gap-3"><Avatar name={row.original.name} size={30} /><span className="flex flex-col"><span className="font-medium">{row.original.name}{row.original.isSelf && <span className="text-ink-500"> (you)</span>}</span><span className="text-[12px] text-ink-500">{row.original.email}</span></span></span> },
    { id: "role", accessorKey: "role", header: "Role", cell: ({ row }) => row.original.isSelf || row.original.status !== "active" ? ROLE_LABEL[row.original.role] : (
      <Select aria-label={`Role for ${row.original.name}`} value={row.original.role} className="h-8 w-[190px]" onChange={(e) => run(() => usersApi.update(row.original.id, { role: e.target.value as Role }), { success: `${row.original.name} is now ${ROLE_LABEL[e.target.value as Role]}` })}>
        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </Select>) },
    { id: "status", accessorKey: "status", header: "Status", cell: ({ row }) => <Badge tone={row.original.status === "active" ? "success" : row.original.status === "invited" ? "info" : "neutral"} icon={row.original.status === "active" ? "check-circle" : row.original.status === "invited" ? "mail" : "ban"}>{row.original.status === "active" ? "Active" : row.original.status === "invited" ? "Invited" : "Deactivated"}</Badge> },
    { id: "lastActiveAt", accessorFn: (r) => r.lastActiveAt ?? "", header: "Last active", cell: ({ row }) => fmtRelative(row.original.lastActiveAt) },
    { id: "actions", header: "", enableSorting: false, enableHiding: false, cell: ({ row }) => row.original.isSelf ? null : row.original.status === "deactivated"
      ? <Button size="sm" variant="ghost" onClick={() => run(() => usersApi.update(row.original.id, { status: "active" }), { success: `${row.original.name} reactivated` })}>Reactivate</Button>
      : row.original.status === "invited" ? null
      : <Button size="sm" variant="ghost" onClick={() => setDeactivate(row.original)}>Deactivate</Button> },
  ], [run, push]);
  const submitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setFieldErr("Enter a valid email."); return; }
    setFieldErr(null);
    const r = await run(() => usersApi.invite(form), { success: (x) => x.data.addedExisting ? `${x.data.email} added to this organization` : `Invitation email sent to ${x.data.email}`, onFieldErrors: (f) => setFieldErr(f.email ?? null) });
    if (r) { setLink(r.data.inviteLink ? `${location.origin}${r.data.inviteLink}` : null); setForm({ email: "", name: "", role: form.role }); setInvite(false); }
  };
  return (
    <PageTransition>
      <PageHeader title="Users" description="Everyone with access to this organization and the role that decides what they can do." crop="settings" actions={<Button variant="primary" icon="plus" onClick={() => { setInvite(true); setLink(null); }}>Invite person</Button>} />
      {error && !data ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Card>
          <DataTable caption="Users" data={rows} columns={cols} getRowId={(r) => r.id} loading={loading && !data} searchPlaceholder="Search people" initialSort={[{ id: "name", desc: false }]}
            toolbar={<FilterSelect label="Role" value={roleFilter} onChange={setRoleFilter} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />}
            csv={{ fileName: `users-${isoDay()}.csv`, headers: ["Name", "Email", "Role", "Status", "Last active"], row: (u) => [u.name, u.email, ROLE_LABEL[u.role], u.status, u.lastActiveAt ?? ""] }} />
          <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
        </Card>
      )}
      <Card className="mt-5"><CardHeader title="Roles" subtitle="What each role can do" />
        <dl className="grid gap-3 px-5 pb-5 md:grid-cols-2 xl:grid-cols-3">{ROLES.map((r) => <div key={r} className="rounded-[10px] border border-line p-3"><dt className="text-sm font-semibold">{ROLE_LABEL[r]}</dt><dd className="text-[13px] text-ink-700">{ROLE_DESC[r]}</dd></div>)}</dl>
      </Card>
      <Modal open={invite} onClose={() => setInvite(false)} title="Invite a person" description="They set their own password from the invitation link."
        footer={link ? <Button variant="primary" onClick={() => setInvite(false)}>Done</Button> : <><Button onClick={() => setInvite(false)}>Cancel</Button><Button variant="primary" loading={pending} onClick={submitInvite}>Create invitation</Button></>}>
        {link ? (
          <div className="flex flex-col gap-3">
            <Callout tone="success" title="Invitation ready">Share this link with them. It opens account creation with their email filled in.</Callout>
            <div className="flex gap-2"><Input readOnly value={link} aria-label="Invitation link" className="font-mono text-[12px]" /><Button icon="copy" onClick={async () => { await copyText(link); push({ tone: "success", title: "Link copied" }); }}>Copy</Button></div>
          </div>
        ) : (
          <form onSubmit={submitInvite} noValidate className="flex flex-col gap-4">
            <Field label="Email" htmlFor="iemail" error={fieldErr ?? undefined} required><Input id="iemail" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} invalid={Boolean(fieldErr)} describedBy={fieldErr ? "iemail-error" : undefined} data-autofocus /></Field>
            <Field label="Name" htmlFor="iname"><Input id="iname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Role" htmlFor="irole" hint={ROLE_DESC[form.role]}><Select id="irole" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
          </form>
        )}
      </Modal>
      <ConfirmDialog open={Boolean(deactivate)} onClose={() => setDeactivate(null)} tone="danger" title={`Deactivate ${deactivate?.name}?`} confirmLabel="Deactivate" loading={pending}
        body="They can no longer sign in. Their history and assigned findings are kept; reassign open findings separately." onConfirm={async () => { await run(() => usersApi.update(deactivate!.id, { status: "deactivated" }), { success: `${deactivate!.name} deactivated` }); setDeactivate(null); }} />
    </PageTransition>
  );
}

// ---------------------------------------------------------------- settings
const FW_OPTIONS: { key: FrameworkKey; label: string }[] = [{ key: "SOC2", label: "SOC 2" }, { key: "ISO27001", label: "ISO 27001" }, { key: "CIS-AWS", label: "CIS AWS" }, { key: "CIS-AZ", label: "CIS Azure" }, { key: "CIS-GCP", label: "CIS GCP" }];
export function SettingsPage() {
  const router = useRouter();
  const { data, loading, error, refetch } = useQuery(["settings"], () => settingsApi.get());
  const { run, pending } = useAction();
  const [s, setS] = useState<TenantSettings | null>(null);
  const [org, setOrg] = useState<{ name: string; industry: string; frameworks: FrameworkKey[] } | null>(null);
  const [confirm, setConfirm] = useState<"reset" | "restore" | null>(null);
  useEffect(() => { if (data) { setS(data.data.settings); setOrg({ name: data.data.tenant.name, industry: data.data.tenant.industry, frameworks: data.data.tenant.frameworks }); } }, [data]);
  const dirty = Boolean(data && s && org && (JSON.stringify(s) !== JSON.stringify(data.data.settings) || org.name !== data.data.tenant.name || org.industry !== data.data.tenant.industry || org.frameworks.join() !== data.data.tenant.frameworks.join()));
  const { dialog } = useUnsavedGuard(dirty);
  if (loading && !data) return <PageSkeleton variant="form" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!s || !org) return null;
  const save = () => { const { tenantId: _t, ...rest } = s; void _t; return run(() => settingsApi.update({ ...rest, tenant: org }), { success: "Settings saved" }); };
  return (
    <PageTransition>
      <PageHeader title="Settings" description="Organization profile, remediation SLAs, evidence freshness, scanning and notifications." crop="settings"
        actions={<><Button variant="primary" icon="check-sm" disabled={!dirty} loading={pending} onClick={save}>Save changes</Button>{dirty && <Button onClick={() => { setS(data!.data.settings); setOrg({ name: data!.data.tenant.name, industry: data!.data.tenant.industry, frameworks: data!.data.tenant.frameworks }); }}>Discard</Button>}</>} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-[16px] font-semibold">Organization</h2>
          <Field label="Name" htmlFor="oname"><Input id="oname" value={org.name} onChange={(e) => setOrg({ ...org, name: e.target.value })} /></Field>
          <Field label="Industry" htmlFor="oind"><Input id="oind" value={org.industry} onChange={(e) => setOrg({ ...org, industry: e.target.value })} /></Field>
          <fieldset><legend className="mb-2 text-[13px] font-medium">Frameworks in scope</legend>
            <div className="flex flex-wrap gap-2">{FW_OPTIONS.map((f) => { const on = org.frameworks.includes(f.key); return (
              <label key={f.key} className={cx("flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-[13px]", on ? "border-primary bg-brand-50 text-accent-text" : "border-line-strong")}>
                <input type="checkbox" className="h-3.5 w-3.5 accent-[rgb(var(--primary))]" checked={on} onChange={() => setOrg({ ...org, frameworks: on ? org.frameworks.filter((x) => x !== f.key) : [...org.frameworks, f.key] })} />{f.label}</label>); })}</div>
          </fieldset>
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-[16px] font-semibold">Remediation SLA (days to fix)</h2>
          <p className="text-[13px] text-ink-700">Due date = first seen + the days for the finding's severity. Changing this recalculates every open finding's due date.</p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {(["critical", "high", "medium", "low"] as const).map((k) => <Field key={k} label={k[0].toUpperCase() + k.slice(1)} htmlFor={`sla-${k}`}><Input id={`sla-${k}`} type="number" min={1} max={365} value={s.sla[k]} onChange={(e) => setS({ ...s, sla: { ...s.sla, [k]: Number(e.target.value) } })} /></Field>)}
          </div>
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-[16px] font-semibold">Evidence and scanning</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Automated evidence stays current for (days)" htmlFor="af"><Input id="af" type="number" min={1} max={365} value={s.automatedFreshnessDays} onChange={(e) => setS({ ...s, automatedFreshnessDays: Number(e.target.value) })} /></Field>
            <Field label="Manual evidence stays current for (days)" htmlFor="mf"><Input id="mf" type="number" min={30} max={730} value={s.manualFreshnessDays} onChange={(e) => setS({ ...s, manualFreshnessDays: Number(e.target.value) })} /></Field>
            <Field label="Minutes saved per automated item" htmlFor="mpi" hint="Used for the Estimated analyst hours saved figure."><Input id="mpi" type="number" min={1} max={240} value={s.minutesPerEvidenceItem} onChange={(e) => setS({ ...s, minutesPerEvidenceItem: Number(e.target.value) })} /></Field>
            <Field label="Default scan schedule" htmlFor="dsc"><Select id="dsc" value={s.defaultScanCadenceHours} onChange={(e) => setS({ ...s, defaultScanCadenceHours: Number(e.target.value) })}><option value={6}>Every 6 hours</option><option value={12}>Every 12 hours</option><option value={24}>Daily</option></Select></Field>
          </div>
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-[16px] font-semibold">Notifications and security</h2>
          <Toggle label="New critical findings" checked={s.notifyOn.critical} onChange={(v) => setS({ ...s, notifyOn: { ...s.notifyOn, critical: v } })} />
          <Toggle label="Exception requests and decisions" checked={s.notifyOn.exceptions} onChange={(v) => setS({ ...s, notifyOn: { ...s.notifyOn, exceptions: v } })} />
          <Toggle label="Scan results" checked={s.notifyOn.scans} onChange={(v) => setS({ ...s, notifyOn: { ...s.notifyOn, scans: v } })} />
          <Toggle label="Stale evidence" checked={s.notifyOn.evidence} onChange={(v) => setS({ ...s, notifyOn: { ...s.notifyOn, evidence: v } })} />
          <Field label="Sign out after inactivity (minutes)" htmlFor="sto"><Select id="sto" value={s.sessionTimeoutMinutes} onChange={(e) => setS({ ...s, sessionTimeoutMinutes: Number(e.target.value) })}>{[1, 15, 30, 60, 240, 480].map((m) => <option key={m} value={m}>{m === 1 ? "1 minute" : m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? "s" : ""}`}</option>)}</Select></Field>
        </Card>
      </div>
      <Card className="mt-5 border-danger-600/40 p-5">
        <h2 className="flex items-center gap-2 text-[16px] font-semibold text-danger-700"><Icon name="alert" size={18} />Workspace data</h2>
        <p className="mt-1 text-sm text-ink-700">These actions affect every organization in this browser workspace and are recorded where possible.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button icon="refresh" onClick={() => setConfirm("restore")}>Restore default records</Button>
          <Button variant="danger" icon="trash" onClick={() => setConfirm("reset")}>Reset workspace data</Button>
        </div>
      </Card>
      <ConfirmDialog open={confirm === "restore"} onClose={() => setConfirm(null)} title="Restore default records?" confirmLabel="Restore records" loading={pending}
        body="Accounts, findings, evidence, packages and history for Lumenpath Payments and Corvane Freight Systems return to their original state. People and organizations you created are kept."
        onConfirm={async () => { const r = await run(() => settingsApi.restoreDefaults(), { success: "Default records restored" }); setConfirm(null); if (r?.data.signedOut) router.push("/sign-in"); }} />
      <ConfirmDialog open={confirm === "reset"} onClose={() => setConfirm(null)} tone="danger" title="Reset all workspace data?" confirmLabel="Reset and sign out" requireText="RESET" loading={pending}
        body="Everything in this workspace is replaced with the original records, including people and organizations created here. You'll be signed out."
        onConfirm={async () => { await run(() => settingsApi.resetWorkspace(), { success: "Workspace data reset" }); setConfirm(null); router.push("/sign-in"); }} />
      {dialog}
    </PageTransition>
  );
}

// ---------------------------------------------------------------- profile
export function ProfilePage() {
  const { user, theme, setTheme, reduceMotion, setReduceMotion, role, tenant } = useApp();
  const { run, pending } = useAction();
  const [name, setName] = useState(user?.name ?? "");
  const [title, setTitle] = useState(user?.title ?? "");
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwErr, setPwErr] = useState<Record<string, string>>({});
  useEffect(() => { setName(user?.name ?? ""); setTitle(user?.title ?? ""); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!user) return null;
  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!pw.current) errs.current = "Enter your current password.";
    if (passwordRules(pw.next).some((r) => !r.ok)) errs.next = "New password doesn't meet every rule.";
    if (pw.next !== pw.confirm) errs.confirm = "Passwords don't match.";
    setPwErr(errs);
    if (Object.keys(errs).length) return;
    const r = await run(() => meApi.changePassword(pw.current, pw.next), { success: "Password changed", onFieldErrors: setPwErr });
    if (r) setPw({ current: "", next: "", confirm: "" });
  };
  return (
    <PageTransition>
      <PageHeader title="Profile and preferences" description={`${user.email} · ${role ? ROLE_LABEL[role] : ""} in ${tenant?.name}`} crop="settings" />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-[16px] font-semibold">Profile</h2>
          <Field label="Full name" htmlFor="pname"><Input id="pname" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Job title" htmlFor="ptitle"><Input id="ptitle" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <div><Button variant="primary" loading={pending} disabled={name === user.name && title === user.title} onClick={() => run(() => meApi.update({ name, title }), { success: "Profile saved" })}>Save profile</Button></div>
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-[16px] font-semibold">Appearance</h2>
          <div><p className="mb-2 text-[13px] font-medium">Theme</p><Segmented label="Theme" value={theme} onChange={(t) => { setTheme(t); void meApi.update({ theme: t }); }} options={[{ id: "light", label: "Light", icon: "sun" }, { id: "dark", label: "Dark", icon: "moon" }, { id: "system", label: "System", icon: "monitor" }]} /></div>
          <Toggle label="Reduce motion" description="Turns off page transitions, count-ups, chart animation and the ambient loops in illustrations." checked={reduceMotion} onChange={(v) => { setReduceMotion(v); void meApi.update({ reduceMotion: v }); }} />
        </Card>
        <Card className="p-5 xl:col-span-2">
          <h2 className="mb-4 text-[16px] font-semibold">Change password</h2>
          <form onSubmit={changePw} noValidate className="grid max-w-3xl gap-4 md:grid-cols-3">
            <Field label="Current password" htmlFor="cur" error={pwErr.current}><Input id="cur" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} invalid={Boolean(pwErr.current)} describedBy={pwErr.current ? "cur-error" : undefined} /></Field>
            <Field label="New password" htmlFor="nxt" error={pwErr.next}><Input id="nxt" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} invalid={Boolean(pwErr.next)} describedBy="nxt-rules" /></Field>
            <Field label="Confirm new password" htmlFor="cnf" error={pwErr.confirm}><Input id="cnf" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} invalid={Boolean(pwErr.confirm)} describedBy={pwErr.confirm ? "cnf-error" : undefined} /></Field>
            <div id="nxt-rules" className="md:col-span-3"><PasswordRules rules={passwordRules(pw.next)} /></div>
            <div className="md:col-span-3"><Button type="submit" loading={pending}>Change password</Button></div>
          </form>
        </Card>
      </div>
      <p className="mt-5 text-[13px] text-ink-500">Need a different role? Ask a workspace owner. <Link href="/notifications">View your notifications</Link></p>
    </PageTransition>
  );
}
