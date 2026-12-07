# TenderFlow

Internal tool for managing IT tenders from intake to submission: details and tender documents, feasibility, effort estimate and quotation, checklist documents with versions, submission.

| Stage | Status | Leaves when |
|---|---|---|
| 1 Intake | `DRAFT` | Complete intake or a feasibility decision (no required fields) |
| 2 Feasibility | `FEASIBILITY_REVIEW` | Feasible yes / no, with criteria; no stops the tender |
| 3 Estimation & quotation | `ESTIMATION_IN_PROGRESS` | A quotation version is marked final (can be prepared from Intake) |
| 4 Documents & checklist | `DOCUMENT_PREPARATION` | Marked as submitted: every mandatory checklist item accepted or N/A |
| 5 Submitted | `SUBMITTED` | End: read-only record of the submitted document versions |
| — | `STOPPED` | Any active tender can be stopped with a reason |

**Access:** admins (`profiles.is_admin`) do everything. Members see only the tenders they are added to, read-only: overview, checklist and documents.

**Estimate lines:** cost = total hours × hourly rate; developers split the hours (duration only) (+ overhead, tax; no markup).

Full flow: [docs/flow.md](docs/flow.md) · Architecture: [docs/architecture.md](docs/architecture.md) · Setup from scratch: [docs/setup.md](docs/setup.md)

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, TypeScript, TanStack Query, react-hook-form + zod, Tailwind CSS 4, Radix UI |
| Backend | Supabase: Postgres with row-level security, Auth, Edge Functions (Deno) |
| Business rules | Postgres functions (`rpc`), one transaction each; status changes only through these |
| Files | AWS S3 or MinIO, private bucket. Presigned upload/download URLs from Edge Functions; the database stores only the object key |
| Money | `numeric(18,2)` in the database, `decimal.js` in the browser (no floats) |

---

## Folder structure

```
src/
  app/                 router, auth provider, layout, route error page
  components/          shared components (StageProgress, DataTable, Pagination, StatusBadge…)
    ui/                primitives (button, form controls, layout, dialogs)
  features/<module>/   one folder per module: pages, components and api.ts (queries + writes)
    tenders/  feasibility/  estimation/  documents/  review/
    dashboard/  users/  settings/  audit/  notifications/  auth/
  lib/                 supabase client, money, pricing, workflow rules, validation, dates, csv, search
  types/               domain types
supabase/
  migrations/          database schema, RLS, workflow functions (applied in filename order)
  functions/           Edge Functions + _shared helpers
  tests/               pgTAP database tests
  schema.sql           all migrations in one file, for a fresh database only
scripts/               bootstrap admin, render diagrams
docs/                  flow, architecture, setup, diagrams
```

---

## Environment files

Two files, for two different places. Both are git-ignored; copy them from the `.example` files.

| File | Used by | Contains | Visible to |
|---|---|---|---|
| `.env` (project root) | React app (Vite) | Public values only | **Everyone**: bundled into the browser JavaScript |
| `supabase/functions/.env` | Supabase Edge Functions | Secrets: S3 keys, admin bootstrap, allowed origins | Server only |

```
cp .env.example .env
cp supabase/functions/.env.example supabase/functions/.env
```

### `.env`: React app

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` (Dashboard → Settings → API) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key `sb_publishable_…`. **Never** the secret key: the app refuses to start with an `sb_secret_` key |
| `VITE_DEFAULT_TIMEZONE` | Fallback timezone, e.g. `Asia/Kolkata` |

Only variables starting with `VITE_` reach the app, and every one of them is public.

### `supabase/functions/.env`: Edge Functions

Local: loaded by `supabase functions serve`. Hosted: upload with `npx supabase secrets set --env-file supabase/functions/.env`.

| Variable | Purpose |
|---|---|
| `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` / `SUPER_ADMIN_FULL_NAME` | First admin, created once by `npm run seed:admin:*`. Password 8+ characters; changed on first login |
| `ORGANIZATION_NAME` / `ORGANIZATION_TIMEZONE` | Organization created with the first admin |
| `BOOTSTRAP_SECRET` | Long random string; protects the bootstrap function. Bootstrap refuses to run once an active admin exists |
| `S3_ENDPOINT` | `https://s3.<region>.amazonaws.com` or the MinIO URL |
| `S3_REGION` | Must match the bucket's region (a mismatch gives `301 PermanentRedirect`). MinIO: `us-east-1` |
| `S3_BUCKET` | Bucket name (private, versioning on) |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Credentials scoped to this bucket only |
| `S3_FORCE_PATH_STYLE` | `false` for AWS, `true` for MinIO |
| `STORAGE_UPLOAD_URL_TTL_SECONDS` | Upload link lifetime, `300` |
| `STORAGE_DOWNLOAD_URL_TTL_SECONDS` | Download link lifetime, `60` |
| `STORAGE_MAX_FILE_SIZE_MB` | Max file size, `50` |
| `APP_ORIGINS` | Comma-separated app URLs allowed to call the functions (CORS and invite links), e.g. `http://localhost:5173,https://tenders.example.com` |

Do **not** add `SUPABASE_URL`, `SUPABASE_SECRET_KEYS` or `SUPABASE_PUBLISHABLE_KEYS`: Supabase injects them and reserves the `SUPABASE_` prefix.

---

## Run locally

Prerequisites: Node.js 20+, npm 10+. Docker only if you run Supabase locally.

```
npm install
# fill in both .env files (above)
npm run dev                      # http://localhost:5173
```

Against a local Supabase instead of the hosted project:

```
npx supabase start
npx supabase db reset            # applies all migrations
npx supabase functions serve
npm run seed:admin:local
```

## Deploy

```
npx supabase link --project-ref <project-ref>
npx supabase db push --remote                                    # migrations
npx supabase secrets set --env-file supabase/functions/.env      # function secrets
npx supabase functions deploy
npm run seed:admin:remote                                        # first admin, once
npm run build                                                    # frontend → dist/
```

Deploy database, functions and frontend together: each release expects the matching schema. Bucket CORS, Auth settings and the daily jobs are in [docs/setup.md](docs/setup.md).

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Start the app with hot reload |
| `npm run build` | Type-check and build to `dist/` |
| `npm run typecheck` | TypeScript check for the app and the Edge Functions |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database tests (pgTAP; needs Supabase CLI + Docker) |
| `npm run seed:admin:local` / `seed:admin:remote` | Create the first admin |
| `npm run docs:diagrams` | Render `docs/diagrams/*.mmd` to SVG |

## Edge Functions

| Function | Called by | Auth |
|---|---|---|
| `bootstrap-super-admin` | `npm run seed:admin:*` | `x-bootstrap-secret` header |
| `invite-user` | Team page | Admin JWT |
| `storage-upload-url` | Upload | User JWT; permission, type and size checked in the database |
| `storage-finalize-upload` | Upload | User JWT; checks size, type, SHA-256 and file signature |
| `storage-download-url` | Download | User JWT; permission checked, audited |
| `storage-cleanup` | Daily schedule | Secret key in `apikey` |

## Security rules

- Never put the Supabase secret key, S3 keys or passwords in the root `.env`, the source code or a commit.
- Every table has row-level security. Writes with business rules go through database functions, never direct table updates.
- Files are never public: links are short-lived and permission-checked.
- Change the database only through a new file in `supabase/migrations/`. Never edit a migration that has already been pushed.
