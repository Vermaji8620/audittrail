"use client";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { Icon, type IconName } from "@/components/icons/Icon";
import { LogoMark, Wordmark } from "@/components/brand/Logo";
import { Badge, Button, Card, CardHeader, ErrorState, Field, LoadMore, PageSkeleton, Select, Skeleton, Toggle, cx } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { can } from "@/lib/permissions";
import { reportsApi } from "@/services/api";
import { buildPdf, savePdf, type PdfSection } from "@/lib/pdf";
import { downloadCsv, fileSafe } from "@/utils/export";
import { fmtDate, fmtNum, fmtPct, fmtRelative } from "@/utils/format";
import { useToast } from "@/components/ui/overlays";

interface Data {
  tenant: { id: string; name: string };
  period: { key: string; label: string; start: number; end: number; timezone: string };
  sourceSnapshotId: string;
  summary: null | { scores: { framework: string; score: number | null; prev: number | null; passed: number; failed: number; pending: number; excluded: number; passing: number; partial: number; failing: number; manual: number }[]; open: number; overdue: number; mttr: number | null; coverage: { pct: number; current: number; total: number }; severity: Record<"critical" | "high" | "medium" | "low", number>; hoursSaved: number };
  frameworks: { framework: { key: string; name: string; shortName: string; version: string }; score: { score: number | null; passed: number; failed: number; pending: number; excluded: number; passing: number; partial: number; failing: number; manual: number }; controls: { ref: string; title: string; domain: string; status: string; open: number; ratio: number | null; pending?: number; excluded?: number }[] }[];
  openFindings: { id: string; checkId: string; severity: string; accountName: string; resourceName: string; assigneeName?: string; firstSeen: string; due: string }[];
  resolvedInPeriod: { id: string; checkId: string; severity: string; accountName: string; firstSeen: string; resolvedAt?: string }[];
  remediations: { id: string; checkId: string; findingIds: string[]; format: string; status: string; generatedByName: string; generatedAt: string; appliedAt?: string; verifiedAt?: string }[];
  exceptions: { id: string; checkId: string; status: string; findingIds: string[]; justification: string; compensatingControl: string; requesterName: string; approverName: string; expiresAt: string }[];
  packages: { id: string; name: string; auditType: string; auditorFirm: string; periodStart: string; periodEnd: string; readiness: { pct: number; total: number; covered: number }; controls: { ref: string; title: string; state: string; acknowledged: boolean; items: { id: string; collectedAt: string; sha256: string }[] }[] }[];
}
interface ReportDef { key: string; title: string; icon: IconName; description: string; auditor?: boolean; needsFramework?: "any" | "cis"; needsPackage?: boolean; landscape?: boolean;
  build: (d: Data, o: { framework?: string; packageId?: string }) => { sections: PdfSection[]; csv: { headers: string[]; rows: (string | number)[][] } } }

const FWL: Record<string, string> = { SOC2: "SOC 2", ISO27001: "ISO 27001", "CIS-AWS": "CIS AWS", "CIS-AZ": "CIS Azure", "CIS-GCP": "CIS GCP" };
const STATUS: Record<string, string> = { passing: "Passing", partial: "Partial", failing: "Failing", not_assessed: "Not assessed", manual: "Manual evidence" };

const REPORTS: ReportDef[] = [
  { key: "executive", title: "Executive compliance summary", icon: "dashboard", description: "Framework scores, open findings by severity, SLA performance and evidence coverage for leadership.",
    build: (d) => {
      const s = d.summary!;
      const kpis = [...s.scores.map((x) => ({ label: `${FWL[x.framework]} score`, value: fmtPct(x.score) })), { label: "Open findings", value: fmtNum(s.open) }, { label: "Overdue", value: fmtNum(s.overdue) }, { label: "MTTR", value: s.mttr === null ? "—" : `${s.mttr} days` }, { label: "Evidence coverage", value: `${s.coverage.pct}%` }];
      const sev = [["Critical", s.severity.critical], ["High", s.severity.high], ["Medium", s.severity.medium], ["Low", s.severity.low]] as [string, number][];
      return {
        sections: [
          { kpis },
          { paragraphs: [`At the end of ${d.period.label}, ${d.tenant.name} had ${s.open} open findings (${s.severity.critical} critical, ${s.severity.high} high), of which ${s.overdue} were past their SLA due date. Evidence was current for ${s.coverage.current} of ${s.coverage.total} controls in scope. Estimated analyst time saved by automated evidence collection this period: ${s.hoursSaved} hours.`] },
          { heading: "Framework scores", table: { head: ["Framework", "Score", "Previous month", "Passing", "Partial", "Failing", "Manual"], body: s.scores.map((x) => [FWL[x.framework], fmtPct(x.score), fmtPct(x.prev), x.passing, x.partial, x.failing, x.manual]) } },
          { heading: "Open findings by severity", table: { head: ["Severity", "Open"], body: sev } },
        ],
        csv: { headers: ["Metric", "Value"], rows: [...kpis.map((k) => [k.label, k.value]), ...sev.map(([k, v]) => [`Open ${k.toLowerCase()}`, v])] },
      };
    } },
  { key: "framework", title: "Framework control status", icon: "framework", description: "Every control with its status, passing checks, open findings and domain.", needsFramework: "any",
    build: (d, o) => {
      const f = d.frameworks.find((x) => x.framework.key === o.framework) ?? d.frameworks[0];
      const rows = f.controls.map((c) => [c.ref, c.title, c.domain, STATUS[c.status], c.ratio === null ? "—" : `${Math.round(c.ratio * 100)}%`, c.open]);
      return { sections: [{ kpis: [{ label: "Score", value: fmtPct(f.score.score) }, { label: "Passing", value: String(f.score.passing) }, { label: "Partial", value: String(f.score.partial) }, { label: "Failing", value: String(f.score.failing) }] }, { heading: f.framework.name, table: { head: ["Control", "Title", "Domain", "Status", "Checks passing", "Open"], body: rows, columnStyles: { 1: { cellWidth: 160 } } } }],
        csv: { headers: ["Control", "Title", "Domain", "Status", "Checks passing", "Open findings"], rows } };
    } },
  { key: "findings", title: "Open findings and SLA", icon: "finding", description: "Every open finding with owner, due date and SLA status at the end of the period.", landscape: true,
    build: (d) => {
      const rows = d.openFindings.sort((a, b) => a.due.localeCompare(b.due)).map((f) => [f.id, f.checkId, f.severity, f.accountName, f.resourceName, f.assigneeName ?? "Unassigned", fmtDate(f.firstSeen), fmtDate(f.due), Date.parse(f.due) < d.period.end ? "Overdue" : "Within SLA"]);
      const overdue = rows.filter((r) => r[8] === "Overdue").length;
      return { sections: [{ kpis: [{ label: "Open", value: String(rows.length) }, { label: "Overdue", value: String(overdue) }, { label: "Within SLA", value: String(rows.length - overdue) }] }, { heading: "Open findings", table: { head: ["Finding", "Check", "Severity", "Account", "Resource", "Assignee", "First seen", "Due", "SLA"], body: rows } }],
        csv: { headers: ["Finding", "Check", "Severity", "Account", "Resource", "Assignee", "First seen", "Due", "SLA"], rows } };
    } },
  { key: "remediation", title: "Remediation activity", icon: "remediation", description: "Findings resolved during the period and remediation scripts generated, applied and verified.",
    build: (d) => {
      const res = d.resolvedInPeriod.map((f) => [f.id, f.checkId, f.severity, f.accountName, fmtDate(f.firstSeen), fmtDate(f.resolvedAt), Math.max(0, Math.round((Date.parse(f.resolvedAt!) - Date.parse(f.firstSeen)) / 86400000))]);
      const rem = d.remediations.map((r) => [r.id, r.checkId, r.findingIds.length, r.format, r.status, r.generatedByName, fmtDate(r.generatedAt)]);
      const avg = d.summary?.mttr ?? null;
      return { sections: [{ kpis: [{ label: "Resolved this period", value: String(res.length) }, { label: "Average days to resolve", value: avg === null ? "—" : String(avg) }, { label: "Scripts generated", value: String(rem.length) }] }, { heading: "Resolved findings", table: { head: ["Finding", "Check", "Severity", "Account", "First seen", "Resolved", "Days"], body: res } }, ...(rem.length ? [{ heading: "Remediation scripts", table: { head: ["Remediation", "Check", "Findings", "Format", "Status", "Generated by", "Date"], body: rem } }] : [])],
        csv: { headers: ["Record type", "ID", "Check", "Severity", "Account", "Finding count", "Format", "Status", "Actor", "Started", "Completed", "Days to resolve"], rows: [...res.map((r) => ["Resolved finding", r[0], r[1], r[2], r[3], "", "", "resolved", "", r[4], r[5], r[6]]), ...d.remediations.map((r) => ["Remediation", r.id, r.checkId, "", "", r.findingIds.length, r.format, r.status, r.generatedByName, fmtDate(r.generatedAt), r.verifiedAt ? fmtDate(r.verifiedAt) : r.appliedAt ? fmtDate(r.appliedAt) : "", ""]) ] } };
    } },
  { key: "exceptions", title: "Risk exception register", icon: "exception", description: "Every risk exception with justification, compensating control, approver and expiry.", landscape: true,
    build: (d) => {
      const rows = d.exceptions.map((e) => [e.id, e.checkId, e.status, e.findingIds.length, e.justification, e.compensatingControl, e.requesterName, e.approverName || "—", fmtDate(e.expiresAt)]);
      return { sections: [{ kpis: [{ label: "Approved", value: String(d.exceptions.filter((e) => e.status === "approved").length) }, { label: "Awaiting decision", value: String(d.exceptions.filter((e) => e.status === "requested").length) }, { label: "Expired", value: String(d.exceptions.filter((e) => e.status === "expired").length) }] }, { heading: "Register", table: { head: ["Exception", "Check", "Status", "Findings", "Justification", "Compensating control", "Requested by", "Approver", "Expires"], body: rows, columnStyles: { 4: { cellWidth: 170 }, 5: { cellWidth: 140 } } } }],
        csv: { headers: ["Exception", "Check", "Status", "Findings", "Justification", "Compensating control", "Requested by", "Approver", "Expires"], rows } };
    } },
  { key: "evidence-index", title: "Evidence package index", icon: "package", description: "Controls in an evidence package with the evidence fingerprint for each.", auditor: true, needsPackage: true, landscape: true,
    build: (d, o) => {
      const p = d.packages.find((x) => x.id === o.packageId) ?? d.packages[0];
      if (!p) return { sections: [{ paragraphs: ["No evidence packages are available."] }], csv: { headers: [], rows: [] } };
      const rows = p.controls.map((c) => [c.ref, c.title, c.state + (c.acknowledged && c.state !== "current" ? " (acknowledged)" : ""), c.items.length, c.items[0]?.id ?? "—", c.items[0] ? fmtDate(c.items[0].collectedAt) : "—", c.items[0]?.sha256 ?? "—"]);
      return { sections: [{ kpis: [{ label: "Package", value: p.id }, { label: "Readiness", value: `${p.readiness.pct}%` }, { label: "Controls", value: String(p.readiness.total) }, { label: "Covered", value: String(p.readiness.covered) }] }, { paragraphs: [`${p.name} · ${p.auditType} · ${p.auditorFirm} · period ${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}.`] }, { heading: "Controls and evidence", table: { head: ["Control", "Title", "Evidence", "Items", "Latest item", "Collected", "SHA-256"], body: rows, columnStyles: { 1: { cellWidth: 150 }, 6: { cellWidth: 150 } } } }],
        csv: { headers: ["Control", "Title", "Evidence", "Items", "Latest item", "Collected", "SHA-256"], rows } };
    } },
  { key: "cis", title: "CIS benchmark scorecard", icon: "check", description: "CIS recommendations by section with Level 1 and Level 2 results.", needsFramework: "cis",
    build: (d, o) => {
      const f = d.frameworks.find((x) => x.framework.key === o.framework) ?? d.frameworks.find((x) => x.framework.key.startsWith("CIS"))!;
      const bySec = new Map<string, { pass: number; total: number }>();
      for (const c of f.controls) { if (c.ratio === null) continue; const s = bySec.get(c.domain) ?? { pass: 0, total: 0 }; s.total++; if (c.status === "passing") s.pass++; bySec.set(c.domain, s); }
      const secRows = [...bySec.entries()].map(([k, v]) => [k, v.pass, v.total, `${Math.round((v.pass / v.total) * 100)}%`]);
      const rows = f.controls.map((c) => [c.ref, c.title, c.domain, STATUS[c.status], c.open]);
      return { sections: [{ kpis: [{ label: "Benchmark score", value: fmtPct(f.score.score) }, { label: "Recommendations passing", value: `${f.score.passing} of ${f.score.passing + f.score.partial + f.score.failing}` }] }, { heading: "By section", table: { head: ["Section", "Passing", "Assessed", "Pass rate"], body: secRows } }, { heading: "Recommendations", table: { head: ["Ref", "Recommendation", "Section", "Status", "Open findings"], body: rows, columnStyles: { 1: { cellWidth: 190 } } } }],
        csv: { headers: ["Ref", "Recommendation", "Section", "Status", "Open findings"], rows } };
    } },
];

export function ReportsPage() {
  const { period, role, tenant, user } = useApp();
  const { push } = useToast();
  const { data, loading, error, refetch } = useQuery(["report-data", tenant?.id, period], () => reportsApi.data(period), { enabled: Boolean(tenant?.id && period) });
  const history = usePagedQuery(["report-history", tenant?.id], (page, size) => reportsApi.history(page, size), { enabled: Boolean(tenant?.id) });
  const available = REPORTS.filter((r) => (role === "auditor" ? r.auditor : true));
  const [key, setKey] = useState(available[0]?.key ?? "executive");
  const def = available.find((r) => r.key === key) ?? available[0];
  const d: Data | undefined = data?.data;
  const frameworks = d ? (def?.needsFramework === "cis" ? d.frameworks.filter((f) => f.framework.key.startsWith("CIS")) : d.frameworks) : [];
  const [framework, setFramework] = useState("");
  const [packageId, setPackageId] = useState("");
  const [final, setFinal] = useState(false);
  const fw = frameworks.find((f) => f.framework.key === framework)?.framework.key ?? frameworks[0]?.framework.key;
  const pkg = d?.packages.find((p) => p.id === packageId)?.id ?? d?.packages[0]?.id;
  const built = useMemo(() => (d && def ? def.build(d, { framework: fw, packageId: pkg }) : null), [d, def, fw, pkg]);
  const canFinal = can(role, "reports.finalize");
  const isFinal = canFinal && final;
  const disabledReason = def?.needsFramework === "cis" && !frameworks.length ? "No CIS benchmark is in scope for this organization." : def?.needsPackage && !d?.packages.length ? "No evidence packages are available." : null;

  const fileBase = `${fileSafe(tenant?.name ?? "org")}-${def?.key}${fw && def?.needsFramework ? `-${fw}` : ""}${def?.needsPackage && pkg ? `-${pkg}` : ""}-${period}${isFinal ? "" : "-draft"}`.toLowerCase();
  const exportPdf = async () => {
    if (!built || !d || !def) return;
    const doc = buildPdf({ title: def.title, subtitle: def.needsFramework && fw ? FWL[fw] : def.needsPackage && pkg ? pkg : "All frameworks", org: d.tenant.name, period: d.period.label, generatedBy: user?.name ?? "", draft: !isFinal, sections: built.sections, landscape: def.landscape });
    savePdf(doc, `${fileBase}.pdf`);
    try {
      await reportsApi.record({ reportKey: def.key, title: def.title, period: d.period.key, format: "pdf", final: isFinal, fileName: `${fileBase}.pdf`, sourceSnapshotId: d.sourceSnapshotId, filters: { ...(def.needsFramework && fw ? { framework: fw as import("@/types").FrameworkKey } : {}), ...(def.needsPackage && pkg ? { packageId: pkg } : {}) }, ...(def.needsFramework && fw ? { framework: fw as import("@/types").FrameworkKey } : {}), ...(def.needsPackage && pkg ? { packageId: pkg } : {}) });
      await history.refetch();
      push({ tone: "success", title: `${def.title} downloaded`, body: `${fileBase}.pdf` });
    } catch {
      push({ tone: "info", title: `${def.title} downloaded`, body: "The file was saved, but report history could not be recorded." });
    }
  };
  const exportCsv = async () => {
    if (!built || !d || !def) return;
    downloadCsv(`${fileBase}.csv`, built.csv.headers, built.csv.rows);
    try {
      await reportsApi.record({ reportKey: def.key, title: def.title, period: d.period.key, format: "csv", final: isFinal, fileName: `${fileBase}.csv`, sourceSnapshotId: d.sourceSnapshotId, filters: { ...(def.needsFramework && fw ? { framework: fw as import("@/types").FrameworkKey } : {}), ...(def.needsPackage && pkg ? { packageId: pkg } : {}) }, ...(def.needsFramework && fw ? { framework: fw as import("@/types").FrameworkKey } : {}), ...(def.needsPackage && pkg ? { packageId: pkg } : {}) });
      await history.refetch();
      push({ tone: "success", title: `${def.title} downloaded`, body: `${fileBase}.csv` });
    } catch {
      push({ tone: "info", title: `${def.title} downloaded`, body: "The file was saved, but report history could not be recorded." });
    }
  };

  return (
    <PageTransition>
      <div className="no-print"><PageHeader title="Reports" description="Preview a report for the selected period, then download it as a branded PDF or CSV, or print it. Reports are marked Draft until a compliance manager issues them as final." crop="reports" /></div>
      {loading && !d ? <PageSkeleton variant="detail" /> : error ? <ErrorState message={error.message} onRetry={refetch} /> : d && def && (
        <div className="grid gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
          <div className="no-print flex flex-col gap-5">
            <Card>
              <CardHeader title="Catalog" />
              <ul className="flex flex-col px-2 pb-3" role="listbox" aria-label="Reports">
                {available.map((r) => (
                  <li key={r.key} role="option" aria-selected={r.key === def.key}>
                    <button type="button" onClick={() => setKey(r.key)} className={cx("flex w-full items-start gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors", r.key === def.key ? "bg-brand-50" : "hover:bg-canvas")}>
                      <span className={cx("mt-0.5", r.key === def.key ? "text-accent-text" : "text-ink-500")}><Icon name={r.icon} size={18} /></span>
                      <span className="min-w-0"><span className="block text-sm font-semibold text-ink-900">{r.title}</span><span className="block text-[12px] text-ink-500">{r.description}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="flex flex-col gap-4 p-5">
              <h2 className="text-[15px] font-semibold">Options</h2>
              <p className="text-[13px] text-ink-700">Period: <b>{d.period.label}</b> (change it in the header)</p>
              {def.needsFramework && frameworks.length > 0 && <Field label="Framework" htmlFor="rfw"><Select id="rfw" value={fw} onChange={(e) => setFramework(e.target.value)}>{frameworks.map((f) => <option key={f.framework.key} value={f.framework.key}>{f.framework.shortName}</option>)}</Select></Field>}
              {def.needsPackage && d.packages.length > 0 && <Field label="Evidence package" htmlFor="rpkg"><Select id="rpkg" value={pkg} onChange={(e) => setPackageId(e.target.value)}>{d.packages.map((p) => <option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}</Select></Field>}
              {canFinal ? <Toggle label="Issue as final" description="Removes the Draft label. Recorded in the activity log." checked={final} onChange={setFinal} /> : <p className="text-[12px] text-ink-500">Downloads are labelled Draft. A compliance manager or owner issues final reports.</p>}
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" icon="download" onClick={exportPdf} disabled={Boolean(disabledReason)}>Download PDF</Button>
                <Button icon="download" onClick={exportCsv} disabled={Boolean(disabledReason) || !built?.csv.headers.length}>CSV</Button>
                <Button icon="printer" onClick={() => window.print()} disabled={Boolean(disabledReason)}>Print</Button>
              </div>
            </Card>
          </div>
          <div className="min-w-0">
            {disabledReason ? <Card className="p-8 text-sm text-ink-700">{disabledReason}</Card> : built && <ReportPreview def={def} d={d} built={built} draft={!isFinal} subtitle={def.needsFramework && fw ? FWL[fw] : def.needsPackage && pkg ? pkg : "All frameworks"} />}
            <Card className="no-print mt-5">
              <CardHeader title="Download history" subtitle="Files generated from this workspace" icon="clock" />
              <ul className="divide-y divide-line">
                  {history.loading && !history.data && Array.from({ length: 4 }, (_, index) => <li key={index} className="px-5 py-3"><Skeleton className="h-5 w-full max-w-[420px]" /></li>)}
                  {!history.loading && (history.data?.data ?? []).length === 0 && <li className="px-5 py-6 text-sm text-ink-500">No reports downloaded yet.</li>}
                {(history.data?.data ?? []).map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                    <Icon name="file" size={16} className="text-ink-500" /><span className="font-mono text-[12px]">{h.fileName}</span>
                    <Badge tone={h.final ? "success" : "warning"}>{h.final ? "Final" : "Draft"}</Badge>
                    <span className="ml-auto text-ink-700">{h.generatedByName} · {fmtRelative(h.generatedAt)}</span>
                  </li>
                ))}
              </ul>
                <LoadMore shown={history.data?.data.length ?? 0} total={history.data?.meta.total ?? 0} loading={history.loadingMore} onClick={history.loadMore} />
            </Card>
          </div>
        </div>
      )}
    </PageTransition>
  );
}

function ReportPreview({ def, d, built, draft, subtitle }: { def: ReportDef; d: Data; built: { sections: PdfSection[] }; draft: boolean; subtitle: string }) {
  return (
    <article className="print-area overflow-hidden rounded-xl border border-line bg-surface shadow-card" aria-label={`${def.title} preview`}>
      <div className="flex items-center gap-3 border-b border-line px-6 py-4">
        <LogoMark size={26} /><Wordmark className="text-[15px]" />
        {draft && <span className="ml-auto rounded-full border border-warning-600/40 bg-warning-50 px-3 py-0.5 text-[12px] font-bold tracking-wider text-warning-700">DRAFT</span>}
      </div>
      <div className="flex flex-col gap-5 px-6 py-6">
        <header>
          <h2 className="text-[22px] font-semibold tracking-tight">{def.title}</h2>
          <p className="text-[13px] text-ink-500">{d.tenant.name} · {d.period.label} · {subtitle}</p>
          {d.summary && <p className="mt-2 text-[12px] text-ink-500">Score = passed ÷ (passed + failed) × 100. Pending ({d.summary.scores.reduce((n, x) => n + x.pending, 0)}) and excluded ({d.summary.scores.reduce((n, x) => n + x.excluded, 0)}) checks are shown separately and do not affect the score. Controls with no assessed checks are “Not assessed.”</p>}
        </header>
        {built.sections.map((s, i) => (
          <section key={i} className="flex flex-col gap-3">
            {s.heading && <h3 className="text-[15px] font-semibold">{s.heading}</h3>}
            {s.kpis && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{s.kpis.map((k) => <div key={k.label} className="rounded-[10px] border border-line bg-canvas p-3"><p className="text-[12px] uppercase tracking-wide text-ink-500">{k.label}</p><p className="tnum text-[20px] font-semibold">{k.value}</p></div>)}</div>}
            {s.paragraphs?.map((p, j) => <p key={j} className="text-sm leading-relaxed text-ink-700">{p}</p>)}
            {s.table && (
              <div className="scroll-x rounded-[10px] border border-line">
                <table className="w-full border-separate border-spacing-0 text-[13px]">
                  <thead><tr>{s.table.head.map((h) => <th key={h} scope="col" className="whitespace-nowrap border-b border-line bg-brand-50 px-3 py-2 text-left text-[12px] font-semibold text-accent-text">{h}</th>)}</tr></thead>
                  <tbody>
                    {s.table.body.length === 0 && <tr><td colSpan={s.table.head.length} className="px-3 py-4 text-center text-ink-500">No rows for this period.</td></tr>}
                    {s.table.body.slice(0, 60).map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className="border-b border-line px-3 py-1.5 align-top">{String(c)}</td>)}</tr>)}
                  </tbody>
                </table>
                {s.table.body.length > 60 && <p className="px-3 py-2 text-[12px] text-ink-500">Preview shows the first 60 of {s.table.body.length} rows. The PDF and CSV include every row.</p>}
              </div>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}
