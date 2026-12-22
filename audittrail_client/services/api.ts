// REST-shaped service layer. Each function documents the endpoint it stands in for.
// To connect the real backend, replace the body of each function with a fetch to the same method and path.
import type {
  CloudAccount, Database, EvidenceItem, EvidencePackage, Finding, FindingStatus, FrameworkKey, GeneratedReport, Provider,
  RemediationFormat, RiskException, Role, ScanRun, Session, Tenant, TenantSettings, ThemePref, User,
} from "@/types";
import { commit, getDb, nextId, resetWorkspace, restoreDefaultRecords } from "./db";
import { HttpError, item, list, request } from "./http";
import { isExpired, readSession, sessionRole, writeSession } from "./session";
import { can, canOn, ROLE_LABEL, type Action } from "@/lib/permissions";
import * as E from "@/lib/engine";
import { buildScript } from "@/lib/remediation";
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
  signIn: (email: string, password: string) => request("POST", "/v1/auth/sessions", () => {
    const db = getDb();
    const u = db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!u || u.password !== password) throw new HttpError(401, "invalid_credentials", "Email or password is incorrect.");
    if (u.status === "deactivated") throw new HttpError(403, "deactivated", "This account has been deactivated. Contact your workspace owner.");
    if (u.status === "invited") throw new HttpError(403, "invited", "Finish creating your account from the invitation first.");
    if (!u.emailVerified) throw new HttpError(403, "unverified", "Verify your email address to continue.");
    if (!u.memberships.length) {
      const s: Session = { userId: u.id, tenantId: "", issuedAt: now(), lastActivityAt: now() };
      writeSession(s);
      return item({ session: s, needsOnboarding: true, role: undefined as Role | undefined });
    }
    const m = u.memberships[0];
    const s: Session = { userId: u.id, tenantId: m.tenantId, issuedAt: now(), lastActivityAt: now() };
    writeSession(s);
    commit((d) => { d.users.find((x) => x.id === u.id)!.lastActiveAt = now(); }, { tenantId: m.tenantId, actorId: u.id, action: "user.signed_in", entity: u.id, summary: `${u.name} signed in.` });
    return item({ session: s, needsOnboarding: false, role: m.role as Role | undefined });
  }),
  /** DELETE /v1/auth/sessions/current */
  signOut: () => request("DELETE", "/v1/auth/sessions/current", () => {
    const s = readSession();
    if (s?.tenantId) {
      const u = getDb().users.find((x) => x.id === s.userId);
      if (u) commit(() => undefined, { tenantId: s.tenantId, actorId: u.id, action: "user.signed_out", entity: u.id, summary: `${u.name} signed out.` });
    }
    writeSession(null);
    return item({ ok: true });
  }),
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
  requestReset: (email: string) => request("POST", "/v1/auth/password-resets", () => {
    const e = email.trim().toLowerCase();
    if (!validEmail(e)) throw new HttpError(422, "validation_failed", "Enter a valid email.", { email: "Enter a valid email." });
    const u = getDb().users.find((x) => x.email.toLowerCase() === e && x.status === "active");
    // Always respond the same way so account existence isn't revealed; a token exists only for real accounts.
    let token: string | null = null;
    if (u) {
      token = hex(rng(Date.now()), 32);
      commit((d) => { d.resetTokens.push({ email: e, token: token!, expiresAt: new Date(Date.now() + 30 * 60000).toISOString(), used: false }); });
    }
    return item({ token });
  }),
  /** GET /v1/auth/password-resets/:token */
  checkReset: (token: string) => request("GET", `/v1/auth/password-resets/${token}`, () => {
    const t = getDb().resetTokens.find((x) => x.token === token);
    if (!t || t.used || Date.parse(t.expiresAt) < Date.now()) throw new HttpError(410, "invalid_token", "This reset link is invalid or has expired.");
    return item({ email: t.email });
  }),
  /** POST /v1/auth/password-resets/:token */
  resetPassword: (token: string, password: string) => request("POST", `/v1/auth/password-resets/${token}`, () => {
    const db = getDb();
    const t = db.resetTokens.find((x) => x.token === token);
    if (!t || t.used || Date.parse(t.expiresAt) < Date.now()) throw new HttpError(410, "invalid_token", "This reset link is invalid or has expired.");
    if (passwordRules(password).some((r) => !r.ok)) throw new HttpError(422, "validation_failed", "Password doesn't meet every rule.", { password: "Password doesn't meet every rule." });
    const u = db.users.find((x) => x.email === t.email)!;
    commit((d) => { d.users.find((x) => x.id === u.id)!.password = password; d.resetTokens.find((x) => x.token === token)!.used = true; },
      u.memberships[0] ? { tenantId: u.memberships[0].tenantId, actorId: u.id, action: "user.password_reset", entity: u.id, summary: `${u.name} reset their password.` } : undefined);
    return item({ ok: true });
  }),
  quickAccounts: () => request("GET", "/v1/auth/quick-access", () => {
    const db = getDb();
    const roles: Role[] = ["owner", "compliance_manager", "security_engineer", "cloud_engineer", "auditor", "viewer"];
    const t1 = db.tenants[0]?.id;
    return item(roles.map((role) => {
      const u = db.users.find((x) => x.status === "active" && x.memberships.some((m) => m.tenantId === t1 && m.role === role) && x.password === DEFAULT_PASSWORD);
      return u ? { role, name: u.name, email: u.email, title: u.title } : null;
    }).filter(Boolean) as { role: Role; name: string; email: string; title: string }[]);
  }),
};

// ---------------------------------------------------------------- me / tenants
export const meApi = {
  /** GET /v1/me */
  get: () => request("GET", "/v1/me", () => {
    const c = ctx();
    const tenants = c.db.tenants.filter((t) => c.user.memberships.some((m) => m.tenantId === t.id));
    return item({ user: c.user, tenants, role: c.role, memberRole: c.user.memberships.find((m) => m.tenantId === c.tenantId)!.role });
  }),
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
  switchTenant: (tenantId: string) => request("POST", "/v1/me/tenant", () => {
    const c = ctx();
    if (!c.user.memberships.some((m) => m.tenantId === tenantId)) throw new HttpError(403, "forbidden", "You aren't a member of that organization.");
    writeSession({ ...c.session, tenantId, viewAsRole: undefined, lastActivityAt: now() });
    return item({ tenantId });
  }),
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
  list: () => request("GET", "/v1/accounts", () => {
    const c = ctx(); need(c, "dashboard.view");
    const accs = c.db.accounts.filter((a) => a.tenantId === c.tenantId);
    const ex = E.exceptionIndex(c.db);
    return list(accs.map((a) => ({
      ...a,
      ownerName: userName(c.db, a.ownerId),
      resourceCount: c.db.resources.filter((r) => r.accountId === a.id).length,
      openFindings: c.db.findings.filter((f) => f.accountId === a.id && E.isOpenAt(f, Date.now(), ex)).length,
    })));
  }),
  /** GET /v1/accounts/:id */
  get: (id: string) => request("GET", `/v1/accounts/${id}`, () => {
    const c = ctx(); need(c, "dashboard.view");
    const a = assertTenant(c, c.db.accounts.find((x) => x.id === id), "Account");
    const resources = c.db.resources.filter((r) => r.accountId === id);
    const ex = E.exceptionIndex(c.db);
    const openByRes = new Map<string, number>();
    for (const f of c.db.findings.filter((f) => f.accountId === id && E.isOpenAt(f, Date.now(), ex))) openByRes.set(f.resourceId, (openByRes.get(f.resourceId) ?? 0) + 1);
    return item({
      account: { ...a, ownerName: userName(c.db, a.ownerId) },
      resources: resources.map((r) => ({ ...r, openFindings: openByRes.get(r.id) ?? 0 })),
      scans: c.db.scans.filter((s) => s.accountId === id).slice(0, 30),
      openFindings: [...openByRes.values()].reduce((s, n) => s + n, 0),
      owners: c.db.users.filter((u) => u.status === "active" && u.memberships.some((m) => m.tenantId === c.tenantId && ["owner", "security_engineer", "cloud_engineer"].includes(m.role))).map((u) => ({ id: u.id, name: u.name })),
    });
  }),
  /** POST /v1/accounts */
  create: (input: { provider: Provider; name: string; nativeId: string; reference: string; externalId?: string; environment: CloudAccount["environment"]; regions: string[]; scanCadenceHours: number }) =>
    request("POST", "/v1/accounts", () => {
      const c = ctx(); need(c, "accounts.manage");
      const fields: Record<string, string> = {};
      if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(input.name)) fields.name = "Use 3–63 lowercase letters, digits or hyphens.";
      if (input.provider === "aws" && !/^\d{12}$/.test(input.nativeId)) fields.nativeId = "An AWS account ID is 12 digits.";
      if (input.provider === "azure" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.nativeId)) fields.nativeId = "Enter the subscription ID as a GUID.";
      if (input.provider === "gcp" && !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(input.nativeId)) fields.nativeId = "Enter a valid project ID.";
      if (c.db.accounts.some((a) => a.tenantId === c.tenantId && a.nativeId === input.nativeId)) fields.nativeId = "This account is already connected.";
      if (!input.regions.length) fields.regions = "Choose at least one region.";
      if (Object.keys(fields).length) throw new HttpError(422, "validation_failed", "Check the highlighted fields.", fields);
      const acc: CloudAccount = {
        id: "", tenantId: c.tenantId, provider: input.provider, name: input.name, nativeId: input.nativeId, environment: input.environment, regions: input.regions,
        connection: { method: input.provider === "aws" ? "Cross-account IAM role" : input.provider === "azure" ? "Service principal" : "Service account", reference: input.reference, externalId: input.externalId },
        status: "pending", ownerId: c.user.id, scanCadenceHours: input.scanCadenceHours, connectedAt: now(),
      };
      acc.id = nextId("ACC");
      const created = commit((d) => { d.accounts.push(acc); return acc; },
        { tenantId: c.tenantId, actorId: c.user.id, action: "account.connected", entity: acc.id, summary: `Connected ${input.provider.toUpperCase()} account ${input.name}.` });
      return item(created);
    }),
  /** PATCH /v1/accounts/:id */
  update: (id: string, patch: { name?: string; environment?: CloudAccount["environment"]; scanCadenceHours?: number; ownerId?: string }) => request("PATCH", `/v1/accounts/${id}`, () => {
    const c = ctx(); need(c, "accounts.manage");
    const a = assertTenant(c, c.db.accounts.find((x) => x.id === id), "Account");
    commit((d) => { Object.assign(d.accounts.find((x) => x.id === a.id)!, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))); },
      { tenantId: c.tenantId, actorId: c.user.id, action: "account.updated", entity: id, summary: `Updated ${a.name} settings.` });
    return item({ ok: true });
  }),
  /** POST /v1/accounts/:id/disconnect */
  disconnect: (id: string) => request("POST", `/v1/accounts/${id}/disconnect`, () => {
    const c = ctx(); need(c, "accounts.manage");
    const a = assertTenant(c, c.db.accounts.find((x) => x.id === id), "Account");
    commit((d) => { const x = d.accounts.find((y) => y.id === a.id)!; x.status = "disconnected"; x.statusNote = `Disconnected by ${c.user.name}. Scans are paused until it is reconnected.`; },
      { tenantId: c.tenantId, actorId: c.user.id, action: "account.disconnected", entity: id, summary: `Disconnected ${a.name}.` },
      { tenantId: c.tenantId, title: `${a.name} disconnected`, body: `${c.user.name} paused scanning for this account.`, href: `/accounts/${id}`, kind: "scan", roles: ["owner", "security_engineer"], excludeUserId: c.user.id });
    return item({ ok: true });
  }),
  /** POST /v1/accounts/:id/reconnect */
  reconnect: (id: string) => request("POST", `/v1/accounts/${id}/reconnect`, () => {
    const c = ctx(); need(c, "accounts.manage");
    const a = assertTenant(c, c.db.accounts.find((x) => x.id === id), "Account");
    commit((d) => { const x = d.accounts.find((y) => y.id === a.id)!; x.status = "pending"; x.statusNote = undefined; },
      { tenantId: c.tenantId, actorId: c.user.id, action: "account.reconnected", entity: id, summary: `Reconnected ${a.name}. Verification scan queued.` });
    return item({ ok: true });
  }),
};

const SCAN_SECONDS = 9;
export const scansApi = {
  /** GET /v1/scans */
  list: () => request("GET", "/v1/scans", () => {
    const c = ctx(); need(c, "dashboard.view");
    return list(c.db.scans.filter((s) => s.tenantId === c.tenantId).map((s) => ({ ...s, accountName: c.db.accounts.find((a) => a.id === s.accountId)?.name ?? s.accountId, provider: c.db.accounts.find((a) => a.id === s.accountId)?.provider ?? "aws", requestedByName: s.requestedBy ? userName(c.db, s.requestedBy) : "Schedule" })));
  }),
  /** GET /v1/scans/:id */
  get: (id: string) => request("GET", `/v1/scans/${id}`, () => {
    const c = ctx(); need(c, "dashboard.view");
    const s = assertTenant(c, c.db.scans.find((x) => x.id === id), "Scan");
    const acc = c.db.accounts.find((a) => a.id === s.accountId)!;
    return item({ scan: s, account: acc, requestedByName: s.requestedBy ? userName(c.db, s.requestedBy) : "Schedule" });
  }),
  /** POST /v1/accounts/:id/scans */
  start: (accountId: string) => request("POST", `/v1/accounts/${accountId}/scans`, () => {
    const c = ctx();
    const acc = assertTenant(c, c.db.accounts.find((a) => a.id === accountId), "Account");
    needOn(c, "scans.run", canScanAccount(c, accountId));
    if (acc.status === "disconnected") throw new HttpError(409, "account_disconnected", `${acc.name} is disconnected. Reconnect it before scanning.`);
    if (c.db.scans.some((s) => s.accountId === accountId && (s.status === "running" || s.status === "queued"))) throw new HttpError(409, "scan_in_progress", `A scan of ${acc.name} is already running.`);
    const scan: ScanRun = { id: "", tenantId: c.tenantId, accountId, trigger: "on_demand", status: "running", startedAt: now(), pagesFetched: 0, throttled: 0, resourcesEvaluated: 0, checksRun: 0, opened: 0, resolved: 0, log: [{ t: now(), level: "info", msg: `Scan requested by ${c.user.name}.` }], requestedBy: c.user.id, progress: 0 };
    scan.id = nextId("SCN", 5);
    const created = commit((d) => { d.scans.unshift(scan); return scan; },
      { tenantId: c.tenantId, actorId: c.user.id, action: "scan.started", entity: scan.id, summary: `Started an on-demand scan of ${acc.name}.` });
    return item(created);
  }),
};

/** Advances running scans. Runs in the browser on an interval; the backend's scan workers do this in production. */
export function processScans() {
  const db = getDb();
  const running = db.scans.filter((s) => s.status === "running" || s.status === "queued");
  if (!running.length) return;
  const t = Date.now();
  for (const s of running) {
    const acc = db.accounts.find((a) => a.id === s.accountId);
    if (!acc) continue;
    const elapsed = (t - Date.parse(s.startedAt)) / 1000;
    const progress = Math.min(100, Math.round((elapsed / SCAN_SECONDS) * 100));
    const stage = (p: number) => p >= progress ? false : !s.log.some((l) => l.msg.startsWith(`[${p}]`));
    const regionList = acc.regions.join(", ");
    const steps: [number, "info" | "warn", string][] = [
      [5, "info", acc.provider === "aws" ? `Assumed role ${acc.connection.reference}${acc.connection.externalId ? " with external ID" : ""}.` : acc.provider === "azure" ? "Authenticated with the service principal." : `Impersonated ${acc.connection.reference}.`],
      [15, "info", `Listing resources in ${regionList}.`],
      [35, "info", `Fetched inventory pages 1–${Math.max(3, Math.ceil(db.resources.filter((r) => r.accountId === acc.id).length / 4) + 2)}.`],
      [50, acc.status === "degraded" ? "warn" : "info", acc.status === "degraded" ? "Access denied in one region; continuing with remaining regions." : "Throttled once (HTTP 429); retried after 800 ms backoff."],
      [70, "info", "Evaluating checks against collected configuration."],
      [90, "info", "Mapping results to framework controls."],
    ];
    if (progress < 100) {
      const pending = steps.filter(([p]) => stage(p));
      if (!pending.length && s.progress === progress) continue;
      commit((d) => {
        const x = d.scans.find((y) => y.id === s.id)!;
        x.status = "running"; x.progress = progress;
        for (const [p, level, msg] of pending) x.log.push({ t: new Date().toISOString(), level, msg: `[${p}] ${msg}` });
        if (acc.status === "pending" && progress > 20) { const a = d.accounts.find((y) => y.id === acc.id)!; a.status = "connected"; }
      });
      continue;
    }
    finishScan(s.id);
  }
}

function finishScan(scanId: string) {
  const db = getDb();
  const s = db.scans.find((x) => x.id === scanId)!;
  const acc = db.accounts.find((a) => a.id === s.accountId)!;
  let opened = 0, resolved = 0;
  const crit: Finding[] = [];
  commit((d) => {
    const isNew = !d.resources.some((r) => r.accountId === acc.id);
    if (isNew) { const res = populateAccount(d, acc, true); opened += res.opened; }
    const t = new Date().toISOString();
    for (const f of d.findings.filter((x) => x.accountId === acc.id)) {
      if (f.status === "remediation_applied") {
        f.status = "resolved"; f.resolvedAt = t; f.lastSeen = t; resolved++;
        f.history.push({ at: t, by: "system", type: "resolved", text: `Scan ${s.id} passed. Remediation verified and finding resolved.` });
        const rem = d.remediations.find((r) => r.id === f.remediationId);
        if (rem && rem.findingIds.every((id) => d.findings.find((y) => y.id === id)?.status === "resolved")) { rem.status = "verified"; rem.verifiedAt = t; }
      } else if (f.status !== "resolved") {
        f.lastSeen = t;
      }
      if (isNew && f.firstSeen >= s.startedAt && (f.severity === "critical" || f.severity === "high")) crit.push(f);
    }
    // occasional configuration drift on long-running accounts
    if (!isNew && Math.random() < 0.35) {
      const res = d.resources.filter((r) => r.accountId === acc.id);
      const r0 = res[Math.floor(Math.random() * res.length)];
      const cands = d.checks.filter((c) => c.provider === acc.provider && c.resourceType === r0?.type && !d.findings.some((f) => f.resourceId === r0.id && f.checkId === c.id && f.status !== "resolved"));
      const ch = cands[Math.floor(Math.random() * cands.length)];
      if (r0 && ch) {
        const f: Finding = { id: nextId("FND", 5), tenantId: acc.tenantId, checkId: ch.id, resourceId: r0.id, accountId: acc.id, severity: ch.severity, status: "open", firstSeen: t, lastSeen: t, history: [{ at: t, by: "system", type: "opened", text: `Scan ${s.id} detected a failing result for ${ch.id}.` }] };
        d.findings.push(f); opened++;
        if (f.severity === "critical" || f.severity === "high") crit.push(f);
      }
    }
    const x = d.scans.find((y) => y.id === s.id)!;
    const res = d.resources.filter((r) => r.accountId === acc.id);
    x.status = acc.status === "degraded" ? "partial" : "completed";
    x.progress = 100; x.finishedAt = t; x.durationSec = Math.round((Date.parse(t) - Date.parse(x.startedAt)) / 1000);
    x.resourcesEvaluated = res.length; x.pagesFetched = Math.ceil(res.length / 4) + 3; x.throttled = acc.status === "degraded" ? 2 : 1;
    x.checksRun = new Set(d.checks.filter((c) => c.provider === acc.provider && res.some((r) => r.type === c.resourceType)).map((c) => c.id)).size;
    x.opened = opened; x.resolved = resolved;
    x.log.push({ t, level: "info", msg: `[100] Completed: ${x.resourcesEvaluated} resources, ${x.checksRun} checks, ${opened} findings opened, ${resolved} resolved.` });
    const a = d.accounts.find((y) => y.id === acc.id)!;
    a.lastScanAt = t; if (a.status === "pending") a.status = "connected";
  }, { tenantId: acc.tenantId, actorId: "system", action: "scan.completed", entity: s.id, summary: `Scan of ${acc.name} completed.` },
  [
    ...(s.requestedBy ? [{ tenantId: acc.tenantId, title: `Scan of ${acc.name} finished`, body: `${opened} opened · ${resolved} resolved.`, href: `/scans/${s.id}`, kind: "scan" as const, userIds: [s.requestedBy] }] : []),
    ...(crit.length ? [{ tenantId: acc.tenantId, title: `${crit.length} new critical or high finding${crit.length > 1 ? "s" : ""}`, body: `Detected in ${acc.name}.`, href: `/findings?account=${acc.id}&status=open`, kind: "finding" as const, roles: ["owner", "security_engineer"] as Role[] }] : []),
  ]);
}

// ---------------------------------------------------------------- findings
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
  list: () => request("GET", "/v1/findings", () => {
    const c = ctx(); need(c, "findings.view");
    const sla = E.settingsFor(c.db, c.tenantId).sla;
    const ex = E.exceptionIndex(c.db);
    const app = E.applicableCheckIds(c.db, c.tenantId);
    return list(c.db.findings.filter((f) => f.tenantId === c.tenantId && app.has(f.checkId)).map((f) => findingRow(c.db, f, sla, ex)).reverse());
  }),
  /** GET /v1/findings/:id */
  get: (id: string) => request("GET", `/v1/findings/${id}`, () => {
    const c = ctx(); need(c, "findings.view");
    const f = assertTenant(c, c.db.findings.find((x) => x.id === id), "Finding");
    const sla = E.settingsFor(c.db, c.tenantId).sla;
    const ex = E.exceptionIndex(c.db);
    return item({
      finding: { ...findingRow(c.db, f, sla, ex), history: f.history.map((h) => ({ ...h, byName: userName(c.db, h.by) })) },
      check: c.db.checks.find((x) => x.id === f.checkId)!,
      resource: c.db.resources.find((r) => r.id === f.resourceId)!,
      account: c.db.accounts.find((a) => a.id === f.accountId)!,
      controls: E.controlsForCheck(c.db, f.checkId).filter((ctl) => c.db.tenants.find((t) => t.id === c.tenantId)!.frameworks.includes(ctl.framework)),
      exception: f.exceptionId ? c.db.exceptions.find((e) => e.id === f.exceptionId) : undefined,
      remediation: f.remediationId ? c.db.remediations.find((r) => r.id === f.remediationId) : undefined,
      assignees: assignable(c),
      owns: ownsFinding(c, f),
    });
  }),
  /** PATCH /v1/findings/:id */
  update: (id: string, patch: { status?: FindingStatus; assigneeId?: string | null; dueOverride?: string | null; comment?: string }) => findingsApi.bulkUpdate([id], patch),
  /** PATCH /v1/findings (bulk) */
  bulkUpdate: (ids: string[], patch: { status?: FindingStatus; assigneeId?: string | null; dueOverride?: string | null; comment?: string }) => request("PATCH", "/v1/findings", () => {
    const c = ctx();
    const fs = ids.map((id) => assertTenant(c, c.db.findings.find((x) => x.id === id), "Finding"));
    if (patch.assigneeId !== undefined || patch.dueOverride !== undefined) need(c, "findings.assign");
    if (patch.status) for (const f of fs) needOn(c, "findings.status", ownsFinding(c, f));
    if (patch.comment && !fs.every((f) => canOn(c.role, "findings.status", ownsFinding(c, f)))) throw new HttpError(403, "forbidden", "You can't comment on these findings.");
    if (patch.status === "resolved") throw new HttpError(422, "invalid_status", "Findings resolve automatically when a scan passes. Mark the remediation as applied, then rescan.");
    if (patch.status === "risk_accepted") throw new HttpError(422, "invalid_status", "Request a risk exception to accept a finding.");
    for (const f of fs) if (patch.status && (f.status === "resolved" || f.status === "risk_accepted")) throw new HttpError(409, "closed", `${f.id} is ${f.status === "resolved" ? "resolved" : "covered by a risk exception"} and can't change status.`);
    const assigneeName = patch.assigneeId ? userName(c.db, patch.assigneeId) : undefined;
    const label: Record<FindingStatus, string> = { open: "Open", in_progress: "In progress", remediation_applied: "Remediation applied", resolved: "Resolved", risk_accepted: "Risk accepted" };
    commit((d) => {
      const t = now();
      for (const f0 of fs) {
        const f = d.findings.find((x) => x.id === f0.id)!;
        if (patch.status && patch.status !== f.status) { f.status = patch.status; f.history.push({ at: t, by: c.user.id, type: "status", text: `Status changed to ${label[patch.status]}.` }); }
        if (patch.assigneeId !== undefined && patch.assigneeId !== f.assigneeId) { f.assigneeId = patch.assigneeId ?? undefined; f.history.push({ at: t, by: c.user.id, type: "assigned", text: patch.assigneeId ? `Assigned to ${assigneeName}.` : "Unassigned." }); }
        if (patch.dueOverride !== undefined) { f.dueOverride = patch.dueOverride ?? undefined; f.history.push({ at: t, by: c.user.id, type: "status", text: patch.dueOverride ? `Due date set to ${patch.dueOverride.slice(0, 10)}.` : "Due date reset to the SLA policy." }); }
        if (patch.comment?.trim()) f.history.push({ at: t, by: c.user.id, type: "comment", text: patch.comment.trim() });
      }
    }, fs.map((f) => ({ tenantId: c.tenantId, actorId: c.user.id, action: patch.assigneeId !== undefined ? "finding.assigned" : patch.comment ? "finding.comment" : "finding.updated", entity: f.id, summary: patch.assigneeId !== undefined ? `Assigned ${f.id} to ${assigneeName ?? "nobody"}.` : patch.status ? `Set ${f.id} to ${label[patch.status]}.` : patch.comment ? `Commented on ${f.id}.` : `Updated ${f.id}.` })),
    patch.assigneeId ? { tenantId: c.tenantId, title: fs.length > 1 ? `${fs.length} findings assigned to you` : `${fs[0].id} assigned to you`, body: `${c.user.name} assigned ${fs.length > 1 ? "findings" : "a finding"} to you.`, href: fs.length > 1 ? "/findings?assignee=me" : `/findings/${fs[0].id}`, kind: "finding", userIds: [patch.assigneeId], excludeUserId: c.user.id } : undefined);
    return item({ updated: fs.length });
  }),
};
function assignable(c: Ctx) {
  return c.db.users.filter((u) => u.status === "active" && u.memberships.some((m) => m.tenantId === c.tenantId && ["owner", "security_engineer", "cloud_engineer"].includes(m.role))).map((u) => ({ id: u.id, name: u.name }));
}

// ---------------------------------------------------------------- remediation
export const remediationApi = {
  /** GET /v1/remediation/queue */
  queue: () => request("GET", "/v1/remediation/queue", () => {
    const c = ctx();
    if (!can(c.role, "remediation.generate") && !can(c.role, "remediation.generate_own")) throw new HttpError(403, "forbidden", "Your role can't generate remediations.");
    const sla = E.settingsFor(c.db, c.tenantId).sla;
    const ex = E.exceptionIndex(c.db);
    const open = E.openFindingsAt(c.db, c.tenantId, Date.now()).filter((f) => (f.status === "open" || f.status === "in_progress") && (can(c.role, "remediation.generate") || ownsFinding(c, f)));
    const by = new Map<string, Finding[]>();
    for (const f of open) { const a = by.get(f.checkId) ?? []; a.push(f); by.set(f.checkId, a); }
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    const groups = [...by.entries()].map(([checkId, fs]) => ({ check: c.db.checks.find((x) => x.id === checkId)!, findings: fs.map((f) => findingRow(c.db, f, sla, ex)) }))
      .filter((g) => g.check.remediation).sort((a, b) => rank[a.check.severity] - rank[b.check.severity] || b.findings.length - a.findings.length);
    return item({ groups, history: c.db.remediations.filter((r) => r.tenantId === c.tenantId).slice(-30).reverse().map((r) => ({ ...r, generatedByName: userName(c.db, r.generatedBy), appliedByName: r.appliedBy ? userName(c.db, r.appliedBy) : undefined })) });
  }),
  /** POST /v1/remediations/preview (no side effects) */
  preview: (checkId: string, findingIds: string[], format: RemediationFormat) => request("POST", "/v1/remediations/preview", () => {
    const c = ctx();
    const check = c.db.checks.find((x) => x.id === checkId);
    if (!check) notFound("Check");
    const items = findingIds.map((id) => { const f = assertTenant(c, c.db.findings.find((x) => x.id === id), "Finding"); return { resource: c.db.resources.find((r) => r.id === f.resourceId)!, account: c.db.accounts.find((a) => a.id === f.accountId)! }; });
    return item({ script: buildScript(check, items, format) });
  }),
  /** POST /v1/remediations */
  create: (checkId: string, findingIds: string[], format: RemediationFormat) => request("POST", "/v1/remediations", () => {
    const c = ctx();
    const check = c.db.checks.find((x) => x.id === checkId);
    if (!check) notFound("Check");
    const fs = findingIds.map((id) => assertTenant(c, c.db.findings.find((x) => x.id === id), "Finding"));
    for (const f of fs) needOn(c, "remediation.generate", ownsFinding(c, f));
    const items = fs.map((f) => ({ resource: c.db.resources.find((r) => r.id === f.resourceId)!, account: c.db.accounts.find((a) => a.id === f.accountId)! }));
    const script = buildScript(check, items, format);
    const remId = nextId("REM");
    const rem = commit((d) => {
      const r = { id: remId, tenantId: c.tenantId, checkId, findingIds, format, script, status: "generated" as const, generatedBy: c.user.id, generatedAt: now() };
      d.remediations.push(r);
      for (const f of d.findings.filter((x) => findingIds.includes(x.id))) { f.remediationId = r.id; f.history.push({ at: r.generatedAt, by: c.user.id, type: "remediation", text: `Remediation ${r.id} generated (${format}).` }); }
      return r;
    }, { tenantId: c.tenantId, actorId: c.user.id, action: "remediation.generated", entity: remId, summary: `Generated a ${format} remediation for ${findingIds.length} finding${findingIds.length > 1 ? "s" : ""} of ${checkId}.` });
    return item(rem);
  }),
  /** POST /v1/remediations/:id/applied */
  markApplied: (id: string) => request("POST", `/v1/remediations/${id}/applied`, () => {
    const c = ctx();
    const rem = assertTenant(c, c.db.remediations.find((x) => x.id === id), "Remediation");
    const fs = c.db.findings.filter((f) => rem.findingIds.includes(f.id));
    for (const f of fs) needOn(c, "remediation.apply", ownsFinding(c, f));
    commit((d) => {
      const r = d.remediations.find((x) => x.id === id)!; r.status = "applied"; r.appliedBy = c.user.id; r.appliedAt = now();
      for (const f of d.findings.filter((x) => rem.findingIds.includes(x.id) && x.status !== "resolved" && x.status !== "risk_accepted")) {
        f.status = "remediation_applied"; f.remediationId = id;
        f.history.push({ at: now(), by: c.user.id, type: "remediation", text: `Remediation ${id} marked as applied. The next scan will verify it.` });
      }
    }, { tenantId: c.tenantId, actorId: c.user.id, action: "remediation.applied", entity: id, summary: `Marked ${id} as applied for ${rem.findingIds.length} finding${rem.findingIds.length > 1 ? "s" : ""}.` });
    return item({ accounts: [...new Set(fs.map((f) => f.accountId))] });
  }),
};

// ---------------------------------------------------------------- checks & frameworks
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
export const exceptionsApi = {
  /** GET /v1/exceptions */
  list: () => request("GET", "/v1/exceptions", () => {
    const c = ctx(); need(c, "findings.view");
    return list(c.db.exceptions.filter((e) => e.tenantId === c.tenantId).slice().reverse().map((e) => ({ ...e, checkTitle: c.db.checks.find((x) => x.id === e.checkId)?.title ?? e.checkId, requesterName: userName(c.db, e.requesterId), approverName: e.approverId ? userName(c.db, e.approverId) : undefined, accountName: c.db.accounts.find((a) => a.id === e.accountId)?.name })));
  }),
  /** GET /v1/exceptions/:id */
  get: (id: string) => request("GET", `/v1/exceptions/${id}`, () => {
    const c = ctx(); need(c, "findings.view");
    const e = assertTenant(c, c.db.exceptions.find((x) => x.id === id), "Exception");
    const sla = E.settingsFor(c.db, c.tenantId).sla;
    const ex = E.exceptionIndex(c.db);
    return item({ exception: { ...e, requesterName: userName(c.db, e.requesterId), approverName: e.approverId ? userName(c.db, e.approverId) : undefined }, check: c.db.checks.find((x) => x.id === e.checkId)!, findings: c.db.findings.filter((f) => e.findingIds.includes(f.id)).map((f) => findingRow(c.db, f, sla, ex)) });
  }),
  /** POST /v1/exceptions */
  request: (input: { findingIds: string[]; justification: string; compensatingControl: string; expiresAt: string }) => request("POST", "/v1/exceptions", () => {
    const c = ctx();
    const fs = input.findingIds.map((id) => assertTenant(c, c.db.findings.find((x) => x.id === id), "Finding"));
    for (const f of fs) needOn(c, "exceptions.request", ownsFinding(c, f));
    if (new Set(fs.map((f) => f.checkId)).size !== 1) throw new HttpError(422, "validation_failed", "Choose findings for a single check.");
    const fields: Record<string, string> = {};
    if (input.justification.trim().length < 30) fields.justification = "Explain the business reason in at least 30 characters.";
    if (input.compensatingControl.trim().length < 15) fields.compensatingControl = "Describe the compensating control.";
    const exp = Date.parse(input.expiresAt);
    if (!exp || exp <= Date.now() + DAY) fields.expiresAt = "Choose a date after tomorrow.";
    if (exp > Date.now() + 366 * DAY) fields.expiresAt = "Exceptions can last up to one year.";
    if (fs.some((f) => f.status === "resolved" || f.status === "risk_accepted")) fields.findingIds = "Some findings are already closed.";
    if (fs.some((f) => f.exceptionId && c.db.exceptions.find((e) => e.id === f.exceptionId)?.status === "requested")) fields.findingIds = "A request is already pending for one of these findings.";
    if (Object.keys(fields).length) throw new HttpError(422, "validation_failed", "Check the highlighted fields.", fields);
    const exId = nextId("EXC");
    const ex = commit((d) => {
      const e: RiskException = { id: exId, tenantId: c.tenantId, checkId: fs[0].checkId, findingIds: fs.map((f) => f.id), scope: "resources", accountId: fs[0].accountId, justification: input.justification.trim(), compensatingControl: input.compensatingControl.trim(), requesterId: c.user.id, status: "requested", requestedAt: now(), expiresAt: new Date(exp).toISOString() };
      d.exceptions.push(e);
      for (const f of d.findings.filter((x) => e.findingIds.includes(x.id))) { f.exceptionId = e.id; f.history.push({ at: e.requestedAt, by: c.user.id, type: "exception", text: `Risk exception ${e.id} requested.` }); }
      return e;
    }, { tenantId: c.tenantId, actorId: c.user.id, action: "exception.requested", entity: exId, summary: `Requested a risk exception for ${fs[0].checkId}.` },
    { tenantId: c.tenantId, title: "Risk exception awaiting approval", body: `${c.user.name} requested ${exId} for ${fs[0].checkId}.`, href: `/exceptions/${exId}`, kind: "exception", roles: ["owner", "compliance_manager"], excludeUserId: c.user.id });
    return item(ex);
  }),
  /** POST /v1/exceptions/:id/decision */
  decide: (id: string, decision: "approved" | "rejected", note: string) => request("POST", `/v1/exceptions/${id}/decision`, () => {
    const c = ctx(); need(c, "exceptions.decide");
    const e = assertTenant(c, c.db.exceptions.find((x) => x.id === id), "Exception");
    if (e.status !== "requested") throw new HttpError(409, "already_decided", "This request has already been decided.");
    if (e.requesterId === c.user.id) throw new HttpError(403, "self_approval", "Someone other than the requester must decide this exception.");
    if (decision === "rejected" && note.trim().length < 5) throw new HttpError(422, "validation_failed", "Give a reason for rejecting.", { note: "Give a reason for rejecting." });
    commit((d) => {
      const x = d.exceptions.find((y) => y.id === id)!;
      x.status = decision; x.approverId = c.user.id; x.decidedAt = now(); x.decisionNote = note.trim() || undefined;
      for (const f of d.findings.filter((y) => x.findingIds.includes(y.id))) {
        if (decision === "approved" && f.status !== "resolved") f.status = "risk_accepted";
        f.history.push({ at: x.decidedAt, by: c.user.id, type: "exception", text: `Risk exception ${id} ${decision}${decision === "approved" ? ` until ${x.expiresAt.slice(0, 10)}` : ""}.` });
      }
    }, { tenantId: c.tenantId, actorId: c.user.id, action: `exception.${decision}`, entity: id, summary: `${decision === "approved" ? "Approved" : "Rejected"} risk exception ${id}.` },
    { tenantId: c.tenantId, title: `Risk exception ${decision}`, body: `${c.user.name} ${decision} ${id}.`, href: `/exceptions/${id}`, kind: "exception", userIds: [e.requesterId] });
    return item({ ok: true });
  }),
};

// ---------------------------------------------------------------- evidence & packages
export const evidenceApi = {
  /** GET /v1/evidence?period= */
  list: (periodKey: string) => request("GET", "/v1/evidence", () => {
    const c = ctx();
    if (!can(c.role, "packages.view") && !can(c.role, "evidence.add")) throw new HttpError(403, "forbidden", "Your role can't open the evidence library.");
    const p = E.monthPeriod(periodKey);
    const t = c.db.tenants.find((x) => x.id === c.tenantId)!;
    return item({
      items: c.db.evidence.filter((e) => e.tenantId === c.tenantId && Date.parse(e.collectedAt) <= p.end).slice().reverse().map((e) => ({ ...e, state: E.evidenceItemState(c.db, e, p.end), collectorName: userName(c.db, e.collectorId), controlRefs: e.controlIds.map((id) => c.db.controls.find((x) => x.id === id)?.ref ?? id) })),
      coverage: E.evidenceCoverage(c.db, c.tenantId, p.end),
      controls: E.tenantControls(c.db, c.tenantId).map((ctl) => ({ id: ctl.id, ref: ctl.ref, title: ctl.title, framework: ctl.framework, state: E.controlEvidenceState(c.db, c.tenantId, ctl.id, p.end).state })),
      frameworks: t.frameworks,
    });
  }),
  /** POST /v1/evidence */
  create: (input: { controlIds: string[]; title: string; description: string; periodStart: string; periodEnd: string; fileName?: string; fileSize?: number; sha256: string }) => request("POST", "/v1/evidence", () => {
    const c = ctx(); need(c, "evidence.add");
    const fields: Record<string, string> = {};
    if (!input.controlIds.length) fields.controlIds = "Choose at least one control.";
    if (input.title.trim().length < 4) fields.title = "Enter a title.";
    if (Date.parse(input.periodEnd) < Date.parse(input.periodStart)) fields.periodEnd = "End date must be after the start date.";
    if (Object.keys(fields).length) throw new HttpError(422, "validation_failed", "Check the highlighted fields.", fields);
    const evId = nextId("EVD", 5);
    const e = commit((d) => {
      const x: EvidenceItem = { id: evId, tenantId: c.tenantId, controlIds: input.controlIds, title: input.title.trim(), kind: "manual", description: input.description.trim(), collectedAt: now(), periodStart: input.periodStart, periodEnd: input.periodEnd, sha256: input.sha256, collectorId: c.user.id, fileName: input.fileName, fileSize: input.fileSize };
      d.evidence.push(x);
      return x;
    }, { tenantId: c.tenantId, actorId: c.user.id, action: "evidence.added", entity: evId, summary: `Added evidence "${input.title.trim()}" for ${input.controlIds.length} control${input.controlIds.length > 1 ? "s" : ""}.` });
    return item(e);
  }),
  /** DELETE /v1/evidence/:id */
  remove: (id: string) => request("DELETE", `/v1/evidence/${id}`, () => {
    const c = ctx(); need(c, "evidence.add");
    const e = assertTenant(c, c.db.evidence.find((x) => x.id === id), "Evidence");
    if (e.kind !== "manual") throw new HttpError(409, "automated", "Automated evidence can't be removed.");
    commit((d) => { d.evidence = d.evidence.filter((x) => x.id !== id); }, { tenantId: c.tenantId, actorId: c.user.id, action: "evidence.removed", entity: id, summary: `Removed evidence ${id}.` });
    return item({ ok: true });
  }),
};

function canSeePackage(c: Ctx, p: EvidencePackage) {
  if (can(c.role, "packages.view")) return true;
  return can(c.role, "packages.view_shared") && p.auditorUserIds.includes(c.user.id) && (p.status === "shared" || p.status === "closed");
}
export const packagesApi = {
  /** GET /v1/packages */
  list: () => request("GET", "/v1/packages", () => {
    const c = ctx();
    if (!can(c.role, "packages.view") && !can(c.role, "packages.view_shared")) throw new HttpError(403, "forbidden", "Your role can't open evidence packages.");
    return list(c.db.packages.filter((p) => p.tenantId === c.tenantId && canSeePackage(c, p)).slice().reverse().map((p) => ({ ...p, readiness: E.packageReadiness(c.db, p), createdByName: userName(c.db, p.createdBy) })));
  }),
  /** GET /v1/packages/:id */
  get: (id: string) => request("GET", `/v1/packages/${id}`, () => {
    const c = ctx();
    const p = assertTenant(c, c.db.packages.find((x) => x.id === id), "Package");
    if (!canSeePackage(c, p)) notFound("Package");
    return item({
      pkg: { ...p, createdByName: userName(c.db, p.createdBy) },
      framework: c.db.frameworks.find((f) => f.key === p.framework)!,
      readiness: E.packageReadiness(c.db, p),
      controls: E.packageControls(c.db, p).map((pc) => ({ id: pc.control.id, ref: pc.control.ref, title: pc.control.title, domain: pc.control.domain, automated: pc.control.automated, state: pc.state, acknowledged: pc.acknowledged, note: p.gapNotes[pc.control.id], items: pc.items.map((e) => ({ id: e.id, title: e.title, kind: e.kind, collectedAt: e.collectedAt, sha256: e.sha256, fileName: e.fileName })) })),
      excluded: p.excludedControlIds.map((id) => c.db.controls.find((x) => x.id === id)!).filter(Boolean).map((x) => ({ id: x.id, ref: x.ref, title: x.title })),
      auditors: c.db.users.filter((u) => u.status === "active" && u.memberships.some((m) => m.tenantId === c.tenantId && m.role === "auditor")).map((u) => ({ id: u.id, name: u.name, email: u.email, firm: u.auditorFirm })),
    });
  }),
  /** POST /v1/packages/preview (no side effects): readiness for a package before it's created */
  preview: (input: { framework: FrameworkKey; periodStart: string; periodEnd: string }) => request("POST", "/v1/packages/preview", () => {
    const c = ctx(); need(c, "packages.manage");
    if (!input.periodStart || !input.periodEnd || !(Date.parse(input.periodEnd) > Date.parse(input.periodStart))) return item(null);
    const p: EvidencePackage = { id: "preview", tenantId: c.tenantId, framework: input.framework, auditType: "", name: "", periodStart: input.periodStart, periodEnd: input.periodEnd, auditorFirm: "", auditorContact: "", auditorUserIds: [], status: "draft", createdBy: c.user.id, createdAt: now(), updatedAt: now(), gapNotes: {}, excludedControlIds: [] };
    const r = E.packageReadiness(c.db, p);
    const pcs = E.packageControls(c.db, p);
    return item({ ...r, automated: pcs.filter((x) => x.control.automated).length, manual: pcs.filter((x) => !x.control.automated).length });
  }),
  /** POST /v1/packages */
  create: (input: { framework: FrameworkKey; auditType: string; name: string; periodStart: string; periodEnd: string; auditorFirm: string; auditorContact: string }) => request("POST", "/v1/packages", () => {
    const c = ctx(); need(c, "packages.manage");
    const fields: Record<string, string> = {};
    if (input.name.trim().length < 3) fields.name = "Enter a package name.";
    if (!(Date.parse(input.periodEnd) > Date.parse(input.periodStart))) fields.periodEnd = "End date must be after the start date.";
    if (input.auditorContact && !validEmail(input.auditorContact)) fields.auditorContact = "Enter a valid email.";
    if (!c.db.tenants.find((t) => t.id === c.tenantId)!.frameworks.includes(input.framework)) fields.framework = "This framework isn't in scope for the organization.";
    if (Object.keys(fields).length) throw new HttpError(422, "validation_failed", "Check the highlighted fields.", fields);
    const pkgId = nextId("AUD");
    const p = commit((d) => {
      const x: EvidencePackage = { id: pkgId, tenantId: c.tenantId, framework: input.framework, auditType: input.auditType, name: input.name.trim(), periodStart: input.periodStart, periodEnd: input.periodEnd, auditorFirm: input.auditorFirm.trim(), auditorContact: input.auditorContact.trim(), auditorUserIds: [], status: "draft", createdBy: c.user.id, createdAt: now(), updatedAt: now(), gapNotes: {}, excludedControlIds: [] };
      d.packages.push(x);
      return x;
    }, { tenantId: c.tenantId, actorId: c.user.id, action: "package.created", entity: pkgId, summary: `Created evidence package ${input.name.trim()}.` });
    return item(p);
  }),
  /** PATCH /v1/packages/:id */
  update: (id: string, patch: { status?: EvidencePackage["status"]; gapNote?: { controlId: string; note: string | null }; exclude?: { controlId: string; excluded: boolean } }) => request("PATCH", `/v1/packages/${id}`, () => {
    const c = ctx(); need(c, "packages.manage");
    const p = assertTenant(c, c.db.packages.find((x) => x.id === id), "Package");
    if (p.status === "closed") throw new HttpError(409, "closed", "Closed packages can't be changed.");
    if (patch.status === "ready" || patch.status === "shared") {
      const r = E.packageReadiness(c.db, p);
      if (!r.canMarkReady) throw new HttpError(409, "gaps_open", `${r.gaps - r.acknowledged} control${r.gaps - r.acknowledged === 1 ? "" : "s"} still need evidence or an acknowledgement note.`);
    }
    const labels: Record<EvidencePackage["status"], string> = { draft: "Draft", in_review: "In review", ready: "Ready for auditor", shared: "Shared with auditor", closed: "Closed" };
    commit((d) => {
      const x = d.packages.find((y) => y.id === id)!;
      if (patch.status) x.status = patch.status;
      if (patch.gapNote) { if (patch.gapNote.note) x.gapNotes[patch.gapNote.controlId] = patch.gapNote.note; else delete x.gapNotes[patch.gapNote.controlId]; }
      if (patch.exclude) { x.excludedControlIds = patch.exclude.excluded ? [...new Set([...x.excludedControlIds, patch.exclude.controlId])] : x.excludedControlIds.filter((y) => y !== patch.exclude!.controlId); }
      x.updatedAt = now();
    }, { tenantId: c.tenantId, actorId: c.user.id, action: patch.status ? "package.status" : patch.gapNote ? "package.gap_note" : "package.scope", entity: id, summary: patch.status ? `Set ${id} to ${labels[patch.status]}.` : patch.gapNote ? `${patch.gapNote.note ? "Acknowledged" : "Cleared acknowledgement for"} gap ${patch.gapNote.controlId} in ${id}.` : `${patch.exclude!.excluded ? "Excluded" : "Included"} ${patch.exclude!.controlId} in ${id}.` });
    return item({ ok: true });
  }),
  /** POST /v1/packages/:id/share */
  share: (id: string, auditorUserIds: string[]) => request("POST", `/v1/packages/${id}/share`, () => {
    const c = ctx(); need(c, "packages.share");
    const p = assertTenant(c, c.db.packages.find((x) => x.id === id), "Package");
    const r = E.packageReadiness(c.db, p);
    if (!r.canMarkReady) throw new HttpError(409, "gaps_open", "Resolve or acknowledge every gap before sharing.");
    if (!auditorUserIds.length) throw new HttpError(422, "validation_failed", "Choose at least one auditor.", { auditors: "Choose at least one auditor." });
    commit((d) => { const x = d.packages.find((y) => y.id === id)!; x.auditorUserIds = auditorUserIds; x.status = "shared"; x.updatedAt = now(); },
      { tenantId: c.tenantId, actorId: c.user.id, action: "package.shared", entity: id, summary: `Gave ${auditorUserIds.map((u) => userName(c.db, u)).join(", ")} access to ${id}.` },
      { tenantId: c.tenantId, title: "Evidence package shared with you", body: `${p.name} is available in your auditor workspace.`, href: `/audits/${id}`, kind: "audit", userIds: auditorUserIds });
    return item({ ok: true });
  }),
};

// ---------------------------------------------------------------- dashboard, activity, notifications, reports
export const dashboardApi = {
  /** GET /v1/dashboard?period= */
  get: (periodKey: string) => request("GET", "/v1/dashboard", () => {
    const c = ctx(); need(c, "dashboard.view");
    const p = E.monthPeriod(periodKey);
    const s = E.dashboardSummary(c.db, c.tenantId, p);
    const series = E.monthlySeries(c.db, c.tenantId, periodKey, 12);
    const top = E.topFailingChecks(c.db, c.tenantId, p.end, 6).map((x) => ({ ...x, controls: E.controlsForCheck(c.db, x.check.id).filter((ctl) => c.db.tenants.find((t) => t.id === c.tenantId)!.frameworks.includes(ctl.framework)).slice(0, 3).map((ctl) => (ctl.framework.startsWith("CIS") ? `CIS ${ctl.ref}` : ctl.ref)) }));
    const open = E.openFindingsAt(c.db, c.tenantId, p.end);
    const byProvider: Record<string, Record<string, number>> = {};
    for (const f of open) { const pr = c.db.accounts.find((a) => a.id === f.accountId)!.provider; byProvider[pr] ??= { critical: 0, high: 0, medium: 0, low: 0 }; byProvider[pr][f.severity]++; }
    const nextPkg = c.db.packages.filter((x) => x.tenantId === c.tenantId && x.status !== "closed").sort((a, b) => a.periodEnd.localeCompare(b.periodEnd))[0];
    const lastScan = c.db.scans.find((x) => x.tenantId === c.tenantId && x.status !== "running");
    return item({ ...s, accounts: s.accounts.map((a) => ({ id: a.id, name: a.name, provider: a.provider, status: a.status })), series, top, byProvider, nextPackage: nextPkg ? { ...nextPkg, readiness: E.packageReadiness(c.db, nextPkg) } : null, lastScanAt: lastScan?.finishedAt ?? null, checksEvaluated: E.applicableCheckIds(c.db, c.tenantId).size, period: p });
  }),
};

export const activityApi = {
  /** GET /v1/audit-log */
  list: () => request("GET", "/v1/audit-log", () => {
    const c = ctx(); need(c, "activity.view");
    return list(c.db.auditLog.filter((l) => l.tenantId === c.tenantId).map((l) => ({ ...l, actorName: userName(c.db, l.actorId) })));
  }),
};

export const notificationsApi = {
  /** GET /v1/notifications */
  list: () => request("GET", "/v1/notifications", () => {
    const c = ctx();
    return list(c.db.notifications.filter((n) => n.userId === c.user.id && n.tenantId === c.tenantId));
  }),
  /** POST /v1/notifications/:id/read */
  markRead: (id: string) => request("POST", `/v1/notifications/${id}/read`, () => {
    const c = ctx();
    commit((d) => { const n = d.notifications.find((x) => x.id === id && x.userId === c.user.id); if (n) n.read = true; });
    return item({ ok: true });
  }),
  /** POST /v1/notifications/read-all */
  markAllRead: () => request("POST", "/v1/notifications/read-all", () => {
    const c = ctx();
    commit((d) => { for (const n of d.notifications) if (n.userId === c.user.id && n.tenantId === c.tenantId) n.read = true; });
    return item({ ok: true });
  }),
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
  list: () => request("GET", "/v1/users", () => {
    const c = ctx(); need(c, "users.manage");
    return list(c.db.users.filter((u) => u.memberships.some((m) => m.tenantId === c.tenantId)).map((u) => ({ id: u.id, name: u.name, email: u.email, title: u.title, status: u.status, lastActiveAt: u.lastActiveAt, role: u.memberships.find((m) => m.tenantId === c.tenantId)!.role, auditorFirm: u.auditorFirm, isSelf: u.id === c.user.id })));
  }),
  /** POST /v1/users/invitations */
  invite: (input: { email: string; role: Role; name?: string }) => request("POST", "/v1/users/invitations", () => {
    const c = ctx(); need(c, "users.manage");
    const email = input.email.trim().toLowerCase();
    if (!validEmail(email)) throw new HttpError(422, "validation_failed", "Enter a valid email.", { email: "Enter a valid email." });
    const existing = c.db.users.find((u) => u.email === email);
    if (existing?.memberships.some((m) => m.tenantId === c.tenantId)) throw new HttpError(409, "exists", "This person is already a member.", { email: "Already a member." });
    commit((d) => {
      if (existing) d.users.find((u) => u.id === existing.id)!.memberships.push({ tenantId: c.tenantId, role: input.role });
      else d.users.push({ id: nextId("USR"), name: input.name?.trim() || email.split("@")[0], email, password: "", title: "", memberships: [{ tenantId: c.tenantId, role: input.role }], status: "invited", emailVerified: false, createdAt: now(), preferences: { theme: "system", reduceMotion: false } });
    }, { tenantId: c.tenantId, actorId: c.user.id, action: "user.invited", entity: email, summary: `Invited ${email} as ${ROLE_LABEL[input.role]}.` });
    return item({ email, inviteLink: `/sign-up?email=${encodeURIComponent(email)}`, addedExisting: Boolean(existing && existing.status === "active") });
  }),
  /** PATCH /v1/users/:id */
  update: (id: string, patch: { role?: Role; status?: "active" | "deactivated" }) => request("PATCH", `/v1/users/${id}`, () => {
    const c = ctx(); need(c, "users.manage");
    const u = c.db.users.find((x) => x.id === id && x.memberships.some((m) => m.tenantId === c.tenantId));
    if (!u) notFound("User");
    if (id === c.user.id) throw new HttpError(409, "self", "You can't change your own role or status.");
    const owners = c.db.users.filter((x) => x.status === "active" && x.memberships.some((m) => m.tenantId === c.tenantId && m.role === "owner"));
    const isOwner = u.memberships.find((m) => m.tenantId === c.tenantId)!.role === "owner";
    if (isOwner && owners.length <= 1 && (patch.role && patch.role !== "owner" || patch.status === "deactivated")) throw new HttpError(409, "last_owner", "Every workspace needs at least one active owner.");
    commit((d) => {
      const x = d.users.find((y) => y.id === id)!;
      if (patch.role) x.memberships.find((m) => m.tenantId === c.tenantId)!.role = patch.role;
      if (patch.status) x.status = patch.status;
    }, { tenantId: c.tenantId, actorId: c.user.id, action: patch.role ? "user.role_changed" : "user.status_changed", entity: id, summary: patch.role ? `Changed ${u.name}'s role to ${ROLE_LABEL[patch.role]}.` : `${patch.status === "deactivated" ? "Deactivated" : "Reactivated"} ${u.name}.` });
    return item({ ok: true });
  }),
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
