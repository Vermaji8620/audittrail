"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Button, ButtonLink, Callout, Card, CardHeader, DefList, ErrorState, Field, Input, LoadMore, Mono, PageSkeleton, ProviderChip, Segmented, Select, Tabs } from "@/components/ui";
import { ConfirmDialog, useToast } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { useAction } from "@/hooks/useAction";
import { useDraft, useUnsavedGuard } from "@/hooks/useForms";
import { can, canOn } from "@/lib/permissions";
import { accountsApi } from "@/services/api";
import { AccountStatusBadge, ScanStatusBadge } from "@/features/shared/status";
import { RunScanModal } from "@/features/scans/RunScanModal";
import { connectionSnippet, PROVIDER_FIELDS, REGIONS } from "./connect";
import { copyText } from "@/utils/export";
import { fmtDateTime, fmtNum, fmtRelative } from "@/utils/format";
import type { CloudAccount, Provider } from "@/types";

type AccRow = CloudAccount & { ownerName: string; resourceCount: number; openFindings: number };

export function AccountsPage() {
  const { role, user } = useApp();
  const { data, loading, error, refetch } = useQuery(["accounts"], () => accountsApi.list());
  const [provider, setProvider] = useState("");
  const [status, setStatus] = useState("");
  const [scanFor, setScanFor] = useState<string | undefined>();
  const rows = useMemo(() => (data?.data ?? []).filter((a) => (!provider || a.provider === provider) && (!status || a.status === status)), [data, provider, status]);
  const cols = useMemo<Col<AccRow>[]>(() => [
    { id: "name", accessorKey: "name", header: "Account", cell: ({ row }) => <span className="flex flex-col"><span className="font-medium">{row.original.name}</span><Mono className="text-[12px] text-ink-500">{row.original.nativeId}</Mono></span> },
    { id: "provider", accessorKey: "provider", header: "Provider", cell: ({ row }) => <ProviderChip provider={row.original.provider} /> },
    { id: "environment", accessorKey: "environment", header: "Environment", cell: ({ row }) => <span className="capitalize">{row.original.environment}</span> },
    { id: "status", accessorKey: "status", header: "Status", cell: ({ row }) => <AccountStatusBadge status={row.original.status} /> },
    { id: "resourceCount", accessorKey: "resourceCount", header: "Resources" },
    { id: "openFindings", accessorKey: "openFindings", header: "Open findings" },
    { id: "lastScanAt", accessorKey: "lastScanAt", header: "Last scan", cell: ({ row }) => <span className="text-ink-700">{fmtRelative(row.original.lastScanAt)}</span> },
    { id: "ownerName", accessorKey: "ownerName", header: "Owner" },
    { id: "actions", header: "", enableSorting: false, enableHiding: false, cell: ({ row }) => canOn(role, "scans.run", row.original.ownerId === user?.id) ? <Button size="sm" variant="ghost" icon="scan" disabled={row.original.status === "disconnected"} onClick={() => setScanFor(row.original.id)} aria-label={`Scan ${row.original.name}`}>Scan</Button> : null },
  ], [role, user?.id]);
  return (
    <PageTransition>
      <PageHeader title="Cloud accounts" description="AWS accounts, Azure subscriptions and GCP projects that AuditTrail scans with read-only access." crop="accounts"
        actions={can(role, "accounts.manage") ? <ButtonLink href="/accounts/new" variant="primary" icon="plus">Connect account</ButtonLink> : undefined} />
      {error ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Card>
          <DataTable caption="Cloud accounts" data={rows} columns={cols} getRowId={(r) => r.id} loading={loading} rowHref={(r) => `/accounts/${r.id}`} searchPlaceholder="Search accounts"
            rightAlign={["resourceCount", "openFindings"]} hiddenColumns={["ownerName"]} initialSort={[{ id: "name", desc: false }]}
            toolbar={<>
              <FilterSelect label="Provider" value={provider} onChange={setProvider} options={[{ value: "aws", label: "AWS" }, { value: "azure", label: "Azure" }, { value: "gcp", label: "GCP" }]} />
              <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "connected", label: "Connected" }, { value: "degraded", label: "Degraded" }, { value: "disconnected", label: "Disconnected" }, { value: "pending", label: "Pending verification" }]} />
            </>}
            csv={{ fileName: "cloud-accounts.csv", headers: ["ID", "Name", "Provider", "Native ID", "Environment", "Status", "Resources", "Open findings", "Last scan", "Owner"], row: (r) => [r.id, r.name, r.provider.toUpperCase(), r.nativeId, r.environment, r.status, r.resourceCount, r.openFindings, r.lastScanAt ?? "", r.ownerName] }}
            totals={{ label: "Total", cells: { resourceCount: (rs) => fmtNum(rs.reduce((s, r) => s + r.resourceCount, 0)), openFindings: (rs) => fmtNum(rs.reduce((s, r) => s + r.openFindings, 0)) } }} />
        </Card>
      )}
      <RunScanModal open={Boolean(scanFor)} onClose={() => setScanFor(undefined)} accountId={scanFor} />
    </PageTransition>
  );
}

// ---------------------------------------------------------------- connect wizard
const schema = z.object({
  provider: z.enum(["aws", "azure", "gcp"]),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/, "Use 3–63 lowercase letters, digits or hyphens."),
  nativeId: z.string().min(1, "Required."),
  reference: z.string().min(6, "Required."),
  externalId: z.string().optional(),
  environment: z.enum(["production", "staging", "development"]),
  regions: z.array(z.string()).min(1, "Choose at least one region."),
  scanCadenceHours: z.number(),
  confirmAccess: z.boolean().refine((v) => v, "Confirm that the read-only access is in place."),
}).superRefine((v, ctx) => {
  const f = PROVIDER_FIELDS[v.provider];
  if (!f.idPattern.test(v.nativeId)) ctx.addIssue({ code: "custom", path: ["nativeId"], message: f.idError });
  if (v.provider === "aws" && !/^arn:aws:iam::\d{12}:role\/[\w+=,.@-]+$/.test(v.reference)) ctx.addIssue({ code: "custom", path: ["reference"], message: "Enter the role ARN, for example arn:aws:iam::123456789012:role/AuditTrailScanner." });
  if (v.provider === "gcp" && !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(v.reference)) ctx.addIssue({ code: "custom", path: ["reference"], message: "Enter the service account email." });
  if (v.provider === "azure" && !/^[0-9a-f-]{36}$/i.test(v.reference)) ctx.addIssue({ code: "custom", path: ["reference"], message: "Enter the directory (tenant) ID as a GUID." });
});
type FormV = z.infer<typeof schema>;

export function ConnectAccountPage() {
  const router = useRouter();
  const { tenant } = useApp();
  const { run, pending } = useAction();
  const externalId = useMemo(() => `at-${tenant?.slug ?? "org"}-${Math.random().toString(16).slice(2, 12)}`, [tenant?.slug]);
  const blank: FormV = { provider: "aws", name: "", nativeId: "", reference: "", externalId, environment: "production", regions: ["us-east-1"], scanCadenceHours: 24, confirmAccess: false };
  const { draft, save, clear } = useDraft<FormV>(`connect-account.${tenant?.id}`);
  const { register, handleSubmit, watch, setValue, reset, setError, formState: { errors, isDirty } } = useForm<FormV>({ resolver: zodResolver(schema), defaultValues: blank });
  const v = watch();
  const pf = PROVIDER_FIELDS[v.provider];
  const { push } = useToast();
  const [saved, setSaved] = useState(false);
  const { dialog } = useUnsavedGuard(isDirty && !saved);
  const snippet = connectionSnippet(v.provider, v.nativeId || pf.idPlaceholder, tenant?.name ?? "org", v.externalId);

  const onSubmit = handleSubmit(async (vals) => {
    const r = await run(() => accountsApi.create({ provider: vals.provider, name: vals.name, nativeId: vals.nativeId, reference: vals.reference, externalId: vals.provider === "aws" ? vals.externalId : undefined, environment: vals.environment, regions: vals.regions, scanCadenceHours: vals.scanCadenceHours }),
      { success: (x) => `${x.data.name} connected`, successBody: "Open the account and run its first scan to verify access.", onFieldErrors: (f) => Object.entries(f).forEach(([k, m]) => setError(k as keyof FormV, { message: m })) });
    if (r) { setSaved(true); clear(); router.push(`/accounts/${r.data.id}?firstScan=1`); }
  });
  return (
    <PageTransition>
      <PageHeader title="Connect a cloud account" description="Give AuditTrail read-only access, then confirm the connection with a first scan." crop="accounts" />
      {draft && !isDirty && (
        <div className="mb-4"><Callout tone="info" title="You have a saved draft">
          Saved {fmtRelative(draft.savedAt)}. <button type="button" className="font-semibold text-accent-text underline" onClick={() => reset(draft.value, { keepDefaultValues: true })}>Restore draft</button> · <button type="button" className="font-semibold text-accent-text underline" onClick={clear}>Discard</button>
        </Callout></div>
      )}
      <form onSubmit={onSubmit} noValidate className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Account details" />
          <div className="flex flex-col gap-4 px-5 pb-5">
            <div>
              <p className="mb-1.5 text-[13px] font-medium">Provider</p>
              <Segmented label="Provider" value={v.provider} onChange={(p: Provider) => { setValue("provider", p, { shouldDirty: true }); setValue("regions", [REGIONS[p][0]], { shouldDirty: true }); setValue("nativeId", "", { shouldDirty: true }); setValue("reference", "", { shouldDirty: true }); }} options={[{ id: "aws", label: "AWS" }, { id: "azure", label: "Azure" }, { id: "gcp", label: "GCP" }]} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Account name" htmlFor="name" error={errors.name?.message} hint="How it appears in AuditTrail." required><Input id="name" placeholder="payments-prod" invalid={Boolean(errors.name)} describedBy={errors.name ? "name-error" : "name-hint"} {...register("name")} /></Field>
              <Field label={pf.idLabel} htmlFor="nativeId" error={errors.nativeId?.message} required><Input id="nativeId" className="font-mono" placeholder={pf.idPlaceholder} invalid={Boolean(errors.nativeId)} describedBy={errors.nativeId ? "nativeId-error" : undefined} {...register("nativeId")} /></Field>
            </div>
            <Field label={pf.refLabel} htmlFor="reference" error={errors.reference?.message} required><Input id="reference" className="font-mono" placeholder={pf.refPlaceholder(v.nativeId || pf.idPlaceholder)} invalid={Boolean(errors.reference)} describedBy={errors.reference ? "reference-error" : undefined} {...register("reference")} /></Field>
            {v.provider === "aws" && (
              <Field label="External ID" htmlFor="externalId" hint="Generated for this connection. It's included in the trust policy on the right."><Input id="externalId" className="font-mono" readOnly {...register("externalId")} /></Field>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Environment" htmlFor="environment"><Select id="environment" {...register("environment")}><option value="production">Production</option><option value="staging">Staging</option><option value="development">Development</option></Select></Field>
              <Field label="Scan schedule" htmlFor="cadence"><Select id="cadence" value={v.scanCadenceHours} onChange={(e) => setValue("scanCadenceHours", Number(e.target.value), { shouldDirty: true })}><option value={6}>Every 6 hours</option><option value={12}>Every 12 hours</option><option value={24}>Daily</option></Select></Field>
            </div>
            <fieldset aria-describedby={errors.regions ? "regions-error" : undefined}>
              <legend className="mb-1.5 text-[13px] font-medium">Regions to scan</legend>
              <div className="flex flex-wrap gap-2">
                {REGIONS[v.provider].map((r) => {
                  const on = v.regions.includes(r);
                  return <label key={r} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 font-mono text-[12px] ${on ? "border-primary bg-brand-50 text-accent-text" : "border-line-strong text-ink-700"}`}>
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => setValue("regions", on ? v.regions.filter((x) => x !== r) : [...v.regions, r], { shouldDirty: true, shouldValidate: true })} />{on && "✓ "}{r}</label>;
                })}
              </div>
              {errors.regions && <p id="regions-error" role="alert" className="mt-1 text-[12px] text-danger-700">{errors.regions.message}</p>}
            </fieldset>
            <div className="flex flex-col gap-1">
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--primary))]" aria-invalid={Boolean(errors.confirmAccess) || undefined} aria-describedby={errors.confirmAccess ? "confirmAccess-error" : undefined} {...register("confirmAccess")} />I've applied the read-only access shown on the right in this {v.provider === "aws" ? "account" : v.provider === "azure" ? "subscription" : "project"}.</label>
              {errors.confirmAccess && <p id="confirmAccess-error" role="alert" className="text-[12px] text-danger-700">{errors.confirmAccess.message}</p>}
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Read-only access" subtitle="Live preview. Apply this in your own cloud before connecting." actions={<Button size="sm" icon="copy" onClick={async () => { await copyText(snippet); push({ tone: "success", title: "Snippet copied" }); }}>Copy</Button>} />
          <div className="px-5 pb-5">
            <pre className="max-h-[440px] overflow-auto rounded-[10px] border border-line bg-canvas p-4 font-mono text-[12px] leading-relaxed text-ink-900" aria-label="Access snippet">{snippet}</pre>
            <p className="mt-3 text-[13px] text-ink-700">AuditTrail only reads configuration. It never changes resources in your cloud.</p>
          </div>
        </Card>
        <div className="flex flex-wrap items-center gap-2 xl:col-span-2">
          <Button type="button" icon="file" onClick={() => { save(v); push({ tone: "success", title: "Draft saved", body: "Restore it from this page later." }); reset(v); }}>Save draft</Button>
          <ButtonLink href="/accounts" variant="ghost" className="ml-auto">Cancel</ButtonLink>
          <Button type="submit" variant="primary" icon="cloud-account" loading={pending}>Connect account</Button>
        </div>
      </form>
      {dialog}
    </PageTransition>
  );
}

// ---------------------------------------------------------------- detail
export function AccountDetailPage({ id }: { id: string }) {
  const { role, user } = useApp();
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["account", id], async (page, size) => {
    const result = await accountsApi.get(id, page, size);
    return { data: result.data.scans, meta: result.data.scansMeta, account: result.data.account, resources: result.data.resources, openFindings: result.data.openFindings, owners: result.data.owners };
  });
  const [tab, setTab] = useState<"resources" | "scans" | "settings">("resources");
  const [scanOpen, setScanOpen] = useState(false);
  const [confirm, setConfirm] = useState<"disconnect" | null>(null);
  const { run, pending } = useAction();
  const [edit, setEdit] = useState<{ name: string; environment: CloudAccount["environment"]; scanCadenceHours: number; ownerId: string } | null>(null);
  const [q, setQ] = useState("");
  const d = data;
  useEffect(() => {
    if (d && new URLSearchParams(location.search).get("firstScan") === "1" && d.meta.total === 0) setScanOpen(true);
  }, [d]);
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error && !d) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const a = d.account;
  const manage = can(role, "accounts.manage");
  const canScan = canOn(role, "scans.run", a.ownerId === user?.id);
  const resources = d.resources.filter((r) => !q || `${r.name} ${r.type} ${r.id}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <PageTransition>
      <PageHeader eyebrow={<span className="flex items-center gap-2"><ProviderChip provider={a.provider} /><Mono>{a.id}</Mono></span>} title={a.name}
        description={<span className="flex flex-wrap items-center gap-2"><AccountStatusBadge status={a.status} /><span>{a.connection.method} · {a.regions.join(", ")}</span></span>} crop="accounts"
        actions={<>
          {canScan && <Button variant="primary" icon="scan" disabled={a.status === "disconnected"} onClick={() => setScanOpen(true)}>Run scan</Button>}
          <ButtonLink href={`/findings?account=${a.id}&status=open`} icon="finding">Open findings ({d.openFindings})</ButtonLink>
          {manage && (a.status === "disconnected"
            ? <Button icon="refresh" loading={pending} onClick={() => run(() => accountsApi.reconnect(a.id), { success: `${a.name} reconnected`, successBody: "Run a scan to verify access." })}>Reconnect</Button>
            : <Button variant="ghost" icon="pause" onClick={() => setConfirm("disconnect")}>Disconnect</Button>)}
        </>} />
      {a.statusNote && <div className="mb-5"><Callout tone={a.status === "disconnected" ? "danger" : "warning"} title={a.status === "disconnected" ? "Scanning is paused" : "Scans are incomplete"}>{a.statusNote}</Callout></div>}
      <Card className="mb-5 p-5">
        <DefList items={[
          [a.provider === "aws" ? "Account ID" : a.provider === "azure" ? "Subscription ID" : "Project ID", <Mono key="n">{a.nativeId}</Mono>],
          [PROVIDER_FIELDS[a.provider].refLabel, <Mono key="r" className="break-all">{a.connection.reference}</Mono>],
          ["Environment", <span key="e" className="capitalize">{a.environment}</span>],
          ["Owner", d.account.ownerName],
          ["Scan schedule", `Every ${a.scanCadenceHours} hours`],
          ["Last scan", fmtDateTime(a.lastScanAt)],
          ["Connected", fmtDateTime(a.connectedAt)],
          ["Resources", fmtNum(d.resources.length)],
        ]} />
      </Card>
      <Card>
        <div className="px-4 pt-2"><Tabs label="Account sections" value={tab} onChange={setTab} tabs={[{ id: "resources", label: "Resources", count: d.resources.length }, { id: "scans", label: "Scan history", count: d.meta.total }, ...(manage ? [{ id: "settings" as const, label: "Settings" }] : [])]} /></div>
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "resources" && (
            <div>
              <div className="p-4"><Input type="search" aria-label="Search resources" placeholder="Search resources" value={q} onChange={(e) => setQ(e.target.value)} className="sm:w-72" /></div>
              <div className="scroll-x border-t border-line">
                <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm"><caption className="sr-only">Resources</caption>
                  <thead><tr>{["Resource", "Type", "Region", "Open findings"].map((h, i) => <th key={h} scope="col" className={`border-b border-line bg-canvas px-4 py-2 text-[12px] font-semibold uppercase tracking-wide text-ink-500 ${i === 3 ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
                  <tbody>
                    {resources.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-ink-500">{d.resources.length ? "No resources match your search." : "Resources appear after the first scan."}</td></tr>}
                    {resources.slice(0, 200).map((r) => (
                      <tr key={r.id} className="hover:bg-brand-50/60">
                        <td className="border-b border-line px-4 py-2.5"><span className="block font-medium">{r.name}</span><Mono className="block max-w-[420px] truncate text-[12px] text-ink-500">{r.id}</Mono></td>
                        <td className="border-b border-line px-4 py-2.5">{r.type}</td>
                        <td className="border-b border-line px-4 py-2.5 font-mono text-[13px]">{r.region}</td>
                        <td className="tnum border-b border-line px-4 py-2.5 text-right">{r.openFindings ? <Link href={`/findings?account=${a.id}&q=${encodeURIComponent(r.name)}`}>{r.openFindings}</Link> : "0"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {tab === "scans" && (
            <>
            <ul className="divide-y divide-line">
              {d.data.length === 0 && <li className="px-4 py-8 text-center text-sm text-ink-500">No scans yet.</li>}
              {d.data.map((s) => (
                <li key={s.id}><Link href={`/scans/${s.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm text-ink-900 no-underline hover:bg-canvas">
                  <Mono>{s.id}</Mono><ScanStatusBadge status={s.status} /><span className="text-ink-700">{fmtDateTime(s.startedAt)}</span>
                  <span className="ml-auto text-ink-700">{s.resourcesEvaluated} resources · <b className="text-ink-900">{s.opened}</b> opened · <b className="text-ink-900">{s.resolved}</b> resolved</span>
                </Link></li>
              ))}
            </ul>
            <LoadMore shown={d.data.length} total={d.meta.total} loading={loadingMore} onClick={loadMore} />
            </>
          )}
          {tab === "settings" && manage && (
            <form className="flex max-w-xl flex-col gap-4 p-5" onSubmit={async (e) => { e.preventDefault(); if (!edit) return; const ok = await run(() => accountsApi.update(a.id, edit), { success: "Account settings saved" }); if (ok) setEdit(null); }}>
              {(() => { const e = edit ?? { name: a.name, environment: a.environment, scanCadenceHours: a.scanCadenceHours, ownerId: a.ownerId }; const set = (p: Partial<typeof e>) => setEdit({ ...e, ...p }); return (<>
                <Field label="Account name" htmlFor="ename"><Input id="ename" value={e.name} onChange={(x) => set({ name: x.target.value })} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Environment" htmlFor="eenv"><Select id="eenv" value={e.environment} onChange={(x) => set({ environment: x.target.value as CloudAccount["environment"] })}><option value="production">Production</option><option value="staging">Staging</option><option value="development">Development</option></Select></Field>
                  <Field label="Scan schedule" htmlFor="ecad"><Select id="ecad" value={e.scanCadenceHours} onChange={(x) => set({ scanCadenceHours: Number(x.target.value) })}><option value={6}>Every 6 hours</option><option value={12}>Every 12 hours</option><option value={24}>Daily</option></Select></Field>
                </div>
                <Field label="Owner" htmlFor="eown" hint="Cloud engineers can scan and fix findings in accounts they own."><Select id="eown" value={e.ownerId} onChange={(x) => set({ ownerId: x.target.value })}>{d.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
                <div className="flex gap-2"><Button type="submit" variant="primary" loading={pending} disabled={!edit}>Save changes</Button>{edit && <Button onClick={() => setEdit(null)}>Discard</Button>}</div>
              </>); })()}
            </form>
          )}
        </div>
      </Card>
      <RunScanModal open={scanOpen} onClose={() => setScanOpen(false)} accountId={a.id} />
      <ConfirmDialog open={confirm === "disconnect"} onClose={() => setConfirm(null)} tone="danger" title={`Disconnect ${a.name}?`} confirmLabel="Disconnect" requireText={a.name} loading={pending}
        body={<>Scheduled scans stop and the account's posture stops updating. Existing findings and evidence are kept. You can reconnect at any time.</>}
        onConfirm={async () => { await run(() => accountsApi.disconnect(a.id), { success: `${a.name} disconnected` }); setConfirm(null); }} />
    </PageTransition>
  );
}
