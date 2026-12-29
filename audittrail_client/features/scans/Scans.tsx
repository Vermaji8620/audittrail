"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageTransition } from "@/components/motion";
import { DataTable, FilterSelect, type Col } from "@/components/tables/DataTable";
import { Button, ButtonLink, Card, CardHeader, DefList, ErrorState, LoadMore, Mono, PageSkeleton, Progress, ProviderChip, cx } from "@/components/ui";
import { useApp } from "@/context/AppContext";
import { usePagedQuery, useQuery } from "@/hooks/useApi";
import { can } from "@/lib/permissions";
import { scansApi } from "@/services/api";
import { ScanStatusBadge } from "@/features/shared/status";
import { RunScanModal } from "./RunScanModal";
import { fmtDateTime, fmtNum, fmtRelative } from "@/utils/format";
import { isApiError } from "@/services/http";
import { useToast } from "@/components/ui/overlays";
import type { Provider, ScanRun } from "@/types";

type Row = ScanRun & { accountName: string; provider: Provider; requestedByName: string };

export function ScansPage() {
  const { role } = useApp();
  const { data, loading, error, refetch, loadMore, loadingMore } = usePagedQuery(["scans"], (page, size) => scansApi.list(page, size));
  const [status, setStatus] = useState("");
  const [trigger, setTrigger] = useState("");
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => (data?.data ?? []).filter((s) => (!status || s.status === status) && (!trigger || s.trigger === trigger)), [data, status, trigger]);
  const running = (data?.data ?? []).filter((s) => s.status === "running");
  const cols = useMemo<Col<Row>[]>(() => [
    { id: "id", accessorKey: "id", header: "Scan", cell: ({ row }) => <Mono>{row.original.id}</Mono> },
    { id: "accountName", accessorKey: "accountName", header: "Account", cell: ({ row }) => <span className="flex items-center gap-2"><ProviderChip provider={row.original.provider} />{row.original.accountName}</span> },
    { id: "status", accessorKey: "status", header: "Status", cell: ({ row }) => <ScanStatusBadge status={row.original.status} /> },
    { id: "trigger", accessorFn: (r) => (r.trigger === "scheduled" ? "Scheduled" : "On demand"), header: "Trigger" },
    { id: "startedAt", accessorKey: "startedAt", header: "Started", cell: ({ row }) => fmtDateTime(row.original.startedAt) },
    { id: "durationSec", accessorKey: "durationSec", header: "Duration", cell: ({ row }) => row.original.durationSec ? `${Math.floor(row.original.durationSec / 60)}m ${row.original.durationSec % 60}s` : "—" },
    { id: "resourcesEvaluated", accessorKey: "resourcesEvaluated", header: "Resources" },
    { id: "opened", accessorKey: "opened", header: "Opened" },
    { id: "resolved", accessorKey: "resolved", header: "Resolved" },
    { id: "throttled", accessorKey: "throttled", header: "Throttled" },
  ], []);
  return (
    <PageTransition>
      <PageHeader title="Scans" description="Every scan run with its paging, throttling and results. Scheduled scans run on each account's cadence." crop="scans"
        actions={(can(role, "scans.run") || can(role, "scans.run_own")) ? <Button variant="primary" icon="scan" onClick={() => setOpen(true)}>Run scan</Button> : undefined} />
      {running.length > 0 && (
        <Card className="mb-5"><CardHeader title="Running now" icon="scan" />
          <ul className="flex flex-col gap-3 px-5 pb-5">{running.map((s) => (
            <li key={s.id}><Link href={`/scans/${s.id}`} className="block rounded-[10px] border border-line p-3 text-ink-900 no-underline hover:bg-canvas">
              <div className="mb-2 flex items-center gap-2 text-sm"><Mono>{s.id}</Mono><span>{s.accountName}</span><span className="tnum ml-auto">{s.progress ?? 0}%</span></div>
              <Progress value={s.progress ?? 0} label={`${s.id} progress`} />
            </Link></li>
          ))}</ul>
        </Card>
      )}
      {error && !data ? <ErrorState message={error.message} onRetry={refetch} /> : (
        <Card>
          <DataTable caption="Scan runs" data={rows} columns={cols} getRowId={(r) => r.id} loading={loading && !data} rowHref={(r) => `/scans/${r.id}`} searchPlaceholder="Search scans or accounts"
            rightAlign={["resourcesEvaluated", "opened", "resolved", "throttled", "durationSec"]} hiddenColumns={["throttled"]}
            toolbar={<>
              <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "running", label: "Running" }, { value: "completed", label: "Completed" }, { value: "partial", label: "Partial" }, { value: "failed", label: "Failed" }]} />
              <FilterSelect label="Trigger" value={trigger} onChange={setTrigger} options={[{ value: "scheduled", label: "Scheduled" }, { value: "on_demand", label: "On demand" }]} />
            </>}
            csv={{ fileName: "scans.csv", headers: ["Scan", "Account", "Status", "Trigger", "Started", "Finished", "Duration (s)", "Pages", "Throttled", "Resources", "Checks", "Opened", "Resolved"], row: (s) => [s.id, s.accountName, s.status, s.trigger, s.startedAt, s.finishedAt ?? "", s.durationSec ?? "", s.pagesFetched, s.throttled, s.resourcesEvaluated, s.checksRun, s.opened, s.resolved] }}
            totals={{ label: "Total", cells: { resourcesEvaluated: (rs) => fmtNum(rs.reduce((a, r) => a + r.resourcesEvaluated, 0)), opened: (rs) => fmtNum(rs.reduce((a, r) => a + r.opened, 0)), resolved: (rs) => fmtNum(rs.reduce((a, r) => a + r.resolved, 0)), throttled: (rs) => fmtNum(rs.reduce((a, r) => a + r.throttled, 0)) } }} />
          <LoadMore shown={data?.data.length ?? 0} total={data?.meta.total ?? 0} loading={loadingMore} onClick={loadMore} />
        </Card>
      )}
      <RunScanModal open={open} onClose={() => setOpen(false)} />
    </PageTransition>
  );
}

export function ScanDetailPage({ id }: { id: string }) {
  const { data, loading, error, refetch } = useQuery(["scan", id], () => scansApi.get(id));
  const router = useRouter();
  const { push } = useToast();
  const [retrying, setRetrying] = useState(false);
  const d = data?.data;
  if (loading && !d) return <PageSkeleton variant="detail" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!d) return null;
  const s = d.scan;
  const live = s.status === "running" || s.status === "queued";
  return (
    <PageTransition>
      <PageHeader eyebrow={<Mono>{s.id}</Mono>} title={`Scan of ${d.account.name}`} crop="scans"
        description={<span className="flex flex-wrap items-center gap-2"><ScanStatusBadge status={s.status} /><span>{s.trigger === "scheduled" ? "Scheduled" : `On demand · ${d.requestedByName}`} · started {fmtRelative(s.startedAt)}</span></span>}
        actions={<><ButtonLink href={`/accounts/${d.account.id}`} icon="cloud-account">Open account</ButtonLink>{!live && <ButtonLink href={`/findings?account=${d.account.id}`} icon="finding">Findings in this account</ButtonLink>}{d.canRetry && <Button variant="primary" icon="scan" loading={retrying} onClick={async () => { setRetrying(true); try { const result = await scansApi.retry(s.id); router.push(`/scans/${result.data.id}`); } catch (e) { push({ tone: "error", title: "Scan retry failed", body: isApiError(e) ? e.message : undefined }); } finally { setRetrying(false); } }}>Retry scan</Button>}</>} />
      {s.status === "failed" && <div className="mb-5 rounded-xl border border-danger-200 bg-danger-50 p-5" role="alert"><p className="font-semibold text-danger-800">Scan failed</p><p className="mt-1 text-sm text-danger-800">{s.errorMessage ?? "The scan did not complete. Review the run log for details."}</p></div>}
      {live && (
        <Card className="mb-5 p-5" aria-live="polite">
          <div className="mb-2 flex items-center justify-between text-sm"><span className="font-medium">Scanning {d.account.regions.join(", ")}</span><span className="tnum font-semibold">{s.progress ?? 0}%</span></div>
          <Progress value={s.progress ?? 0} label="Scan progress" />
        </Card>
      )}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Card className="p-5">
          <DefList items={[
            ["Started", fmtDateTime(s.startedAt)], ["Finished", fmtDateTime(s.finishedAt)],
            ["Duration", s.durationSec ? `${s.durationSec} s` : "—"], ["Resources evaluated", fmtNum(s.resourcesEvaluated)],
            ["Checks run", fmtNum(s.checksRun)], ["API pages fetched", fmtNum(s.pagesFetched)],
            ["Throttled requests", fmtNum(s.throttled)], ["Findings opened / resolved", `${s.opened} / ${s.resolved}`],
          ]} />
        </Card>
        <Card>
          <CardHeader title="Run log" icon="terminal" />
          <ol className="mx-5 mb-5 max-h-[360px] overflow-auto rounded-[10px] border border-line bg-canvas p-3 font-mono text-[12px] leading-relaxed">
            {s.log.length === 0 && <li className="text-ink-500">Scheduled runs keep a summary only. On-demand runs record a full log.</li>}
            {s.log.map((l, i) => (
              <li key={i} className={cx("flex gap-3", l.level === "warn" ? "text-warning-700" : l.level === "error" ? "text-danger-700" : "text-ink-900")}>
                <span className="shrink-0 text-ink-500">{new Date(l.t).toLocaleTimeString("en-US", { hour12: false })}</span>
                <span className="shrink-0 uppercase">{l.level}</span><span>{l.msg.replace(/^\[\d+\] /, "")}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </PageTransition>
  );
}
