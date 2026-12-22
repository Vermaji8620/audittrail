import express from 'express';
import cors from 'cors';
import { load, save, reset, now, initializeStore, flushStore } from './store.js';
import { fileURLToPath } from 'node:url';

const configuredOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
  .split(',').map(origin => origin.trim()).filter(Boolean);
const app = express(); app.disable('x-powered-by');
app.use(cors({
  origin(origin, callback) {
    if (!origin || configuredOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`Origin is not allowed by CORS: ${origin}`));
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Demo-User', 'X-Organization-Id'],
  credentials: false,
}));
app.use(express.json({ limit: '1mb' }));
app.use(async (_req, res, next) => {
  try {
    await initializeStore();
    const send = res.send.bind(res);
    res.send = (...args) => flushStore().then(() => send(...args)).catch(next);
    next();
  } catch (error) { next(error); }
});
const db = () => load();
const err = (res, status, code, message) => res.status(status).json({ status, code, message });
function context(req, res, next) { const s = db(); const user = s.users.find(u => u.id === (req.header('x-demo-user') || 'USR-0001')); const tenantId = req.header('x-organization-id') || user?.memberships[0]?.tenantId; const membership = user?.memberships.find(m => m.tenantId === tenantId); if (!user || !membership) return err(res, 401, 'unauthenticated', 'Choose a valid demo user and organization.'); req.ctx = { user, tenantId, role: membership.role }; next(); }
const scoped = (req, rows) => rows.filter(x => x.tenantId === req.ctx.tenantId);
const item = data => ({ data }); const list = data => ({ data, meta: { total: data.length, page: 1, pageSize: data.length } });
const id = (p, n) => `${p}-${String(n).padStart(4, '0')}`;
app.get('/health', (_q, r) => r.json({ status: 'ok', service: 'AuditTrail demo API', mode: 'simulated' }));
app.get('/v1/auth/quick-access', (_q, r) => r.json(item([{ role: 'owner', name: 'Demo Reviewer', email: 'reviewer@audittrail.demo' }])));
app.post('/v1/auth/sessions', (q, r) => { const u = db().users.find(x => x.email === q.body.email && x.password === q.body.password); if (!u) return err(r, 401, 'invalid_credentials', 'Email or password is incorrect.'); r.json(item({ session: { userId: u.id, tenantId: u.memberships[0].tenantId }, role: u.memberships[0].role, needsOnboarding: false })); });
app.use('/v1', context);
app.get('/v1/me', (q, r) => { const s = db(); r.json(item({ user: q.ctx.user, tenants: s.organizations.filter(o => q.ctx.user.memberships.some(m => m.tenantId === o.id)), role: q.ctx.role, memberRole: q.ctx.role })); });
app.post('/v1/me/tenant', (q, r) => { if (!q.ctx.user.memberships.some(m => m.tenantId === q.body.tenantId)) return err(r, 403, 'forbidden', 'Organization access denied.'); r.json(item({ tenantId: q.body.tenantId })); });
app.get('/v1/accounts', (q, r) => r.json(list(scoped(q, db().accounts))));
app.get('/v1/accounts/:id', (q, r) => { const a = scoped(q, db().accounts).find(x => x.id === q.params.id); return a ? r.json(item(a)) : err(r, 404, 'not_found', 'Account was not found.'); });
app.post('/v1/accounts/:id/scans', (q, r) => { const s = db(), a = scoped(q, s.accounts).find(x => x.id === q.params.id); if (!a) return err(r, 404, 'not_found', 'Account was not found.'); s.counters.scan++; const scan = { id: id('SCN', s.counters.scan), tenantId: q.ctx.tenantId, accountId: a.id, trigger: 'on_demand', status: 'completed', startedAt: now(), finishedAt: now(), durationSec: 2, pagesFetched: 1, throttled: 0, resourcesEvaluated: 4, checksRun: s.checks.length, opened: 0, resolved: 0, log: [{ t: now(), level: 'info', msg: 'Simulated provider configuration scan completed.' }], requestedBy: q.ctx.user.id }; for (const c of s.checks.filter(x => x.provider === a.provider)) { const failed = a.configurations[c.configKey] !== c.expected; const existing = s.findings.find(f => f.tenantId === a.tenantId && f.accountId === a.id && f.checkId === c.id && f.status !== 'resolved'); if (failed && !existing) { scan.opened++; s.findings.push({ id: `FND-${String(s.findings.length + 1).padStart(4, '0')}`, tenantId: a.tenantId, accountId: a.id, checkId: c.id, severity: c.severity, status: 'open', assigneeId: null, firstSeen: now(), lastSeen: now(), history: [] }); } else if (!failed && existing) { existing.status = 'resolved'; existing.resolvedAt = now(); scan.resolved++; } } s.scans.unshift(scan); save(); r.status(201).json(item(scan)); });
app.get('/v1/scans', (q, r) => r.json(list(scoped(q, db().scans))));
app.get('/v1/scans/:id', (q, r) => { const x = scoped(q, db().scans).find(a => a.id === q.params.id); return x ? r.json(item(x)) : err(r, 404, 'not_found', 'Scan not found.'); });
app.get('/v1/findings', (q, r) => r.json(list(scoped(q, db().findings))));
app.patch('/v1/findings', (q, r) => { if (['auditor', 'viewer'].includes(q.ctx.role)) return err(r, 403, 'forbidden', 'Read-only role.'); const s = db(), rows = scoped(q, s.findings).filter(f => q.body.ids?.includes(f.id)); for (const f of rows) { if (q.body.status) f.status = q.body.status; if ('assigneeId' in q.body) f.assigneeId = q.body.assigneeId; if (q.body.comment) f.history.push({ at: now(), by: q.ctx.user.id, type: 'comment', text: q.body.comment }); } save(); r.json(list(rows)); });
app.get('/v1/checks', (q, r) => r.json(list(db().checks)));
app.get('/v1/frameworks', (q, r) => r.json(list(db().organizations.find(o => o.id === q.ctx.tenantId)?.frameworks || [])));
app.get('/v1/evidence', (q, r) => r.json(list(scoped(q, db().evidence))));
app.post('/v1/evidence', (q, r) => { if (['auditor', 'viewer'].includes(q.ctx.role)) return err(r, 403, 'forbidden', 'Read-only role.'); const s = db(), e = { id: id('EVD', s.evidence.length + 1), tenantId: q.ctx.tenantId, ...q.body, kind: 'manual', collectorId: q.ctx.user.id, collectedAt: now() }; s.evidence.unshift(e); save(); r.status(201).json(item(e)); });
app.get('/v1/dashboard', (q, r) => { const s = db(), findings = scoped(q, s.findings), scans = scoped(q, s.scans); const failed = findings.filter(f => f.status !== 'resolved').length; r.json(item({ score: Math.round((1 - failed / Math.max(1, s.checks.length)) * 100), checks: { passed: s.checks.length - failed, failed, pending: 0, excluded: 0, total: s.checks.length }, findings, scans })); });
app.post('/v1/workspace/reset', (q, r) => { if (q.ctx.role !== 'owner') return err(r, 403, 'forbidden', 'Owner role required.'); reset(); r.json(item({ ok: true, resetAt: now() })); });
app.use((e, _q, r, _n) => { console.error(e); err(r, 500, 'internal_error', 'Unexpected server error.'); });
export default app;
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT || 4000);
  app.listen(port, () => console.log(`AuditTrail demo API listening on ${port}`));
}
