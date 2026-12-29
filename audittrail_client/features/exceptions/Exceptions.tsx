"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Button, Card, CardHeader, DefList, ErrorState, Mono, PageSkeleton, SeverityChip } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { useQuery } from "@/hooks/useApi";
import { useAction } from "@/hooks/useAction";
import { can } from "@/lib/permissions";
import { exceptionsApi } from "@/services/api";
import { ExceptionStatusBadge, FindingStatusBadge } from "@/features/shared/status";
import { fmtDate, fmtDateTime, isoDay } from "@/utils/format";
import type { RiskException } from "@/types";

type Row = RiskException & { checkTitle: string; requesterName: string; approverName?: string; accountName?: string };

export function ExceptionsPage() {
  const { data, loading, error, refetch } = useQuery(["exceptions"], () => exceptionsApi.list());
  const [status, setStatus] = useState("");
  const rows = useMemo(() => (data?.data ?? []).filter((e) => !status || e.status === status), [data, status]);
  const soon = (data?.data ?? []).filter((e) => e.status === "approved" && Date.parse(e.expiresAt) - Date.now() < 30 * 86400000);
  const cols = useMemo<Col<Row>[]>(() => [
    { id: "id", accessorKey: "id", header: "Exception", cell: ({ row }) => <Mono>{row.original.id}</Mono> },
    { id: "checkTitle", accessorKey: "checkTitle", header: "Check", cell: ({ row }) => <span className="flex flex-col"><Mono className="text-[12px] text-ink-500">{row.original.checkId}</Mono>{row.original.checkTitle}</span> },
    { id: "status", accessorKey: "status", header: "Status", cell: ({ row }) => <ExceptionStatusBadge status={row.original.status} /> },
    { id: "findings", accessorFn: (r) => r.findingIds.length, header: "Findings" },
    { id: "accountName", accessorFn: (r) => r.accountName ?? "", header: "Account" },
    { id: "requesterName", accessorKey: "requesterName", header: "Requested by" },
    { id: "requestedAt", accessorKey: "requestedAt", header: "Requested", cell: ({ row }) => fmtDate(row.original.requestedAt) },
    { id: "expiresAt", accessorKey: "expiresAt", header: "Expires", cell: ({ row }) => fmtDate(row.original.expiresAt) },
  ], []);
  return (
    <PageTransition>
      <PageHeader title="Risk exceptions" description="Accepted risks with a justification, a compensating control and an end date. Approved exceptions pause work on affected findings until they expire." crop="exceptions" />
      {soon.length > 0 && (
        <Card className="mb-5"><CardHeader title="Expiring within 30 days" icon="calendar" />
          <ul className="divide-y divide-line">{soon.map((e) => <li key={e.id}><Link href={`/exceptions/${e.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm text-ink-900 no-underline hover:bg-canvas"><Mono>{e.id}</Mono>{e.checkTitle}<span className="ml-auto text-warning-700">Expires {fmtDate(e.expiresAt)}</span></Link></li>)}</ul>
        </Card>
      )}
      {error ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Card>
          <DataTable caption="Risk exceptions" data={rows} columns={cols} getRowId={(r) => r.id} loading={loading} rowHref={(r) => `/exceptions/${r.id}`} searchPlaceholder="Search exceptions" rightAlign={["findings"]}
            toolbar={<FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "requested", label: "Awaiting decision" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "expired", label: "Expired" }]} />}
            csv={{ fileName: `risk-exceptions-${isoDay()}.csv`, headers: ["Exception", "Check", "Status", "Findings", "Account", "Justification", "Compensating control", "Requested by", "Requested", "Decided by", "Decided", "Expires"], row: (e) => [e.id, e.checkId, e.status, e.findingIds.join(" "), e.accountName ?? "", e.justification, e.compensatingControl, e.requesterName, e.requestedAt, e.approverName ?? "", e.decidedAt ?? "", e.expiresAt] }}
            totals={{ label: "Total", cells: { findings: (rs) => rs.reduce((s, r) => s + r.findingIds.length, 0) } }} />
        </Card>
      )}
    </PageTransition>
  );
}

export function ExceptionDetailPage({ id }: { id: string }) {
  const { role, user } = useApp();
  const { data, loading, error, refetch } = useQuery(["exception", id], () => exceptionsApi.get(id));
  const [decision, setDecision] = useState<"approved" | "rejected" | null>(null);
  const { run, pending } = useAction();
  const d = data?.data;
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const e = d.exception;
  const canDecide = can(role, "exceptions.decide") && e.status === "requested" && e.requesterId !== user?.id;
  return (
    <PageTransition>
      <PageHeader eyebrow={<Mono>{e.id}</Mono>} title={d.check.title} crop="exceptions" description={<span className="flex flex-wrap items-center gap-2"><ExceptionStatusBadge status={e.status} /><span>Expires {fmtDate(e.expiresAt)}</span></span>}
        actions={canDecide ? <><Button variant="primary" icon="check-sm" onClick={() => setDecision("approved")}>Approve</Button><Button variant="danger" icon="x" onClick={() => setDecision("rejected")}>Reject</Button></> : undefined} />
      {can(role, "exceptions.decide") && e.status === "requested" && e.requesterId === user?.id && <p className="mb-4 text-sm text-ink-700">You requested this exception, so another compliance manager or owner needs to decide it.</p>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card className="p-5">
          <DefList items={[
            ["Justification", e.justification], ["Compensating control", e.compensatingControl],
            ["Requested by", `${e.requesterName} · ${fmtDateTime(e.requestedAt)}`], ["Decision", e.approverName ? `${e.approverName} · ${fmtDateTime(e.decidedAt)}` : e.status === "approved" || e.status === "rejected" ? `${e.status === "approved" ? "Approved" : "Rejected"} · approver unavailable` : e.status === "expired" ? "Expired" : "Awaiting decision"],
            ["Decision note", e.decisionNote ?? "—"], ["Check", <Link key="c" href={`/checks/${d.check.id}`}><Mono>{d.check.id}</Mono></Link>],
          ]} />
        </Card>
        <Card>
          <CardHeader title="Findings covered" subtitle={`${d.findings.length} finding${d.findings.length === 1 ? "" : "s"}`} />
          <ul className="divide-y divide-line">{d.findings.map((f) => (
            <li key={f.id}><Link href={`/findings/${f.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm text-ink-900 no-underline hover:bg-canvas"><Mono>{f.id}</Mono><span className="min-w-0 flex-1 truncate">{f.resourceName}</span><SeverityChip severity={f.severity} /><FindingStatusBadge status={f.status} /></Link></li>
          ))}</ul>
        </Card>
      </div>
      <ConfirmDialog open={decision !== null} onClose={() => setDecision(null)} loading={pending} tone={decision === "rejected" ? "danger" : "primary"}
        title={decision === "approved" ? `Approve ${e.id}?` : `Reject ${e.id}?`} confirmLabel={decision === "approved" ? "Approve exception" : "Reject exception"}
        withNote={decision === "rejected" ? "required" : true} notePlaceholder={decision === "approved" ? "Conditions or review notes" : "Why the risk can't be accepted"}
        body={decision === "approved" ? <>The {d.findings.length} finding{d.findings.length === 1 ? "" : "s"} will be marked Risk accepted until {fmtDate(e.expiresAt)}.</> : <>The findings stay open and count toward scores and SLAs.</>}
        onConfirm={async (note) => { await run(() => exceptionsApi.decide(e.id, decision!, note), { success: decision === "approved" ? "Exception approved" : "Exception rejected" }); setDecision(null); }} />
    </PageTransition>
  );
}
