// Domain engine: every derived value in the product is calculated here, never stored.
// Dashboard, tables, detail pages and reports all call these functions, so they always agree.
import type {
  Check, Control, Database, EvidenceItem, EvidencePackage, Finding, FrameworkKey, RiskException, Severity, TenantSettings,
} from "../types";

export const DAY = 86400000;
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
export type ControlStatus = "passing" | "partial" | "failing" | "not_assessed" | "manual";

export interface Period { key: string; start: number; end: number; label: string }

export function monthPeriod(key: string, now = Date.now()): Period {
  const [y, m] = key.split("-").map(Number);
  const start = new Date(y, m - 1, 1).getTime();
  const end = Math.min(new Date(y, m, 1).getTime() - 1, now);
  return { key, start, end, label: new Date(y, m - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" }) };
}
export function monthKey(t: number) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
export function availableMonths(db: Database, now = Date.now()): string[] {
  const first = Math.min(...db.findings.map((f) => Date.parse(f.firstSeen)), now);
  const out: string[] = [];
  const d = new Date(new Date(first).getFullYear(), new Date(first).getMonth(), 1);
  while (d.getTime() <= now) { out.push(monthKey(d.getTime())); d.setMonth(d.getMonth() + 1); }
  return out.slice(-12).reverse();
}

export function settingsFor(db: Database, tenantId: string): TenantSettings {
  return db.settings.find((s) => s.tenantId === tenantId)!;
}

export function checkMap(db: Database) { return new Map(db.checks.map((c) => [c.id, c])); }

export function tenantProviders(db: Database, tenantId: string, at = Infinity) {
  return new Set(db.accounts.filter((a) => a.tenantId === tenantId && Date.parse(a.connectedAt) <= at).map((a) => a.provider));
}

export function applicableCheckIds(db: Database, tenantId: string, at = Infinity): Set<string> {
  const providers = tenantProviders(db, tenantId, at);
  const disabled = new Set(db.disabledChecks[tenantId] ?? []);
  return new Set(db.checks.filter((c) => providers.has(c.provider) && !disabled.has(c.id)).map((c) => c.id));
}

function exceptionCovers(ex: RiskException | undefined, at: number) {
  if (!ex || !ex.decidedAt) return false;
  if (ex.status !== "approved" && ex.status !== "expired") return false;
  return Date.parse(ex.decidedAt) <= at && Date.parse(ex.expiresAt) > at;
}

/** A finding is open at time `at` if it was seen, not yet resolved, and not covered by an approved exception. */
export function isOpenAt(f: Finding, at: number, exById: Map<string, RiskException>) {
  if (Date.parse(f.firstSeen) > at) return false;
  if (f.resolvedAt && Date.parse(f.resolvedAt) <= at) return false;
  if (f.exceptionId && exceptionCovers(exById.get(f.exceptionId), at)) return false;
  return true;
}

export function exceptionIndex(db: Database) { return new Map(db.exceptions.map((e) => [e.id, e])); }

export function dueDate(f: Finding, sla: TenantSettings["sla"]): number {
  if (f.dueOverride) return Date.parse(f.dueOverride);
  return Date.parse(f.firstSeen) + sla[f.severity] * DAY;
}

export function openFindingsAt(db: Database, tenantId: string, at: number): Finding[] {
  const ex = exceptionIndex(db);
  const app = applicableCheckIds(db, tenantId, at);
  return db.findings.filter((f) => f.tenantId === tenantId && app.has(f.checkId) && isOpenAt(f, at, ex));
}

export function severityCounts(fs: Finding[]) {
  const c: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of fs) c[f.severity]++;
  return c;
}

export function overdueAt(db: Database, tenantId: string, at: number) {
  const sla = settingsFor(db, tenantId).sla;
  return openFindingsAt(db, tenantId, at).filter((f) => dueDate(f, sla) < at);
}

export function mttrDays(db: Database, tenantId: string, start: number, end: number): number | null {
  const res = db.findings.filter((f) => f.tenantId === tenantId && f.resolvedAt && Date.parse(f.resolvedAt) >= start && Date.parse(f.resolvedAt) <= end);
  if (!res.length) return null;
  const sum = res.reduce((s, f) => s + (Date.parse(f.resolvedAt!) - Date.parse(f.firstSeen)) / DAY, 0);
  return Math.round((sum / res.length) * 10) / 10;
}

export interface ControlEval { control: Control; status: ControlStatus; open: Finding[]; applicableChecks: string[]; passingChecks: number; ratio: number | null }

export function evaluateControls(db: Database, tenantId: string, framework: FrameworkKey, at: number): ControlEval[] {
  const app = applicableCheckIds(db, tenantId, at);
  const open = openFindingsAt(db, tenantId, at);
  const byCheck = new Map<string, Finding[]>();
  for (const f of open) { const a = byCheck.get(f.checkId) ?? []; a.push(f); byCheck.set(f.checkId, a); }
  return db.controls.filter((c) => c.framework === framework).map((control) => {
    if (!control.automated) return { control, status: "manual" as const, open: [], applicableChecks: [], passingChecks: 0, ratio: null };
    const applicableChecks = control.checkIds.filter((id) => app.has(id));
    if (!applicableChecks.length) return { control, status: "not_assessed" as const, open: [], applicableChecks, passingChecks: 0, ratio: null };
    const fs = applicableChecks.flatMap((id) => byCheck.get(id) ?? []);
    const passingChecks = applicableChecks.filter((id) => !(byCheck.get(id)?.length)).length;
    const status: ControlStatus = fs.some((f) => f.severity === "critical" || f.severity === "high") ? "failing" : fs.length ? "partial" : "passing";
    return { control, status, open: fs, applicableChecks, passingChecks, ratio: passingChecks / applicableChecks.length };
  });
}

export interface FrameworkScore { framework: FrameworkKey; score: number | null; passing: number; partial: number; failing: number; notAssessed: number; manual: number; total: number }

export function frameworkScore(db: Database, tenantId: string, framework: FrameworkKey, at: number): FrameworkScore {
  const evals = evaluateControls(db, tenantId, framework, at);
  const n = (s: ControlStatus) => evals.filter((e) => e.status === s).length;
  const passing = n("passing"), partial = n("partial"), failing = n("failing");
  const assessed = evals.filter((e) => e.ratio !== null);
  // Score = average across assessed controls of the share of each control's applicable checks that pass.
  const score = assessed.length ? Math.round((1000 * assessed.reduce((s, e) => s + (e.ratio ?? 0), 0)) / assessed.length) / 10 : null;
  return { framework, score, passing, partial, failing, notAssessed: n("not_assessed"), manual: n("manual"), total: evals.length };
}

export function evidenceIsCurrent(e: EvidenceItem, at: number, s: TenantSettings) {
  const t = Date.parse(e.collectedAt);
  if (t > at) return false;
  const limit = (e.kind === "manual" ? s.manualFreshnessDays : s.automatedFreshnessDays) * DAY;
  return at - t <= limit;
}

export type EvidenceState = "current" | "stale" | "missing";
export function controlEvidenceState(db: Database, tenantId: string, controlId: string, at: number): { state: EvidenceState; items: EvidenceItem[] } {
  const s = settingsFor(db, tenantId);
  const items = db.evidence.filter((e) => e.tenantId === tenantId && e.controlIds.includes(controlId) && Date.parse(e.collectedAt) <= at);
  if (!items.length) return { state: "missing", items };
  // a control is covered by its own snapshot or manual item; framework-wide exports alone don't cover it
  const own = items.filter((e) => e.kind !== "scan_export");
  if (!own.length) return { state: "missing", items };
  return { state: own.some((e) => evidenceIsCurrent(e, at, s)) ? "current" : "stale", items };
}

export function evidenceItemState(db: Database, e: EvidenceItem, at: number): "current" | "stale" {
  return evidenceIsCurrent(e, at, settingsFor(db, e.tenantId)) ? "current" : "stale";
}

export function tenantControls(db: Database, tenantId: string) {
  const t = db.tenants.find((x) => x.id === tenantId)!;
  return db.controls.filter((c) => t.frameworks.includes(c.framework));
}

export function evidenceCoverage(db: Database, tenantId: string, at: number) {
  const ctrls = tenantControls(db, tenantId);
  let current = 0, stale = 0, missing = 0;
  for (const c of ctrls) {
    const st = controlEvidenceState(db, tenantId, c.id, at).state;
    if (st === "current") current++; else if (st === "stale") stale++; else missing++;
  }
  return { total: ctrls.length, current, stale, missing, pct: ctrls.length ? Math.round((1000 * current) / ctrls.length) / 10 : 0 };
}

export function estimatedHoursSaved(db: Database, tenantId: string, start: number, end: number) {
  const s = settingsFor(db, tenantId);
  const n = db.evidence.filter((e) => e.tenantId === tenantId && e.kind !== "manual" && Date.parse(e.collectedAt) >= start && Date.parse(e.collectedAt) <= end).length;
  return Math.round((n * s.minutesPerEvidenceItem) / 6) / 10;
}

export interface PackageControl { control: Control; state: EvidenceState; items: EvidenceItem[]; acknowledged: boolean }
export function packageControls(db: Database, p: EvidencePackage, now = Date.now()): PackageControl[] {
  const at = Math.min(Date.parse(p.periodEnd), now);
  return db.controls
    .filter((c) => c.framework === p.framework && !p.excludedControlIds.includes(c.id))
    .map((control) => {
      const { state, items } = controlEvidenceState(db, p.tenantId, control.id, at);
      return { control, state, items, acknowledged: Boolean(p.gapNotes[control.id]) };
    });
}
export function packageReadiness(db: Database, p: EvidencePackage, now = Date.now()) {
  const pcs = packageControls(db, p, now);
  const covered = pcs.filter((c) => c.state === "current").length;
  const acknowledged = pcs.filter((c) => c.state !== "current" && c.acknowledged).length;
  const gaps = pcs.length - covered;
  return { total: pcs.length, covered, gaps, acknowledged, pct: pcs.length ? Math.round((1000 * covered) / pcs.length) / 10 : 0, canMarkReady: gaps === acknowledged };
}

export interface MonthPoint { key: string; label: string; opened: number; resolved: number; scores: Partial<Record<FrameworkKey, number | null>>; open: number }
export function monthlySeries(db: Database, tenantId: string, endKey: string, months = 12, now = Date.now()): MonthPoint[] {
  const t = db.tenants.find((x) => x.id === tenantId)!;
  const [y, m] = endKey.split("-").map(Number);
  const out: MonthPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const p = monthPeriod(monthKey(d.getTime()), now);
    if (p.start > now) continue;
    const fs = db.findings.filter((f) => f.tenantId === tenantId);
    const scores: Partial<Record<FrameworkKey, number | null>> = {};
    for (const fw of t.frameworks) scores[fw] = frameworkScore(db, tenantId, fw, p.end).score;
    out.push({
      key: p.key,
      label: d.toLocaleString("en-US", { month: "short" }),
      opened: fs.filter((f) => { const x = Date.parse(f.firstSeen); return x >= p.start && x <= p.end; }).length,
      resolved: fs.filter((f) => f.resolvedAt && Date.parse(f.resolvedAt) >= p.start && Date.parse(f.resolvedAt) <= p.end).length,
      open: openFindingsAt(db, tenantId, p.end).length,
      scores,
    });
  }
  return out;
}

export function topFailingChecks(db: Database, tenantId: string, at: number, limit = 8) {
  const cm = checkMap(db);
  const open = openFindingsAt(db, tenantId, at);
  const by = new Map<string, Finding[]>();
  for (const f of open) { const a = by.get(f.checkId) ?? []; a.push(f); by.set(f.checkId, a); }
  const rank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return [...by.entries()]
    .map(([id, fs]) => ({ check: cm.get(id)! as Check, count: fs.length, resources: new Set(fs.map((f) => f.resourceId)).size }))
    .sort((a, b) => rank[a.check.severity] - rank[b.check.severity] || b.count - a.count)
    .slice(0, limit);
}

export function controlsForCheck(db: Database, checkId: string) {
  return db.controls.filter((c) => c.checkIds.includes(checkId));
}

export function checkPassRate(db: Database, tenantId: string, checkId: string, at: number) {
  const c = db.checks.find((x) => x.id === checkId)!;
  const accounts = new Set(db.accounts.filter((a) => a.tenantId === tenantId && a.provider === c.provider).map((a) => a.id));
  const evaluated = db.resources.filter((r) => accounts.has(r.accountId) && r.type === c.resourceType && Date.parse(r.firstSeen) <= at).length;
  const ex = exceptionIndex(db);
  const failing = new Set(db.findings.filter((f) => f.tenantId === tenantId && f.checkId === checkId && isOpenAt(f, at, ex)).map((f) => f.resourceId)).size;
  return { evaluated, failing, passing: Math.max(0, evaluated - failing), pct: evaluated ? Math.round((1000 * (evaluated - failing)) / evaluated) / 10 : null };
}

export function dashboardSummary(db: Database, tenantId: string, period: Period, now = Date.now()) {
  const t = db.tenants.find((x) => x.id === tenantId)!;
  const at = period.end;
  const prevEnd = period.start - 1;
  const open = openFindingsAt(db, tenantId, at);
  const scores = t.frameworks.map((fw) => ({ ...frameworkScore(db, tenantId, fw, at), prev: frameworkScore(db, tenantId, fw, prevEnd).score }));
  return {
    scores,
    open: open.length,
    severity: severityCounts(open),
    overdue: overdueAt(db, tenantId, at).length,
    overduePrev: overdueAt(db, tenantId, prevEnd).length,
    mttr: mttrDays(db, tenantId, period.start, period.end),
    mttrPrev: mttrDays(db, tenantId, new Date(new Date(period.start).getFullYear(), new Date(period.start).getMonth() - 1, 1).getTime(), prevEnd),
    coverage: evidenceCoverage(db, tenantId, at),
    hoursSaved: estimatedHoursSaved(db, tenantId, period.start, period.end),
    accounts: db.accounts.filter((a) => a.tenantId === tenantId),
    now,
  };
}
