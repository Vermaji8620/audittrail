"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { Badge, Card, CardHeader, Checkbox, EmptyState, ErrorState, Input, LoadMore, Mono, PageSkeleton, ProviderChip, SeverityChip, cx } from "@/components/ui";
import { usePagedQuery } from "@/hooks/useApi";
import { remediationApi } from "@/services/api";
import { hasTemplate } from "@/lib/remediation";
import { RemediationPanel } from "./RemediationPanel";
import { fmtRelative } from "@/utils/format";

export function RemediationPage() {
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["remediation-queue"], async (page, size) => {
    const result = await remediationApi.queue(page, size);
    return { data: result.data.history, meta: result.data.historyMeta, groups: result.data.groups };
  });
  const [active, setActive] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const groups = useMemo(() => (data?.groups ?? []).filter((g) => !q || `${g.check.id} ${g.check.title}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const group = groups.find((g) => g.key === active) ?? groups[0];
  useEffect(() => { if (group) setSelected(new Set(group.findings.map((f) => f.id))); }, [group?.key, group?.findings.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (loading && !data) return <PageSkeleton variant="list" />;
  if (error && !data) return <ErrorState message={error.message} onRetry={refetch} />;
  const history = data?.data ?? [];
  return (
    <PageTransition>
      <PageHeader title="Remediation" description="Fix one misconfiguration across every affected resource at once. Apply a simulated change and verify it with a scan." crop="remediation" />
      {groups.length === 0 && !q ? <Card><EmptyState icon="check-circle" title="Nothing to fix right now" body="Every open finding you can act on is in progress elsewhere, or there are no open findings with a scripted fix." /></Card> : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <Card className="flex max-h-[760px] flex-col">
            <CardHeader title="Fixable checks" subtitle={`${groups.length} checks with open findings`} />
            <div className="px-4 pb-3"><Input type="search" aria-label="Filter checks" placeholder="Filter checks" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <ul className="min-h-0 flex-1 overflow-y-auto border-t border-line" aria-label="Checks">
              {groups.map((g) => (
                <li key={g.key}>
                  <button type="button" onClick={() => setActive(g.key)} aria-current={group?.key === g.key || undefined}
                    className={cx("flex w-full flex-col gap-1 border-b border-line px-4 py-3 text-left transition-colors", group?.key === g.key ? "bg-brand-50" : "hover:bg-canvas")}>
                    <span className="flex items-center gap-2"><Mono className="text-[12px] text-ink-500">{g.check.id}</Mono>{!hasTemplate(g.check.id) && <Badge>Guided</Badge>}<span className="tnum ml-auto text-[13px] font-semibold">{g.findings.length}</span></span>
                    <span className="text-sm text-ink-900">{g.check.title}</span>
                    <span className="flex items-center gap-2"><ProviderChip provider={g.check.provider} /><SeverityChip severity={g.check.severity} /></span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {group && (
            <div className="flex min-w-0 flex-col gap-5">
              <Card>
                <CardHeader title={group.check.title} subtitle={<Mono>{group.check.id}</Mono>} actions={<Link href={`/checks/${group.check.id}`} className="text-sm">View check</Link>} />
                <div className="scroll-x border-t border-line">
                  <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
                    <caption className="sr-only">Affected resources</caption>
                    <thead><tr>
                      <th scope="col" className="w-10 border-b border-line bg-canvas px-3 py-2"><Checkbox label="Select all resources" srOnlyLabel checked={selected.size === group.findings.length} indeterminate={selected.size > 0 && selected.size < group.findings.length} onChange={(v) => setSelected(new Set(v ? group.findings.map((f) => f.id) : []))} /></th>
                      {["Finding", "Resource", "Account", "Status"].map((h) => <th key={h} scope="col" className="border-b border-line bg-canvas px-3 py-2 text-left text-[12px] font-semibold uppercase tracking-wide text-ink-500">{h}</th>)}
                    </tr></thead>
                    <tbody>{group.findings.map((f) => (
                      <tr key={f.id} className={cx(selected.has(f.id) && "bg-brand-50/60")}>
                        <td className="border-b border-line px-3 py-2"><Checkbox label={`Select ${f.id}`} srOnlyLabel checked={selected.has(f.id)} onChange={(v) => setSelected((s) => { const n = new Set(s); if (v) n.add(f.id); else n.delete(f.id); return n; })} /></td>
                        <td className="border-b border-line px-3 py-2"><Link href={`/findings/${f.id}`}><Mono>{f.id}</Mono></Link></td>
                        <td className="max-w-[260px] truncate border-b border-line px-3 py-2">{f.resourceName}</td>
                        <td className="border-b border-line px-3 py-2">{f.accountName}</td>
                        <td className="border-b border-line px-3 py-2 capitalize">{f.status.replace("_", " ")}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </Card>
              <RemediationPanel key={`${group.key}-${[...selected].sort().join(",")}`} existing={history.find(r => r.status === "generated" && r.findingIds.length === selected.size && r.findingIds.every(id => selected.has(id)))} checkId={group.check.id} findingIds={[...selected]} owns provider={group.check.provider} title={`Combined fix for ${selected.size} resource${selected.size === 1 ? "" : "s"}`} />
            </div>
          )}
        </div>
      )}
      {history.length > 0 && (
        <Card className="mt-5">
          <CardHeader title="Recent remediations" icon="activity" />
          <ul className="divide-y divide-line">{history.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <Mono>{r.id}</Mono><span>{r.checkId}</span><Badge tone={r.status === "verified" ? "success" : r.status === "applied" ? "info" : "neutral"}>{r.status === "verified" ? "Verified" : r.status === "applied" ? "Applied" : "Generated"}</Badge>
              <span className="ml-auto text-ink-700">{r.findingIds.length} finding{r.findingIds.length === 1 ? "" : "s"} · {r.generatedByName} · {fmtRelative(r.generatedAt)}</span>
            </li>
          ))}</ul>
          <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
        </Card>
      )}
    </PageTransition>
  );
}
