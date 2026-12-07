# TenderFlow — Setup Guide

From an empty machine to a running app on a hosted Supabase project, with files in S3 or MinIO.

---

## 1. Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | 20+ | `node -v` |
| npm | 10+ | `npm -v` |
| Git | any | `git --version` |
| Supabase account + project | — | supabase.com/dashboard |
| S3 bucket or MinIO server | — | reachable over HTTPS |
| Docker Desktop | only for local Supabase | `docker -v` |

The Supabase CLI runs through `npx supabase`; no global install needed.

```
npm install
```

---

## 2. Supabase project settings (Dashboard)

Do these once, before pushing the database.

| Where | Setting |
|---|---|
| Database → Extensions | Enable `pg_cron` and `pg_net` |
| Authentication → Sign In / Providers | Email: on. **Allow new users to sign up: off**. Minimum password length: **8** |
| Authentication → URL Configuration | Site URL: your app URL (`http://localhost:5173` for dev) |
| | Redirect URLs: `<app-url>/reset-password`, `<app-url>/change-password` |
| Settings → API Keys | Use the **publishable** (`sb_publishable_…`) and **secret** (`sb_secret_…`) keys. Do not use legacy anon/service_role keys |

Never put the secret key in the frontend `.env`, source code or chat.

---

## 3. Environment files

Two files. Both are git-ignored; only the `.example` versions are committed.

### 3.1 Frontend — `.env` (public values only)

```
cp .env.example .env
```

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_DEFAULT_TIMEZONE=Asia/Kolkata
```

### 3.2 Edge Functions — `supabase/functions/.env` (server only)

```
cp supabase/functions/.env.example supabase/functions/.env
```

| Variable | Rule |
|---|---|
| `SUPER_ADMIN_EMAIL` | The email you will log in with |
| `SUPER_ADMIN_PASSWORD` | **8+ characters**. Changed on first login |
| `SUPER_ADMIN_FULL_NAME` | Display name |
| `ORGANIZATION_NAME` | Company name |
| `ORGANIZATION_TIMEZONE` | e.g. `Asia/Kolkata` |
| `BOOTSTRAP_SECRET` | Long random string |
| `S3_ENDPOINT` | `https://s3.<region>.amazonaws.com` or MinIO URL |
| `S3_REGION` | AWS region; MinIO: `us-east-1` |
| `S3_BUCKET` | Bucket name |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Bucket-scoped credentials (section 7) |
| `S3_FORCE_PATH_STYLE` | `false` for AWS, `true` for MinIO |
| `STORAGE_UPLOAD_URL_TTL_SECONDS` | `300` |
| `STORAGE_DOWNLOAD_URL_TTL_SECONDS` | `60` |
| `STORAGE_MAX_FILE_SIZE_MB` | `50` |
| `APP_ORIGINS` | Comma-separated app URLs, e.g. `http://localhost:5173,https://app.example.com` |

Do **not** add `SUPABASE_*` variables. Supabase injects `SUPABASE_URL`, `SUPABASE_SECRET_KEYS` and `SUPABASE_PUBLISHABLE_KEYS`, and rejects custom names with that prefix.

---

## 4. Link the project

```
npx supabase login
npx supabase link --project-ref <project-ref>
```

`link` asks for the database password (Dashboard → Settings → Database).

---

## 5. Create the database

```
npx supabase db push --remote
```

- `--remote` is required. Without it the CLI targets a local Docker database.
- Answer **Yes** at the prompt (default is No), or add `--yes`.
- Applies every file in `supabase/migrations/` in order: tables, RLS policies, workflow functions and the daily reminder job. The last one (`..._simple_flow_no_roles.sql`) removes roles, approvals, tasks and checklist templates and moves tenders to the six-stage flow. `..._cleanup_hardening.sql` then closes cross-tender read gaps, blocks anonymous function calls, adds indexes and drops unused columns. `..._it_estimation.sql` switches estimates to IT effort lines (role, hours, developers, hourly rate) and IT categories.

Preview without changing anything:

```
npx supabase db push --remote --dry-run
```

---

## 6. Secrets and Edge Functions

```
npx supabase secrets set --env-file supabase/functions/.env --yes
npx supabase functions deploy
```

Check what is set (names only):

```
npx supabase secrets list
```

Functions deployed:

| Function | Called by | Auth |
|---|---|---|
| `bootstrap-super-admin` | CLI script | `x-bootstrap-secret` header |
| `invite-user` | App (Users page) | User JWT |
| `storage-upload-url` | App | User JWT |
| `storage-finalize-upload` | App | User JWT |
| `storage-download-url` | App | User JWT |
| `storage-cleanup` | Scheduled job | Secret key in `apikey` |

---

## 7. File storage — S3 or MinIO

Files never pass through Supabase Storage. The database stores the object path; the app gets a short-lived presigned URL per upload/download.

### 7.1 AWS S3

1. Create a bucket. **Block all public access: on.**
2. Enable versioning and default encryption (SSE-S3).
3. CORS (Bucket → Permissions → CORS):
   ```json
   [
     {
       "AllowedOrigins": ["http://localhost:5173", "https://app.example.com"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```
4. IAM user with access to this bucket only:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Effect": "Allow",
       "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
       "Resource": "arn:aws:s3:::<bucket>/*"
     }]
   }
   ```
   `HeadObject` is covered by `s3:GetObject`.
5. Put the access key and secret in `supabase/functions/.env`, then re-run `secrets set`.

### 7.2 MinIO

```
mc alias set tf https://minio.example.com <admin-user> <admin-password>
mc mb tf/tenderflow-documents
mc anonymous set none tf/tenderflow-documents
mc version enable tf/tenderflow-documents
```

- Create a service account / user with a policy limited to `tenderflow-documents/*` (Get, Put, Delete). Do not use the MinIO root user in production.
- Allow CORS for the app origins (MinIO API CORS setting; check your MinIO version's docs).
- Configure either way:
  - **As S3:** set the `S3_*` values with `S3_FORCE_PATH_STYLE=true`.
  - **As fallback:** leave any of `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` empty and set `MINIO_ENDPOINT` (host or IP, no scheme), `MINIO_PORT`, `MINIO_USE_SSL`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_BUCKET_NAME`, `MINIO_REGION`. S3 wins whenever all four S3 values are set; a half-set provider is never used.
- Requirements:
  - HTTPS with a valid certificate (`MINIO_USE_SSL=true`). Browsers block `http://` uploads from an `https://` app.
  - Reachable from **Supabase Edge Functions** and from users' browsers. A private IP (e.g. `192.168.x.x`) works only with local Supabase and browsers on the same network.
  - Presigned URLs are signed for one hostname. If the browser reaches MinIO by a different address than the functions, set `MINIO_PUBLIC_URL` (e.g. `https://files.example.com`).

---

## 8. Create the Super Admin

```
npm run seed:admin:remote
```

| Response | Meaning |
|---|---|
| `200 {"result":"created"}` | Account created |
| `200 {"result":"already_exists"}` | Already done; nothing changed |

Then remove the bootstrap password from Supabase:

```
npx supabase secrets unset SUPER_ADMIN_PASSWORD --yes
```

Log in with `SUPER_ADMIN_EMAIL` and the password from the file. The app forces a password change on first login.

---

## 9. Run the app

```
npm run dev
```

Open `http://localhost:5173`.

First steps in the app:
1. **Settings → Organization**: confirm timezone, currency, tender number prefix.
2. **Team → Invite user**: choose **Admin** (runs everything) or **Member** (view-only, pick the tenders they can see). Invited users get an email and set their password on first sign-in.

---

## 10. Scheduled jobs

### 10.1 Daily reminders

Created by the migrations when `pg_cron` is enabled (`tenderflow-daily-reminders`, 01:30 UTC). Check in SQL Editor:

```sql
select jobname, schedule, active from cron.job;
```

If `pg_cron` was enabled after the push:

```sql
select cron.schedule('tenderflow-daily-reminders', '30 1 * * *', 'select public.run_daily_reminders()');
```

### 10.2 Storage cleanup (orphaned uploads)

Store the secret key in Vault, then schedule the call (SQL Editor):

```sql
select vault.create_secret('<sb_secret_key>', 'tenderflow_secret_key');

select cron.schedule('tenderflow-storage-cleanup', '0 2 * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/storage-cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'tenderflow_secret_key')
    ),
    body := '{}'::jsonb
  )
$$);
```

---

## 11. Production deployment (frontend)

```
npm run build
```

- Host `dist/` on any static host (Vercel, Netlify, S3 + CloudFront, Nginx).
- Configure SPA fallback: all routes → `index.html`.
- Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the host's build environment.
- Add the production URL to:
  - Supabase Auth → Site URL and Redirect URLs
  - `APP_ORIGINS` (then `secrets set` again)
  - S3/MinIO CORS

---

## 12. Checks

| Command | What |
|---|---|
| `npm run typecheck` | App + Edge Functions types |
| `npm run lint` | ESLint (also blocks native `alert`/`confirm`/`prompt`) |
| `npm test` | Unit tests (pricing, permissions, dates, CSV) |
| `npm run test:db` | pgTAP database tests (needs local Supabase, section 13) |

---

## 13. Local Supabase (optional, needs Docker)

```
npx supabase start
npx supabase db reset            # applies migrations to the local database
npx supabase functions serve     # loads supabase/functions/.env
npm run seed:admin:local
npm run test:db
```

For local, set `.env` to the URL and publishable key printed by `supabase start`.

---

## 14. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `failed to connect to postgres ... 127.0.0.1:54322` | CLI targeting local Docker | Add `--remote` to `db push` |
| `context canceled` after a prompt | Prompt answered No (default) | Answer Yes or add `--yes` |
| `SUPER_ADMIN_PASSWORD must be at least 8 characters` | Hosted secret too short, or file edited but secrets not re-uploaded | Fix the file, run `secrets set ... --yes`, re-run seed |
| `Invalid login credentials` | Wrong email/password, or Super Admin never created | Check `SUPER_ADMIN_EMAIL`; re-run `npm run seed:admin:remote` and confirm `created`/`already_exists` |
| `permission denied for table ...` (42501) after login | Table privileges missing | Make sure every migration is pushed, including `..._explicit_grants.sql` |
| "Your account has no active profile" | Auth user exists without a profile | Re-run `npm run seed:admin:remote` (for the admin) or re-invite the user |
| `Cannot find name 'Deno'` in VS Code | Editor treats functions as Node | Already handled by `supabase/functions/tsconfig.json`; run "TypeScript: Restart TS Server" |
| Upload fails with CORS error | Bucket CORS missing the app origin | Add the origin to S3/MinIO CORS |
| Upload/download `SignatureDoesNotMatch` | MinIO signed with a different hostname | `S3_ENDPOINT` must be the public hostname |
| Upload fails with `301` / `PermanentRedirect` | `S3_REGION`/`S3_ENDPOINT` do not match the bucket's region | Set both to the bucket's region (S3 shows it in the `x-amz-bucket-region` header), `secrets set`, redeploy storage functions |
| "Only an admin can do this" | The user is a member | Team → user → Make admin |
| Member sees no tenders | Not added to any tender | Team → user → tick tenders, or tender → Overview → People with access |

---

## 15. Security checklist before go-live

- [ ] Public sign-up disabled
- [ ] `SUPER_ADMIN_PASSWORD` unset from Supabase secrets
- [ ] `BOOTSTRAP_SECRET` rotated after bootstrap
- [ ] Only the publishable key in the frontend `.env` / host env
- [ ] Bucket private; credentials scoped to the one bucket
- [ ] CORS limited to real app origins
- [ ] Admin list reviewed in Team (only people who run tenders are admins)
- [ ] `npm run test:db` passing on a local or staging database
