"use client";
import Link from "next/link";
import { useState } from "react";
import { ChartLegend, PairedBars, SERIES, TrendChart } from "@/components/charts";
import { Icon, type IconName } from "@/components/icons/Icon";
import { PageHeader } from "@/components/layout/PageHeader";
import { CountUp, Lift, PageTransition, Stagger, StaggerItem } from "@/components/motion";
import { Button, ButtonLink, Card, CardHeader, ErrorState, PageSkeleton, Progress, ProviderChip, SeverityChip, cx, sevBg } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { useQuery } from "@/hooks/useApi";
import { can } from "@/lib/permissions";
import { dashboardApi } from "@/services/api";
import { AccountStatusBadge, PackageStatusBadge } from "@/features/shared/status";
import { RunScanModal } from "@/features/scans/RunScanModal";
import { fmtDate, fmtNum, fmtRelative, plural } from "@/utils/format";
import type { FrameworkKey, Provider, Severity } from "@/types";

const FW_LABEL: Record<FrameworkKey, string> = { SOC2: "SOC 2", ISO27001: "ISO 27001", "CIS-AWS": "CIS AWS", "CIS-AZ": "CIS Azure", "CIS-GCP": "CIS GCP" };

export function DashboardPage() {
  const { period, role, user, tenant } = useApp();
  const { data, loading, error, refetch } = useQuery(["dashboard", tenant?.id, period], () => dashboardApi.get(period), { enabled: Boolean(period) });
  const [scanOpen, setScanOpen] = useState(false);
  const d = data?.data;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <PageTransition>
      <PageHeader
        eyebrow={`${greet}, ${user?.name.split(" ")[0]}`}
        title="Compliance overview"
        description={d ? `${d.accounts.filter((a) => a.status !== "disconnected").length} accounts monitored · ${d.checksEvaluated} checks enabled · last scan finished ${fmtRelative(d.lastScanAt)}` : "Posture, findings and audit readiness for the selected period."}
        crop="dashboard"
        actions={<>
          {(can(role, "scans.run") || can(role, "scans.run_own")) && <Button variant="primary" icon="scan" onClick={() => setScanOpen(true)}>Run scan</Button>}
          {can(role, "accounts.manage") && <ButtonLink href="/accounts/new" icon="cloud-account">Connect account</ButtonLink>}
          {can(role, "packages.manage") && <ButtonLink href="/audits/new" icon="package">New evidence package</ButtonLink>}
          <ButtonLink href="/findings?overdue=1" icon="severity">Review overdue findings</ButtonLink>
          {can(role, "reports.export") && <ButtonLink href="/reports" icon="report">Generate report</ButtonLink>}
        </>}
      />
      {loading && !d ? <PageSkeleton variant="dashboard" /> : error ? <ErrorState message={error.message} onRetry={refetch} /> : d && (
        <div className="flex flex-col gap-5">
          <Stagger className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {d.scores.map((s) => (
              <StaggerItem key={s.framework}><Kpi href={`/frameworks/${s.framework}`} icon="control" label={`${FW_LABEL[s.framework]} score`} value={s.score} decimals={1} suffix="%" delta={s.score !== null && s.prev !== null ? Math.round((s.score - s.prev) * 10) / 10 : null} deltaUnit=" pts" good="up" sub={`${s.passed} passed · ${s.failed} failed · ${s.pending} pending · ${s.excluded} excluded`} /></StaggerItem>
            ))}
            <StaggerItem><Kpi href="/findings?status=open" icon="finding" label="Open findings" value={d.open} sub={`${d.severity.critical} critical · ${d.severity.high} high`} /></StaggerItem>
            <StaggerItem><Kpi href="/findings?overdue=1" icon="severity" label="Overdue findings" value={d.overdue} delta={d.overdue - d.overduePrev} good="down" sub="past SLA due date" /></StaggerItem>
            <StaggerItem><Kpi href="/remediation" icon="remediation" label="Mean time to remediate" value={d.mttr} decimals={1} suffix=" d" delta={d.mttr !== null && d.mttrPrev !== null ? Math.round((d.mttr - d.mttrPrev) * 10) / 10 : null} deltaUnit=" d" good="down" sub={d.period.label} /></StaggerItem>
            <StaggerItem><Kpi href="/evidence" icon="evidence" label="Evidence coverage" value={d.coverage.pct} decimals={1} suffix="%" sub={`${d.coverage.missing + d.coverage.stale} controls need evidence`} /></StaggerItem>
            <StaggerItem><Kpi href="/evidence" icon="clock" label="Analyst hours saved" value={d.hoursSaved} decimals={1} suffix=" h" sub="Estimated · automated evidence" /></StaggerItem>
          </Stagger>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader title="Framework score trend" subtitle={`12 months to ${d.period.label}`} actions={<ChartLegend items={d.scores.map((s, i) => ({ label: FW_LABEL[s.framework], color: SERIES[i], dash: ["", "6 4", "2 4"][i] }))} />} />
              <div className="px-3 pb-4">
                <TrendChart label="Framework scores by month" data={d.series.map((m) => ({ label: m.label, ...Object.fromEntries(d.scores.map((s) => [s.framework, m.scores[s.framework] ?? null])) }))} series={d.scores.map((s) => ({ key: s.framework, label: FW_LABEL[s.framework] }))} domain={[40, 100]} />
              </div>
            </Card>
            <NextAudit pkg={d.nextPackage} />
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Card>
              <CardHeader title="Findings opened vs resolved" subtitle="Per month" actions={<ChartLegend items={[{ label: "Opened", color: "rgb(var(--chart-5))", shape: "box" }, { label: "Resolved", color: "rgb(var(--chart-2))", shape: "box" }]} />} />
              <div className="px-3 pb-4"><PairedBars label="Findings opened and resolved per month" data={d.series.map((m) => ({ label: m.label, opened: m.opened, resolved: m.resolved }))} a={{ key: "opened", label: "Opened", color: "rgb(var(--chart-5))" }} b={{ key: "resolved", label: "Resolved", color: "rgb(var(--chart-2))" }} /></div>
            </Card>
            <Card>
              <CardHeader title="Open findings by provider" subtitle={`As of ${fmtDate(d.period.end)}`} />
              <div className="flex flex-col gap-4 px-5 pb-5">
                {(Object.keys(d.byProvider) as Provider[]).length === 0 && <p className="text-sm text-ink-500">No open findings at the end of this period.</p>}
                {(Object.entries(d.byProvider) as [Provider, Record<Severity, number>][]).map(([p, counts]) => {
                  const total = Object.values(counts).reduce((a, b) => a + b, 0);
                  const max = Math.max(...Object.values(d.byProvider).map((c) => Object.values(c).reduce((a, b) => a + b, 0)));
                  return (
                    <div key={p} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-[13px]"><span className="flex items-center gap-2"><ProviderChip provider={p} />{plural(d.accounts.filter((a) => a.provider === p).length, "account")}</span><b className="tnum">{total}</b></div>
                      <div className="flex h-3.5 gap-[2px] overflow-hidden rounded-[4px] bg-canvas" style={{ width: `${Math.max(8, (total / max) * 100)}%` }} role="img" aria-label={`${p.toUpperCase()}: ${counts.critical} critical, ${counts.high} high, ${counts.medium} medium, ${counts.low} low`}>
                        {(["critical", "high", "medium", "low"] as Severity[]).filter((s) => counts[s]).map((s) => <div key={s} className={sevBg(s)} style={{ width: `${(counts[s] / total) * 100}%` }} />)}
                      </div>
                    </div>
                  );
                })}
                <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3" aria-label="Severity totals">
                  {(["critical", "high", "medium", "low"] as Severity[]).map((s) => <li key={s} className="flex items-center gap-1.5"><SeverityChip severity={s} /><b className="tnum text-[13px]">{d.severity[s]}</b></li>)}
                </ul>
              </div>
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader title="Top failing checks" subtitle="Ranked by severity, then affected resources" actions={<Link href="/findings?status=open" className="text-sm">View all findings</Link>} />
              <div className="scroll-x">
                <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
                  <caption className="sr-only">Top failing checks</caption>
                  <thead><tr>{["Check", "Provider", "Severity", "Resources", "Controls"].map((h, i) => <th key={h} scope="col" className={cx("border-b border-line bg-canvas px-4 py-2 text-[12px] font-semibold uppercase tracking-wide text-ink-500", i === 3 ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
                  <tbody>
                    {d.top.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-ink-500">{d.scores.every((score) => score.passed + score.failed === 0) ? "No checks were assessed in this period." : "Every enabled check is passing."}</td></tr>}
                    {d.top.map((t) => (
                      <tr key={t.check.id} className="hover:bg-brand-50/60">
                        <td className="border-b border-line px-4 py-2.5"><Link href={`/checks/${t.check.id}`} className="block text-ink-900 no-underline hover:underline"><span className="block font-mono text-[12px] text-ink-500">{t.check.id}</span>{t.check.title}</Link></td>
                        <td className="border-b border-line px-4 py-2.5"><ProviderChip provider={t.check.provider} /></td>
                        <td className="border-b border-line px-4 py-2.5"><SeverityChip severity={t.check.severity} /></td>
                        <td className="tnum border-b border-line px-4 py-2.5 text-right">{t.resources}</td>
                        <td className="border-b border-line px-4 py-2.5 font-mono text-[13px]">{t.controls.join(", ") || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card>
              <CardHeader title="Account health" actions={<Link href="/accounts" className="text-sm">All accounts</Link>} />
              <ul className="flex flex-col px-2 pb-3">
                {d.accounts.slice().sort((a, b) => (a.status === "connected" ? 1 : 0) - (b.status === "connected" ? 1 : 0)).slice(0, 7).map((a) => (
                  <li key={a.id}><Link href={`/accounts/${a.id}`} className="flex items-center gap-3 rounded-[9px] px-3 py-2 text-sm text-ink-900 no-underline hover:bg-canvas"><ProviderChip provider={a.provider} /><span className="min-w-0 flex-1 truncate">{a.name}</span><AccountStatusBadge status={a.status} /></Link></li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
      <RunScanModal open={scanOpen} onClose={() => setScanOpen(false)} />
    </PageTransition>
  );
}

function Kpi({ href, icon, label, value, decimals = 0, suffix = "", sub, delta, deltaUnit = "", good }: { href: string; icon: IconName; label: string; value: number | null; decimals?: number; suffix?: string; sub: string; delta?: number | null; deltaUnit?: string; good?: "up" | "down" }) {
  const better = delta === null || delta === undefined || delta === 0 ? null : good === "up" ? delta > 0 : delta < 0;
  return (
    <Lift className="h-full">
      <Link href={href} className="flex h-full flex-col gap-2 rounded-xl border border-line bg-surface p-4 text-ink-900 no-underline shadow-card transition-shadow hover:shadow-popover">
        <span className="flex items-center gap-2 text-[13px] text-ink-500"><Icon name={icon} size={17} />{label}</span>
        <span className="text-[28px] font-semibold leading-none tracking-tight">{value === null ? "—" : <CountUp value={value} decimals={decimals} suffix={suffix} />}</span>
        <span className="mt-auto flex flex-wrap items-center gap-1.5 text-[12px]">
          {better !== null && delta !== undefined && delta !== null && <span className={cx("font-semibold", better ? "text-success-700" : "text-danger-700")}>{delta > 0 ? "▲" : "▼"} {fmtNum(Math.abs(delta), deltaUnit === " pts" || deltaUnit === " d" ? 1 : 0)}{deltaUnit}<span className="sr-only">{better ? " (better)" : " (worse)"}</span></span>}
          <span className="text-ink-500">{sub}</span>
        </span>
      </Link>
    </Lift>
  );
}

function NextAudit({ pkg }: { pkg: { id: string; name: string; auditType: string; periodStart: string; periodEnd: string; status: import("@/types").PackageStatus; readiness: { pct: number; gaps: number; acknowledged: number; total: number; covered: number } } | null }) {
  if (!pkg) return (
    <Card><CardHeader title="Next audit" icon="package" /><div className="px-5 pb-5 text-sm text-ink-700">No active evidence package. Create one to track readiness for your next audit.<div className="mt-3"><ButtonLink href="/audits/new" size="sm" icon="plus">New evidence package</ButtonLink></div></div></Card>
  );
  const days = Math.ceil((Date.parse(pkg.periodEnd) - Date.now()) / 86400000);
  return (
    <Card className="flex flex-col">
      <CardHeader title="Next audit" icon="package" actions={<PackageStatusBadge status={pkg.status} />} />
      <div className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <div><div className="text-[18px] font-semibold">{pkg.auditType}</div><div className="font-mono text-[12px] text-ink-500">{pkg.id} · period {fmtDate(pkg.periodStart)} – {fmtDate(pkg.periodEnd)}</div></div>
        <div className="flex items-baseline gap-2"><span className="tnum text-[36px] font-semibold leading-none">{Math.max(0, days)}</span><span className="text-sm text-ink-700">{days >= 0 ? "days until the period closes" : "days since the period closed"}</span></div>
        <div className="flex flex-col gap-1.5"><div className="flex justify-between text-[13px]"><span>Package readiness</span><b className="tnum">{pkg.readiness.pct}%</b></div><Progress value={pkg.readiness.pct} label="Package readiness" /></div>
        <ul className="flex flex-col gap-2 text-[13px] text-ink-700">
          <li className="flex items-center gap-2"><span className="text-success-700"><Icon name="check-circle" size={16} /></span>{pkg.readiness.covered} of {pkg.readiness.total} controls have current evidence</li>
          {pkg.readiness.gaps > 0 && <li className="flex items-center gap-2"><span className="text-warning-700"><Icon name="severity" size={16} /></span>{pkg.readiness.gaps} need evidence{pkg.readiness.acknowledged ? ` (${pkg.readiness.acknowledged} acknowledged)` : ""}</li>}
        </ul>
        <ButtonLink href={`/audits/${pkg.id}`} className="mt-auto" icon="arrow-right">Open package</ButtonLink>
      </div>
    </Card>
  );
}
