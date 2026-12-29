"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Badge, Button, Callout, Card, CardHeader, ErrorState, Field, Input, LoadMore, Mono, PageSkeleton, Progress, Textarea } from "@/components/ui";
import { Drawer } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { useAction } from "@/hooks/useAction";
import { useDraft, useUnsavedGuard } from "@/hooks/useForms";
import { can } from "@/lib/permissions";
import { evidenceApi } from "@/services/api";
import { EvidenceStateBadge } from "@/features/shared/status";
import type { EvidenceItem, FrameworkKey, EvidenceVersion } from "@/types";
import { sha256Hex } from "@/utils/export";
import { fmtBytes, fmtDate, fmtRelative, isoDay, fmtDateTime } from "@/utils/format";

type Row = EvidenceItem & { versions: EvidenceVersion[]; state: "current" | "stale"; collectorName: string; controlRefs: string[] };
const KIND: Record<EvidenceItem["kind"], string> = { config_snapshot: "Configuration snapshot", scan_export: "Scan results export", manual: "Manual upload" };

export function EvidencePage() {
  const params = useSearchParams();
  const { period, role } = useApp();
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["evidence", period], async (page, size) => {
    const result = await evidenceApi.list(period, page, size);
    return { data: result.data.items, meta: result.data.itemsMeta, coverage: result.data.coverage, controls: result.data.controls, frameworks: result.data.frameworks };
  }, { enabled: Boolean(period) });
  const [kind, setKind] = useState("");
  const [state, setState] = useState("");
  const [fw, setFw] = useState("");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [adding, setAdding] = useState<string[] | null>(params.get("add") && can(role, "evidence.add") ? [params.get("add")!] : null);
  const [selected, setSelected] = useState<string | null>(null);
  const controlFilter = params.get("control");
  const d = data;
  const rows = useMemo(() => (d?.data ?? []).filter((e) => (!kind || e.kind === kind) && (!state || e.state === state) && (!fw || e.controlIds.some((c) => c.startsWith(fw + ":"))) && (!controlFilter || e.controlIds.includes(controlFilter))), [d, kind, state, fw, controlFilter]);
  const gaps = (d?.controls ?? []).filter((c) => c.state !== "current" && (!fw || c.framework === fw));
  const cols = useMemo<Col<Row>[]>(() => [
    { id: "id", accessorKey: "id", header: "Evidence", cell: ({ row }) => <span className="flex flex-col"><Mono className="text-[12px] text-ink-500">{row.original.id}</Mono><span>{row.original.title}</span></span> },
    { id: "kind", accessorFn: (r) => KIND[r.kind], header: "Type" },
    { id: "controls", accessorFn: (r) => r.controlRefs.join(" "), header: "Controls", cell: ({ row }) => <span className="font-mono text-[12px]">{row.original.controlRefs.slice(0, 3).join(", ")}{row.original.controlRefs.length > 3 ? ` +${row.original.controlRefs.length - 3}` : ""}</span> },
    { id: "collectedAt", accessorKey: "collectedAt", header: "Collected", cell: ({ row }) => fmtDate(row.original.collectedAt) },
    { id: "state", accessorKey: "state", header: "Freshness", cell: ({ row }) => <EvidenceStateBadge state={row.original.state} /> },
    { id: "collectorName", accessorKey: "collectorName", header: "Collected by" },
    { id: "fileSize", accessorFn: (r) => r.fileSize ?? 0, header: "Size", cell: ({ row }) => fmtBytes(row.original.fileSize) },
    { id: "sha256", accessorKey: "sha256", header: "SHA-256", cell: ({ row }) => <Mono className="text-[12px] text-ink-500">{row.original.sha256.slice(0, 12)}…</Mono> },
    { id: "review", header: "Review", accessorFn: r => r.versions.at(-1)?.status ?? "Legacy", cell: ({ row }) => <span className="capitalize">{row.original.versions.at(-1)?.status ?? "Legacy"}</span> },
    { id: "actions", header: "", enableSorting: false, enableHiding: false, cell: ({ row }) =>
      <Button size="sm" variant="ghost" onClick={() => setSelected(row.original.id)}>Versions</Button> },
  ], [role]);
  if (loading && !d) return <PageSkeleton variant="list" />;
  if (error && !d) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  return (
    <PageTransition>
      <PageHeader title="Evidence" description="Automated configuration snapshots and scan exports, plus documents your team uploads. Automated evidence goes stale after 30 days, manual evidence after a year." crop="evidence"
        actions={can(role, "evidence.add") ? <Button variant="primary" icon="upload" onClick={() => setAdding([])}>Add evidence</Button> : undefined} />
      <div className="mb-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card className="p-5">
          <p className="text-[13px] text-ink-500">Evidence coverage</p>
          <p className="tnum mt-1 text-[28px] font-semibold">{d.coverage.pct}%</p>
          <Progress value={d.coverage.pct} label="Evidence coverage" className="mt-2" />
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-[12px]">
            {([["Current", d.coverage.current], ["Stale", d.coverage.stale], ["Missing", d.coverage.missing]] as const).map(([k, v]) => <div key={k} className="rounded-[8px] bg-canvas py-2"><dt className="text-ink-500">{k}</dt><dd className="tnum text-[16px] font-semibold">{v}</dd></div>)}
          </dl>
        </Card>
        <Card className="flex flex-col">
          <CardHeader title="Controls that need evidence" subtitle={`${gaps.length} control${gaps.length === 1 ? "" : "s"}`} />
          <ul className="max-h-[220px] flex-1 divide-y divide-line overflow-y-auto">
            {gaps.length === 0 && <li className="px-5 py-6 text-sm text-ink-500">Every control in scope has current evidence.</li>}
            {gaps.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                <Mono>{c.framework.startsWith("CIS") ? `CIS ${c.ref}` : c.ref}</Mono><span className="min-w-0 flex-1 truncate">{c.title}</span><EvidenceStateBadge state={c.state} />
                {can(role, "evidence.add") && <Button size="sm" variant="ghost" icon="upload" onClick={() => setAdding([c.id])}>Add</Button>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {controlFilter && <div className="mb-3"><Callout tone="info">Showing evidence for <Mono>{controlFilter}</Mono>.</Callout></div>}
      <Card>
        <DataTable caption="Evidence items" data={rows} columns={cols} getRowId={(r) => r.id} searchPlaceholder="Search evidence" searchValue={q} onSearchChange={setQ} hiddenColumns={["sha256", "fileSize"]}
          toolbar={<>
            <FilterSelect label="Framework" value={fw} onChange={setFw} options={d.frameworks.map((f: FrameworkKey) => ({ value: f, label: f }))} />
            <FilterSelect label="Type" value={kind} onChange={setKind} options={[{ value: "config_snapshot", label: "Configuration snapshot" }, { value: "scan_export", label: "Scan results export" }, { value: "manual", label: "Manual upload" }]} />
            <FilterSelect label="Freshness" value={state} onChange={setState} options={[{ value: "current", label: "Current" }, { value: "stale", label: "Stale" }]} />
          </>}
          csv={{ fileName: `evidence-${period}.csv`, headers: ["Evidence", "Title", "Type", "Controls", "Collected", "Period start", "Period end", "Freshness", "Collected by", "File", "SHA-256"], row: (e) => [e.id, e.title, KIND[e.kind], e.controlRefs.join(" "), e.collectedAt, e.periodStart, e.periodEnd, e.state, e.collectorName, e.fileName ?? "", e.sha256] }}
          totals={{ label: "Items", cells: { fileSize: (rs) => fmtBytes(rs.reduce((a, r) => a + (r.fileSize ?? 0), 0)) } }} />
        <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
      </Card>
      <AddEvidenceDrawer open={adding !== null} onClose={() => setAdding(null)} preselect={adding ?? []} controls={d.controls} />
      {selected && <VersionHistory id={selected} onClose={() => setSelected(null)} />}
    </PageTransition>
  );
}

const schema = z.object({
  controlIds: z.array(z.string()).min(1, "Choose at least one control."),
  title: z.string().trim().min(4, "Enter a title."),
  description: z.string().trim().max(600, "Keep the description under 600 characters."),
  periodStart: z.string().min(1, "Required."),
  periodEnd: z.string().min(1, "Required."),
}).refine((v) => v.periodEnd >= v.periodStart, { path: ["periodEnd"], message: "End date must be after the start date." });
type V = z.infer<typeof schema>;

function AddEvidenceDrawer({ open, onClose, preselect, controls }: { open: boolean; onClose: () => void; preselect: string[]; controls: { id: string; ref: string; title: string; framework: string; state: string }[] }) {
  const { tenant, user } = useApp();
  const params = useSearchParams();
  const { run, pending } = useAction();
  const { draft, save, clear } = useDraft<V>(`evidence.${tenant?.id}.${user?.id}.${params.get("finding") ?? ""}`);
  const blank: V = { controlIds: preselect, title: "", description: "", periodStart: isoDay(Date.now() - 365 * 86400000), periodEnd: isoDay() };
  const { register, handleSubmit, watch, setValue, reset, formState: { errors, isDirty } } = useForm<V>({ resolver: zodResolver(schema), defaultValues: blank });
  const [file, setFile] = useState<{ name: string; size: number; sha: string; content: string } | null>(null);
  const [fileError, setFileError] = useState("");
  const [hashing, setHashing] = useState(false);
  const [filter, setFilter] = useState("");
  const { dialog } = useUnsavedGuard(open && isDirty);
  useEffect(() => { if (open) { reset({ ...blank }); setFile(null); setFileError(""); setFilter(""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = watch("controlIds");
  const shown = controls.filter((c) => !filter || `${c.ref} ${c.title}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 60);
  const onFile = async (f: File | undefined) => {
    if (!f) { setFile(null); setFileError(""); return; }
    setHashing(true);
    if (f.size > 600000 || !f.size) { setFile(null); setFileError("Choose a nonempty file up to 600 KB."); setHashing(false); return; }
    setFileError("");
    const bytes = await f.arrayBuffer();
    const sha = await sha256Hex(bytes);
    setFile({ name: f.name, size: f.size, sha, content: encodeFile(bytes) });
    setHashing(false);
    if (!watch("title")) setValue("title", f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "), { shouldDirty: true });
  };
  const submit = handleSubmit(async (v) => {
    if (hashing || fileError) return;
    const r = await run(() => evidenceApi.create({ ...v, periodStart: v.periodStart, periodEnd: v.periodEnd, fileName: file?.name, content: file?.content, findingId: params.get("finding") ?? undefined, scanId: params.get("scan") ?? undefined, packageId: params.get("package") ?? undefined }), { success: (x) => `Evidence ${x.data.id} submitted` });
    if (r) { clear(); reset(v); onClose(); }
  });
  return (
    <Drawer open={open} onClose={onClose} title="Add evidence" description="Record a document that supports one or more controls. Use fictional sample files only. Submitting sends the evidence for review." width={600}
      footer={<><Button icon="file" onClick={() => { save(watch()); reset(watch()); }}>Save draft</Button><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={pending} disabled={hashing || !!fileError} onClick={submit}>Submit evidence</Button></>}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {draft && !isDirty && <Callout tone="info">Draft saved {fmtRelative(draft.savedAt)}. <button type="button" className="font-semibold text-accent-text underline" onClick={() => reset(draft.value, { keepDefaultValues: true })}>Restore</button></Callout>}
        <Field label="File" error={fileError} htmlFor="file" hint={hashing ? "Calculating fingerprint…" : file ? <>SHA-256 <span className="font-mono">{file.sha.slice(0, 24)}…</span> · {fmtBytes(file.size)}</> : "PDF, PNG, JPEG, CSV or text up to 600 KB."}>
          <input id="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.csv" className="block w-full text-sm text-ink-700 file:mr-3 file:rounded-[8px] file:border file:border-line-strong file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-ink-900" onChange={(e) => onFile(e.target.files?.[0])} aria-describedby="file-hint" />
        </Field>
        <Field label="Title" htmlFor="title" error={errors.title?.message} required><Input id="title" invalid={Boolean(errors.title)} describedBy={errors.title ? "title-error" : undefined} {...register("title")} /></Field>
        <Field label="Description" htmlFor="desc" error={errors.description?.message}><Textarea id="desc" {...register("description")} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Covers from" htmlFor="ps" error={errors.periodStart?.message}><Input id="ps" type="date" {...register("periodStart")} /></Field>
          <Field label="Covers to" htmlFor="pe" error={errors.periodEnd?.message}><Input id="pe" type="date" invalid={Boolean(errors.periodEnd)} describedBy={errors.periodEnd ? "pe-error" : undefined} {...register("periodEnd")} /></Field>
        </div>
        <fieldset className="flex flex-col gap-2" aria-describedby={errors.controlIds ? "controls-error" : undefined}>
          <legend className="text-[13px] font-medium">Controls <span className="text-danger-700" aria-hidden="true">*</span> <Badge tone="brand">{sel.length} selected</Badge></legend>
          <Input type="search" aria-label="Filter controls" placeholder="Filter controls" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <ul className="max-h-[260px] overflow-y-auto rounded-[10px] border border-line">
            {shown.map((c) => {
              const on = sel.includes(c.id);
              return (
                <li key={c.id} className="border-b border-line last:border-b-0">
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-canvas">
                    <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={on} onChange={() => setValue("controlIds", on ? sel.filter((x) => x !== c.id) : [...sel, c.id], { shouldDirty: true, shouldValidate: true })} />
                    <span className="w-24 shrink-0 font-mono text-[12px]">{c.framework.startsWith("CIS") ? `CIS ${c.ref}` : c.ref}</span><span className="min-w-0 flex-1 truncate">{c.title}</span><EvidenceStateBadge state={c.state as "current"} />
                  </label>
                </li>
              );
            })}
          </ul>
          {errors.controlIds && <p id="controls-error" role="alert" className="text-[12px] text-danger-700">{errors.controlIds.message}</p>}
        </fieldset>
      </form>
      {dialog}
    </Drawer>
  );
}


function encodeFile(buffer: ArrayBuffer) {
  let raw = "";
  for (const byte of new Uint8Array(buffer)) raw += String.fromCharCode(byte);
  return btoa(raw);
}

export function SampleFile({ id, version }: { id: string; version: number }) {
  const { run, pending } = useAction();
  const [preview, setPreview] = useState<string>();
  const open = async (download: boolean) => {
    const response = await run(() => evidenceApi.file(id, version));
    if (!response) return;
    const { content, fileName } = response.data;
    const bytes = Uint8Array.from(atob(content), value => value.charCodeAt(0));
    if (await sha256Hex(bytes.buffer) !== response.data.sha256) { setPreview("Evidence fingerprint mismatch. Please retry."); return; }
    if (!download) {
      setPreview(/\.(txt|csv)$/i.test(fileName) ? new TextDecoder().decode(bytes) : /\.(png|jpe?g)$/i.test(fileName) ? `data:image/${fileName.toLowerCase().endsWith(".png") ? "png" : "jpeg"};base64,${content}` : "Download this PDF to view it.");
      return;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <div className="space-y-2">
    <div className="flex gap-2"><Button size="sm" loading={pending} onClick={() => open(false)}>Preview</Button>
    <Button size="sm" icon="download" loading={pending} onClick={() => open(true)}>Download</Button></div>
    {preview?.startsWith("data:image/") ? <img src={preview} alt="Sample evidence" className="max-h-80 object-contain" /> : preview && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-sm">{preview}</pre>}
  </div>;
}

function VersionHistory({ id, onClose }: { id: string; onClose: () => void }) {
  const { role, user } = useApp();
  const { data, loading, error, refetch } = useQuery(["evidence-version", id], () => evidenceApi.get(id));
  const { run, pending } = useAction();
  const [note, setNote] = useState("");
  const [replacement, setReplacement] = useState<File>();
  const item = data?.data;
  const latest = item?.versions.at(-1);
  const own = item?.collectorId === user?.id && can(role, "evidence.add");
  const decide = (decision: "approved" | "rejected") => latest && run(() => evidenceApi.decide(id, latest.version, decision, note), { success: "Evidence " + decision });
  return <Drawer open onClose={onClose} title={item?.title ?? "Evidence versions"} description={id} width={600}>
    {loading && <PageSkeleton variant="detail" />}
    {error && <ErrorState message={error.message} onRetry={refetch} />}
    {item && <div className="space-y-4">
      <p>{item.description}</p>
      <p>{item.controlRefs.join(", ")} · {fmtDate(item.periodStart)} – {fmtDate(item.periodEnd)}</p>
      {item.versions.length === 0 && <p>Legacy evidence with no recorded versions.</p>}
      {item.versions.map(v => <Card key={v.version} className="space-y-2 p-4">
        <h3 className="font-semibold capitalize">Version {v.version} · {v.status}</h3>
        <p>{v.submittedByName || item.collectorName} · {fmtDateTime(v.submittedAt ?? v.at)}</p>
        {v.reviewedByName && <p>Reviewed by {v.reviewedByName} · {fmtDateTime(v.reviewedAt)}</p>}
        {v.decisionNote && <p>{v.decisionNote}</p>}
        <p className="break-all text-xs">{v.fileName} {v.sha256}</p>
        {v.hasFile ? <SampleFile id={id} version={v.version} /> : <p>Metadata only</p>}
      </Card>)}
      {latest?.status === "submitted" && can(role, "evidence.review") && latest.submittedBy !== user?.id && <>
        <Textarea aria-label="Decision note" placeholder="Review notes or rejection reason" value={note} onChange={e => setNote(e.target.value)} />
        <div className="flex gap-2"><Button loading={pending} onClick={() => decide("approved")}>Approve</Button>
        <Button loading={pending} disabled={note.trim().length < 5} onClick={() => decide("rejected")}>Reject</Button></div>
      </>}
      {own && latest?.status === "rejected" && <>
        <input type="file" aria-label="Replacement file" accept=".pdf,.png,.jpg,.jpeg,.txt,.csv" onChange={e => setReplacement(e.target.files?.[0])} />
        <Button loading={pending} disabled={!replacement || replacement.size > 600000 || !replacement.size} onClick={() => run(async () => evidenceApi.version(id, latest.version, replacement!.name, encodeFile(await replacement!.arrayBuffer())), { success: "New draft saved" })}>Create new version</Button>
      </>}
      {own && latest?.status === "draft" && <Button loading={pending} onClick={() => run(() => evidenceApi.submit(id, latest.version), { success: "Submitted for review" })}>Submit version</Button>}
    </div>}
  </Drawer>;
}
