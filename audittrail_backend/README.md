# AuditTrail demo API

Express API for the fictional AuditTrail demo. Cloud providers and scan results are simulated. Never configure real cloud credentials.

## Local setup

```sh
npm install
npm run check
npm start
```

The API listens on `PORT` (default `4000`). The first start creates `data/demo.json`; set `DEMO_DB_FILE` to choose another path. Demo sign-in: `reviewer@audittrail.demo` / `Trail-2026!`.

To use MongoDB, set `MONGODB_URI`, `MONGODB_DB_NAME` and optionally `MONGODB_COLLECTION` in `.env`. The MongoDB URI is server-only. Local, Vercel Preview and Vercel Production can use the same URI and database name as requested; all three environments will then read and write the same demo workspace.

Send `x-demo-user: USR-0001` and optionally `x-organization-id: ORG-1042` to scoped routes. This demo identity mechanism is for the isolated demonstration only, not production authentication.

## Routes implemented

`GET /health`, demo sessions and quick access, `GET /v1/me`, `POST /v1/me/tenant`, accounts, scans, findings, checks, evidence, dashboard, and owner-only `POST /v1/workspace/reset`. Scans evaluate stored fictional account configurations and persist snapshots and finding changes.

## Vercel

Import this directory as the project root. `vercel.json` routes requests to the exported Express app. Set `MONGODB_URI`, `MONGODB_DB_NAME` and `MONGODB_COLLECTION` in both Preview and Production project environments. Set the same values in local `.env` to share one database. `PORT` is only needed locally; Vercel supplies its own function runtime.
