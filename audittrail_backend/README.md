# AuditTrail demo API

Express backend for the fictional AuditTrail demo. Provider integrations and cloud scans are simulated. The backend uses separate MongoDB collections; it no longer stores the workspace in one `workspace_state` document.

## Environment

Copy `.env.example` to `.env` and set `MONGODB_URI`, `MONGODB_DB_NAME`, and `CORS_ORIGINS`. Keep `.env` private. Local, Vercel Preview and Production use the exact same MongoDB URI, database name and entity collections. There is no deployment-environment field or data partition: every environment reads and writes the same demo records. There is no data-promotion workflow.

## Explicit database setup

The server does not create collections, indexes, or demo data at startup. After reviewing the target URI, run these commands yourself:

```sh
npm run db:schema
npm run db:seed -- --dry-run
npm run db:seed
```

`db:schema` applies the JSON schema validators and declared indexes. `db:seed -- --dry-run` reports planned records without connecting. `db:seed` inserts missing stable-ID demo records and preserves existing records. Do not run the final command against the shared database until you have reviewed the preview.

## Local API

```sh
npm install
npm run build
npm start
```

The API listens on `PORT` (default `4000`). The demo seed uses fictional users and the password `Trail-2026!`. Scoped requests accept `x-demo-user` and `x-organization-id` headers; this is demo-only identity handling.

The versioned framework, control, and check catalogue is bundled in the backend and served from `GET /v1/catalog`; the current frontend catalogue contains 155 checks and 281 controls. Dynamic organizations, memberships, accounts, resources, scan snapshots and results, findings, evidence, audits, notifications, and events are stored in separate MongoDB collections.

## Vercel

Set the same `MONGODB_URI` and `MONGODB_DB_NAME` in Preview and Production as in local `.env`. Set `CORS_ORIGINS` separately for each backend deployment to allow its frontend origins. `PORT` is only needed locally. The Express app is exported for Vercel's Node function runtime.
