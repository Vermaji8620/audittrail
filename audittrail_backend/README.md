# AuditTrail demo API

Express API for the fictional AuditTrail demo. Cloud providers and scan results are simulated. Never configure real cloud credentials.

## Local setup

```sh
npm install
npm run check
npm start
```

The API listens on `PORT` (default `4000`). The first start creates `data/demo.json`; set `DEMO_DB_FILE` to choose another path. Demo sign-in: `reviewer@audittrail.demo` / `Trail-2026!`.

Send `x-demo-user: USR-0001` and optionally `x-organization-id: ORG-1042` to scoped routes. This demo identity mechanism is for the isolated demonstration only, not production authentication.

## Routes implemented

`GET /health`, demo sessions and quick access, `GET /v1/me`, `POST /v1/me/tenant`, accounts, scans, findings, checks, evidence, dashboard, and owner-only `POST /v1/workspace/reset`. Scans evaluate stored fictional account configurations and persist snapshots and finding changes.

## Vercel

Import this directory as the project root. `vercel.json` routes requests to the Express entry point. Set `PORT` only if needed by local tooling. Vercel functions have ephemeral filesystems, so `data/demo.json` persistence is suitable for local review only; before a shared deployed demo, replace the file store with a persistent database such as Postgres and configure its URL as a secret environment variable.
