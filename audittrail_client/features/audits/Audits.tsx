"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PageHeader } from "@/components/layout/PageHeader";
import { Lift, PageTransition, Stagger, StaggerItem } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Badge, Button, ButtonLink, Callout, Card, CardHeader, Checkbox, EmptyState, ErrorState, Field, Input, LoadMore, Mono, PageSkeleton, Progress, Select, Textarea } from "@/components/ui";
import { ConfirmDialog, Modal } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { useAction } from "@/hooks/useAction";
import { useDraft, useUnsavedGuard } from "@/hooks/useForms";
import { can } from "@/lib/permissions";
import { SampleFile } from "@/features/evidence/Evidence";
import { packagesApi } from "@/services/api";
import { EvidenceStateBadge, PackageStatusBadge } from "@/features/shared/status";
import { buildPdf, savePdf } from "@/lib/pdf";
import { downloadCsv, fileSafe } from "@/utils/export";
import { fmtDate, fmtRelative, isoDay } from "@/utils/format";
import type { FrameworkKey, PackageStatus } from "@/types";
import type { EvidenceState } from "@/lib/engine";

export function AuditsPage() {
  const { role } = useApp();
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["packages"], (page, size) => packagesApi.list(page, size));
  const items = data?.data ?? [];
  return (
    <PageTransition>
      <PageHeader title={role === "auditor" ? "Shared evidence packages" : "Audits"} crop="audits"
        description={role === "auditor" ? "Evidence packages your clients have shared with you. Everything here is read-only." : "Evidence packages for each audit: the controls in scope, the evidence for each, and what's still missing."}
        actions={can(role, "packages.manage") ? <ButtonLink href="/audits/new" variant="primary" icon="plus">New evidence package</ButtonLink> : undefined} />
      {loading && !data ? <PageSkeleton variant="list" /> : error && !data ? <ErrorState message={error.message} onRetry={refetch} /> : items.length === 0 ? (
        <Card><EmptyState icon="package" title={role === "auditor" ? "Nothing has been shared with you yet" : "No evidence packages yet"} body={role === "auditor" ? "When a client shares a package, it appears here." : "Create a package to track readiness for your next audit."} action={can(role, "packages.manage") ? <ButtonLink href="/audits/new" icon="plus" variant="primary">New evidence package</ButtonLink> : undefined} /></Card>
      ) : (
        <Stagger className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((p) => (
            <StaggerItem key={p.id}>
              <Lift className="h-full">
                <Link href={`/audits/${p.id}`} className="flex h-full flex-col gap-3 rounded-xl border border-line bg-surface p-5 text-ink-900 no-underline shadow-card hover:shadow-popover">
                  <div className="flex items-center gap-2"><Mono className="text-ink-500">{p.id}</Mono><span className="ml-auto"><PackageStatusBadge status={p.status} /></span></div>
                  <div><h2 className="text-[17px] font-semibold">{p.name}</h2><p className="text-[13px] text-ink-500">{p.auditType} · {p.auditorFirm}</p></div>
                  <p className="text-[13px] text-ink-700">Period {fmtDate(p.periodStart)} – {fmtDate(p.periodEnd)}</p>
                  <div className="mt-auto"><div className="mb-1 flex justify-between text-[13px]"><span>Readiness</span><b className="tnum">{p.readiness.pct}%</b></div><Progress value={p.readiness.pct} label={`${p.id} readiness`} /></div>
                </Link>
              </Lift>
            </StaggerItem>
          ))}
        </Stagger>
      )}
      {!loading && <LoadMore shown={items.length} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />}
    </PageTransition>
  );
}

const AUDIT_TYPES: Record<FrameworkKey, string[]> = {
  SOC2: ["SOC 2 Type II", "SOC 2 Type I"],
  ISO27001: ["ISO 27001 certification (stage 2)", "ISO 27001 surveillance audit", "ISO 27001 internal audit"],
  "CIS-AWS": ["Internal benchmark review"], "CIS-AZ": ["Internal benchmark review"], "CIS-GCP": ["Internal benchmark review"],
};
const schema = z.object({
  framework: z.enum(["SOC2", "ISO27001", "CIS-AWS", "CIS-AZ", "CIS-GCP"]),
  auditType: z.string().min(1),
  name: z.string().trim().min(3, "Enter a package name."),
  periodStart: z.string().min(1, "Required."),
  periodEnd: z.string().min(1, "Required."),
  auditorFirm: z.string().trim().min(2, "Enter the audit firm or 'Internal audit'."),
  auditorContact: z.string().trim().email("Enter a valid email.").or(z.literal("")),
}).refine((v) => v.periodEnd > v.periodStart, { path: ["periodEnd"], message: "End date must be after the start date." });
type V = z.infer<typeof schema>;

export function NewPackagePage() {
  const router = useRouter();
  const { tenant, user } = useApp();
  const fws = tenant?.frameworks ?? [];
  const y = new Date().getFullYear();
  const { draft, save, clear } = useDraft<V>(`package.${tenant?.id}.${user?.id}`);
  const { register, handleSubmit, watch, setValue, reset, setError, formState: { errors, isDirty } } = useForm<V>({ resolver: zodResolver(schema), defaultValues: { framework: "SOC2", auditType: "SOC 2 Type II", name: `SOC 2 Type II ${y + 1}`, periodStart: `${y + 1}-01-01`, periodEnd: `${y + 1}-12-31`, auditorFirm: "", auditorContact: "" } });
  const [submitted, setSubmitted] = useState(false);
  const { dialog } = useUnsavedGuard(isDirty && !submitted);
  const { run, pending } = useAction();
  const v = watch();
  useEffect(() => { if (fws.length && !fws.includes(v.framework)) { setValue("framework", fws[0]); setValue("auditType", AUDIT_TYPES[fws[0]][0]); } }, [fws.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useQuery(["pkg-preview", v.framework, v.periodStart, v.periodEnd], () => packagesApi.preview({ framework: v.framework, periodStart: v.periodStart ? new Date(v.periodStart + "T00:00:00Z").toISOString() : "", periodEnd: v.periodEnd ? new Date(v.periodEnd + "T00:00:00Z").toISOString() : "" }));
  const pv = preview.data?.data;
  const submit = handleSubmit(async (vals) => {
    const r = await run(() => packagesApi.create({ ...vals, periodStart: new Date(vals.periodStart + "T00:00:00Z").toISOString(), periodEnd: new Date(vals.periodEnd + "T00:00:00Z").toISOString() }),
      { success: (x) => `Package ${x.data.id} created`, onFieldErrors: (f) => Object.entries(f).forEach(([k, m]) => setError(k as keyof V, { message: m })) });
    if (r) { setSubmitted(true); clear(); router.push(`/audits/${r.data.id}`); }
  });
  return (
    <PageTransition>
      <PageHeader title="New evidence package" description="Choose the framework and audit period. AuditTrail attaches current evidence automatically and lists what's missing." crop="audits" />
      {draft && !isDirty && <div className="mb-4"><Callout tone="info" title="You have a saved draft">Saved {fmtRelative(draft.savedAt)}. <button type="button" className="font-semibold text-accent-text underline" onClick={() => reset(draft.value, { keepDefaultValues: true })}>Restore draft</button> · <button type="button" className="font-semibold text-accent-text underline" onClick={clear}>Discard</button></Callout></div>}
      <form onSubmit={submit} noValidate className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card className="flex flex-col gap-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Framework" htmlFor="fw"><Select id="fw" value={v.framework} onChange={(e) => { const f = e.target.value as FrameworkKey; setValue("framework", f, { shouldDirty: true }); setValue("auditType", AUDIT_TYPES[f][0], { shouldDirty: true }); setValue("name", `${AUDIT_TYPES[f][0]} ${y + 1}`, { shouldDirty: true }); }}>{fws.map((f) => <option key={f} value={f}>{f === "SOC2" ? "SOC 2" : f === "ISO27001" ? "ISO 27001" : f.replace("-", " ").replace("AZ", "Azure")}</option>)}</Select></Field>
            <Field label="Audit type" htmlFor="type"><Select id="type" {...register("auditType")}>{AUDIT_TYPES[v.framework].map((t) => <option key={t}>{t}</option>)}</Select></Field>
          </div>
          <Field label="Package name" htmlFor="pname" error={errors.name?.message} required><Input id="pname" invalid={Boolean(errors.name)} describedBy={errors.name ? "pname-error" : undefined} {...register("name")} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Audit period start" htmlFor="ps" error={errors.periodStart?.message} required><Input id="ps" type="date" {...register("periodStart")} /></Field>
            <Field label="Audit period end" htmlFor="pe" error={errors.periodEnd?.message} required><Input id="pe" type="date" invalid={Boolean(errors.periodEnd)} describedBy={errors.periodEnd ? "pe-error" : undefined} {...register("periodEnd")} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Audit firm" htmlFor="firm" error={errors.auditorFirm?.message} required><Input id="firm" placeholder="Whitfield & Crane LLP" invalid={Boolean(errors.auditorFirm)} describedBy={errors.auditorFirm ? "firm-error" : undefined} {...register("auditorFirm")} /></Field>
            <Field label="Auditor contact email" htmlFor="contact" error={errors.auditorContact?.message}><Input id="contact" type="email" invalid={Boolean(errors.auditorContact)} describedBy={errors.auditorContact ? "contact-error" : undefined} {...register("auditorContact")} /></Field>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button icon="file" onClick={() => { save(v); reset(v); }}>Save draft</Button>
            <ButtonLink href="/audits" variant="ghost" className="ml-auto">Cancel</ButtonLink>
            <Button type="submit" variant="primary" icon="package" loading={pending}>Create package</Button>
          </div>
        </Card>
        <Card className="p-5" aria-live="polite">
          <h2 className="text-[16px] font-semibold">Readiness preview</h2>
          <p className="mb-4 text-[13px] text-ink-500">Calculated from evidence collected so far. Updates as you change the framework or period.</p>
          {!pv ? <p className="text-sm text-ink-500">Choose a valid period to preview readiness.</p> : (<>
            <p className="tnum text-[32px] font-semibold">{pv.pct}%</p>
            <Progress value={pv.pct} label="Preview readiness" className="mt-2" />
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-ink-500">Controls in scope</dt><dd className="tnum text-[18px] font-semibold">{pv.total}</dd></div>
              <div><dt className="text-ink-500">With current evidence</dt><dd className="tnum text-[18px] font-semibold">{pv.covered}</dd></div>
              <div><dt className="text-ink-500">Automated</dt><dd className="tnum text-[18px] font-semibold">{pv.automated}</dd></div>
              <div><dt className="text-ink-500">Manual</dt><dd className="tnum text-[18px] font-semibold">{pv.manual}</dd></div>
            </dl>
            {pv.gaps > 0 && <p className="mt-4 text-[13px] text-ink-700">{pv.gaps} control{pv.gaps === 1 ? "" : "s"} will need evidence or an acknowledgement before the package can be shared.</p>}
          </>)}
        </Card>
      </form>
      {dialog}
    </PageTransition>
  );
}

type PC = { id: string; ref: string; title: string; domain: string; automated: boolean; state: EvidenceState; acknowledged: boolean; note?: string; items: { id: string; title: string; kind: string; collectedAt: string; sha256: string; fileName?: string; version: number; hasFile: boolean }[] };
const NEXT: Partial<Record<PackageStatus, { to: PackageStatus; label: string }>> = { draft: { to: "in_review", label: "Send for internal review" }, in_review: { to: "ready", label: "Mark ready for auditor" } };

export function PackageDetailPage({ id }: { id: string }) {
  const { role, tenant, user } = useApp();
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["package", id], async (page, size) => {
    const result = await packagesApi.get(id, page, size);
    return { data: result.data.controls, meta: result.data.controlsMeta, pkg: result.data.pkg, framework: result.data.framework, readiness: result.data.readiness, excluded: result.data.excluded, auditors: result.data.auditors };
  });
  const { run, pending } = useAction();
  const [state, setState] = useState("");
  const [ack, setAck] = useState<PC | null>(null);
  const [note, setNote] = useState("");
  const [share, setShare] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [closeOpen, setCloseOpen] = useState(false);
  const d = data;
  const rows = useMemo(() => (d?.data ?? []).filter((c) => !state || (state === "gap" ? c.state !== "current" : c.state === state)), [d, state]);
  const manage = can(role, "packages.manage") && d?.pkg.status !== "closed";
  const cols = useMemo<Col<PC>[]>(() => [
    { id: "ref", accessorKey: "ref", header: "Control", sortFn: "alphanumeric", cell: ({ row }) => <span className="flex flex-col"><Mono className="text-[12px] text-ink-500">{row.original.ref}</Mono><span>{row.original.title}</span></span> },
    { id: "domain", accessorKey: "domain", header: "Domain" },
    { id: "type", accessorFn: (r) => (r.automated ? "Automated" : "Manual"), header: "Collection" },
    { id: "state", accessorKey: "state", header: "Evidence", cell: ({ row }) => <span className="flex flex-wrap items-center gap-1.5"><EvidenceStateBadge state={row.original.state} />{row.original.acknowledged && row.original.state !== "current" && <Badge tone="info" icon="check-sm">Acknowledged</Badge>}</span> },
    { id: "items", accessorFn: (r) => r.items.length, header: "Items" },
    { id: "actions", header: "", enableSorting: false, enableHiding: false, cell: ({ row }) => manage && d?.pkg.status !== "shared" ? (
      <span className="flex justify-end gap-1">
        {row.original.state !== "current" && can(role, "evidence.add") && <ButtonLink size="sm" variant="ghost" icon="upload" href={`/evidence?add=${encodeURIComponent(row.original.id)}&package=${id}`}>Add evidence</ButtonLink>}
        {row.original.state !== "current" && <Button size="sm" variant="ghost" onClick={() => { setAck(row.original); setNote(row.original.note ?? ""); }}>{row.original.acknowledged ? "Edit note" : "Acknowledge gap"}</Button>}
      </span>) : null },
  ], [manage, role, d?.pkg.status, id]);
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error && !d) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const p = d.pkg, r = d.readiness;
  const next = NEXT[p.status];
  const outstanding = r.gaps - r.acknowledged;

  const exportIndex = async (kind: "pdf" | "csv") => {
    const base = `${p.id}-evidence-index-${isoDay()}`;
    const pages = Math.ceil(d.meta.total / 10);
    const allControls = (await Promise.all(Array.from({ length: pages }, (_, index) => packagesApi.get(p.id, index + 1, 10)))).flatMap((result) => result.data.controls);
    if (kind === "csv") {
      downloadCsv(`${base}.csv`, ["Package", "Control", "Title", "Domain", "Collection", "Evidence state", "Acknowledged", "Note", "Evidence ID", "Evidence title", "Collected", "SHA-256"],
        allControls.flatMap((c) => (c.items.length ? c.items : [null]).map((e) => [p.id, c.ref, c.title, c.domain, c.automated ? "Automated" : "Manual", c.state, c.acknowledged ? "yes" : "no", c.note ?? "", e?.id ?? "", e?.title ?? "", e?.collectedAt ?? "", e?.sha256 ?? ""])));
    } else {
      const doc = buildPdf({
        title: "Evidence package index", subtitle: `${p.id} · ${p.auditType}`, org: tenant?.name ?? "", period: `${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}`, generatedBy: user?.name ?? "", draft: p.status === "draft" || p.status === "in_review",
        sections: [
          { kpis: [{ label: "Readiness", value: `${r.pct}%` }, { label: "Controls in scope", value: String(r.total) }, { label: "With current evidence", value: String(r.covered) }, { label: "Acknowledged gaps", value: String(r.acknowledged) }] },
          { paragraphs: [`Audit firm: ${p.auditorFirm}. Status: ${p.status.replace("_", " ")}. Evidence fingerprints are SHA-256 hashes of the collected files and exports.`] },
          { heading: "Controls and evidence", table: { head: ["Control", "Title", "Evidence", "Items", "Latest item", "Collected", "SHA-256 (prefix)"], body: allControls.map((c) => { const e = c.items[0]; return [c.ref, c.title, c.state + (c.acknowledged && c.state !== "current" ? " (acknowledged)" : ""), c.items.length, e?.id ?? "—", e ? fmtDate(e.collectedAt) : "—", e ? e.sha256.slice(0, 16) : "—"]; }), columnStyles: { 1: { cellWidth: 150 } } } },
          ...(d.excluded.length ? [{ heading: "Excluded from scope", table: { head: ["Control", "Title"], body: d.excluded.map((x) => [x.ref, x.title]) } }] : []),
        ],
      });
      savePdf(doc, `${base}.pdf`);
    }
  };

  return (
    <PageTransition>
      <PageHeader eyebrow={<span className="flex items-center gap-2"><Mono>{p.id}</Mono><PackageStatusBadge status={p.status} /></span>} title={p.name} crop="audits"
        description={`${p.auditType} · ${p.auditorFirm} · period ${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}`}
        actions={<>
          {manage && next && <Button variant="primary" icon="arrow-right" loading={pending} disabled={next.to === "ready" && outstanding > 0} onClick={() => run(() => packagesApi.update(p.id, { status: next.to }), { success: `${p.id} moved to ${next.to === "ready" ? "Ready for auditor" : "In review"}` })}>{next.label}</Button>}
          {manage && can(role, "packages.share") && (p.status === "ready" || p.status === "shared") && <Button variant={p.status === "ready" ? "primary" : "secondary"} icon="users" onClick={() => { setChosen(p.auditorUserIds); setShare(true); }}>{p.status === "shared" ? "Manage auditor access" : "Share with auditor"}</Button>}
          <Button icon="download" onClick={() => exportIndex("pdf")}>Evidence index PDF</Button>
          <Button icon="download" onClick={() => exportIndex("csv")}>CSV</Button>
          {manage && p.status === "shared" && <Button variant="ghost" icon="lock" onClick={() => setCloseOpen(true)}>Close package</Button>}
        </>} />
      {manage && next?.to === "ready" && outstanding > 0 && <div className="mb-5"><Callout tone="warning" title={`${outstanding} control${outstanding === 1 ? "" : "s"} still need evidence`}>Add evidence, or acknowledge each gap with a note for the auditor, before marking the package ready.</Callout></div>}
      {role === "auditor" && <div className="mb-5"><Callout tone="info" title="Read-only access">You can review the shared controls and download approved sample files and the index.</Callout></div>}
      <div className="mb-5 grid gap-4 md:grid-cols-4">
        <Card className="p-5 md:col-span-2"><div className="mb-1 flex justify-between text-sm"><span>Readiness</span><b className="tnum text-[20px]">{r.pct}%</b></div><Progress value={r.pct} label="Package readiness" /><p className="mt-2 text-[13px] text-ink-700">{r.covered} of {r.total} controls have current evidence{r.acknowledged ? ` · ${r.acknowledged} gaps acknowledged` : ""}.</p></Card>
        <Card className="p-5"><p className="text-[13px] text-ink-500">Need evidence</p><p className="tnum text-[26px] font-semibold">{outstanding}</p></Card>
        <Card className="p-5"><p className="text-[13px] text-ink-500">Auditor access</p><p className="text-sm font-medium">{p.auditorUserIds.length ? d.auditors.filter((a) => p.auditorUserIds.includes(a.id)).map((a) => a.name).join(", ") || `${p.auditorUserIds.length} auditor(s)` : "Not shared"}</p></Card>
      </div>
      <Card>
        <DataTable caption="Controls in scope" data={rows} columns={cols} getRowId={(x) => x.id} searchPlaceholder="Search controls" rightAlign={["items"]} pageSize={50}
          toolbar={<FilterSelect label="Evidence" value={state} onChange={setState} options={[{ value: "gap", label: "Needs evidence" }, { value: "current", label: "Current" }, { value: "stale", label: "Stale" }, { value: "missing", label: "Missing" }]} />}
          totals={{ label: "Controls", cells: { items: (rs) => rs.reduce((a, x) => a + x.items.length, 0) } }} />
        <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
      </Card>
      <Card className="mt-5 space-y-4 p-5">
        <h2 className="font-semibold">Approved evidence</h2>
        {Array.from(new Map(d.data.flatMap(c => c.items).map(e => [e.id, e])).values()).map(e => <div key={e.id}>
          <p>{e.title} · Version {e.version}</p>
          {e.hasFile ? <SampleFile id={e.id} version={e.version} /> : <p>Metadata only</p>}
        </div>)}
      </Card>

      {d.excluded.length > 0 && (
        <Card className="mt-5"><CardHeader title="Excluded from scope" subtitle="Not tested in this audit, for example physical controls covered by a hosting provider's report" />
          <ul className="divide-y divide-line">{d.excluded.map((x) => <li key={x.id} className="flex items-center gap-3 px-5 py-2.5 text-sm"><Mono>{x.ref}</Mono><span className="flex-1">{x.title}</span>{manage && <Button size="sm" variant="ghost" onClick={() => run(() => packagesApi.update(p.id, { exclude: { controlId: x.id, excluded: false } }), { success: `${x.ref} back in scope` })}>Include</Button>}</li>)}</ul>
        </Card>
      )}
      <Modal open={Boolean(ack)} onClose={() => setAck(null)} title={`Acknowledge gap: ${ack?.ref}`} description={ack?.title}
        footer={<>
          {ack?.acknowledged && <Button variant="ghost" className="mr-auto" onClick={async () => { await run(() => packagesApi.update(p.id, { gapNote: { controlId: ack!.id, note: null } }), { success: "Acknowledgement removed" }); setAck(null); }}>Remove acknowledgement</Button>}
          <Button variant="ghost" onClick={async () => { await run(() => packagesApi.update(p.id, { exclude: { controlId: ack!.id, excluded: true } }), { success: `${ack!.ref} excluded from scope` }); setAck(null); }}>Exclude from scope</Button>
          <Button onClick={() => setAck(null)}>Cancel</Button>
          <Button variant="primary" disabled={note.trim().length < 10} loading={pending} onClick={async () => { await run(() => packagesApi.update(p.id, { gapNote: { controlId: ack!.id, note: note.trim() } }), { success: "Gap acknowledged" }); setAck(null); }}>Save acknowledgement</Button>
        </>}>
        <Field label="Note for the auditor" htmlFor="acknote" hint="At least 10 characters. Explain when or how the evidence will be supplied."><Textarea id="acknote" value={note} onChange={(e) => setNote(e.target.value)} data-autofocus /></Field>
      </Modal>
      <Modal open={share} onClose={() => setShare(false)} title="Share with auditor" description="Auditors get read-only access to this package and its evidence index."
        footer={<><Button onClick={() => setShare(false)}>Cancel</Button><Button variant="primary" icon="users" loading={pending} disabled={!chosen.length && p.status !== "shared"} onClick={async () => { const ok = await run(() => packagesApi.share(p.id, chosen), { success: "Auditor access updated", successBody: "They'll see the package in their auditor workspace." }); if (ok) setShare(false); }}>{chosen.length ? "Give access" : "Withdraw access"}</Button></>}>
        {d.auditors.length === 0 ? <p className="text-sm text-ink-700">No auditors are members of this organization yet. An owner can invite one from Users with the Auditor role.</p> : (
          <fieldset className="flex flex-col gap-2"><legend className="sr-only">Auditors</legend>
            {d.auditors.map((a) => <Checkbox key={a.id} label={<span>{a.name} <span className="text-ink-500">· {a.firm ?? a.email}</span></span>} checked={chosen.includes(a.id)} onChange={(v) => setChosen((c) => v ? [...c, a.id] : c.filter((x) => x !== a.id))} />)}
          </fieldset>
        )}
      </Modal>
      <ConfirmDialog open={closeOpen} onClose={() => setCloseOpen(false)} title={`Close ${p.id}?`} confirmLabel="Close package" loading={pending}
        body="Close the package when fieldwork is complete. It becomes read-only for everyone; auditors keep access to the index."
        onConfirm={async () => { await run(() => packagesApi.update(p.id, { status: "closed" }), { success: `${p.id} closed` }); setCloseOpen(false); }} />
    </PageTransition>
  );
}
