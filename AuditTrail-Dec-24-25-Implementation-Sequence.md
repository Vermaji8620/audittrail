# AuditTrail implementation sequence for December 24–25, 2026

**Scope.** December 22–23 are closed. This is a source review and implementation plan for the next two days. The current branch is `preview-testing`. The working tree and Git index were clean at review. The plan uses the [demo brief](audittrail_client/project_instructions/AuditTrail-Demo-Brief.pdf), [API contract map](audittrail_backend/API-CONTRACT-MAP.md), [server](audittrail_backend/src/server.js), [client services](audittrail_client/services/api.ts) and [role definitions](audittrail_backend/src/permissions.js). Live database contents still need a read-only inventory.

## Schedule and review points

Proposed times are EST. Each block includes implementation and a focused verification pass. Keep the final review windows for feedback, fixes and retesting. If a dependency slips, record the blocked cases explicitly and carry them into the next block.

| Date and time | Work | Reviewable result |
| --- | --- | --- |
| Thu 08:00–08:45 | Steps 1–2, contracts and shared helpers | Role matrix, data relationships, test cases and cleanup manifest |
| Thu 08:45–10:15 | Step 3, findings | Assignment, SLA, valid transitions, history and denial cases |
| Thu 10:15–11:45 | Step 4, exceptions | Request, independent decision, expiry and history |
| Thu 11:45–12:15 | First review | Demonstrate a finding and exception across two independent sessions |
| Thu 12:15–14:15 | Step 5, remediation | Preview, generate, apply and verify by rescan |
| Thu 14:15–16:45 | Steps 6–7, evidence and sharing | Versioned sample files, review, resubmission and auditor download |
| Thu 16:45–18:00 | Steps 8–9, activity, notifications and roles | Persisted activity, recipient isolation and role test results |
| Thu 18:00–19:00 | Review, fixes and Preview retest | Demonstrate discovery through approved evidence after deployment |
| Fri 08:00–09:15 | Step 10, historical inventory | Coverage and gaps by organization, year and record type |
| Fri 09:15–11:15 | Steps 11–12, calculations | Score rules, snapshots, trends and reconciled summaries |
| Fri 11:15–12:00 | Review | Show 90% → 95%, previous scan at 90%, and a historical month |
| Fri 12:00–14:00 | Steps 13–14, reports and filters | Server data, history, period-aware drill-downs |
| Fri 14:00–15:30 | Step 15, exports | Opened PDF/CSV files reconciled with the selected records |
| Fri 15:30–16:30 | Step 16, replay | Written runbook and dry-run evidence |
| Fri 16:30–18:00 | Step 17, release checks | Browser results, fixes, cleanup and deployed walkthrough |

## Rules for both days

- Preserve the Git index. No staging, unstaging or commits. Inspect existing changes before editing. Read the installed Next.js guide referenced by [client instructions](audittrail_client/AGENTS.md) before client changes.
- Local, Preview and Production share `audittrail_dev`. Use only that database. No database CLI, schema setup, seed or reset commands. A reset requires separate explicit direction. Use the repository test adapter for isolated scenarios.
- Never access the Vercel account. Use the supplied application URLs. Hand off deployment to the project owner, then check the deployed build. Production verification stays within the agreed smoke scope.
- Use fictional data and simulated cloud configurations. Keep notifications in the app. Do not collect provider credentials or execute generated remediation scripts.
- For each test run, identify the organization and track every created ID, linked record and original value before mutation. Prefer isolated fixtures. For shared data, double-check the exact tenant, ID, origin and dependencies before deleting test records. Restore changed existing records only if the expected test revision still matches. Verify cleanup by rereading. Preserve concurrent user changes and report conflicts. Do not reset shared counters.
- For each slice, implement the backend and client together, exercise allowed and denied paths, fix failures and repeat. Record expected and actual outcomes. Retest after refresh, sign-out/sign-in and organization switch.

## Thursday — findings, remediation and evidence

### 1. Establish the baseline and contracts

1. Compare each screen with its client service and Express handler. In `services/api.ts`, the finding and scan methods already use HTTP. Remediation, exceptions, evidence, packages, activity, notifications and reports still use browser-local callbacks. Replace each callback as its server contract becomes available. Avoid silent local fallback on HTTP error.
2. Keep the existing response envelopes. Use `{data}` for a single object or grouped payload and `{data, meta}` for lists. Define item types, pagination, filters, stable ordering, status values, field errors and conflict responses before connecting the UI.
3. Trace the relationships from organization → account → resource → scan → immutable scan results → finding. Link findings to exception decisions, remediation attempts, evidence versions and controls. Link packages to explicitly selected approved versions and named auditors. Link audit events, notifications and report history to their source record IDs.
4. Inventory legacy records with missing histories, version arrays, file content, approval timestamps or resource links. Read them safely and label unknowns. Avoid inventing approvals, historical dates or downloadable files.
5. Capture baseline checks for the working account and scan flows, including retry. Use a separate disposable walkthrough fixture for the 20-check example. The shared AWS account may already have changed since its original baseline.

### 2. Establish shared authorization and write behavior

1. Derive user, tenant and role from the server session for every protected operation. Apply tenant scope to every lookup, including nested IDs, assignee membership, package shares, file downloads and report queries. Reject client-supplied identity or tenant overrides.
2. Reuse `can`, `canOn`, account ownership and finding ownership checks. Distinguish a cloud engineer's ability to scan an account with an active assignment from permission to edit every finding on it.
3. Keep the existing origin and CSRF checks on writes. Use 401 for missing sessions, 403 for denied capabilities, 404 for inaccessible foreign records, 422 for invalid input and 409 for stale or conflicting transitions.
4. Validate the entire batch before writing. Extend repository support for conditional writes and atomic multi-record changes. Verify transaction support first. Where unavailable, use an idempotent recoverable operation with durable progress and explicit failure handling. Test interrupted writes and simultaneous submissions.
5. Use server-generated IDs, timestamps and actor names. Define a common audit event and notification helper now so each feature records changes from its first implementation. Use stable event keys to suppress duplicate notifications.
6. Key client queries by tenant, role, user where relevant, period and filters. On switch, cancel stale requests and clear obsolete selections, drafts, notification counts and export previews. Keep loading, empty, error and retry states distinct.

### 3. Complete findings — Thursday item 1

1. Review `GET /v1/findings`, `GET /v1/findings/:id` and `PATCH /v1/findings` in [server.js](audittrail_backend/src/server.js) with [Findings.tsx](audittrail_client/features/findings/Findings.tsx). Verify the detail includes resource, severity, owner, due date, recommended fix, linked controls, history and the current exception/remediation.
2. Allow only known fields, nonempty unique IDs, valid status values and bounded comments. Reject empty changes and malformed or mixed batches. Validate assignment to active same-organization owners, security engineers or cloud engineers. Support unassigning where the UI permits it.
3. Compute the effective due date from first seen plus the tenant severity SLA or an explicit override. Validate real calendar dates, define a consistent day boundary and support null to restore the SLA. The current form sends noon UTC. Align display, overdue logic and CSV output to the chosen date convention.
4. Allow ordinary updates between Open and In progress. The current PATCH accepts direct Resolved and Remediation applied values. Restrict these transitions to successful verification and the remediation workflow respectively. Risk acceptance must follow an active approved exception. Preserve any existing authorized risk-acceptance path only with the same validation.
5. Capture old/new assignment, due date, status, actor, timestamp and comments. Preserve prior entries under concurrent updates. Keep resolution timestamps and linked scan IDs consistent. Ensure role changes or reassignment invalidate stale actions.
6. Verify detail and bulk edits, assignment changes, bad dates, SLA reset, overdue filters, comments, closed findings, mixed-tenant IDs and mixed authorized/unauthorized batches. Compare the resulting list, detail, activity and dashboard. A rejected batch must leave every target unchanged.

### 4. Connect exception requests and decisions — Thursday item 2

1. Implement `GET /v1/exceptions`, `GET /v1/exceptions/:id`, `POST /v1/exceptions` and `POST /v1/exceptions/:id/decision`. Connect the request modal, finding detail, exception register and decision page.
2. Derive check, account, resources and requester from the selected findings. Require active findings with the same check and account, deduplicated IDs and valid per-finding permissions. Reject resolved, already accepted or already pending items.
3. Preserve the existing client requirements of at least 30 trimmed characters for justification, 15 for compensating controls, and an expiry more than 24 hours ahead and within 366 days. Agree on the exact calendar rule and use identical UI and server wording.
4. Save Requested with request time, requester, scope, affected findings, expiry, justification and compensating control. Link the request to each finding and notify eligible reviewers other than the requester.
5. Allow only Owner or Compliance Manager to decide. Reject self-approval, repeated decisions, expired requests and stale targets. Require a rejection reason of at least five trimmed characters. Record decision, note, decision time and reviewer. Preserve previous requests and decisions.
6. Approval changes eligible findings to Risk accepted for the approval window. Rejection preserves the underlying work status. At expiry, restore unresolved items to the actionable queue and preserve evidence of the earlier approval. Do not reopen a finding already verified by a scan.
7. Use one effective-state rule in lists, detail, dashboard, remediation and reports. Verify before approval, during approval, at expiry and after resolution. Test duplicate submissions, competing reviewers, missing reasons, a second request after rejection and cross-organization access.

### 5. Connect remediation and verification — Thursday item 3

1. Align `GET /v1/remediation/queue` with the client's expected `{groups, history}` object. The existing server returns a flat list. Group actionable work by check and account, include actor names and filter both queue and history using the same access rules. Show applied work separately as awaiting verification.
2. Connect `POST /v1/remediations/preview`, `POST /v1/remediations` and `POST /v1/remediations/:id/applied` in the queue and finding panel. Validate supported provider/format combinations, single-account scope, check match, current status, resource ownership and authorization in all three paths.
3. Use one simulated preview generator for preview and create. Show the target, current setting, proposed change and verification step. Preview has no writes. Persist the exact accepted preview and reject stale inputs if the finding or configuration changed.
4. On create, link the remediation ID to each finding and record Generated. On apply, recheck the target and permissions. Change only the selected simulated configuration, save Applied and mark the relevant findings Remediation applied. Avoid replacing a whole account with stale data.
5. Review the existing account-wide check override and first-resource selection. Scope results to the affected resource where there are multiple resources. A successful result for one resource must not resolve other resources or mark a partially verified batch complete.
6. Rescan through the existing account scan route. Link the verification scan ID and timestamp. Only a matching pass after application resolves the finding. A failed run, missing result, pending or excluded check leaves it unverified. A repeated failure stays actionable. Verify the whole remediation only when all linked targets pass.
7. Preserve the original scan and its results. Refresh account, scan, finding, queue, history and dashboard queries. Test duplicate apply, mixed accounts, unauthorized users, disconnected accounts, a failed rescan and retry, and two simultaneous scans.
8. Demonstrate the isolated walkthrough with 18 passed and 2 failed. Assign one failure, generate and apply its fix, confirm it stays open until rescan, then verify 19 passed and 1 failed. Save the before/after scan IDs for Friday's reconciliation.

### 6. Connect evidence list, creation and file access — Thursday item 5

1. Align `GET /v1/evidence?period=YYYY-MM` with the evidence screen's expected `{items, coverage, controls, frameworks}`. The existing server returns a list. Calculate coverage and control options only from authorized records. Include collector, control references, freshness, review status and version number.
2. Extend `POST /v1/evidence` to validate title, description, dates, enabled frameworks, control IDs and optional finding, scan, resource and package links. Where a finding is supplied, check that the controls map to its check and that the user can access the finding. Reject foreign, unrelated and disabled controls.
3. Add an evidence entry point on finding detail and preserve the selected finding and control context. Support standalone control evidence and sample evidence generated from a verified scan. Attach its source scan and immutable result IDs.
4. The existing file picker sends only filename, size and fingerprint. Add bounded sample-file storage using the existing database, with a safe upload limit that accounts for the current 1 MB JSON parser. Validate actual type, size, content and filename server-side. Calculate the fingerprint from stored bytes. Keep binary content out of list responses.
5. Add authorized version-specific preview and download. Render supported safe formats, provide a download fallback for other permitted formats and prevent active content execution. Show metadata-only legacy records as unavailable for download. Verify file contents and fingerprints after a fresh sign-in.
6. Restrict draft storage to the current user and organization. Disable unsupported removal controls until a separate removal policy is agreed. Test invalid dates, oversized and empty files, duplicate submission, missing controls, another user's evidence, foreign links and failed uploads.

### 7. Implement evidence review and package sharing — Thursday item 4

1. Add evidence detail and version history, with proposed routes `GET /v1/evidence/:id`, `POST /v1/evidence/:id/versions`, `POST /v1/evidence/:id/versions/:version/submit`, `POST /v1/evidence/:id/versions/:version/decision` and `GET /v1/evidence/:id/versions/:version/file`. Retain the existing create-and-submit behavior for callers that use it.
2. Define Draft → Submitted → Approved or Rejected. On rejection, preserve the reason and original file. Resubmission creates a new numbered version. Record uploader, submitter, reviewer, timestamps, purpose, file metadata and decision notes. Reject duplicate or stale decisions.
3. Add an explicit evidence review permission for Owner and Compliance Manager. Restrict submission and resubmission to authorized contributors. Decide whether self-review is allowed before implementation. The brief specifies reviewer roles, while the existing exception flow explicitly forbids self-approval.
4. Separate freshness from review status. Show pending and rejected items to permitted internal users. Count only approved, in-period, eligible versions toward audit readiness. Keep earlier approved versions available to packages that explicitly reference them until an authorized share change.
5. Connect the package list, detail, preview, create, update and share operations in `packagesApi` to matching server routes. Validate organization, framework, audit period, excluded controls, gap notes, authorized auditor membership and exact evidence version IDs.
6. The current auditor filter matches by shared framework. Replace it with explicit package membership and approved version references. Enforce the same rule on file access, history, report data and exports. A second package in the same framework must not expose unrelated evidence.
7. Verify rejection → correction → resubmission → approval → share → auditor preview/download. Confirm the auditor sees only the shared approved version and cannot edit, decide, submit or open another version. Test withdrawn access and wrong-period evidence.

### 8. Connect activity and demo notifications — Thursday item 6

1. Implement `GET /v1/audit-log` with tenant scope, `activity.view`, stable newest-first ordering, actor, timestamp, action, entity, summary and filters. Preserve existing account and membership events. Add finding, exception, remediation, scan, evidence, package and report events.
2. Implement `GET /v1/notifications`, `POST /v1/notifications/:id/read` and `POST /v1/notifications/read-all`. Scope every operation to both current tenant and recipient. Return an accurate unread count even when the list is paginated.
3. Notify the responsible user of failed scans and overdue tasks, eligible reviewers of pending decisions, submitters of outcomes and the report generator of completed reports. Use in-app notifications only. Generate overdue reminders once per due-date cycle using a repeatable evaluation path.
4. Connect Activity, Notifications, the header badge and notification links. Refresh after writes and organization switches. Validate destination access when following links. Keep private file contents, credentials and session data out of event summaries.
5. Verify read-one and read-all, repeat clicks, unauthorized recipient IDs, cross-tenant IDs, empty states, historical events, unread count after reload and duplicate-event suppression. Complete report notifications when Friday's report history endpoint is connected.

### 9. Run the role and organization matrix — Thursday item 7

Use independently authenticated sessions. Test each action from the screen and directly through its API. A hidden button alone does not prove denial. Compare data and event counts before and after each rejected request.

| Role | Allowed cases | Denied cases |
| --- | --- | --- |
| Owner / Administrator | Organization findings, assignment, due dates, scan, remediation, exceptions, evidence review, package sharing, report finalization | Own exception decision, invalid transitions, foreign records |
| Compliance Manager | Read findings, request and decide others' exceptions, review evidence, manage packages and finalize reports | Assignment, due changes, ordinary finding status, scan start and remediation |
| Security Engineer | Investigate, assign, change due dates, run scans, verify fixes, request exceptions, submit evidence, export reports | Exception decisions, evidence decisions, package management and finalization |
| Cloud Engineer / Team member | Owned or assigned work, eligible scans, scoped remediation and exception request, own evidence | Other users' work, reassignment, due changes, decisions, tenant-wide activity and reports |
| Viewer / Team member | Organization reads and sample evidence submission | Finding mutations, scans, remediation, exception decisions, evidence review and general report export |
| Auditor | Named shared package, approved version preview/download and permitted evidence export | Operational data, unrelated packages, unapproved versions, edits and broad reports |

Apply the [demo brief, page 2](audittrail_client/project_instructions/AuditTrail-Demo-Brief.pdf#page=2) and the project's API contract together. The brief gives Team members assigned work and sample evidence submission. The contract limits general report export to Owner, Compliance Manager and Security Engineer. Remove `reports.export` from Viewer in both permission files. Keep finalization with Owner and Compliance Manager. Restrict Auditor exports to approved evidence explicitly shared with that auditor. Align the client's Compliance Manager check configuration permission with the backend.

Verify that Viewer cannot open Reports, obtain report data or history, record an export or download a general report through a direct URL. Check the same restrictions for Cloud Engineer. Test ordinary exports with all three authorized roles and finalization denial for Security Engineer. Keep the existing distinction between report exports and CSV downloads of permitted list views.

1. Switch between Lumenpath Payments and Corvane Freight Systems with the same Owner. Compare all lists, counters, filters, detail URLs, notification links, downloads and export previews. Repeat with known foreign IDs in write payloads using isolated fixtures.
2. Switch to Northstar Analytics as Auditor. Verify the role, menus and report scope change together. Try a copied Owner URL and a saved download URL. Return to the original organization and verify its state.
3. Test a stale tab, a role change during an open form, a removed assignment and a user with no membership. Verify the response and absence of side effects. Repeat report cases on Friday.

## Friday — historical data and reporting

### 10. Inventory and reconcile 2024–2026 records — Friday item 1

1. Use authorized read-only application data to inventory each organization by year, month, provider and record type. Capture earliest/latest dates and count scans, scan results, findings, resolutions, exceptions, remediations, evidence versions, packages and reports. Distinguish missing records from months with zero activity.
2. Check the current [fixture definitions](audittrail_backend/src/store.js) separately. Their relative dates and sample report labels cannot establish live historical coverage. Verify each year's actual records through the demo date, including previous audits, overdue tasks, approved/rejected/expired requests and resolved findings.
3. Reconcile each scan's summary with its saved results, check IDs, account, resource, provider and finding links. Validate timestamps and retry ancestry. Preserve partial and failed runs and their original counts. Flag missing links and future timestamps.
4. Validate first seen ≤ last seen, resolution chronology, request ≤ decision < expiry, remediation generation ≤ application ≤ verification and evidence dates against audit periods. Check that a record and every related object share the organization.
5. Identify missing historical transitions, including former assignees, due overrides, status changes and configuration history. Use actual events and snapshots for reconstruction. Mark unavailable values explicitly. Prepare a separate gap list for any future authorized data repair.

### 11. Define and document score treatment — Friday item 7

1. The bundled catalog contains 155 checks and 281 controls. The brief references 280+ checks from the case study. Document the distinction, map SOC 2, ISO 27001 and the three CIS frameworks, and identify configured simulation rules versus seeded outcomes. Record any catalog expansion as separate scope.
2. Replace the dashboard's average of control ratios and inference from open findings with a shared result-based calculation for the selected scope. Keep control readiness and evidence coverage as separate metrics.
3. The [demo brief, page 3](audittrail_client/project_instructions/AuditTrail-Demo-Brief.pdf#page=3) requires equal weighting, the 90% → 95% walkthrough and documentation of pending and excluded checks. It leaves their exact treatment to the implementation. Use **100 × passed / (passed + failed)** for the demo. Pending checks await a result. Excluded checks are outside the assessment scope. Display both counts separately and omit both from the denominator. Show “Not assessed” when there are no eligible results. Document the formula and counts in the UI, report legend and handover notes.
4. Define a unique check per selected account and scope. For multi-resource checks, specify how failures and incomplete evaluations roll up. Avoid double-counting one check mapped to multiple controls. Use the latest applicable completed snapshot at or before the cutoff. Label failed and partial runs separately and show when the score is based on an earlier scan.
5. Preserve the actual result for approved exceptions. Display accepted risk separately from remediation success and document how it affects the open queue. Do not turn an exception into a passing scan result.
6. Test 18/20 = 90%, 19/20 = 95%, 18 passed + 2 failed + 3 pending + 4 excluded = 90%, all pending, all excluded, no scan, disabled checks, mixed providers and a failed retry. Round once at display precision. Verify the old scan remains at 90%.

### 12. Build one historical calculation path — Friday item 2

1. Move shared calculations into a backend module used by dashboard, report data, framework/control detail, findings, remediation and drill-downs. Reconcile the existing [client engine](audittrail_client/lib/engine.ts) and server calculations before retiring duplicate logic.
2. Define a reporting timezone and a single period contract. Use inclusive start and exclusive next-period boundary, capped at the current time for an unfinished period. Validate months, ranges and future dates. Return the effective cutoff, label and timezone to the client.
3. Reconstruct active findings at the cutoff using first seen, resolution and effective exception windows. Current Risk accepted status must not hide a finding from a month before approval. Apply historical due overrides and assignments when recorded.
4. Count openings and resolutions within the selected interval. Calculate overdue from the effective due date, mean time to resolve from actual resolved records, and prior-period comparisons using equivalent boundaries. Use a missing value for an empty average.
5. Reconcile severity, provider, framework, account, check and resource totals. Show uncategorized records explicitly. Separate unique findings from control mappings. Use effective account connections and check applicability at the cutoff.
6. Reconcile remediation generated, applied and verified counts by event date. Calculate audit readiness from eligible controls, approved evidence and documented gaps. Distinguish manual/automated freshness and estimated time saved.
7. Validate every trend point against its source list. Compare a month with no activity, a year boundary, a leap day, an exception expiring mid-month and a finding opened in one month and resolved in another. Check that last scan and top failing checks respect the selected cutoff.

### 13. Connect report data and history — Friday item 3

1. Implement `GET /v1/reports/data`, `GET /v1/reports/history` and `POST /v1/reports/history`. Replace local callbacks in `reportsApi`. Validate report key, period, selected framework/package, filters, export format and draft/final permission.
2. Return the selected tenant, period, calculated summary, applicable frameworks and controls, open and resolved findings, remediations, exception register and permitted packages. Use the same source records as the dashboard. Limit auditor responses to explicitly shared approved package content.
3. Support all seven existing templates in [Reports.tsx](audittrail_client/features/reports/Reports.tsx). Add an account-scoped score to the relevant preview and export so the 20-check walkthrough can be compared with the same dashboard scope.
4. Derive actor, timestamp, organization, title and finalization authority on the server. Store the exact period, filters, file name, format, report type, scope and source snapshot reference. Distinguish draft from final. Preserve historical report metadata after later changes.
5. Record completed generation once per export. Surface failure to save history separately from successful local file creation. The current client silently catches history failures. Link the activity event and notification to the saved report. Check reload, duplicate requests, denied finalization and cross-tenant history.

### 14. Complete filters and drill-downs — Friday item 4

1. Replace the client-local 12-month selector with organization-specific available periods from the API, covering 2024 through the demo date. Keep a rolling 12-month chart where appropriate, with earlier selectable endpoints. Preserve the selected month per organization.
2. Pass period and supported filters through the URL, query keys, backend requests, tables and exports. Include provider, account, environment, framework, control, check, severity, status, assignee, overdue, exception and remediation state where applicable.
3. Connect checks, framework and control detail to server data. The current checks endpoint returns placeholder evaluation counts. Make each metric open the matching filtered records with the same cutoff and scope.
4. Check open, overdue, severity, provider, framework score, trend month, remediation and audit readiness links. Match the exact source IDs and count. Preserve filter state on back navigation, refresh and copied links. Clear invalid filters after switching organizations.
5. Test combined filters, pagination, sorting, empty results, missing categories, invalid dates and current versus historical views. Keep historical snapshots read-only and make a return to current work explicit.

### 15. Open and reconcile PDF and CSV files — Friday item 5

| Template | Required comparison |
| --- | --- |
| Executive summary | Score, trend, severity, open and overdue counts, evidence coverage and estimated time saved |
| Framework control status | Control IDs, domains, eligibility, ratios and linked findings |
| Open findings and SLA | IDs, owners, resources, due dates and overdue status at cutoff |
| Remediation activity | Resolved findings, elapsed days, scripts and verification states in the period |
| Risk exception register | Scope, justification, compensating control, reviewer, decision and expiry |
| Evidence package index | Authorized controls, approved versions, dates, readiness and fingerprints |
| CIS benchmark | Provider, section, level, eligible counts and score |

1. Generate both formats for each supported template. Open the actual PDF and CSV files. Compare the title, organization, date range, timezone, filters, row IDs, totals, order, units, draft/final label and expected filename. Record any unsupported format explicitly.
2. Use a historical month, current month, filtered subset, empty period and a dataset larger than the 60-row preview limit. Verify full exports include every matching row across pages. Check that changing a filter changes the file and history entry.
3. Check PDF page breaks, repeated headings, long text, landscape tables, readable fingerprints and page numbers. Check CSV quoting, commas, line breaks, Unicode, date fields and spreadsheet-safe values. Verify no private fields or other organizations' rows appear.
4. Compare the 90% and 95% exports against the corresponding snapshots. Verify the original report remains reproducible from its saved scope. Check the auditor's restricted export and denial of general reports.

### 16. Document and validate safe replay — Friday item 6

1. Write a reviewer runbook with prerequisites, fictional roles, scenario ID, expected baseline, exact workflow, expected results and recovery steps. Document the shared database and who can authorize a real reset.
2. Prefer a disposable scenario with a unique run ID and a recorded manifest of all related records. Capture the intended baseline, current revisions, dependent IDs and expected counts. Check for concurrent changes and references outside the scenario.
3. Validate the runbook in memory using the repository adapter. Produce a dry-run preview of affected records. Verify it rejects foreign tenants, unrelated records, ambiguous IDs, unexpected changes and repeated cleanup attempts.
4. Describe an explicitly authorized recovery path that preserves unrelated organizations, accounts, users, sessions, memberships and history. Restore only verified scenario state. Preserve historical snapshots and counters. Include post-replay checks for 18/2, 90%, one applied fix and 19/1, 95%.
5. The existing reset route rejects requests with 409. Keep that behavior and disable any local reset control that would misrepresent shared state. No schema, seed or reset execution is part of this plan.

### 17. Build, retest and hand over

1. Update the API contract map, route and role matrix, field definitions, score policy, simulation notes, history limitations and replay instructions. Include a specific list of any incomplete features.
2. Build both projects and run the relevant isolated tests and requested manual checks. Check the backend build script's file list when adding modules. Remove generated build caches including newly generated tsconfig.tsbuildinfo and restore only tracked build output changed by this run. Review the final diff and index.
3. Recheck authenticated reads, allowed and denied mutations, tenant switches, stale sessions, history and exports on the deployed Preview application. Use the owner's deployment handoff. Record the actual build, browser, viewport, role, tenant, source IDs, expected and actual result, and evidence for each case.
4. Check 360, 390, 768, 1024, 1366, 1480 and 1920 px across supported browsers and themes. Cover menu and sidebar controls, dialogs, validation text, tables including the last column, charts, notification links, loader states, export controls and console errors.
5. Repeat the complete reviewer path. Discover two failures → assign one → apply the simulated fix → rescan → verify 95% and the original 90% → generate evidence → reject and resubmit → approve → share → auditor downloads → compare dashboard and report.
6. Verify cleanup against the test manifest. Record any remaining conflicts. Send the daily update for review with completed work, build link, test results, unresolved gaps, feedback, fixes and next steps.

## Checklist coverage

| Original item | Implementation steps | Completion evidence |
| --- | --- | --- |
| Thu 1 — Findings | 2–3, 9 | Assignment, due, status and denied API results |
| Thu 2 — Exceptions | 4, 8–9 | Request, decision, expiry and history |
| Thu 3 — Remediation | 5, 9 | Linked preview, apply and verified scan |
| Thu 4 — Evidence review | 7, 9 | Version history and auditor download |
| Thu 5 — Evidence list/create | 6–7 | Persisted sample file and valid links |
| Thu 6 — Audit and notifications | 2, 8, 13 | Activity and recipient-specific events |
| Thu 7 — Roles and isolation | 9, 17 | UI and API matrix with actual results |
| Fri 1 — History | 10 | Organization/year inventory and gap list |
| Fri 2 — Summaries | 11–12 | Reconciled source rows and metrics |
| Fri 3 — Report API | 13 | Persisted history and authorized datasets |
| Fri 4 — Filters and drill-downs | 14 | Identical filtered IDs and counts |
| Fri 5 — Exports | 15 | Opened files and comparison results |
| Fri 6 — Reset/replay | 16 | Reviewed runbook and isolated dry run |
| Fri 7 — Score treatment | 11, 15, 17 | Documented formula and 90% → 95% walkthrough |

## Local verification update — 24 December

- Role × organization UI checks: **passed**. The user manually tested every user across the organizations.
- Direct API organization checks: **passed for the organizations tested**.
- Notification repeat behavior: **passed**.
- Report-completion notification: **pending**. Verify after the later report-history implementation is available.

## Friday implementation update — 25 December

- Added tenant-scoped report data and history API routes. Report generation records the authenticated actor, timestamp, period, format, draft/final state and selected framework or package. History writes create an audit event and notify the report generator in-app.
- Connected the report client to the backend routes. Report history failures are shown separately after the already-generated file is saved.
- Added historical cutoff handling in report data and changed dashboard/report framework scores to use the latest observed scan results: `100 × passed / (passed + failed)`. Pending, excluded and unassessed results are omitted from the denominator; an empty eligible set returns no score.
- Read-only `audittrail_dev` inventory found scan and finding history starts in 2025 for all three organizations. There are package audit periods reaching into 2024, but no 2024 scan or finding records. Historical coverage therefore has a real source-data gap; do not present absent records as zero activity without labeling the gap.
- Backend build and client typecheck passed. Backend isolated suite passed 17/17, including report authorization, validation, tenant scope, history persistence and auditor restriction checks.
- Still pending: record-level reconciliation across all months and source relationships; historical period selector and filter propagation; full shared calculation path beyond dashboard and reports; all template and export-content checks; drill-down verification; and dry-run validation of the safe replay runbook. Report completion notification is implemented with report history but still needs an end-to-end UI check.

### Local verification follow-up

- Shared result scoring now drives dashboard and report calculations. Integration/unit checks cover the score denominator, 90% → 95% example, pending/excluded counts, and invalid dashboard periods. Backend suite: 19/19 passed. Client typecheck and production build passed.
- This does not complete the localhost UI verification. The browser connector explicitly reports “Local browser access is unavailable for this chat.” A direct `GET http://localhost:4000/health` also timed out while the existing client/backend ports were occupied. No authenticated localhost UI or API session was available to inspect.
- Still unverified: full source-record reconciliation and dashboard/report drill-down matching, visible filter behavior across templates, opening and comparing generated PDF/CSV files, a dry-run of the safe replay procedure, and report history notification behavior in the local UI. No shared database records were created by this verification pass.
