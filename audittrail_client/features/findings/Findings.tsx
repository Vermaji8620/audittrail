"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Badge, Button, ButtonLink, Callout, Card, CardHeader, DefList, ErrorState, Field, Input, LoadMore, Mono, PageSkeleton, ProviderChip, Select, SeverityChip, Textarea, cx } from "@/components/ui";
import { Modal } from "@/components/ui/overlays";
import { Icon } from "@/components/icons/Icon";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { useAction } from "@/hooks/useAction";
import { can, canOn } from "@/lib/permissions";
import { accountsApi, findingsApi, type FindingRow } from "@/services/api";
import { ExceptionStatusBadge, FindingStatusBadge, FINDING_STATUS } from "@/features/shared/status";
import { RemediationPanel } from "@/features/remediation/RemediationPanel";
import { ExceptionRequestModal } from "@/features/exceptions/ExceptionRequestModal";
import { fmtDate, fmtDateTime, fmtRelative, isoDay } from "@/utils/format";
import type { FindingStatus } from "@/types";

export function FindingsPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { role, user } = useApp();
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["findings"], (page, size) => findingsApi.list(page, size));
  const accounts = useQuery(["accounts"], () => accountsApi.list());
  const [f, setF] = useState({ severity: params.get("severity") ?? "", status: params.get("status") ?? (params.toString() ? "" : "open"), provider: params.get("provider") ?? "", account: params.get("account") ?? "", assignee: params.get("assignee") ?? "", overdue: params.get("overdue") === "1" });
  const [q, setQ] = useState(params.get("q") ?? "");
  useEffect(() => {
    const sp = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v === true) sp.set(k, "1"); else if (v) sp.set(k, String(v)); });
    if (q) sp.set("q", q);
    router.replace(`/findings${sp.toString() ? `?${sp}` : ""}`, { scroll: false });
  }, [f, q, router]);
  const [assignOpen, setAssignOpen] = useState<FindingRow[] | null>(null);
  const { run, pending } = useAction();

  const rows = useMemo(() => (data?.data ?? []).filter((r) =>
    (!f.severity || r.severity === f.severity) &&
    (!f.status || (f.status === "open" ? r.open && r.status !== "risk_accepted" : r.status === f.status)) &&
    (!f.provider || r.provider === f.provider) &&
    (!f.account || r.accountId === f.account) &&
    (!f.assignee || (f.assignee === "me" ? r.assigneeId === user?.id : f.assignee === "none" ? !r.assigneeId : r.assigneeId === f.assignee)) &&
    (!f.overdue || r.overdue)), [data, f, user?.id]);

  const cols = useMemo<Col<FindingRow>[]>(() => [
    { id: "id", accessorKey: "id", header: "Finding", cell: ({ row }) => <span className="flex flex-col"><Mono className="text-[12px] text-ink-500">{row.original.id}</Mono><span>{row.original.checkTitle}</span></span> },
    { id: "severity", accessorFn: (r) => ({ critical: 0, high: 1, medium: 2, low: 3 })[r.severity], header: "Severity", cell: ({ row }) => <SeverityChip severity={row.original.severity} /> },
    { id: "status", accessorKey: "status", header: "Status", cell: ({ row }) => <FindingStatusBadge status={row.original.status} /> },
    { id: "resourceName", accessorKey: "resourceName", header: "Resource", cell: ({ row }) => <span className="flex flex-col"><span className="max-w-[260px] truncate">{row.original.resourceName}</span><span className="text-[12px] text-ink-500">{row.original.resourceType}</span></span> },
    { id: "accountName", accessorKey: "accountName", header: "Account", cell: ({ row }) => <span className="flex items-center gap-2"><ProviderChip provider={row.original.provider} />{row.original.accountName}</span> },
    { id: "assigneeName", accessorFn: (r) => r.assigneeName ?? "", header: "Assignee", cell: ({ row }) => row.original.assigneeName ?? <span className="text-ink-500">Unassigned</span> },
    { id: "due", accessorKey: "due", header: "Due", cell: ({ row }) => !row.original.open ? <span className="text-ink-500">—</span> : <span className={cx(row.original.overdue && "font-semibold text-danger-700")}>{row.original.overdue && <Icon name="alert" size={14} className="mr-1 inline" />}{fmtDate(row.original.due)}{row.original.overdue && <span className="sr-only"> (overdue)</span>}</span> },
    { id: "firstSeen", accessorKey: "firstSeen", header: "First seen", cell: ({ row }) => fmtDate(row.original.firstSeen) },
    { id: "checkId", accessorKey: "checkId", header: "Check", cell: ({ row }) => <Mono>{row.original.checkId}</Mono> },
  ], []);

  const bulkStatus = (rs: FindingRow[], status: FindingStatus, clear: () => void) => run(() => findingsApi.bulkUpdate(rs.map((r) => r.id), { status }), { success: `${rs.length} finding${rs.length > 1 ? "s" : ""} set to ${FINDING_STATUS[status]}` }).then((r) => r && clear());
  const actionable = (rs: FindingRow[]) => rs.filter((r) => r.status === "open" || r.status === "in_progress");
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  return (
    <PageTransition>
      <PageHeader title="Findings" description="Failing check results for each resource. Findings resolve automatically when a later scan passes." crop="findings"
        actions={<>
          <Button size="sm" variant={f.assignee === "me" ? "subtle" : "secondary"} icon="users" onClick={() => setF((x) => ({ ...x, assignee: x.assignee === "me" ? "" : "me" }))} aria-pressed={f.assignee === "me"}>Assigned to me</Button>
          <Button size="sm" variant={f.overdue ? "subtle" : "secondary"} icon="clock" onClick={() => setF((x) => ({ ...x, overdue: !x.overdue }))} aria-pressed={f.overdue}>Overdue only</Button>
          {Object.values(f).some(Boolean) && <Button size="sm" variant="ghost" icon="x" onClick={() => setF({ severity: "", status: "", provider: "", account: "", assignee: "", overdue: false })}>Clear filters</Button>}
        </>} />
      {error && !data ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Card>
          <DataTable caption="Findings" data={rows} columns={cols} getRowId={(r) => r.id} loading={loading && !data} rowHref={(r) => `/findings/${r.id}`} searchPlaceholder="Search findings, resources, checks" searchValue={q} onSearchChange={setQ}
            initialSort={[{ id: "severity", desc: false }]} hiddenColumns={["firstSeen", "checkId"]}
            toolbar={<>
              <FilterSelect label="Severity" value={f.severity} onChange={set("severity")} options={[{ value: "critical", label: "Critical" }, { value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }]} />
              <FilterSelect label="Status" value={f.status} onChange={set("status")} options={[{ value: "open", label: "Open (any active)" }, { value: "in_progress", label: "In progress" }, { value: "remediation_applied", label: "Remediation applied" }, { value: "risk_accepted", label: "Risk accepted" }, { value: "resolved", label: "Resolved" }]} />
              <FilterSelect label="Provider" value={f.provider} onChange={set("provider")} options={[{ value: "aws", label: "AWS" }, { value: "azure", label: "Azure" }, { value: "gcp", label: "GCP" }]} />
              <FilterSelect label="Account" value={f.account} onChange={set("account")} options={(accounts.data?.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
            </>}
            bulkActions={(can(role, "findings.assign") || can(role, "findings.status") || can(role, "findings.status_own")) ? (rs, clear) => (<>
              {can(role, "findings.assign") && <Button size="sm" icon="users" onClick={() => setAssignOpen(actionable(rs))} disabled={!actionable(rs).length}>Assign</Button>}
              {(can(role, "findings.status") || can(role, "findings.status_own")) && <Button size="sm" icon="clock" loading={pending} disabled={!actionable(rs).length} onClick={() => bulkStatus(actionable(rs), "in_progress", clear)}>Mark in progress</Button>}
              {(can(role, "findings.status") || can(role, "findings.status_own")) && <Button size="sm" variant="ghost" disabled={!actionable(rs).length} onClick={() => bulkStatus(actionable(rs), "open", clear)}>Reopen as Open</Button>}
            </>) : undefined}
            selectable
            csv={{ fileName: `findings-${isoDay()}.csv`, headers: ["Finding", "Check", "Title", "Severity", "Status", "Provider", "Account", "Resource", "Resource type", "Assignee", "First seen", "Due", "Overdue", "Resolved"], row: (r) => [r.id, r.checkId, r.checkTitle, r.severity, r.status, r.provider.toUpperCase(), r.accountName, r.resourceId, r.resourceType, r.assigneeName ?? "", r.firstSeen, r.open ? r.due : "", r.overdue ? "yes" : "no", r.resolvedAt ?? ""] }}
            totals={{ label: "Showing", cells: { severity: (rs) => `${rs.filter((r) => r.severity === "critical").length} C · ${rs.filter((r) => r.severity === "high").length} H`, due: (rs) => `${rs.filter((r) => r.overdue).length} overdue` } }} />
          <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
        </Card>
      )}
      <AssignModal rows={assignOpen} onClose={() => setAssignOpen(null)} />
    </PageTransition>
  );
}

function AssignModal({ rows, onClose }: { rows: FindingRow[] | null; onClose: () => void }) {
  const first = rows?.[0];
  const detail = useQuery(["finding-assignees", first?.id], () => findingsApi.get(first!.id), { enabled: Boolean(first) });
  const [who, setWho] = useState("");
  const { run, pending } = useAction();
  useEffect(() => { setWho(""); }, [rows]);
  return (
    <Modal open={Boolean(rows)} onClose={onClose} title={`Assign ${rows?.length ?? 0} finding${rows?.length === 1 ? "" : "s"}`} description="The assignee gets a notification with a link to the findings."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={pending} disabled={!who} onClick={async () => { const r = await run(() => findingsApi.bulkUpdate(rows!.map((x) => x.id), { assigneeId: who === "none" ? null : who }), { success: who === "none" ? "Findings unassigned" : "Findings assigned" }); if (r) onClose(); }}>Assign</Button></>}>
      <Field label="Assignee" htmlFor="assignee">
        <Select id="assignee" value={who} onChange={(e) => setWho(e.target.value)} data-autofocus>
          <option value="">Choose a person</option>
          <option value="none">Unassigned</option>
          {(detail.data?.data.assignees ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>
      </Field>
    </Modal>
  );
}

export function FindingDetailPage({ id }: { id: string }) {
  const { role } = useApp();
  const { data, loading, error, refetch } = useQuery(["finding", id], () => findingsApi.get(id));
  const { run, pending } = useAction();
  const [comment, setComment] = useState("");
  const [excOpen, setExcOpen] = useState(false);
  const [due, setDue] = useState("");
  const d = data?.data;
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const f = d.finding;
  const closed = f.status === "resolved" || f.status === "risk_accepted";
  const canStatus = canOn(role, "findings.status", d.owns);
  const canAssign = can(role, "findings.assign");
  const pendingException = d.exception && d.exception.status === "requested";
  return (
    <PageTransition>
      <PageHeader eyebrow={<span className="flex items-center gap-2"><Mono>{f.id}</Mono><ProviderChip provider={f.provider} /><SeverityChip severity={f.severity} /></span>} title={d.check.title} crop="findings"
        description={<span className="flex flex-wrap items-center gap-2"><FindingStatusBadge status={f.status} />{f.open && <span className={cx(f.overdue && "font-semibold text-danger-700")}>Due {fmtDate(f.due)}{f.overdue ? " · overdue" : ""}</span>}</span>}
        actions={<>
          {canStatus && !closed && f.status !== "remediation_applied" && f.status !== "in_progress" && <Button icon="clock" loading={pending} onClick={() => run(() => findingsApi.update(f.id, { status: "in_progress" }), { success: "Marked in progress" })}>Mark in progress</Button>}
          {canStatus && !closed && f.status !== "remediation_applied" && f.status !== "open" && <Button variant="ghost" onClick={() => run(() => findingsApi.update(f.id, { status: "open" }), { success: "Set to Open" })}>Set to Open</Button>}
          {can(role, "evidence.add") && d.controls.length > 0 && <Link href={`/evidence?add=${encodeURIComponent(d.controls[0].id)}&finding=${id}${f.resolvedScanId ? "&scan=" + f.resolvedScanId : ""}`}>{f.resolvedScanId ? "Generate scan evidence" : "Add evidence"}</Link>}
          {canOn(role, "exceptions.request", d.owns) && !closed && f.status !== "remediation_applied" && !pendingException && <Button icon="exception" onClick={() => setExcOpen(true)}>Request exception</Button>}
          <ButtonLink href={`/checks/${d.check.id}`} variant="ghost" icon="check">View check</ButtonLink>
        </>} />
      {f.status === "remediation_applied" && <div className="mb-5"><Callout tone="info" title="Waiting for verification">The next scan of {d.account.name} checks the fix. <Link href={`/accounts/${d.account.id}`}>Run a scan now</Link> to verify it sooner.</Callout></div>}
      {d.exception && <div className="mb-5"><Callout tone={d.exception.status === "approved" ? "success" : d.exception.status === "rejected" ? "danger" : "info"} title={`Risk exception ${d.exception.id}`}><span className="flex flex-wrap items-center gap-2"><ExceptionStatusBadge status={d.exception.status} /> Expires {fmtDate(d.exception.expiresAt)} · <Link href={`/exceptions/${d.exception.id}`}>Open exception</Link></span></Callout></div>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="p-5">
            <h2 className="mb-3 text-[16px] font-semibold">Resource</h2>
            <DefList items={[
              ["Resource", d.resource.name], ["Type", d.resource.type],
              ["Identifier", <Mono key="id" className="break-all">{d.resource.id}</Mono>], ["Account", <Link key="a" href={`/accounts/${d.account.id}`}>{d.account.name}</Link>],
              ["Region", <Mono key="r">{d.resource.region}</Mono>], ["Tags", Object.entries(d.resource.tags ?? {}).map(([k, v]) => `${k}=${v}`).join(", ")],
              ["First seen", fmtDateTime(f.firstSeen)], ["Last seen", fmtDateTime(f.lastSeen)],
            ]} />
          </Card>
          <Card className="p-5">
            <h2 className="mb-2 text-[16px] font-semibold">Why this matters</h2>
            <p className="text-sm text-ink-700">{d.check.rationale}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-[13px] text-ink-700"><Badge>{d.check.source}</Badge><Mono className="text-ink-500">{d.check.sourceRef}</Mono></div>
            <h3 className="mb-2 mt-4 text-sm font-semibold">Mapped controls</h3>
            <ul className="flex flex-wrap gap-2">{d.controls.map((c) => <li key={c.id}><Link href={`/frameworks/${c.framework}/controls/${encodeURIComponent(c.id)}`} className="inline-flex items-center gap-1 rounded-full border border-line-strong px-2.5 py-0.5 font-mono text-[12px] text-ink-900 no-underline hover:border-brand-400">{c.framework.startsWith("CIS") ? "CIS " : ""}{c.ref}</Link></li>)}</ul>
          </Card>
          {d.check.remediation && !closed && canOn(role, "remediation.generate", d.owns) && <RemediationPanel checkId={d.check.id} findingIds={[f.id]} existing={d.remediation} owns={d.owns} provider={d.check.provider} />}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="p-5">
            <h2 className="mb-3 text-[16px] font-semibold">Ownership</h2>
            {canAssign && !closed ? (
              <div className="flex flex-col gap-3">
                <Field label="Assignee" htmlFor="assign"><Select id="assign" value={f.assigneeId ?? ""} onChange={(e) => run(() => findingsApi.update(f.id, { assigneeId: e.target.value || null }), { success: e.target.value ? "Assignee updated" : "Unassigned" })}>
                  <option value="">Unassigned</option>{d.assignees.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
                <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (due) run(() => findingsApi.update(f.id, { dueOverride: new Date(due + "T12:00:00Z").toISOString() }), { success: "Due date updated" }).then(() => setDue("")); }}>
                  <Field label="Override due date" htmlFor="due" hint={`SLA due date: ${fmtDate(f.due)}`} className="flex-1"><Input id="due" type="date" value={due} min={isoDay()} onChange={(e) => setDue(e.target.value)} /></Field>
                  <Button type="submit" disabled={!due}>Set</Button>
                  {f.dueOverride && <Button variant="ghost" onClick={() => run(() => findingsApi.update(f.id, { dueOverride: null }), { success: "Due date reset to SLA" })}>Reset</Button>}
                </form>
              </div>
            ) : <DefList items={[["Assignee", f.assigneeName ?? "Unassigned"], ["Due", f.open ? fmtDate(f.due) : "—"]]} />}
          </Card>
          <Card>
            <CardHeader title="History" icon="activity" />
            <ol className="flex flex-col gap-0 px-5 pb-4">
              {d.finding.history.slice().reverse().map((h, i) => (
                <li key={i} className="relative border-l-2 border-line pb-4 pl-4 last:pb-0">
                  <span className="absolute -left-[5px] top-1.5 h-2 w-2 rounded-full bg-secondary-400" aria-hidden="true" />
                  <p className="text-sm text-ink-900">{h.text}</p>
                  <p className="text-[12px] text-ink-500">{h.byName} · {fmtRelative(h.at)}</p>
                </li>
              ))}
            </ol>
            {canStatus && (
              <form className="flex flex-col gap-2 border-t border-line p-4" onSubmit={async (e) => { e.preventDefault(); if (!comment.trim()) return; const r = await run(() => findingsApi.update(f.id, { comment }), { success: "Comment added" }); if (r) setComment(""); }}>
                <label htmlFor="comment" className="text-[13px] font-medium">Add a comment</label>
                <Textarea id="comment" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Context for the team or the auditor" />
                <div><Button type="submit" size="sm" disabled={!comment.trim()} loading={pending}>Comment</Button></div>
              </form>
            )}
          </Card>
        </div>
      </div>
      <ExceptionRequestModal open={excOpen} onClose={() => setExcOpen(false)} findingIds={[f.id]} label={`${f.id} · ${d.check.title}`} />
    </PageTransition>
  );
}
