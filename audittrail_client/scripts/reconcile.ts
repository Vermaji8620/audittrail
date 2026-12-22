// Reconciliation: dashboard KPIs, list totals, detail pages and report figures must agree for every tenant and period.
// Calls the real service endpoints with a minimal browser-storage shim. Run: npx tsx scripts/reconcile.ts
const store = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  addEventListener: () => undefined,
};
store.set("audittrail.latency", "0");

async function main() {
  const http = await import("../services/http");
  http.setLatencyScale(0);
  const api = await import("../services/api");
  const { getDb } = await import("../services/db");
  const { writeSession } = await import("../services/session");
  const E = await import("../lib/engine");
  const db = getDb();
  const owner = db.users.find((u) => u.email === "daniel.osei@lumenpath.io")!;
  let checks = 0;
  const fails: string[] = [];
  const eq = (a: unknown, b: unknown, what: string) => { checks++; if (JSON.stringify(a) !== JSON.stringify(b)) fails.push(`${what}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); };

  for (const t of db.tenants) {
    writeSession({ userId: owner.id, tenantId: t.id, issuedAt: new Date().toISOString(), lastActivityAt: new Date().toISOString() });
    const periods = E.availableMonths(db);
    for (const p of periods) {
      const tag = `${t.name} ${p}`;
      const dash = (await api.dashboardApi.get(p)).data;
      const rep = (await api.reportsApi.data(p)).data;
      const fws = (await api.frameworksApi.list(p)).data;
      const ev = (await api.evidenceApi.list(p)).data;
      const sev = dash.severity;
      eq(dash.open, sev.critical + sev.high + sev.medium + sev.low, `${tag} open = sum of severities`);
      eq(dash.open, rep.openFindings.length, `${tag} dashboard open = report open findings`);
      eq(rep.summary!.open, dash.open, `${tag} report summary open = dashboard`);
      eq(rep.summary!.overdue, dash.overdue, `${tag} report overdue = dashboard`);
      eq(rep.openFindings.filter((f) => Date.parse(f.due) < E.monthPeriod(p).end).length, dash.overdue, `${tag} report SLA rows = dashboard overdue`);
      eq(ev.coverage, dash.coverage, `${tag} evidence coverage = dashboard`);
      for (const s of dash.scores) {
        const f = fws.find((x) => x.framework.key === s.framework)!;
        eq(f.score.score, s.score, `${tag} ${s.framework} frameworks page score = dashboard`);
        eq(rep.frameworks.find((x) => x.framework.key === s.framework)!.score.score, s.score, `${tag} ${s.framework} report score = dashboard`);
        const detail = (await api.frameworksApi.get(s.framework, p)).data;
        eq(detail.score.score, s.score, `${tag} ${s.framework} framework detail score = dashboard`);
        eq(detail.controls.filter((c) => c.status === "failing").length, s.failing, `${tag} ${s.framework} failing controls in table = scorecard`);
        const last = dash.series[dash.series.length - 1];
        eq(last.scores[s.framework], s.score, `${tag} ${s.framework} trend end point = KPI`);
      }
      eq(dash.series[dash.series.length - 1].open, dash.open, `${tag} trend open = KPI open`);
    }
    // current-period list totals
    const cur = periods[0];
    const dash = (await api.dashboardApi.get(cur)).data;
    const list = (await api.findingsApi.list()).data;
    const openRows = list.filter((f) => f.open);
    eq(openRows.length, dash.open, `${t.name} findings list open rows = dashboard`);
    eq(openRows.filter((f) => f.overdue).length, dash.overdue, `${t.name} findings list overdue = dashboard`);
    const accs = (await api.accountsApi.list()).data;
    eq(accs.reduce((s, a) => s + a.openFindings, 0), dash.open, `${t.name} account list open total = dashboard`);
    for (const f of openRows.slice(0, 25)) {
      const d = (await api.findingsApi.get(f.id)).data;
      eq([d.finding.status, d.finding.due, d.finding.overdue], [f.status, f.due, f.overdue], `${t.name} ${f.id} detail = list row`);
    }
    for (const pk of (await api.packagesApi.list()).data) {
      const d = (await api.packagesApi.get(pk.id)).data;
      eq(d.readiness, pk.readiness, `${t.name} ${pk.id} package detail readiness = list`);
      eq(d.controls.filter((c) => c.state === "current").length, pk.readiness.covered, `${t.name} ${pk.id} covered controls = readiness`);
      const r = rep_pkg(await api.reportsApi.data(cur), pk.id);
      eq(r, pk.readiness.pct, `${t.name} ${pk.id} report index readiness = list`);
    }
  }
  console.log(`Reconciliation checks: ${checks}. Mismatches: ${fails.length}`);
  for (const f of fails.slice(0, 30)) console.log("  ✗", f);
  process.exit(fails.length ? 1 : 0);
}
function rep_pkg(r: { data: { packages: { id: string; readiness: { pct: number } }[] } }, id: string) { return r.data.packages.find((p) => p.id === id)?.readiness.pct; }
main();
