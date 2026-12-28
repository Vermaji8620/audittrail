# Client to Express API contract map

This map describes the current split between the client service layer in `audittrail_client/services/api.ts` and Express routes in `src/server.js`. Connected operations call the API over HTTP. Other client operations still use browser-local demo data; the route map identifies those remaining gaps.

## Request and session conventions

- API responses use `{ data: ... }` for an item and `{ data: [...], meta: { total, page, pageSize } }` for a list.
- The client sends cookies with credentialed requests. It keeps session metadata and the CSRF token in memory; the session token is an HttpOnly cookie.
- The API resolves user and organization identity from the server-side session. Client requests no longer send `X-Demo-User` or `X-Organization-Id`.
- Authenticated state-changing requests require an allowed `Origin` and the session CSRF token in `X-CSRF-Token`.
- Production cookies use `Secure`, `HttpOnly`, `SameSite=None`, and the `__Host-audittrail_session` name. Local development uses a non-secure cookie suitable for localhost.
- Server sessions have an eight-hour absolute expiry and a 60-minute idle timeout. Sign-out revokes the server-side session and clears the cookie.
- Existing plaintext demo passwords are converted to scrypt hashes at successful sign-in. `/v1/me` omits password and password-hash fields.
- Errors follow `{ status, code, message, fields? }` where handled by the API.

## Route coverage

| Client operation | Method and path | Express route | Current status |
|---|---|---|---|
| `authApi.signIn` | `POST /v1/auth/sessions` | Same | Connected. Checks active account credentials, migrates legacy plaintext password to a scrypt hash, creates a server session, sets the cookie, and returns CSRF token plus safe session metadata. Failed attempts are limited to 5 per 15 minutes per email/IP pair and 30 per 15 minutes per IP. |
| `authApi.signOut` | `DELETE /v1/auth/sessions/current` | Same | Connected. Revokes the current session and clears the cookie. |
| `authApi.acceptInvitation` | `POST /v1/auth/invitations/accept` | Same | Connected. Validates an expiring one-time invitation, sets the account password, activates the user, and creates a session. |
| `authApi.quickAccounts` | `GET /v1/auth/quick-access` | Same | Connected for demo environments. The route returns 404 in Production. |
| `authApi.signUp` | `POST /v1/auth/users` | — | Not supported. Public self-service sign-up is disabled; account creation must use an invitation. The old local service helper remains unused by the invitation page. |
| `authApi.resendCode`, `verify` | `POST /v1/auth/verifications/resend`, `POST /v1/auth/verifications` | — | Not connected. Previous local email-verification flow is not part of the current invite acceptance flow. |
| `authApi.requestReset`, `checkReset`, `resetPassword` | `POST /v1/auth/password-resets`, `GET /v1/auth/password-resets/:token`, `POST /v1/auth/password-resets/:token` | Same | Connected. Reset requests return the same generic response for existing and unknown addresses; request limits are 3 per hour per email/IP pair and 10 per hour per IP, and completion attempts are limited to 10 per 15 minutes per IP. Active reset tokens are random, stored as SHA-256 hashes, expire after 30 minutes, and are invalidated after a newer reset email is sent successfully. Resend sends the link when configured. Completion atomically consumes the token, updates the scrypt password hash, revokes all active sessions, and records an audit event. The token check reveals validity only, not the account email. |
| `meApi.get` | `GET /v1/me` | Same | Connected. Returns user without password fields, memberships, organizations, role, safe session metadata and CSRF token. Requires a valid session cookie. |
| `meApi.switchTenant` | `POST /v1/me/tenant` | Same | Connected. Uses the authenticated session user, rejects malformed or non-member organization IDs, updates only that user's active session, and returns the selected membership role. Every protected request re-resolves the selected organization and role from the session and active user membership. The client reloads `/v1/me` before navigating so organization data and permissions reflect the new membership. |
| `meApi.update`, `changePassword` | `PATCH /v1/me`, `POST /v1/me/password` | — | Client-local only; backend routes are missing. |
| `meApi.viewAs` | `POST /v1/me/view-as` | — | Client-only role preview; it does not change server authorization. |
| `onboardingApi.create` | `POST /v1/organizations` | — | Missing. Public account creation is invite-only. |
| `accountsApi.list`, `get` | `GET /v1/accounts`, `GET /v1/accounts/:id` | Same | Connected. Returns organization-scoped accounts, resources, scans, owners and finding summaries. |
| `accountsApi.create`, `update`, `disconnect`, `reconnect` | `POST /v1/accounts`, `PATCH /v1/accounts/:id`, `POST /v1/accounts/:id/disconnect`, `POST /v1/accounts/:id/reconnect` | Same | Connected. Owner-only. All account reads and writes are scoped to the active organization resolved from the authenticated session. Creation assigns ownership to the signed-in owner; edits validate a replacement owner against active members of that organization. Mutations validate fields and record organization audit events. |
| `scansApi.list`, `get`, `start` | `GET /v1/scans`, `GET /v1/scans/:id`, `POST /v1/accounts/:id/scans` | Same | Connected. Scan start runs through the API; provider scanning is simulated. |
| `findingsApi.list`, `get`, `bulkUpdate` | `GET /v1/findings`, `GET /v1/findings/:id`, `PATCH /v1/findings` | Same | Connected. Reads and updates are organization-scoped; assignment/status rules are enforced server-side. |
| `remediationApi.queue`, `preview`, `create`, `markApplied` | `GET /v1/remediation/queue`, `POST /v1/remediations/preview`, `POST /v1/remediations`, `POST /v1/remediations/:id/applied` | Same | Connected. Queue returns groups by account and check plus scoped history. Preview returns a hash. Apply returns account IDs for verification. Only matching passing results resolve findings. |
| `checksApi.list`, `get`, `setEnabled` | `GET /v1/checks`, `GET /v1/checks/:id`, `PATCH /v1/checks/:id` | `GET /v1/checks` | List now uses the tenant-scoped backend route so applicability is calculated from connected organization accounts. Detail and enable/disable routes are missing; those operations remain local. |
| `frameworksApi.list`, `get`, `control` | `GET /v1/frameworks`, `GET /v1/frameworks/:key`, `GET /v1/controls/:id` | `GET /v1/frameworks` | List route exists; detail and control routes are missing. Client remains local. |
| `exceptionsApi.list`, `get`, `request`, `decide` | `GET /v1/exceptions`, `GET /v1/exceptions/:id`, `POST /v1/exceptions`, `POST /v1/exceptions/:id/decision` | Same | Connected. |
| `evidenceApi` | `GET /v1/evidence?period=YYYY-MM`, `POST /v1/evidence`, `GET /v1/evidence/:id`, `POST /v1/evidence/:id/versions`, `POST /v1/evidence/:id/versions/:version/submit`, `POST /v1/evidence/:id/versions/:version/decision`, `GET /v1/evidence/:id/versions/:version/file` | Same | Connected. List returns items, controls, coverage and frameworks. File data is available only through authorized version access. |
| `packagesApi.list`, `get`, `preview`, `create`, `update`, `share` | `GET /v1/packages`, `GET /v1/packages/:id`, `POST /v1/packages/preview`, `POST /v1/packages`, `PATCH /v1/packages/:id`, `POST /v1/packages/:id/share` | Same | Connected. |
| `dashboardApi.get` | `GET /v1/dashboard?period=...` | Same | Connected. Returns period, posture, findings, coverage, trends, provider/account and package summary data. |
| `activityApi.list` | `GET /v1/audit-log` | Same | Connected. |
| `notificationsApi.list`, `markRead`, `markAllRead` | `GET /v1/notifications`, `POST /v1/notifications/:id/read`, `POST /v1/notifications/read-all` | Same | Connected. |
| `reportsApi.periods`, `history`, `record`, `data` | `GET /v1/reports/periods`, `GET /v1/reports/history`, `POST /v1/reports/history`, `GET /v1/reports/data?period=YYYY-MM` | Same | Connected. Available months are tenant-scoped from the earliest source record or package period through the current UTC month. History is tenant-scoped and newest-first; record validates role/finalization, writes an audit event and notifies the generator; data validates the month, applies the selected historical cutoff and returns report datasets. Package index rows respect evidence-period overlap and auditor-pinned versions. Auditor exports and history are limited to explicitly shared package indexes and approved pinned evidence. |
| `usersApi.list`, `invite`, `update` | `GET /v1/users`, `POST /v1/users/invitations`, `PATCH /v1/users/:id` | Same | Connected. The list is scoped to the selected organization and includes unexpired pending invitations plus active and deactivated members. Invitation creation is limited to 10 per hour per owner/IP pair. Role changes update only that organization's membership; status changes affect the account globally and deactivation revokes active sessions. Self changes and removal of the last active owner are rejected. |
| `settingsApi.get`, `update` | `GET /v1/settings`, `PATCH /v1/settings` | — | Missing. Client remains local. |
| `settingsApi.resetWorkspace`, `restoreDefaults` | `POST /v1/workspace/reset`, `POST /v1/workspace/restore-defaults` | `POST /v1/workspace/reset` | Reset deliberately returns `409 reset_requires_seed_command`; restore-defaults is missing. Shared database reset remains an explicit reviewed operation. |
| `searchApi.query` | `GET /v1/search?q=...` | — | Missing. Client remains local. |
| Static catalogue | Local `data/catalog.ts`; `GET /v1/catalog` | `GET /v1/catalog` | Backend route exists; client uses its bundled catalogue. Current approved demo scope is 155 representative checks and 281 controls. |

## Backend route inventory

See the route table above for the active client contracts. The API additionally exposes `GET /health`, `GET /v1/catalog`, `GET /v1/scans/:id/results` and `POST /v1/scans/:id/retry`.

## Authorization and deployment notes

- Protected routes authenticate from the server-side session cookie. The client cannot select a user by sending identity headers.
- Organization membership is checked when selecting a tenant; data routes scope records to that tenant.
- Existing route permissions cover account/scan reads, scan starts, finding reads/updates, remediation routes, evidence routes, check/framework reads and dashboard reads. Cloud-engineer ownership/assignment limits and finding assignment permissions are enforced.
- Invitation creation requires the `users.manage` capability. Invitation acceptance requires a valid, unused, unexpired token and activates the invited account only.
- Report data and history are connected. Historical report reconciliation, export-content review and remaining report filters are tracked in the Friday implementation checklist.
- Resend invitation and password-reset delivery require `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `NEXT_PUBLIC_APP_URL`; the sender domain must be verified with Resend.
- Rate-limit counters are shared through MongoDB and expire automatically using a TTL index. Client IPs use Vercel's `x-vercel-forwarded-for` header when available and the socket address locally; the hash secret uses `RATE_LIMIT_SECRET` or the configured MongoDB URI.
- Local, Preview and Production use the same MongoDB URI/database by design. There is no environment data partition. Session cookies are origin-scoped and secure in Production.
- Production authentication still needs appropriate sign-in/invitation/password-reset rate limiting before it should be treated as a complete production-auth system.

## Role and route access matrix

The project brief's role labels map to backend roles as follows: Administrator → `owner`; Compliance manager → `compliance_manager`; Security engineer → `security_engineer`; Team member → `cloud_engineer` and `viewer`; Auditor → `auditor`. The two Team member roles have different capability levels: `cloud_engineer` can act only on owned or assigned work, while `viewer` remains read-only apart from submitting sample evidence.

| Existing protected route group | `owner` | `compliance_manager` | `security_engineer` | `cloud_engineer` | `viewer` | `auditor` |
| --- | --- | --- | --- | --- | --- | --- |
| `GET /v1/me`, `POST /v1/me/tenant` | Own session and active memberships | Same | Same | Same | Same | Same |
| `GET /v1/accounts`, `GET /v1/accounts/:id` | Organization-wide read | Organization-wide read | Organization-wide read | Owned accounts or accounts with an active finding assigned to the user | Organization-wide read | Denied |
| Account create, edit, disconnect, reconnect | Manage organization accounts | Denied | Denied | Denied | Denied | Denied |
| `GET /v1/scans`, scan detail/results | Organization-wide read | Organization-wide read | Organization-wide read | Scans for owned/assigned accounts | Organization-wide read | Denied |
| `POST /v1/accounts/:id/scans` | Any connected organization account | Denied | Any connected organization account | Owned/assigned account only | Denied | Denied |
| `GET /v1/findings`, finding detail | Organization-wide read | Organization-wide read | Organization-wide read | Findings assigned to the user or in accounts they own | Organization-wide read | Denied |
| `PATCH /v1/findings` | Assign, set due date, status/comment | Denied | Assign, set due date, status/comment | Status/comment on owned/assigned findings; cannot assign or change due dates | Denied | Denied |
| Checks/framework reads | Read and configure checks | Read and configure checks | Read | Read | Read | Denied |
| Remediation queue, preview, create, applied | Organization-wide | Denied | Organization-wide | Owned/assigned findings only | Denied | Denied |
| `GET /v1/evidence` | Organization-wide | Organization-wide | Organization-wide | Own submissions only | Organization-wide | Approved evidence tied to audit packages explicitly shared with this auditor |
| `POST /v1/evidence` | Submit | Submit | Submit | Submit sample evidence | Submit sample evidence | Denied |
| Evidence review | Other contributors | Other contributors | Denied | Denied | Denied | Denied |
| Exception request | Organization-wide | Organization-wide | Organization-wide | Owned or assigned | Denied | Denied |
| Exception decisions | Other requesters | Other requesters | Denied | Denied | Denied | Denied |
| Package management and sharing | Allowed | Allowed | Denied | Denied | Denied | Denied |
| Activity | Organization-wide | Organization-wide | Organization-wide | Denied | Organization-wide | Denied |
| Notifications | Own | Own | Own | Own | Own | Own active package shares |
| `GET /v1/dashboard` | Organization-wide | Organization-wide | Organization-wide | Denied | Organization-wide | Denied |
| User list, invitation, role/status change | Manage memberships; cannot edit self or another owner | Denied | Denied | Denied | Denied | Denied |

All protected records must match the authenticated session's active organization. Cloud engineer ownership/assignment checks use records within that organization. User delegation is owner-only; a user cannot change their own role/status, non-owners cannot manage memberships, and an owner cannot change another owner's role/status. Global account status changes are rejected for users with memberships in multiple organizations because the current schema stores status at account level.

General report export is limited to Owner, Compliance Manager and Security Engineer. Auditors can export explicitly shared approved evidence. Evidence removal requires a separate policy decision.

## Workflow details

- Finding edits validate the whole selection. Assignment and due dates require assignment permission. Direct resolution and direct remediation application are rejected. An approved exception pauses work until expiration. The request and decision remain in the exception register.
- Remediation preview and creation use the same simulated target description. Applying changes only the selected resources. Verification links the scan and preserves previous snapshots.
- Evidence uses versioned sample files up to 600 KB in the existing evidence collection. The server calculates SHA-256. The library returns metadata only. Approved versions are pinned at sharing time. A legacy package without explicit version references requires a new share before its evidence can be downloaded. The package index remains available to named auditors.
- Mutations use MongoDB transactions and require a transaction-capable deployment. The isolated test adapter emulates rollback. Notifications are scoped to the active organization and recipient. Overdue reminders are evaluated when the inbox loads.
