// REST-shaped service layer. Each function documents the endpoint it stands in for.
// To connect the real backend, replace the body of each function with a fetch to the same method and path.
import type {
  ApiItem, ApiList, AuditLogEntry, Notification, EvidenceVersion, Check, CloudAccount, Control, Database, EvidenceItem, EvidencePackage, Finding, FindingStatus, FrameworkKey, GeneratedReport, Provider,
  Remediation, RemediationFormat, Resource, RiskException, Role, ScanRun, Session, Tenant, TenantSettings, ThemePref, User,
} from "@/types";
import { commit, getDb, nextId, resetWorkspace, restoreDefaultRecords } from "./db";
import { HttpError, httpRequest, item, list, request, setCsrfToken } from "./http";
import { isExpired, readSession, sessionRole, writeSession } from "./session";
import { can, canOn, ROLE_LABEL, type Action } from "@/lib/permissions";
import * as E from "@/lib/engine";

import { DEFAULT_PASSWORD, DEFAULT_SETTINGS, RES, SEV_FAIL, hex, resourceFor, rng } from "@/data/seed";

// ---------------------------------------------------------------- helpers
interface Ctx { db: Database; session: Session; user: User; tenantId: string; role: Role }
function ctx(): Ctx {
  const db = getDb();
  const session = readSession();
  if (!session) throw new HttpError(401, "unauthenticated", "Sign in to continue.");
  if (isExpired(session)) throw new HttpError(401, "session_expired", "Your session has expired.");
  const user = db.users.find((u) => u.id === session.userId);
  const role = sessionRole(session);
  if (!user || !role || user.status !== "active") throw new HttpError(401, "unauthenticated", "Sign in to continue.");
  return { db, session, user, tenantId: session.tenantId, role };
}
function need(c: Ctx, a: Action) { if (!can(c.role, a)) throw new HttpError(403, "forbidden", `Your role (${ROLE_LABEL[c.role]}) can't do this.`); }
function needOn(c: Ctx, a: Parameters<typeof canOn>[1], owns: boolean) { if (!canOn(c.role, a, owns)) throw new HttpError(403, "forbidden", `Your role (${ROLE_LABEL[c.role]}) can't do this for this record.`); }
const now = () => new Date().toISOString();
const DAY = E.DAY;
function notFound(what: string): never { throw new HttpError(404, "not_found", `${what} was not found.`); }
function userName(db: Database, id?: string) { if (!id || id === "system") return "AuditTrail"; return db.users.find((u) => u.id === id)?.name ?? id; }
function assertTenant<T extends { tenantId: string }>(c: Ctx, x: T | undefined, what: string): T { if (!x || x.tenantId !== c.tenantId) notFound(what); return x; }
function ownsAccount(c: Ctx, accountId: string) { return c.db.accounts.find((a) => a.id === accountId)?.ownerId === c.user.id; }
/** Cloud engineers may scan accounts they own, or accounts holding findings assigned to them (to verify their fixes). */
function canScanAccount(c: Ctx, accountId: string) { return ownsAccount(c, accountId) || c.db.findings.some((f) => f.accountId === accountId && f.assigneeId === c.user.id && f.status !== "resolved"); }
function ownsFinding(c: Ctx, f: Finding) { return f.assigneeId === c.user.id || ownsAccount(c, f.accountId); }
function validEmail(s: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }
export function passwordRules(pw: string) {
  return [
    { id: "len", label: "At least 12 characters", ok: pw.length >= 12 },
    { id: "case", label: "Upper and lower case letters", ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
    { id: "num", label: "At least one number", ok: /\d/.test(pw) },
    { id: "sym", label: "At least one symbol", ok: /[^A-Za-z0-9]/.test(pw) },
  ];
}

// ---------------------------------------------------------------- auth
export const authApi = {
  /** POST /v1/auth/sessions */
  signIn: async (email: string, password: string) => {
    const result = await httpRequest<ReturnType<typeof item<{ session: Session; csrfToken: string; needsOnboarding: boolean; role?: Role }>>>("POST", "/v1/auth/sessions", { email, password });
    setCsrfToken(result.data.csrfToken);
    writeSession({ ...result.data.session, role: result.data.role });
    return result;
  },
  /** DELETE /v1/auth/sessions/current */
  signOut: async () => {
    await httpRequest("DELETE", "/v1/auth/sessions/current");
    setCsrfToken(null);
    writeSession(null);
    return item({ ok: true });
  },
  acceptInvitation: async (input: { token: string; name: string; email: string; password: string }) => {
    const result = await httpRequest<ReturnType<typeof item<{ session: Session; csrfToken: string; role: Role; needsOnboarding: false }>>>("POST", "/v1/auth/invitations/accept", input);
    setCsrfToken(result.data.csrfToken);
    writeSession({ ...result.data.session, role: result.data.role });
    return result;
  },
  /** POST /v1/auth/users */
  signUp: (input: { name: string; email: string; password: string }) => request("POST", "/v1/auth/users", () => {
    const db = getDb();
    const email = input.email.trim().toLowerCase();
    const fields: Record<string, string> = {};
    if (input.name.trim().length < 2) fields.name = "Enter your full name.";
    if (!validEmail(email)) fields.email = "Enter a valid work email.";
    if (passwordRules(input.password).some((r) => !r.ok)) fields.password = "Password doesn't meet every rule.";
    const existing = db.users.find((u) => u.email.toLowerCase() === email);
    if (existing && existing.status !== "invited") fields.email = "An account with this email already exists. Sign in instead.";
    if (Object.keys(fields).length) throw new HttpError(422, "validation_failed", "Check the highlighted fields.", fields);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    commit((d) => {
      if (existing) { existing.name = input.name.trim(); existing.password = input.password; }
      else d.users.push({ id: nextId("USR"), name: input.name.trim(), email, password: input.password, title: "", memberships: [], status: "active", emailVerified: false, createdAt: now(), preferences: { theme: "system", reduceMotion: false } });
      d.verifications = d.verifications.filter((v) => v.email !== email);
      d.verifications.push({ email, code, expiresAt: new Date(Date.now() + 30 * 60000).toISOString() });
    });
    return item({ email, code, invited: Boolean(existing) });
  }),
  /** POST /v1/auth/verifications/resend */
  resendCode: (email: string) => request("POST", "/v1/auth/verifications/resend", () => {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    commit((d) => { d.verifications = d.verifications.filter((v) => v.email !== email); d.verifications.push({ email, code, expiresAt: new Date(Date.now() + 30 * 60000).toISOString() }); });
    return item({ email, code });
  }),
  /** POST /v1/auth/verifications */
  verify: (email: string, code: string) => request("POST", "/v1/auth/verifications", () => {
    const db = getDb();
    const v = db.verifications.find((x) => x.email === email);
    if (!v || v.code !== code.trim()) throw new HttpError(422, "invalid_code", "That code doesn't match. Check it and try again.", { code: "Code doesn't match." });
    if (Date.parse(v.expiresAt) < Date.now()) throw new HttpError(422, "expired_code", "That code has expired. Request a new one.", { code: "Code expired." });
    const u = db.users.find((x) => x.email === email)!;
    commit((d) => {
      const x = d.users.find((y) => y.id === u.id)!;
      x.emailVerified = true;
      if (x.status === "invited") x.status = "active";
      d.verifications = d.verifications.filter((y) => y.email !== email);
    }, u.memberships[0] ? { tenantId: u.memberships[0].tenantId, actorId: u.id, action: "user.joined", entity: u.id, summary: `${u.name} accepted the invitation.` } : undefined);
    const tenantId = u.memberships[0]?.tenantId ?? "";
    const s: Session = { userId: u.id, tenantId, issuedAt: now(), lastActivityAt: now() };
    writeSession(s);
    return item({ needsOnboarding: !tenantId });
  }),
  /** POST /v1/auth/password-resets */
  requestReset: (email: string) => httpRequest<ReturnType<typeof item<{ requested: true }>>>("POST", "/v1/auth/password-resets", { email: email.trim().toLowerCase() }),
  /** GET /v1/auth/password-resets/:token */
  checkReset: (token: string) => httpRequest<ReturnType<typeof item<{ valid: true }>>>("GET", `/v1/auth/password-resets/${encodeURIComponent(token)}`),
  /** POST /v1/auth/password-resets/:token */
  resetPassword: (token: string, password: string) => httpRequest<ReturnType<typeof item<{ ok: true }>>>("POST", `/v1/auth/password-resets/${encodeURIComponent(token)}`, { password }),
  quickAccounts: () => httpRequest<ReturnType<typeof item<{ role: Role; name: string; email: string; title: string }[]>>>("GET", "/v1/auth/quick-access"),
};

// ---------------------------------------------------------------- me / tenants
export const meApi = {
  /** GET /v1/me */
  get: async () => {
    const result = await httpRequest<ReturnType<typeof item<{ user: Omit<User, "password">; tenants: Tenant[]; role: Role; memberRole: Role; session: Session; csrfToken: string }>>>("GET", "/v1/me");
    setCsrfToken(result.data.csrfToken);
    return result;
  },
  /** PATCH /v1/me */
  update: (patch: { name?: string; title?: string; theme?: ThemePref; reduceMotion?: boolean }) => request("PATCH", "/v1/me", () => {
    const c = ctx();
    if (patch.name !== undefined && patch.name.trim().length < 2) throw new HttpError(422, "validation_failed", "Enter your full name.", { name: "Enter your full name." });
    commit((d) => {
      const u = d.users.find((x) => x.id === c.user.id)!;
      if (patch.name !== undefined) u.name = patch.name.trim();
      if (patch.title !== undefined) u.title = patch.title.trim();
      if (patch.theme) u.preferences.theme = patch.theme;
      if (patch.reduceMotion !== undefined) u.preferences.reduceMotion = patch.reduceMotion;
    }, patch.name || patch.title ? { tenantId: c.tenantId, actorId: c.user.id, action: "user.profile_updated", entity: c.user.id, summary: `${c.user.name} updated their profile.` } : undefined);
    return item({ ok: true });
  }),
  /** POST /v1/me/password */
  changePassword: (current: string, next: string) => request("POST", "/v1/me/password", () => {
    const c = ctx();
    if (c.user.password !== current) throw new HttpError(422, "validation_failed", "Current password is incorrect.", { current: "Current password is incorrect." });
    if (passwordRules(next).some((r) => !r.ok)) throw new HttpError(422, "validation_failed", "New password doesn't meet every rule.", { next: "New password doesn't meet every rule." });
    commit((d) => { d.users.find((x) => x.id === c.user.id)!.password = next; }, { tenantId: c.tenantId, actorId: c.user.id, action: "user.password_changed", entity: c.user.id, summary: `${c.user.name} changed their password.` });
    return item({ ok: true });
  }),
  /** POST /v1/me/tenant */
  switchTenant: async (tenantId: string) => {
    const result = await httpRequest<ReturnType<typeof item<{ tenantId: string; role: Role }>>>("POST", "/v1/me/tenant", { tenantId });
    const session = readSession();
    if (session) writeSession({ ...session, tenantId: result.data.tenantId, role: result.data.role, viewAsRole: undefined, lastActivityAt: now() });
    return result;
  },
  /** POST /v1/me/view-as (owner preview only; the backend would scope a preview token) */
  viewAs: (role: Role | null) => request("POST", "/v1/me/view-as", () => {
    const c = ctx();
    const member = c.user.memberships.find((m) => m.tenantId === c.tenantId)!.role;
    if (member !== "owner") throw new HttpError(403, "forbidden", "Only owners can preview other roles.");
    writeSession({ ...c.session, viewAsRole: role ?? undefined });
    if (role) commit(() => undefined, { tenantId: c.tenantId, actorId: c.user.id, action: "user.view_as", entity: c.user.id, summary: `${c.user.name} started viewing as ${ROLE_LABEL[role]}.` });
    return item({ role });
  }),
};

export const onboardingApi = {
  /** POST /v1/organizations */
  create: (input: { name: string; industry: string; staff: number; frameworks: FrameworkKey[]; account?: { provider: Provider; name: string; nativeId: string; reference: string; environment: CloudAccount["environment"]; regions: string[] }; invites: { email: string; role: Role }[]; preload: boolean }) =>
    request("POST", "/v1/organizations", () => {
      const db = getDb();
      const s = readSession();
      if (!s) throw new HttpError(401, "unauthenticated", "Sign in to continue.");
      const u = db.users.find((x) => x.id === s.userId)!;
      if (input.name.trim().length < 2) throw new HttpError(422, "validation_failed", "Enter your organization's name.", { name: "Enter your organization's name." });
      if (!input.frameworks.length) throw new HttpError(422, "validation_failed", "Choose at least one framework.", { frameworks: "Choose at least one framework." });
      const id = `ORG-${String(3000 + db.tenants.length * 7 + Math.floor(Math.random() * 6)).padStart(4, "0")}`;
      const initials = input.name.trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
      const tenant: Tenant = { id, name: input.name.trim(), slug: input.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-"), industry: input.industry, staff: input.staff, frameworks: input.frameworks, createdAt: now(), initials };
      let accountId: string | undefined;
      commit((d) => {
        d.tenants.push(tenant);
        d.settings.push(DEFAULT_SETTINGS(id));
        d.disabledChecks[id] = [];
        d.users.find((x) => x.id === u.id)!.memberships.push({ tenantId: id, role: "owner" });
        for (const inv of input.invites.filter((i) => validEmail(i.email))) {
          if (d.users.some((x) => x.email === inv.email.toLowerCase())) continue;
          d.users.push({ id: nextId("USR"), name: inv.email.split("@")[0], email: inv.email.toLowerCase(), password: "", title: "", memberships: [{ tenantId: id, role: inv.role }], status: "invited", emailVerified: false, createdAt: now(), preferences: { theme: "system", reduceMotion: false } });
        }
        if (input.account) {
          const a = input.account;
          const acc: CloudAccount = {
            id: nextId("ACC"), tenantId: id, provider: a.provider, name: a.name, nativeId: a.nativeId, environment: a.environment, regions: a.regions,
            connection: { method: a.provider === "aws" ? "Cross-account IAM role" : a.provider === "azure" ? "Service principal" : "Service account", reference: a.reference, externalId: a.provider === "aws" ? `at-${tenant.slug}-${hex(rng(Date.now()), 10)}` : undefined },
            status: "pending", ownerId: u.id, scanCadenceHours: 24, connectedAt: now(),
          };
          d.accounts.push(acc);
          accountId = acc.id;
        }
        if (input.preload && accountId) {
          const acc = d.accounts.find((x) => x.id === accountId)!;
          populateAccount(d, acc, true);
          acc.status = "connected";
          acc.lastScanAt = now();
          d.scans.unshift(completedScanRecord(d, acc, u.id));
          seedStarterEvidence(d, tenant);
        }
      }, [
        { tenantId: id, actorId: u.id, action: "organization.created", entity: id, summary: `${u.name} created ${tenant.name}.` },
        ...(accountId ? [{ tenantId: id, actorId: u.id, action: "account.connected", entity: accountId, summary: `Connected ${input.account!.name}.` }] : []),
      ]);
      writeSession({ ...s, tenantId: id, lastActivityAt: now() });
      return item({ tenant, accountId });
    }),
};

function seedStarterEvidence(d: Database, t: Tenant) {
  const r = rng(Date.now());
  for (const c of d.controls.filter((x) => t.frameworks.includes(x.framework) && x.automated)) {
    d.evidence.push({ id: nextId("EVD", 5), tenantId: t.id, controlIds: [c.id], title: `${c.ref} configuration snapshot`, kind: "config_snapshot", description: "Automated export of the configuration evaluated by mapped checks.", collectedAt: now(), periodStart: new Date(Date.now() - 30 * DAY).toISOString(), periodEnd: now(), sha256: hex(r, 64), collectorId: "system", fileName: `${c.id.replace(/[:.]/g, "-")}-snapshot.json`, fileSize: 24 * 1024 });
  }
}

// ---------------------------------------------------------------- accounts & scans
function populateAccount(d: Database, acc: CloudAccount, withFindings: boolean) {
  const r = rng(Date.parse(acc.connectedAt) ^ acc.id.length * 7919);
  const created = [];
  for (const [type, [lo, hi]] of Object.entries(RES[acc.provider])) {
    const n = lo + Math.floor(r() * (hi - lo + 1));
    for (let i = 0; i < n; i++) {
      const res = resourceFor(r, acc, type, i);
      let id = res.id, k = 2;
      while (d.resources.some((x) => x.id === id)) id = `${res.id}-${k++}`;
      res.id = id;
      res.firstSeen = now();
      d.resources.push(res);
      created.push(res);
    }
  }
  let opened = 0;
  if (withFindings) {
    for (const res of created) {
      for (const c of d.checks.filter((x) => x.provider === acc.provider && x.resourceType === res.type)) {
        if (r() > SEV_FAIL[c.severity] * 1.2) continue;
        d.findings.push({ id: nextId("FND", 5), tenantId: acc.tenantId, checkId: c.id, resourceId: res.id, accountId: acc.id, severity: c.severity, status: "open", firstSeen: now(), lastSeen: now(), history: [{ at: now(), by: "system", type: "opened", text: `Scan detected a failing result for ${c.id}.` }] });
        opened++;
      }
    }
  }
  return { resources: created.length, opened };
}
function completedScanRecord(d: Database, acc: CloudAccount, by: string): ScanRun {
  const res = d.resources.filter((x) => x.accountId === acc.id);
  const checks = new Set(d.checks.filter((c) => c.provider === acc.provider && res.some((x) => x.type === c.resourceType)).map((c) => c.id));
  const opened = d.findings.filter((f) => f.accountId === acc.id && f.status === "open").length;
  return { id: nextId("SCN", 5), tenantId: acc.tenantId, accountId: acc.id, trigger: "on_demand", status: "completed", startedAt: now(), finishedAt: now(), durationSec: 42, pagesFetched: Math.ceil(res.length / 4) + 4, throttled: 0, resourcesEvaluated: res.length, checksRun: checks.size, opened, resolved: 0, log: [{ t: now(), level: "info", msg: "Initial scan completed." }], requestedBy: by, progress: 100 };
}

export const accountsApi = {
  /** GET /v1/accounts */
  list: () => httpRequest<ApiList<CloudAccount & { ownerName: string; resourceCount: number; openFindings: number }>>("GET", "/v1/accounts"),
  /** GET /v1/accounts/:id */
  get: (id: string) => httpRequest<ApiItem<{ account: CloudAccount & { ownerName: string }; resources: (Resource & { openFindings: number })[]; scans: ScanRun[]; openFindings: number; owners: { id: string; name: string }[] }>>("GET", `/v1/accounts/${encodeURIComponent(id)}`),
  /** POST /v1/accounts */
  create: (input: { provider: Provider; name: string; nativeId: string; reference: string; externalId?: string; environment: CloudAccount["environment"]; regions: string[]; scanCadenceHours: number }) =>
    httpRequest<ApiItem<CloudAccount>>("POST", "/v1/accounts", input),
  /** PATCH /v1/accounts/:id */
  update: (id: string, patch: { name?: string; environment?: CloudAccount["environment"]; scanCadenceHours?: number; ownerId?: string }) => httpRequest<ApiItem<{ ok: true }>>("PATCH", `/v1/accounts/${encodeURIComponent(id)}`, patch),
  /** POST /v1/accounts/:id/disconnect */
  disconnect: (id: string) => httpRequest<ApiItem<{ ok: true }>>("POST", `/v1/accounts/${encodeURIComponent(id)}/disconnect`),
  /** POST /v1/accounts/:id/reconnect */
  reconnect: (id: string) => httpRequest<ApiItem<{ ok: true }>>("POST", `/v1/accounts/${encodeURIComponent(id)}/reconnect`),
};

export const scansApi = {
  list: () => httpRequest<ApiList<ScanRun & { accountName: string; provider: Provider; requestedByName: string }>>("GET", "/v1/scans"),
  get: (id: string) => httpRequest<ApiItem<{ scan: ScanRun; account: CloudAccount; requestedByName: string; results: unknown[]; canRetry: boolean }>>("GET", `/v1/scans/${encodeURIComponent(id)}`),
  start: (accountId: string) => httpRequest<ApiItem<ScanRun>>("POST", `/v1/accounts/${encodeURIComponent(accountId)}/scans`),
  retry: (id: string) => httpRequest<ApiItem<ScanRun>>("POST", `/v1/scans/${encodeURIComponent(id)}/retry`),
};

export interface FindingRow extends Finding {
  checkTitle: string; provider: Provider; service: string; resourceName: string; resourceType: string; accountName: string; assigneeName?: string;
  due: string; overdue: boolean; open: boolean;
}
function findingRow(db: Database, f: Finding, sla: TenantSettings["sla"], ex: Map<string, RiskException>): FindingRow {
  const ch = db.checks.find((c) => c.id === f.checkId)!;
  const res = db.resources.find((r) => r.id === f.resourceId);
  const acc = db.accounts.find((a) => a.id === f.accountId);
  const open = E.isOpenAt(f, Date.now(), ex);
  const due = E.dueDate(f, sla);
  return { ...f, history: [], checkTitle: ch.title, provider: ch.provider, service: ch.service, resourceName: res?.name ?? f.resourceId, resourceType: res?.type ?? ch.resourceType, accountName: acc?.name ?? f.accountId, assigneeName: f.assigneeId ? userName(db, f.assigneeId) : undefined, due: new Date(due).toISOString(), overdue: open && due < Date.now(), open };
}
export const findingsApi = {
  /** GET /v1/findings */
  list: () => httpRequest<ApiList<FindingRow>>("GET", "/v1/findings"),
  /** GET /v1/findings/:id */
  get: (id: string) => httpRequest<ApiItem<{ finding: Omit<FindingRow, "history"> & { history: (Finding["history"][number] & { byName: string })[] }; check: Check; resource: Resource; account: CloudAccount; controls: Control[]; exception?: RiskException; remediation?: Remediation; assignees: { id: string; name: string }[]; owns: boolean }>>("GET", `/v1/findings/${encodeURIComponent(id)}`),
  /** PATCH /v1/findings/:id */
  update: (id: string, patch: { status?: FindingStatus; assigneeId?: string | null; dueOverride?: string | null; comment?: string }) => findingsApi.bulkUpdate([id], patch),
  /** PATCH /v1/findings (bulk) */
  bulkUpdate: (ids: string[], patch: { status?: FindingStatus; assigneeId?: string | null; dueOverride?: string | null; comment?: string }) => httpRequest<ApiItem<{ updated: number }>>("PATCH", "/v1/findings", { ids, ...patch }),
};
function assignable(c: Ctx) {
  return c.db.users.filter((u) => u.status === "active" && u.memberships.some((m) => m.tenantId === c.tenantId && ["owner", "security_engineer", "cloud_engineer"].includes(m.role))).map((u) => ({ id: u.id, name: u.name }));
}

// ---------------------------------------------------------------- remediation
type RemediationQueue = {
  groups: { key: string; check: Check; findings: FindingRow[] }[];
  history: (Remediation & { generatedByName: string; appliedByName?: string })[];
};
export const remediationApi = {
  queue: () => httpRequest<ApiItem<RemediationQueue>>("GET", "/v1/remediation/queue"),
  preview: (checkId: string, findingIds: string[], format: RemediationFormat) =>
    httpRequest<ApiItem<{ script: string; previewHash: string }>>("POST", "/v1/remediations/preview", { checkId, findingIds, format }),
  create: (checkId: string, findingIds: string[], format: RemediationFormat, previewHash: string) =>
    httpRequest<ApiItem<Remediation>>("POST", "/v1/remediations", { checkId, findingIds, format, previewHash }),
  markApplied: (id: string) => httpRequest<ApiItem<{ ok: true; accounts: string[] }>>("POST", `/v1/remediations/${encodeURIComponent(id)}/applied`),
};

export const checksApi = {
  /** GET /v1/checks */
  list: () => request("GET", "/v1/checks", () => {
    const c = ctx(); need(c, "frameworks.view");
    const providers = E.tenantProviders(c.db, c.tenantId);
    const disabled = new Set(c.db.disabledChecks[c.tenantId] ?? []);
    const at = Date.now();
    return list(c.db.checks.map((ch) => {
      const pr = providers.has(ch.provider) ? E.checkPassRate(c.db, c.tenantId, ch.id, at) : null;
      return { ...ch, enabled: !disabled.has(ch.id), applicable: providers.has(ch.provider), passRate: pr?.pct ?? null, failing: pr?.failing ?? 0, evaluated: pr?.evaluated ?? 0, controls: E.controlsForCheck(c.db, ch.id).length };
    }));
  }),
  /** GET /v1/checks/:id */
  get: (id: string) => request("GET", `/v1/checks/${id}`, () => {
    const c = ctx(); need(c, "frameworks.view");
    const ch = c.db.checks.find((x) => x.id === id);
    if (!ch) notFound("Check");
    const sla = E.settingsFor(c.db, c.tenantId).sla;
    const ex = E.exceptionIndex(c.db);
    const t = c.db.tenants.find((x) => x.id === c.tenantId)!;
    return item({
      check: ch, enabled: !(c.db.disabledChecks[c.tenantId] ?? []).includes(id),
      passRate: E.checkPassRate(c.db, c.tenantId, id, Date.now()),
      controls: E.controlsForCheck(c.db, id).filter((x) => t.frameworks.includes(x.framework)),
      openFindings: c.db.findings.filter((f) => f.tenantId === c.tenantId && f.checkId === id && E.isOpenAt(f, Date.now(), ex)).map((f) => findingRow(c.db, f, sla, ex)),
    });
  }),
  /** PATCH /v1/checks/:id */
  setEnabled: (id: string, enabled: boolean) => request("PATCH", `/v1/checks/${id}`, () => {
    const c = ctx(); need(c, "checks.configure");
    commit((d) => {
      const set = new Set(d.disabledChecks[c.tenantId] ?? []);
      if (enabled) set.delete(id); else set.add(id);
      d.disabledChecks[c.tenantId] = [...set];
    }, { tenantId: c.tenantId, actorId: c.user.id, action: enabled ? "check.enabled" : "check.disabled", entity: id, summary: `${enabled ? "Enabled" : "Disabled"} ${id}.` });
    return item({ ok: true });
  }),
};

export const frameworksApi = {
  /** GET /v1/frameworks?period= */
  list: (periodKey: string) => request("GET", "/v1/frameworks", () => {
    const c = ctx(); need(c, "frameworks.view");
    const t = c.db.tenants.find((x) => x.id === c.tenantId)!;
    const p = E.monthPeriod(periodKey);
    return list(t.frameworks.map((fw) => ({
      framework: c.db.frameworks.find((f) => f.key === fw)!,
      score: E.frameworkScore(c.db, c.tenantId, fw, p.end),
      prev: E.frameworkScore(c.db, c.tenantId, fw, p.start - 1).score,
      series: E.monthlySeries(c.db, c.tenantId, periodKey, 6).map((m) => ({ label: m.label, score: m.scores[fw] ?? null })),
    })));
  }),
  /** GET /v1/frameworks/:key?period= */
  get: (key: FrameworkKey, periodKey: string) => request("GET", `/v1/frameworks/${key}`, () => {
    const c = ctx(); need(c, "frameworks.view");
    const t = c.db.tenants.find((x) => x.id === c.tenantId)!;
    if (!t.frameworks.includes(key)) notFound("Framework");
    const p = E.monthPeriod(periodKey);
    const evals = E.evaluateControls(c.db, c.tenantId, key, p.end);
    return item({
      framework: c.db.frameworks.find((f) => f.key === key)!,
      score: E.frameworkScore(c.db, c.tenantId, key, p.end),
      controls: evals.map((e) => ({ ...e.control, status: e.status, openCount: e.open.length, applicableChecks: e.applicableChecks.length, passingChecks: e.passingChecks, ratio: e.ratio, evidence: E.controlEvidenceState(c.db, c.tenantId, e.control.id, p.end).state })),
    });
  }),
  /** GET /v1/controls/:id?period= */
  control: (controlId: string, periodKey: string) => request("GET", `/v1/controls/${encodeURIComponent(controlId)}`, () => {
    const c = ctx(); need(c, "frameworks.view");
    const ctl = c.db.controls.find((x) => x.id === controlId);
    if (!ctl) notFound("Control");
    const p = E.monthPeriod(periodKey);
    const ev = E.evaluateControls(c.db, c.tenantId, ctl.framework, p.end).find((e) => e.control.id === controlId)!;
    const sla = E.settingsFor(c.db, c.tenantId).sla;
    const ex = E.exceptionIndex(c.db);
    const evd = E.controlEvidenceState(c.db, c.tenantId, controlId, p.end);
    const app = E.applicableCheckIds(c.db, c.tenantId, p.end);
    const openByCheck = new Map<string, number>();
    for (const f of ev.open) openByCheck.set(f.checkId, (openByCheck.get(f.checkId) ?? 0) + 1);
    return item({
      control: ctl, status: ev.status, ratio: ev.ratio,
      framework: c.db.frameworks.find((f) => f.key === ctl.framework)!,
      checks: ctl.checkIds.map((id) => ({ ...c.db.checks.find((x) => x.id === id)!, applicable: app.has(id), open: openByCheck.get(id) ?? 0 })),
      findings: ev.open.map((f) => findingRow(c.db, f, sla, ex)),
      evidence: evd.items.map((e) => ({ ...e, state: E.evidenceItemState(c.db, e, p.end), collectorName: userName(c.db, e.collectorId) })),
      evidenceState: evd.state,
    });
  }),
};

// ---------------------------------------------------------------- exceptions
type ExceptionRow = RiskException & { checkTitle: string; requesterName: string; approverName?: string; accountName?: string };
export const exceptionsApi = {
  list: () => httpRequest<ApiList<ExceptionRow>>("GET", "/v1/exceptions"),
  get: (id: string) => httpRequest<ApiItem<{ exception: ExceptionRow; check: Check; findings: FindingRow[] }>>("GET", `/v1/exceptions/${encodeURIComponent(id)}`),
  request: (input: { findingIds: string[]; justification: string; compensatingControl: string; expiresAt: string }) =>
    httpRequest<ApiItem<RiskException>>("POST", "/v1/exceptions", input),
  decide: (id: string, decision: "approved" | "rejected", note: string) =>
    httpRequest<ApiItem<{ ok: true }>>("POST", `/v1/exceptions/${encodeURIComponent(id)}/decision`, { decision, note }),
};

type EvidenceRow = EvidenceItem & { versions: EvidenceVersion[]; state: "current" | "stale"; collectorName: string; controlRefs: string[] };
type EvidenceLibrary = {
  items: EvidenceRow[];
  coverage: ReturnType<typeof E.evidenceCoverage>;
  controls: { id: string; ref: string; title: string; framework: FrameworkKey; state: E.EvidenceState }[];
  frameworks: FrameworkKey[];
};
const evidencePath = (id: string) => `/v1/evidence/${encodeURIComponent(id)}`;
export const evidenceApi = {
  list: (period: string) => httpRequest<ApiItem<EvidenceLibrary>>("GET", `/v1/evidence?period=${encodeURIComponent(period)}`),
  create: (input: { controlIds: string[]; title: string; description: string; periodStart: string; periodEnd: string; fileName?: string; content?: string; findingId?: string; scanId?: string; packageId?: string; draft?: boolean }) =>
    httpRequest<ApiItem<EvidenceItem>>("POST", "/v1/evidence", input),
  get: (id: string) => httpRequest<ApiItem<EvidenceRow>>("GET", evidencePath(id)),
  version: (id: string, previousVersion: number, fileName: string, content: string) =>
    httpRequest<ApiItem<EvidenceVersion>>("POST", `${evidencePath(id)}/versions`, { previousVersion, fileName, content }),
  submit: (id: string, version: number) =>
    httpRequest<ApiItem<EvidenceVersion>>("POST", `${evidencePath(id)}/versions/${version}/submit`, {}),
  decide: (id: string, version: number, decision: "approved" | "rejected", note: string) =>
    httpRequest<ApiItem<EvidenceVersion>>("POST", `${evidencePath(id)}/versions/${version}/decision`, { decision, note }),
  file: (id: string, version: number) =>
    httpRequest<ApiItem<{ fileName: string; content: string; sha256: string }>>("GET", `${evidencePath(id)}/versions/${version}/file`),
};

function canSeePackage(c: Ctx, p: EvidencePackage) {
  if (can(c.role, "packages.view")) return true;
  return can(c.role, "packages.view_shared") && p.auditorUserIds.includes(c.user.id) && (p.status === "shared" || p.status === "closed");
}
type Readiness = ReturnType<typeof E.packageReadiness>;
type PackageSummary = EvidencePackage & { createdByName: string; readiness: Readiness };
type PackageDetail = {
  pkg: EvidencePackage & { createdByName: string };
  framework: Database["frameworks"][number];
  readiness: Readiness;
  controls: { id: string; ref: string; title: string; domain: string; automated: boolean; state: E.EvidenceState; acknowledged: boolean; note?: string; items: (Pick<EvidenceItem, "id" | "title" | "kind" | "collectedAt" | "sha256" | "fileName"> & { version: number; hasFile: boolean })[] }[];
  excluded: { id: string; ref: string; title: string }[];
  auditors: { id: string; name: string; email: string; firm?: string }[];
};
type PackagePeriod = { framework: FrameworkKey; periodStart: string; periodEnd: string };
export const packagesApi = {
  list: () => httpRequest<ApiList<PackageSummary>>("GET", "/v1/packages"),
  get: (id: string) => httpRequest<ApiItem<PackageDetail>>("GET", `/v1/packages/${encodeURIComponent(id)}`),
  preview: (input: PackagePeriod) => httpRequest<ApiItem<(Readiness & { automated: number; manual: number }) | null>>("POST", "/v1/packages/preview", input),
  create: (input: PackagePeriod & { auditType: string; name: string; auditorFirm: string; auditorContact: string }) =>
    httpRequest<ApiItem<EvidencePackage>>("POST", "/v1/packages", input),
  update: (id: string, patch: { status?: EvidencePackage["status"]; gapNote?: { controlId: string; note: string | null }; exclude?: { controlId: string; excluded: boolean } }) =>
    httpRequest<ApiItem<{ ok: true }>>("PATCH", `/v1/packages/${encodeURIComponent(id)}`, patch),
  share: (id: string, auditorUserIds: string[]) =>
    httpRequest<ApiItem<{ ok: true }>>("POST", `/v1/packages/${encodeURIComponent(id)}/share`, { auditorUserIds }),
};

// ---------------------------------------------------------------- dashboard, activity, notifications, reports
interface DashboardPayload {
  scores: { framework: FrameworkKey; score: number | null; prev: number | null }[];
  open: number;
  severity: Record<import("@/types").Severity, number>;
  overdue: number;
  overduePrev: number;
  mttr: number | null;
  mttrPrev: number | null;
  coverage: { pct: number; missing: number; stale: number; current: number; total: number };
  hoursSaved: number;
  accounts: Pick<CloudAccount, "id" | "name" | "provider" | "status">[];
  series: { key: string; label: string; opened: number; resolved: number; open: number; scores: Partial<Record<FrameworkKey, number | null>> }[];
  top: { check: Check; count: number; resources: number; controls: string[] }[];
  byProvider: Partial<Record<Provider, Record<import("@/types").Severity, number>>>;
  nextPackage: (EvidencePackage & { readiness: { pct: number; gaps: number; acknowledged: number; total: number; covered: number } }) | null;
  lastScanAt: string | null;
  checksEvaluated: number;
  period: { key: string; label: string; start: number; end: number };
}
export const dashboardApi = {
  /** GET /v1/dashboard?period= */
  get: (periodKey: string) => httpRequest<ApiItem<DashboardPayload>>("GET", `/v1/dashboard?period=${encodeURIComponent(periodKey)}`),
};

export const activityApi = {
  list: () => httpRequest<ApiList<AuditLogEntry & { actorName: string }>>("GET", "/v1/audit-log"),
};
export const notificationsApi = {
  list: () => httpRequest<ApiList<Notification>>("GET", "/v1/notifications"),
  markRead: (id: string) => httpRequest<ApiItem<{ ok: true }>>("POST", `/v1/notifications/${encodeURIComponent(id)}/read`, {}),
  markAllRead: () => httpRequest<ApiItem<{ ok: true }>>("POST", "/v1/notifications/read-all", {}),
};

export const reportsApi = {
  /** GET /v1/reports/history */
  history: () => request("GET", "/v1/reports/history", () => {
    const c = ctx();
    if (!can(c.role, "reports.export") && !can(c.role, "reports.export_shared")) throw new HttpError(403, "forbidden", "Your role can't open reports.");
    return list(c.db.reports.filter((r) => r.tenantId === c.tenantId && (can(c.role, "reports.export") || r.generatedBy === c.user.id)).slice().reverse().map((r) => ({ ...r, generatedByName: userName(c.db, r.generatedBy) })));
  }),
  /** POST /v1/reports/history — records a file the client has just generated */
  record: (input: Omit<GeneratedReport, "id" | "tenantId" | "generatedBy" | "generatedAt">) => request("POST", "/v1/reports/history", () => {
    const c = ctx();
    if (!can(c.role, "reports.export") && !can(c.role, "reports.export_shared")) throw new HttpError(403, "forbidden", "Your role can't export reports.");
    if (input.final && !can(c.role, "reports.finalize")) throw new HttpError(403, "forbidden", "Only compliance managers and owners can issue final reports.");
    commit((d) => { d.reports.push({ ...input, id: nextId("RPT"), tenantId: c.tenantId, generatedBy: c.user.id, generatedAt: now() }); },
      { tenantId: c.tenantId, actorId: c.user.id, action: "report.generated", entity: input.reportKey, summary: `Downloaded ${input.final ? "final" : "draft"} ${input.title} (${input.format.toUpperCase()}, ${input.period}).` });
    return item({ ok: true });
  }),
  /** GET /v1/reports/data — the dataset each report renders */
  data: (periodKey: string) => request("GET", "/v1/reports/data", () => {
    const c = ctx();
    if (!can(c.role, "reports.export") && !can(c.role, "reports.export_shared")) throw new HttpError(403, "forbidden", "Your role can't open reports.");
    const p = E.monthPeriod(periodKey);
    const t = c.db.tenants.find((x) => x.id === c.tenantId)!;
    const sla = E.settingsFor(c.db, c.tenantId).sla;
    const ex = E.exceptionIndex(c.db);
    const auditorOnly = !can(c.role, "reports.export");
    const pkgs = c.db.packages.filter((x) => x.tenantId === c.tenantId && canSeePackage(c, x));
    return item({
      tenant: t, period: p, generatedAt: now(), auditorOnly,
      summary: auditorOnly ? null : E.dashboardSummary(c.db, c.tenantId, p),
      frameworks: auditorOnly ? [] : t.frameworks.map((fw) => ({ framework: c.db.frameworks.find((f) => f.key === fw)!, score: E.frameworkScore(c.db, c.tenantId, fw, p.end), controls: E.evaluateControls(c.db, c.tenantId, fw, p.end).map((e) => ({ ref: e.control.ref, title: e.control.title, domain: e.control.domain, status: e.status, open: e.open.length, ratio: e.ratio })) })),
      openFindings: auditorOnly ? [] : E.openFindingsAt(c.db, c.tenantId, p.end).map((f) => findingRow(c.db, f, sla, ex)),
      remediations: auditorOnly ? [] : c.db.remediations.filter((r) => r.tenantId === c.tenantId && Date.parse(r.generatedAt) <= p.end).map((r) => ({ ...r, generatedByName: userName(c.db, r.generatedBy) })),
      resolvedInPeriod: auditorOnly ? [] : c.db.findings.filter((f) => f.tenantId === c.tenantId && f.resolvedAt && Date.parse(f.resolvedAt) >= p.start && Date.parse(f.resolvedAt) <= p.end).map((f) => findingRow(c.db, f, sla, ex)),
      exceptions: auditorOnly ? [] : c.db.exceptions.filter((e) => e.tenantId === c.tenantId).map((e) => ({ ...e, checkTitle: c.db.checks.find((x) => x.id === e.checkId)?.title ?? e.checkId, requesterName: userName(c.db, e.requesterId), approverName: e.approverId ? userName(c.db, e.approverId) : "" })),
      packages: pkgs.map((pk) => ({ ...pk, readiness: E.packageReadiness(c.db, pk), controls: E.packageControls(c.db, pk).map((pc) => ({ ref: pc.control.ref, title: pc.control.title, state: pc.state, acknowledged: pc.acknowledged, items: pc.items.map((e) => ({ id: e.id, title: e.title, collectedAt: e.collectedAt, sha256: e.sha256, kind: e.kind })) })) })),
    });
  }),
};

// ---------------------------------------------------------------- users & settings
export const usersApi = {
  /** GET /v1/users */
  list: () => httpRequest<ApiList<{ id: string; name: string; email: string; title: string; status: string; lastActiveAt?: string; role: Role; auditorFirm?: string; isSelf: boolean }>>("GET", "/v1/users"),
  /** POST /v1/users/invitations */
  invite: async (input: { email: string; role: Role; name?: string }) => {
    const result = await httpRequest<ReturnType<typeof item<{ email: string; role: Role; expiresAt: string }>>>("POST", "/v1/users/invitations", { email: input.email.trim().toLowerCase(), role: input.role });
    return item({ ...result.data, inviteLink: null, addedExisting: false });
  },
  /** PATCH /v1/users/:id */
  update: (id: string, patch: { role?: Role; status?: "active" | "deactivated" }) => httpRequest<ReturnType<typeof item<{ ok: true }>>>("PATCH", `/v1/users/${encodeURIComponent(id)}`, patch),
};

export const settingsApi = {
  /** GET /v1/settings */
  get: () => request("GET", "/v1/settings", () => {
    const c = ctx();
    return item({ settings: E.settingsFor(c.db, c.tenantId), tenant: c.db.tenants.find((t) => t.id === c.tenantId)!, frameworks: c.db.frameworks });
  }),
  /** PATCH /v1/settings */
  update: (patch: Partial<Omit<TenantSettings, "tenantId">> & { tenant?: { name?: string; industry?: string; frameworks?: FrameworkKey[] } }) => request("PATCH", "/v1/settings", () => {
    const c = ctx(); need(c, "settings.manage");
    if (patch.tenant?.frameworks && !patch.tenant.frameworks.length) throw new HttpError(422, "validation_failed", "Keep at least one framework in scope.", { frameworks: "Keep at least one framework in scope." });
    if (patch.sla && Object.values(patch.sla).some((v) => !(v >= 1 && v <= 365))) throw new HttpError(422, "validation_failed", "SLA days must be between 1 and 365.");
    commit((d) => {
      const s = d.settings.find((x) => x.tenantId === c.tenantId)!;
      const { tenant, ...rest } = patch;
      Object.assign(s, rest);
      if (tenant) Object.assign(d.tenants.find((t) => t.id === c.tenantId)!, Object.fromEntries(Object.entries(tenant).filter(([, v]) => v !== undefined)));
    }, { tenantId: c.tenantId, actorId: c.user.id, action: "settings.updated", entity: c.tenantId, summary: `Updated ${Object.keys(patch).map((k) => k === "sla" ? "SLA policy" : k === "tenant" ? "organization profile" : k.replace(/([A-Z])/g, " $1").toLowerCase()).join(", ")}.` });
    return item({ ok: true });
  }),
  /** POST /v1/workspace/reset */
  resetWorkspace: () => request("POST", "/v1/workspace/reset", () => {
    const c = ctx(); need(c, "settings.manage");
    resetWorkspace();
    writeSession(null);
    return item({ ok: true });
  }),
  /** POST /v1/workspace/restore-defaults */
  restoreDefaults: () => request("POST", "/v1/workspace/restore-defaults", () => {
    const c = ctx(); need(c, "settings.manage");
    restoreDefaultRecords();
    const d = getDb();
    const u = d.users.find((x) => x.email === c.user.email);
    if (!u || !u.memberships.some((m) => m.tenantId === c.tenantId)) { writeSession(null); return item({ signedOut: true }); }
    writeSession({ ...c.session, userId: u.id });
    commit(() => undefined, { tenantId: c.tenantId, actorId: u.id, action: "workspace.restored", entity: c.tenantId, summary: "Restored the default records." });
    return item({ signedOut: false });
  }),
};

// ---------------------------------------------------------------- global search
export const searchApi = {
  /** GET /v1/search?q= */
  query: (q: string) => request("GET", "/v1/search", () => {
    const c = ctx();
    const s = q.trim().toLowerCase();
    if (s.length < 2) return item([] as { kind: string; id: string; title: string; subtitle: string; href: string }[]);
    const out: { kind: string; id: string; title: string; subtitle: string; href: string }[] = [];
    const push = (x: (typeof out)[number]) => { if (out.length < 40) out.push(x); };
    const m = (...xs: (string | undefined)[]) => xs.some((x) => x?.toLowerCase().includes(s));
    if (can(c.role, "findings.view")) {
      for (const f of c.db.findings.filter((f) => f.tenantId === c.tenantId)) {
        const ch = c.db.checks.find((x) => x.id === f.checkId)!; const r = c.db.resources.find((x) => x.id === f.resourceId);
        if (m(f.id, ch.title, r?.name, f.checkId)) push({ kind: "Finding", id: f.id, title: `${f.id} · ${ch.title}`, subtitle: r?.name ?? "", href: `/findings/${f.id}` });
      }
      for (const a of c.db.accounts.filter((a) => a.tenantId === c.tenantId)) if (m(a.id, a.name, a.nativeId)) push({ kind: "Account", id: a.id, title: a.name, subtitle: `${a.provider.toUpperCase()} · ${a.nativeId}`, href: `/accounts/${a.id}` });
      for (const ch of c.db.checks) if (m(ch.id, ch.title, ch.service)) push({ kind: "Check", id: ch.id, title: `${ch.id} · ${ch.title}`, subtitle: ch.service, href: `/checks/${ch.id}` });
      const t = c.db.tenants.find((x) => x.id === c.tenantId)!;
      for (const ctl of c.db.controls.filter((x) => t.frameworks.includes(x.framework))) if (m(ctl.ref, ctl.title)) push({ kind: "Control", id: ctl.id, title: `${ctl.ref} · ${ctl.title}`, subtitle: c.db.frameworks.find((f) => f.key === ctl.framework)!.shortName, href: `/frameworks/${ctl.framework}/controls/${encodeURIComponent(ctl.id)}` });
      for (const e of c.db.exceptions.filter((x) => x.tenantId === c.tenantId)) if (m(e.id, e.checkId)) push({ kind: "Exception", id: e.id, title: e.id, subtitle: e.checkId, href: `/exceptions/${e.id}` });
      for (const sc of c.db.scans.filter((x) => x.tenantId === c.tenantId)) if (m(sc.id)) push({ kind: "Scan", id: sc.id, title: sc.id, subtitle: c.db.accounts.find((a) => a.id === sc.accountId)?.name ?? "", href: `/scans/${sc.id}` });
    }
    for (const p of c.db.packages.filter((x) => x.tenantId === c.tenantId && canSeePackage(c, x))) if (m(p.id, p.name)) push({ kind: "Audit", id: p.id, title: `${p.id} · ${p.name}`, subtitle: p.auditType, href: `/audits/${p.id}` });
    if (can(c.role, "packages.view") || can(c.role, "evidence.add")) for (const e of c.db.evidence.filter((x) => x.tenantId === c.tenantId)) if (m(e.id, e.title)) push({ kind: "Evidence", id: e.id, title: `${e.id} · ${e.title}`, subtitle: e.kind === "manual" ? "Manual evidence" : "Automated evidence", href: `/evidence?q=${e.id}` });
    return item(out);
  }),
};
