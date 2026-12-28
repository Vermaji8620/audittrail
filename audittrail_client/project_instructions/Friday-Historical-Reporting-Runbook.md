# Friday historical reporting and replay runbook

## Scope

This runbook uses fictional AuditTrail records and simulated cloud accounts. It is for read-only review and isolated scenario replay. The shared `audittrail_dev` database is never reset by this procedure. The API reset endpoint is expected to return `409 reset_requires_seed_command`.

## Historical review

1. Record the organization ID and reporting timezone (`UTC`). Select one month using an inclusive month start and an exclusive next-month boundary. For the current month, cap the cutoff at the current time.
2. Inventory scans, scan results, findings, exceptions, remediations, evidence versions, packages and reports by organization and event date. Record counts and earliest/latest dates. Mark a missing year or month as a source-data gap; do not treat it as a verified zero-activity month.
3. For each scan, compare its saved summary with result rows, account, resource, provider and check IDs. Keep failed and partial scans and retry ancestry visible.
4. Check chronology: finding first-seen before resolution; exception request before decision and expiry; remediation generation before apply and verification; evidence collection within its package period.
5. Compare each report total and drill-down IDs with the same organization, cutoff and filters. Save discrepancies with source IDs for follow-up; do not repair shared history as part of a review.

## Score interpretation

Use `100 × passed / (passed + failed)` for the selected unique account/check scope. Pending checks await results. Excluded checks are outside assessment scope. Both are shown separately and omitted from the denominator. With no eligible pass or fail results, show “Not assessed.” An approved risk exception remains a failed scan result and is displayed separately from remediation success.

## Isolated replay checklist

1. Use an in-memory repository adapter or a disposable, uniquely named test fixture. Never point replay tooling at another database. Do not run database schema, seed or reset commands.
2. Give the scenario a unique run ID. Before any write, record the tenant, baseline state, exact fixture IDs, dependent IDs, expected counts and source revisions in a manifest.
3. Check for concurrent changes and references outside the scenario. Stop if any ID is ambiguous, belongs to another tenant, or has an unrelated dependency.
4. Preview the exact records a cleanup would affect. Reject foreign-tenant, unlisted, ambiguous, or already-changed records. Do not delete an organization, account, user, membership, session, report history, or unrelated audit event.
5. Exercise one synthetic finding through the documented workflow. Compare 18 passed / 2 failed (90%) with 19 passed / 1 failed (95%). Confirm the baseline scan remains unchanged and pending/excluded counts do not change either score.
6. Clean only fixture IDs from the manifest. Reread every ID and dependency and confirm absence. If cleanup cannot be proven, stop and report the remaining IDs; do not broaden the deletion.

## Authorization boundary

A real shared-data reset requires a separate explicit user instruction naming the target database, exact records and recovery plan. This runbook does not authorize it.
