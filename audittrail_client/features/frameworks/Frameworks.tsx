"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ScoreRing, Sparkline } from "@/components/charts";
import { PageHeader } from "@/components/layout/PageHeader";
import { Lift, PageTransition, Stagger, StaggerItem } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Badge, Button, ButtonLink, Card, CardHeader, ErrorState, LoadMore, Mono, PageSkeleton, Progress, ProviderChip, SeverityChip, Toggle } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/overlays";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { useAction } from "@/hooks/useAction";
import { can } from "@/lib/permissions";
import { checksApi, frameworksApi } from "@/services/api";
import { ControlStatusBadge, EvidenceStateBadge, FindingStatusBadge } from "@/features/shared/status";
import type { ControlStatus, EvidenceState } from "@/lib/engine";
import type { Check, Control, FrameworkKey } from "@/types";
import { downloadCsv } from "@/utils/export";
import { fmtDate, fmtNum, fmtPct } from "@/utils/format";

const refLabel = (c: { framework: FrameworkKey; ref: string }) => (c.framework.startsWith("CIS") ? `CIS ${c.ref}` : c.ref);

export function FrameworksPage() {
  const { period } = useApp();
  const { data, loading, error, refetch } = useQuery(["frameworks", period], () => frameworksApi.list(period), { enabled: Boolean(period) });
  return (
    <PageTransition>
      <PageHeader title="Frameworks" description="Each check maps to framework controls. Scores are the average, across assessed controls, of the share of each control's checks that pass." crop="frameworks" />
      {loading && !data ? <PageSkeleton variant="list" /> : error ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Stagger className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(data?.data ?? []).map((f) => (
            <StaggerItem key={f.framework.key}>
              <Lift className="h-full">
                <Link href={`/frameworks/${f.framework.key}`} className="flex h-full flex-col gap-4 rounded-xl border border-line bg-surface p-5 text-ink-900 no-underline shadow-card hover:shadow-popover">
                  <div className="flex items-start gap-4">
                    <ScoreRing value={f.score.score} label={`${f.framework.shortName} score`} />
                    <div className="min-w-0"><h2 className="text-[17px] font-semibold">{f.framework.shortName}</h2><p className="text-[13px] text-ink-500">{f.framework.version}</p>
                      {f.prev !== null && f.score.score !== null && <p className={`text-[12px] font-semibold ${f.score.score >= f.prev ? "text-success-700" : "text-danger-700"}`}>{f.score.score >= f.prev ? "▲" : "▼"} {fmtNum(Math.abs(f.score.score - f.prev), 1)} pts vs previous month</p>}</div>
                  </div>
                  <Sparkline values={f.series.map((s) => s.score)} label={`${f.framework.shortName} score, last 6 months`} />
                  <dl className="grid grid-cols-4 gap-2 text-center text-[12px]">
                    {([["Passing", f.score.passing], ["Partial", f.score.partial], ["Failing", f.score.failing], ["Manual", f.score.manual]] as const).map(([k, v]) => <div key={k} className="rounded-[8px] bg-canvas py-2"><dt className="text-ink-500">{k}</dt><dd className="tnum text-[15px] font-semibold">{v}</dd></div>)}
                  </dl>
                </Link>
              </Lift>
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </PageTransition>
  );
}

type CRow = Control & { status: ControlStatus; openCount: number; applicableChecks: number; passingChecks: number; ratio: number | null; evidence: EvidenceState };
export function FrameworkDetailPage({ fw }: { fw: FrameworkKey }) {
  const { period, tenant } = useApp();
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["framework", fw, period], async (page, size) => {
    const result = await frameworksApi.get(fw, period, page, size);
    return { data: result.data.controls, meta: result.data.controlsMeta, framework: result.data.framework, score: result.data.score, domains: result.data.domains };
  }, { enabled: Boolean(period) });
  const [status, setStatus] = useState("");
  const [domain, setDomain] = useState("");
  const d = data;
  const rows = useMemo(() => (d?.data ?? []).filter((c) => (!status || c.status === status) && (!domain || c.domain === domain)), [d, status, domain]);
  const cols = useMemo<Col<CRow>[]>(() => [
    { id: "ref", accessorFn: (r) => r.ref, header: "Control", sortFn: "alphanumeric", cell: ({ row }) => <span className="flex flex-col"><Mono className="text-[12px] text-ink-500">{refLabel(row.original)}</Mono><span>{row.original.title}</span></span> },
    { id: "domain", accessorKey: "domain", header: "Domain" },
    { id: "status", accessorKey: "status", header: "Status", cell: ({ row }) => <ControlStatusBadge status={row.original.status} /> },
    { id: "checks", accessorFn: (r) => r.ratio ?? -1, header: "Checks passing", cell: ({ row }) => row.original.applicableChecks ? <span className="tnum">{row.original.passingChecks}/{row.original.applicableChecks}</span> : <span className="text-ink-500">—</span> },
    { id: "openCount", accessorKey: "openCount", header: "Open findings" },
    { id: "evidence", accessorKey: "evidence", header: "Evidence", cell: ({ row }) => <EvidenceStateBadge state={row.original.evidence} /> },
  ], []);
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error && !d) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const s = d.score;
  return (
    <PageTransition>
      <PageHeader eyebrow={d.framework.version} title={d.framework.name} description={d.framework.description} crop="frameworks" />
      <div className="mb-5 grid gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
        <Card className="flex items-center gap-4 p-5"><ScoreRing value={s.score} size={88} label="Framework score" /><div><p className="text-[13px] text-ink-500">Score for {tenant?.name}</p><p className="tnum text-[28px] font-semibold">{fmtPct(s.score)}</p></div></Card>
        <Card className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-5">
          {([["Passing", s.passing, "success"], ["Partial", s.partial, "warning"], ["Failing", s.failing, "danger"], ["Not assessed", s.notAssessed, "neutral"], ["Manual evidence", s.manual, "brand"]] as const).map(([k, v]) => (
            <button key={k} type="button" onClick={() => setStatus({ Passing: "passing", Partial: "partial", Failing: "failing", "Not assessed": "not_assessed", "Manual evidence": "manual" }[k])} className="rounded-[10px] border border-line p-3 text-left hover:border-brand-300">
              <span className="block text-[12px] text-ink-500">{k}</span><span className="tnum block text-[22px] font-semibold">{v}</span>
            </button>
          ))}
        </Card>
      </div>
      <Card>
        <DataTable caption={`${d.framework.shortName} controls`} data={rows} columns={cols} getRowId={(r) => r.id} rowHref={(r) => `/frameworks/${fw}/controls/${encodeURIComponent(r.id)}`} searchPlaceholder="Search controls" rightAlign={["openCount", "checks"]} pageSize={50}
          toolbar={<>
            <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "passing", label: "Passing" }, { value: "partial", label: "Partial" }, { value: "failing", label: "Failing" }, { value: "not_assessed", label: "Not assessed" }, { value: "manual", label: "Manual evidence" }]} />
            <FilterSelect label="Domain" value={domain} onChange={setDomain} options={d.domains.map((x) => ({ value: x, label: x }))} />
          </>}
          csv={{ fileName: `${fw.toLowerCase()}-controls-${period}.csv`, headers: ["Control", "Title", "Domain", "Status", "Checks passing", "Checks applicable", "Open findings", "Evidence"], row: (c) => [refLabel(c), c.title, c.domain, c.status, c.passingChecks, c.applicableChecks, c.openCount, c.evidence] }}
          totals={{ label: "Controls", cells: { openCount: (rs) => fmtNum(rs.reduce((a, r) => a + r.openCount, 0)) } }} />
        <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
      </Card>
    </PageTransition>
  );
}

export function ControlDetailPage({ controlId }: { controlId: string }) {
  const { period } = useApp();
  const { data, loading, error, refetch } = useQuery(["control", controlId, period], () => frameworksApi.control(controlId, period), { enabled: Boolean(period) });
  const d = data?.data;
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const exportCsv = () => downloadCsv(`${d.control.id.replace(/[:.]/g, "-")}-status-${period}.csv`,
    ["Control", "Status", "Check", "Check title", "Applicable", "Open findings", "Finding", "Resource", "Account", "Severity"],
    d.checks.flatMap((c) => { const fs = d.findings.filter((f) => f.checkId === c.id); return fs.length ? fs.map((f) => [refLabel(d.control), d.status, c.id, c.title, c.applicable ? "yes" : "no", c.open, f.id, f.resourceId, f.accountName, f.severity]) : [[refLabel(d.control), d.status, c.id, c.title, c.applicable ? "yes" : "no", c.open, "", "", "", ""]]; }));
  return (
    <PageTransition>
      <PageHeader eyebrow={<span className="flex items-center gap-2"><Link href={`/frameworks/${d.control.framework}`}>{d.framework.shortName}</Link><Mono>{refLabel(d.control)}</Mono></span>} title={d.control.title} crop="frameworks"
        description={<span className="flex flex-wrap items-center gap-2"><ControlStatusBadge status={d.status} /><EvidenceStateBadge state={d.evidenceState} /><span>{d.control.domain}</span></span>}
        actions={<><Button icon="download" onClick={exportCsv}>Export CSV</Button><ButtonLink href={`/evidence?control=${encodeURIComponent(d.control.id)}`} icon="evidence">Evidence library</ButtonLink></>} />
      {d.ratio !== null && <Card className="mb-5 p-5"><div className="mb-2 flex justify-between text-sm"><span>Mapped checks passing</span><b className="tnum">{fmtPct(d.ratio * 100)}</b></div><Progress value={d.ratio * 100} label="Mapped checks passing" tone={d.status === "failing" ? "danger" : d.status === "partial" ? "warning" : "success"} /></Card>}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Mapped checks" subtitle={d.control.automated ? `${d.checks.filter((c) => c.applicable).length} apply to your connected clouds` : "This control is evidenced manually"} />
          <ul className="divide-y divide-line">
            {d.checks.length === 0 && <li className="px-5 py-6 text-sm text-ink-500">No automated checks map to this control. Upload manual evidence instead.</li>}
            {d.checks.map((c) => (
              <li key={c.id}><Link href={`/checks/${c.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm text-ink-900 no-underline hover:bg-canvas">
                <ProviderChip provider={c.provider} /><span className="min-w-0 flex-1"><Mono className="block text-[12px] text-ink-500">{c.id}</Mono>{c.title}</span>
                {!c.applicable ? <Badge>Not applicable</Badge> : c.open ? <Badge tone="danger" icon="alert">{c.open} failing</Badge> : <Badge tone="success" icon="check-circle">Passing</Badge>}
              </Link></li>
            ))}
          </ul>
        </Card>
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Failing resources" subtitle={`${d.findings.length} open finding${d.findings.length === 1 ? "" : "s"}`} />
            <ul className="max-h-[360px] divide-y divide-line overflow-y-auto">
              {d.findings.length === 0 && <li className="px-5 py-6 text-sm text-ink-500">No open findings for this control.</li>}
              {d.findings.map((f) => <li key={f.id}><Link href={`/findings/${f.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm text-ink-900 no-underline hover:bg-canvas"><Mono>{f.id}</Mono><span className="min-w-0 flex-1 truncate">{f.resourceName}</span><SeverityChip severity={f.severity} /><FindingStatusBadge status={f.status} /></Link></li>)}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Evidence" subtitle={`As of the end of the selected period`} />
            <ul className="divide-y divide-line">
              {d.evidence.length === 0 && <li className="px-5 py-6 text-sm text-ink-500">No evidence collected yet.</li>}
              {d.evidence.slice(0, 8).map((e) => <li key={e.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"><Mono>{e.id}</Mono><span className="min-w-0 flex-1 truncate">{e.title}</span><span className="text-[12px] text-ink-500">{fmtDate(e.collectedAt)}</span><EvidenceStateBadge state={e.state} /></li>)}
            </ul>
          </Card>
        </div>
      </div>
    </PageTransition>
  );
}

// ---------------------------------------------------------------- checks
type KRow = Check & { enabled: boolean; applicable: boolean; passRate: number | null; failing: number; evaluated: number; controls: number };
export function ChecksPage() {
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["checks"], (page, size) => checksApi.list(page, size));
  const [provider, setProvider] = useState("");
  const [severity, setSeverity] = useState("");
  const [state, setState] = useState("applicable");
  const rows = useMemo(() => (data?.data ?? []).filter((c) => (!provider || c.provider === provider) && (!severity || c.severity === severity) && (state === "" || (state === "applicable" ? c.applicable : state === "failing" ? c.failing > 0 : state === "disabled" ? !c.enabled : true))), [data, provider, severity, state]);
  const cols = useMemo<Col<KRow>[]>(() => [
    { id: "id", accessorKey: "id", header: "Check", cell: ({ row }) => <span className="flex flex-col"><Mono className="text-[12px] text-ink-500">{row.original.id}</Mono><span>{row.original.title}</span></span> },
    { id: "provider", accessorKey: "provider", header: "Provider", cell: ({ row }) => <ProviderChip provider={row.original.provider} /> },
    { id: "service", accessorKey: "service", header: "Service" },
    { id: "severity", accessorFn: (r) => ({ critical: 0, high: 1, medium: 2, low: 3 })[r.severity], header: "Severity", cell: ({ row }) => <SeverityChip severity={row.original.severity} /> },
    { id: "passRate", accessorFn: (r) => r.passRate ?? -1, header: "Pass rate", cell: ({ row }) => row.original.passRate === null ? <span className="text-ink-500">—</span> : `${fmtNum(row.original.passRate, 1)}%` },
    { id: "failing", accessorKey: "failing", header: "Failing" },
    { id: "controls", accessorKey: "controls", header: "Controls" },
    { id: "enabled", accessorFn: (r) => (r.enabled ? "Enabled" : "Disabled"), header: "State", cell: ({ row }) => row.original.enabled ? <Badge tone="success" icon="check-circle">Enabled</Badge> : <Badge icon="pause">Disabled</Badge> },
    { id: "source", accessorKey: "source", header: "Source" },
  ], []);
  return (
    <PageTransition>
      <PageHeader title="Check library" description={`${data?.meta.total ?? "—"} configuration checks across AWS, Azure and GCP, each mapped to SOC 2, ISO 27001 and CIS controls.`} crop="checks" />
      {error && !data ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Card>
          <DataTable caption="Checks" data={rows} columns={cols} getRowId={(r) => r.id} loading={loading && !data} rowHref={(r) => `/checks/${r.id}`} searchPlaceholder="Search checks" rightAlign={["passRate", "failing", "controls"]} hiddenColumns={["source"]}
            toolbar={<>
              <FilterSelect label="Show" value={state} onChange={setState} options={[{ value: "applicable", label: "Applicable to my clouds" }, { value: "failing", label: "Failing now" }, { value: "disabled", label: "Disabled" }]} />
              <FilterSelect label="Provider" value={provider} onChange={setProvider} options={[{ value: "aws", label: "AWS" }, { value: "azure", label: "Azure" }, { value: "gcp", label: "GCP" }]} />
              <FilterSelect label="Severity" value={severity} onChange={setSeverity} options={[{ value: "critical", label: "Critical" }, { value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }]} />
            </>}
            csv={{ fileName: "check-library.csv", headers: ["Check", "Title", "Provider", "Service", "Severity", "Resource type", "Source", "Source reference", "CIS reference", "Pass rate %", "Failing resources", "Enabled"], row: (c) => [c.id, c.title, c.provider.toUpperCase(), c.service, c.severity, c.resourceType, c.source, c.sourceRef, c.cisRef, c.passRate ?? "", c.failing, c.enabled ? "yes" : "no"] }}
            totals={{ label: "Checks", cells: { failing: (rs) => fmtNum(rs.reduce((a, r) => a + r.failing, 0)) } }} />
          <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
        </Card>
      )}
    </PageTransition>
  );
}

export function CheckDetailPage({ id }: { id: string }) {
  const { role } = useApp();
  const { data, loading, error, refetch } = useQuery(["check", id], () => checksApi.get(id));
  const [confirm, setConfirm] = useState(false);
  const { run, pending } = useAction();
  const d = data?.data;
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const c = d.check;
  return (
    <PageTransition>
      <PageHeader eyebrow={<span className="flex items-center gap-2"><Mono>{c.id}</Mono><ProviderChip provider={c.provider} /><SeverityChip severity={c.severity} /></span>} title={c.title} description={c.rationale} crop="checks"
        actions={<>{d.openFindings.length > 0 && <ButtonLink href={`/findings?q=${c.id}`} icon="finding">Open findings ({d.openFindings.length})</ButtonLink>}{c.remediation && d.openFindings.length > 0 && <ButtonLink href="/remediation" icon="remediation">Fix in bulk</ButtonLink>}</>} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="flex flex-col gap-4 p-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><p className="text-[12px] text-ink-500">Pass rate</p><p className="tnum text-[22px] font-semibold">{fmtPct(d.passRate.pct)}</p></div>
            <div><p className="text-[12px] text-ink-500">Evaluated</p><p className="tnum text-[22px] font-semibold">{d.passRate.evaluated}</p></div>
            <div><p className="text-[12px] text-ink-500">Failing</p><p className="tnum text-[22px] font-semibold">{d.passRate.failing}</p></div>
            <div><p className="text-[12px] text-ink-500">CIS</p><p className="font-mono text-[15px] font-semibold">{c.cisRef} · L{c.cisLevel}</p></div>
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-[12px] text-ink-500">Service</dt><dd>{c.service}</dd></div>
            <div><dt className="text-[12px] text-ink-500">Resource type</dt><dd>{c.resourceType}</dd></div>
            <div><dt className="text-[12px] text-ink-500">Source</dt><dd>{c.source}</dd></div>
            <div><dt className="text-[12px] text-ink-500">Source reference</dt><dd><Mono>{c.sourceRef}</Mono></dd></div>
          </dl>
          {can(role, "checks.configure") && <div className="border-t border-line pt-4"><Toggle label="Enabled for this organization" description="Disabled checks are not evaluated and don't count toward scores." checked={d.enabled} onChange={(v) => v ? run(() => checksApi.setEnabled(c.id, true), { success: `${c.id} enabled` }) : setConfirm(true)} /></div>}
        </Card>
        <Card>
          <CardHeader title="Mapped controls" subtitle="For frameworks in scope" />
          <ul className="divide-y divide-line">{d.controls.length === 0 && <li className="px-5 py-6 text-sm text-ink-500">No controls in scope map to this check.</li>}
            {d.controls.map((ctl) => <li key={ctl.id}><Link href={`/frameworks/${ctl.framework}/controls/${encodeURIComponent(ctl.id)}`} className="flex items-center gap-3 px-5 py-3 text-sm text-ink-900 no-underline hover:bg-canvas"><Mono>{refLabel(ctl)}</Mono><span className="min-w-0 flex-1 truncate">{ctl.title}</span></Link></li>)}
          </ul>
        </Card>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} tone="danger" title={`Disable ${c.id}?`} confirmLabel="Disable check" loading={pending}
        body={<>AuditTrail stops evaluating this check and its {d.openFindings.length} open finding{d.openFindings.length === 1 ? "" : "s"} stop counting toward scores. Auditors may ask why it was disabled.</>}
        onConfirm={async () => { await run(() => checksApi.setEnabled(c.id, false), { success: `${c.id} disabled` }); setConfirm(false); }} />
    </PageTransition>
  );
}
