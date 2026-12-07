# TenderFlow — Master Build Specification

> **Superseded (2026-11-27).** This is the original 11-stage spec. The app now runs a 6-stage flow with no roles,
> approvals, tasks, checklist templates, automatic check or result tracking. Current behaviour:
> [docs/flow.md](docs/flow.md) and [docs/architecture.md](docs/architecture.md). Kept for background only.

Internal tender lifecycle system: intake → screening → feasibility → estimation → approvals → documents → bid preparation → validation → final review → submission → outcome.

Built in this repository with Claude Code. 

---

# 1. Build rules

## Scope
- Internal business app, not a public marketplace.
- No automatic portal submission. An authorized employee submits externally and records evidence.
- Status changes only through validated transitions, permissions and approval gates. Never by editing a label.

## Stack
| Area | Choice |
|---|---|
| Frontend | React + TypeScript + Vite (SPA). No Next.js: internal login-only app, Supabase is the only backend |
| Routing | React Router, guards from `get_my_permissions()` |
| Server state | TanStack Query |
| UI | Tailwind CSS + shadcn/ui |
| Tables | TanStack Table, server-side sort/filter/pagination |
| Forms / validation | React Hook Form + Zod |
| Backend | Supabase: Postgres, Auth (email/password), RLS, database functions, Edge Functions |
| Types | `supabase gen types typescript`, regenerate after every migration |
| Files | S3/MinIO private bucket, presigned URLs via Edge Functions (section 7). No Supabase Storage |
| Dates | Store UTC, display in organization timezone |
| Tests | Vitest, Playwright, pgTAP (`supabase test db`) |
| Tooling | Supabase CLI, Git. Commit each phase with migrations, functions and tests |

Do not add other backends, payment, AI or automation services in v1.

## Engineering rules
1. Real Supabase data on every operational screen. No hard-coded arrays.
2. Demo data only when clearly marked as demo.
3. Every important action persists and writes an audit record.
4. Every status has a meaning, allowed transitions, responsible role and completion condition.
5. Business rules enforced in the database (constraints, transactions, functions, RLS). Frontend checks are not security.
6. No service-role or secret keys in browser code, source control or `VITE_` variables.
7. Uploading a file never means a document is compliant. A reviewer must verify it.
8. Unclear requirement → list the assumption and ask. Do not invent business rules.
9. Small components, typed models, hooks, service modules.
10. Every screen has loading, empty, error, success, permission-denied and retry states.
11. Responsive and accessible.
12. If code already exists, inspect and preserve working conventions.

---

# 2. Product principles

- **One tender, one record.** Estimates, approvals, documents, checklists, tasks, submissions and history all link to the tender.
- **Overall status ≠ stage status.** Changing one never overwrites the other.
- **Evidence-based completion.** A stage completes only when its required fields, checklist items, documents and approvals are satisfied.
- **Controlled revisions.** Changing an approved item creates a new version and flags re-approval.
- **Accountability.** Record who, when, what changed and why.
- **Configurable rules.** Checklists, approval routes and required fields come from templates, not code.

---

# 3. Roles and permissions

Roles are data. Super Admin manages roles from the UI; no redeploy needed. A user can hold multiple roles; effective permissions = union of active roles.

## 3.1 Permission format

Permission = module + action. Actions: `read`, `create`, `update`, `delete`.

```
module: (read, create, update, delete)
```

Key format: `module:action` (e.g. `tenders:read`). API/seed JSON:

```json
{ "tenders": ["read"], "estimation": ["read", "create", "update"] }
```

| Action | Meaning |
|---|---|
| `read` | View list, detail, download |
| `create` | Create records, upload, raise requests |
| `update` | Edit and perform the module's state changes |
| `delete` | Delete/archive where rules allow. Audit-protected records are never hard-deleted |

- `create`/`update`/`delete` require `read` on the same module. UI auto-ticks it; database rejects otherwise.
- Gated actions (approve, final review, submit) are separate modules, so `approvals:create` never grants `approval_decisions:update`.

## 3.2 Modules

Stored in `modules` table with allowed actions. New modules added by migration.

| Module | Covers | Actions |
|---|---|---|
| `dashboard` | Metrics, widgets | R |
| `tenders` | Register, intake, deadlines, sources, contacts, CSV export | RCUD |
| `feasibility` | Requirements, feasibility notes, decision | RCUD |
| `estimation` | BOQ, cost heads, pricing, quotation versions, terms | RCUD |
| `approvals` | Raise/view/cancel approval requests | RCUD |
| `approval_decisions` | Approve/reject/request revision | RU |
| `checklist` | Checklist items | RCUD |
| `documents` | Upload, versions, download | RCUD |
| `document_reviews` | Accept/reject documents, mark N/A | RU |
| `validation` | Run/acknowledge automatic check | RCU |
| `final_review` | Final review decisions | RU |
| `submission` | Submission attempts, evidence | RCU |
| `outcomes` | Result (awarded / not awarded) | RCU |
| `tasks` | Tasks, assignments | RCUD |
| `users` | Invite, activate, assign roles, teams | RCUD |
| `roles` | Role and permission management | RCUD |
| `settings` | Approvers, checklist templates, org settings | RCUD |
| `audit_logs` | Audit history | R |

## 3.3 Default roles

Seeded in the first migration, `is_system = true`.

| Key | Name | Responsibility |
|---|---|---|
| `super_admin` | Super Admin | Org, users, roles, settings, all tenders |
| `tender_manager` | Tender Manager | Own tenders, coordinate, assign, track deadlines |
| `tender_coordinator` | Tender Coordinator | Register tenders, extract requirements, prepare documents |
| `technical_team` | Technical Team | Technical feasibility and responses |
| `operations_team` | Operations Team | Manpower, equipment, schedule feasibility |
| `finance_team` | Finance Team | BOQ, costing, pricing, financial bid |
| `legal_team` | Legal / Compliance | Eligibility, declarations, contract risk |
| `approver` | Approver | Decide assigned approvals |
| `final_reviewer` | Final Reviewer | Independent package review |
| `submission_operator` | Submission Operator | Portal submission and evidence |
| `viewer` | Viewer / Management | Read-only |

### Default matrix (configurable, not confirmed policy)

| Module | SA | TM | Coord | Tech | Ops | Fin | Legal | Appr | FR | SubOp | View |
|---|---|---|---|---|---|---|---|---|---|---|---|
| dashboard | R | R | R | R | R | R | R | R | R | R | R |
| tenders | RCUD | RCU | RCU | R | R | R | R | R | R | R | R |
| feasibility | RCUD | RCU | RCU | RCU | RCU | RCU | RCU | R | R | — | R |
| estimation | RCUD | R | — | — | — | RCU | — | R | R | — | — |
| approvals | RCUD | RCU | RC | RC | RC | RC | RC | R | R | — | R |
| approval_decisions | RU | — | — | — | — | — | — | RU | — | — | — |
| checklist | RCUD | RCU | RCU | RU | RU | RU | RU | R | R | R | R |
| documents | RCUD | RCU | RCU | RCU | RCU | RCU | RCU | R | R | RC | R |
| document_reviews | RU | RU | — | RU | RU | RU | RU | — | RU | — | — |
| validation | RCU | RCU | RC | R | R | R | R | R | RU | R | R |
| final_review | RU | R | — | — | — | — | — | — | RU | R | — |
| submission | RCU | R | — | — | — | — | — | — | R | RCU | R |
| outcomes | RCU | RCU | RC | R | R | R | R | R | R | RC | R |
| tasks | RCUD | RCUD | RCU | RCU | RCU | RCU | RCU | RU | RU | RU | R |
| users | RCUD | R | — | — | — | — | — | — | — | — | — |
| roles | RCUD | — | — | — | — | — | — | — | — | — | — |
| settings | RCUD | R | — | — | — | — | — | — | — | — | — |
| audit_logs | R | R | — | — | — | — | — | — | — | — | — |

Estimation (quotation prices) hidden from Tech/Ops/Legal/Coord/Viewer. Confirm with client (section 18).

## 3.4 System role rules
- Super Admin: all permissions, locked, cannot be edited, deactivated or deleted.
- Other system roles: permissions editable; key immutable; cannot be deleted; "Reset to default" from `role_permission_defaults`.

## 3.5 Custom roles
- Create (name, key, description, data scope), clone any role, edit via module × action matrix (row/column select-all).
- Deactivate instead of delete once a role has ever been assigned.
- Deactivated role grants nothing; assignments kept.

### Data scope (per role)
| Scope | Applies to |
|---|---|
| `ALL_TENDERS` | Every tender in the org |
| `ASSIGNED_TENDERS` | Tenders where user/team is assigned or owns a task/stage |

Defaults: Super Admin, Tender Manager, Viewer = `ALL_TENDERS`; others = `ASSIGNED_TENDERS`. Scope is evaluated per permission across a user's roles. `users`, `roles`, `settings`, `audit_logs` are org-wide; dashboard and reports aggregate only readable tenders.

## 3.6 Hard rules (enforced regardless of role config)
- Audit every role, permission and user-role change (actor, before, after, reason).
- Approvers decide only requests assigned to them; no self-approval unless an org exception is configured.
- Final Reviewer must not be the package preparer: warn by default, block if org setting requires.
- Submission requires final approval.
- No privilege escalation: cannot grant permissions you don't hold. Only Super Admin assigns Super Admin.
- Users cannot change their own roles.
- Last active Super Admin cannot be removed, deactivated or deleted.
- Knowing a tender ID or file path grants nothing.
- Permission changes apply on the next request. JWT/local storage is not the source of truth.
- Team members edit only assigned stages/tasks unless a permission grants more.

## 3.7 Screens
**Settings → Roles & Permissions** (`roles:read`): role list, role editor (matrix + `module: (actions)` summary + required reason), clone, reset to default.

**Team / Users** (`users:read`): user list, invite, assign multiple roles, activate/deactivate, effective permissions view showing the source role of each permission.

## 3.8 Super Admin bootstrap

| What | Where |
|---|---|
| Modules, permissions, default roles, default matrix | Migration (`supabase/migrations/`) |
| Organization + Super Admin user | Edge Function `bootstrap-super-admin` |

Not in `seed.sql`: it runs only locally, cannot read `.env`, and inserting into `auth.users` directly is unsupported.

### Env files (real files git-ignored, commit `.example` only)

`.env` — frontend, public values only:
```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_key>
```

Use the new Supabase API keys only (`sb_publishable_` / `sb_secret_`); no legacy anon or service-role keys. These keys are not JWTs: send them in `apikey`, never `Authorization: Bearer`.

`supabase/functions/.env` — server only:
```
SUPER_ADMIN_EMAIL=admin@example.com
SUPER_ADMIN_PASSWORD=change-me-strong-password
SUPER_ADMIN_FULL_NAME=System Administrator
ORGANIZATION_NAME=Example Company
ORGANIZATION_TIMEZONE=Asia/Kolkata
BOOTSTRAP_SECRET=<long-random-string>
```

- Local: loaded by `supabase functions serve`. Hosted: `supabase secrets set --env-file supabase/functions/.env`.
- Injected automatically, don't add (`SUPABASE_` prefix is reserved): `SUPABASE_URL`, `SUPABASE_SECRET_KEYS`, `SUPABASE_PUBLISHABLE_KEYS` (JSON objects keyed by key name; use `default`).
- `verify_jwt` stays on for user-called functions; off only for `bootstrap-super-admin` (secret header) and service-to-service functions (secret key checked in code).

### Function steps
1. Require header `x-bootstrap-secret` = `BOOTSTRAP_SECRET`.
2. Require email and password (min 8 chars). No default password fallback.
3. Fail if `super_admin` role is missing (migration not run).
4. Create user via `auth.admin.createUser({ email, password, email_confirm: true })`; if it exists, load it. Never reset an existing password.
5. Call `bootstrap_super_admin(...)` (one transaction): ensure org, profile, `super_admin` role, `must_change_password = true` for new users, audit entry `system:bootstrap`.
6. Return `created` or `already_exists`. Never log secrets.

Idempotent: second run changes nothing.

### Run
```
# Local
supabase db reset
supabase functions serve
curl -X POST http://localhost:54321/functions/v1/bootstrap-super-admin \
  -H "apikey: <publishable-key>" -H "x-bootstrap-secret: <secret>"

# Hosted
supabase db push
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy bootstrap-super-admin
curl -X POST https://<project-ref>.supabase.co/functions/v1/bootstrap-super-admin \
  -H "apikey: <publishable-key>" -H "x-bootstrap-secret: <secret>"
```
Add as `seed:admin:local` / `seed:admin:remote` scripts. First login forces password change. After bootstrap: `supabase secrets unset SUPER_ADMIN_PASSWORD`, rotate `BOOTSTRAP_SECRET`.

## 3.9 Database objects
- `modules` (key, name, allowed_actions, sort_order, is_active)
- `permissions` (module_key, action, key; unique module+action)
- `roles` (organization_id, key, name, description, is_system, is_super_admin, data_scope, is_active; unique org+key)
- `role_permissions` (role_id, permission_id; unique)
- `role_permission_defaults`
- `user_roles` (user_id, role_id, organization_id, assigned_by/at, revoked_by/at; history kept)
- `profiles.must_change_password`

Functions (`SECURITY DEFINER`, fixed `search_path`):
- `has_permission(module, action)`
- `has_tender_permission(tender_id, module, action)` — includes data scope
- `get_my_permissions()` → `{ "module": ["read", ...] }` (UI only)
- `set_role_permissions(role_id, permissions jsonb, reason)` — validates, blocks escalation, audits

RLS on every business table uses these functions.

---

# 4. Tender workflow

9 stages (manager's flow). Tender detail shows a stage timeline: completed, active, blocked, overdue, revision-required, upcoming. Each stage shows owner, dates, status, blockers, history. Full diagrams: [docs/flow.md](docs/flow.md).

## Stage 1 — Intake
**Fields:** internal tender number (unique, auto), title, buyer/department, buyer reference, category (Works/Goods/Services/Consultancy/Maintenance/Supply/Other), source (Gov portal/GeM/eProcurement/website/email/newspaper/referral/other), portal name + URL, state/city/location, publication date, document download date, pre-bid meeting, clarification deadline, submission deadline, bid opening date, estimated value, EMD amount/type, tender fee, performance security, bid validity, completion period, buyer contact, Tender Manager, priority, notes.

**Actions:** create, upload source documents, duplicate reference warning, assign owner/team, deadline countdown.

**Complete when:** deadline, manager, buyer set; source document attached (or reason recorded). Creates the feasibility task.

## Stage 2 — Feasibility
- **Requirements:** title, category, clause ref, mandatory, evidence required, responsible team, clarification flag. Evidence becomes checklist items after approval.
- **One feasibility form:** technical, eligibility, operations, financial, legal, time-to-bid, risk notes; owner.
- **Decision:** `FEASIBLE`, `NOT_FEASIBLE`, `NEED_INFO`, `HOLD`.
  - Feasible requires technical and financial notes.
  - Not feasible → `NO_BID`; reason required.
  - Hold requires reason, owner, review date.

## Stage 3 — Estimation & quotation
**BOQ line:** item no, description, unit, quantity, material, labour, equipment, transport, subcontract, other direct, overhead %, contingency %, tax %, rate basis, notes.

**Cost heads:** mobilization, site setup, testing, freight, insurance, licenses, BG/financial charges, EMD funding, warranty, escalation, risk contingency, other.

**Summary:** direct, overheads, contingency, indirect, total cost, profit, markup %, margin %, tax, quotation (excl./incl. tax), tender value comparison.

- Money as `numeric` with currency code. No floating-point.
- Markup on cost or margin on price; formula shown.
- Versions: draft → submit → revise. Submitted/approved versions locked; changes need a new version and re-approval.
- Commercial terms must be marked reviewed; assumptions required before submit.

## Stage 4 — Approval
- One ordered sequence of approvers (Settings → Approvers). Each step: specific user or anyone with a role.
- Bound to the exact quotation version and its content fingerprint.
- Approve / reject / request revision; reject and revision need a reason.
- No self-approval unless the organization allows it.
- All steps approved → `APPROVED_FOR_BID`. Revision or rejection → back to estimation.

## Stage 5 — Documents & checklist
- Generate from a checklist template + requirement evidence; add items manually.
- **Item fields:** title, category, clause ref, mandatory, owner, due date, expiry date, signature/notarization/original flags.
- **Statuses:** `NOT_STARTED`, `REQUESTED`, `IN_PROGRESS`, `UPLOADED`, `UNDER_REVIEW`, `ACCEPTED`, `REJECTED`, `REVISION_REQUIRED`, `EXPIRED`, `NOT_APPLICABLE`.
- Upload ≠ accepted. Reviewer accepts or rejects (reason required).
- Reviewer marks N/A with reason; can reopen with reason.
- Mandatory items cannot be made optional. Expired documents cannot be accepted.
- New version of an accepted document → back to `UPLOADED`.

## Stage 6 — Automatic check
| # | Rule | Severity |
|---|---|---|
| 1 | Deadline, manager, buyer set | Blocker |
| 2 | Mandatory checklist items accepted or N/A | Blocker |
| 3 | No expired documents | Blocker |
| 4 | Signatures/stamps confirmed where required | Blocker |
| 5 | Approved quotation in place | Blocker |
| 6 | No approvals pending | Blocker |
| 7 | EMD evidence (if EMD) | Blocker |
| 8 | Tender fee evidence (if fee) | Blocker |
| 9 | Bid validity recorded | Warning |
| 10 | Portal login + DSC confirmed | Blocker |
| 11 | Deadline reconfirmed and not passed | Blocker |

- Failures block; warnings need acknowledgement with reason.
- Pass → send to final review (captures quotation + accepted document versions).

## Stage 7 — Final review
- Independent reviewer: approve for submission / request corrections / stop bid (reason for the last two).
- Warns (or blocks, per org setting) when the reviewer reviewed documents or submitted the quotation.
- Any change to accepted documents or the approved quotation after the check invalidates check and review → back to documents.

## Stage 8 — Submission
- Start attempt (requires valid final review; blocked after deadline). Manifest = accepted document versions.
- Record result: submitted (time between start and now, acknowledgement or screenshot required) or failed (reason; retry = new attempt).
- Acknowledgement number → `SUBMISSION_CONFIRMED` on the attempt.

## Stage 9 — Result
- `AWARDED` (needs award letter + final price), `NOT_AWARDED`, `CANCELLED_BY_BUYER`. Reason required.
- Then close the tender.

---

# 5. Status engine

## Overall statuses
| Status | Meaning |
|---|---|
| `DRAFT` | Being registered |
| `FEASIBILITY_REVIEW` | Checking whether we can do the work |
| `ESTIMATION_IN_PROGRESS` | Preparing the quotation |
| `PENDING_APPROVAL` | Quotation with approvers |
| `APPROVED_FOR_BID` | Quotation approved |
| `DOCUMENT_PREPARATION` | Collecting and reviewing documents |
| `PRE_SUBMISSION_VALIDATION` | Automatic check run |
| `FINAL_REVIEW` | Final document review |
| `READY_TO_SUBMIT` | All gates passed |
| `SUBMISSION_IN_PROGRESS` | Submitting |
| `SUBMITTED` | Submitted with evidence; awaiting result |
| `AWARDED` / `NOT_AWARDED` | Verified result |
| `NO_BID` | Not feasible or stopped |
| `ON_HOLD` | Paused (reason, owner, review date) |
| `CANCELLED` | Cancelled internally |
| `CLOSED` | Finished |

Controlled by `tender_status_transitions`; never a free dropdown.

## Stage statuses
Stages: `INTAKE`, `FEASIBILITY`, `ESTIMATION`, `APPROVAL`, `DOCUMENTS`, `VALIDATION`, `FINAL_REVIEW`, `SUBMISSION`, `RESULT`.

Statuses: `NOT_STARTED`, `IN_PROGRESS`, `WAITING_FOR_INFORMATION`, `PENDING_APPROVAL`, `REVISION_REQUIRED`, `BLOCKED`, `COMPLETED`, `REJECTED`.

## Rules
- Store stage status and transition history explicitly (who, when, why, related version).
- `ON_HOLD` preserves the active stage; resume returns to it.
- Revision returns to the relevant stage without erasing history.
- `SUBMITTED` and `AWARDED` require recorded evidence, never inferred.
- Multi-record transitions run in one database function.

## Visibility
Tender header and dashboard: overall status, current stage, stage timeline, next action, owner, pending approvals, blockers, overdue tasks, deadline countdown.

---

# 6. Tasks

**Fields:** tender, stage, title, description, assignee, priority, start, due, status (`TODO`, `IN_PROGRESS`, `WAITING`, `COMPLETED`, `CANCELLED`), completion note, completed by/at.

**Views:** My tasks, Overdue, Due today, Upcoming. Reassignment history, reminders.

Intake creates the feasibility task. Completing a task never completes a stage by itself.

---

# 7. Documents and file storage

## Document record
Tender, category, title, original filename, object key (path only — never a URL), MIME type, size, SHA-256, S3 version ID/ETag, upload status (`PENDING`, `UPLOADED`, `FAILED`), uploaded by/at, version no, checklist item, expiry, review status, reviewer, comments, superseded ref.

- Uploaded, reviewed, accepted and submitted are separate facts.
- Never overwrite a previous version.
- Record exact versions included in each submission.

## 7.1 S3 / MinIO

Same code for AWS S3 and MinIO (S3 API, config-only difference).

**Core rule:** Supabase stores the object key only. Endpoint and bucket come from config. Presigned URLs are generated on demand for every view, preview, download and upload. Frontend never builds a file URL.

**Security**
- Private bucket on both S3 and MinIO. No public policy.
- Browser never sees S3 keys.
- Every presigned URL issued by an Edge Function after JWT check + `has_tender_permission(tender_id, module, action)`. Module matches the document (`documents`, `submission`, `outcomes`).
- Object key read from the database, never from client input.
- TTL: upload 300 s, download 60 s. Never store presigned URLs.
- CORS: app origins only; `PUT`, `GET`, `HEAD`.
- Server-side encryption, HTTPS, bucket versioning on.

**Edge Functions**
| Function | Does |
|---|---|
| `storage-upload-url` | Check `create` permission, type and size → insert `PENDING` row with server-generated key → return presigned `PUT` |
| `storage-finalize-upload` | `HeadObject` to verify size/type, store SHA-256 + ETag → `UPLOADED`, audit |
| `storage-download-url` | Accept 1–50 version IDs, check each, audit, return presigned `GET` (denied IDs marked, not dropped) |
| cleanup job (`pg_cron`) | `PENDING` > 24 h → `FAILED`, delete orphan object |

**Frontend:** `fileService` (`getUploadUrl`, `finalizeUpload`, `getDownloadUrl`, `getDownloadUrls`) and `useFileUrl(documentVersionId)` hook that refetches on expiry. No caching beyond expiry; never in `localStorage`.

**Deletion:** database action under `documents:delete` + business rules. Accepted, submitted or audit-relevant versions are archived, not deleted.

**Key format:** `{organization_id}/{tender_id}/{category}/{document_id}/{version_id}` — UUIDs only, no filenames.

**Config (`supabase/functions/.env`)**
```
S3_ENDPOINT=https://s3.ap-south-1.amazonaws.com   # or MinIO URL
S3_REGION=ap-south-1                              # MinIO: us-east-1
S3_BUCKET=tenderflow-documents
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=false                          # true for MinIO
STORAGE_UPLOAD_URL_TTL_SECONDS=300
STORAGE_DOWNLOAD_URL_TTL_SECONDS=60
STORAGE_MAX_FILE_SIZE_MB=50
```
- AWS SDK v3 (`npm:@aws-sdk/client-s3`, `npm:@aws-sdk/s3-request-presigner`).
- Dedicated credentials scoped to this bucket: Get/Put/Head/DeleteObject only.

**MinIO requirements**
- Reachable over HTTPS from Supabase Edge Functions and from users' browsers.
- Sign URLs with the public hostname (internal ≠ public hostname breaks signatures).
- Client infra team owns MinIO backups and uptime.

---

# 8. Screens

**Navigation (permission-aware):** Dashboard, Tenders, My Tasks, Approvals, Team/Users, Roles, Settings, Audit log.

**Dashboard:** active, in feasibility, estimating, pending approvals, documents pending, in check/review, ready to submit, submitted, awarded, no-bid/lost, blocked, overdue tasks. Widgets: upcoming deadlines, pipeline by stage, overdue tasks, recent activity, outcome summary. Every metric links to a filtered list. No fake values.

**Tender list:** ID, title, buyer, reference, category, location, value, deadline, days left, status, stage, owner, priority, updated. Search, filters, sort, pagination, CSV export, create.

**Tender detail tabs:** Overview, Feasibility, Estimation & quotation, Approval, Checklist, Documents, Automatic check, Final review, Submission, Result, Activity. Header: title, ID, buyer, deadline, status, stage, owner, next action.

**Approval inbox:** awaiting me, my requests, all; approve/reject/revise.

**Settings:** organization, approvers (ordered sequence), checklist templates.

---

# 9. Database

UUID keys, foreign keys, indexes, `numeric` money with currency code, UTC timestamps, `created_at/updated_at/created_by/updated_by`. `organization_id` on every business table. Migrations for every change.

| Area | Tables |
|---|---|
| Identity | `organizations`, `profiles`, `modules`, `permissions`, `roles`, `role_permissions`, `role_permission_defaults`, `user_roles`, `teams`, `team_members`, `tender_assignments` |
| Tender core | `tenders`, `tender_deadlines`, `tender_stage_instances`, `tender_status_history`, `tender_status_transitions` |
| Feasibility | `tender_requirements`, `feasibility_forms`, `feasibility_assessments` |
| Estimation | `estimates`, `estimate_versions`, `estimate_items`, `estimate_cost_heads`, `quotation_terms` |
| Approvals | `approval_workflow_templates` (one per org), `approval_workflow_steps`, `approval_requests`, `approval_decisions` |
| Documents | `checklist_templates`, `checklist_template_items`, `tender_checklist_items`, `documents`, `document_versions`, `document_reviews` |
| Check/review | `readiness_confirmations`, `validation_runs`, `validation_results`, `final_reviews` |
| Submission/result | `submission_attempts`, `submission_files`, `tender_outcomes` |
| Work/audit | `tasks`, `task_assignment_history`, `comments`, `notifications`, `audit_logs` |

- Unique internal tender number; unique buyer + reference warning.
- JSONB only for metadata, not core relations.
- Index `organization_id`, `tender_id`, status, due dates, assignee, FKs.
- Audit tables append-only. Soft delete only where needed, never to hide history.

---

# 10. Security

**Auth:** email/password, email verification, reset password, logout, protected routes, session expiry, admin invite/activation, forced password change flag. Public sign-up disabled.

**Rules**
- RLS on every table; separate SELECT/INSERT/UPDATE/DELETE policies by org, permission and data scope.
- Privileged operations in Edge Functions or `SECURITY DEFINER` functions with explicit checks.
- Never trust user-editable metadata for roles.
- S3 access only via presigned URLs from permission-checked Edge Functions; credentials only in function secrets.
- Audit and approval history not editable by users.

**Required tests (allowed and denied)**
1. Unauthenticated user gets no data.
2. Org A cannot read org B.
3. Unassigned user cannot access restricted tender documents.
4. Viewer cannot create/edit tenders.
5. Technical user cannot read or change the quotation.
6. Requester cannot self-approve.
7. Submission blocked without final approval.
8. Guessed file path gives no access.
9. Audit history cannot be altered.
10. Stage gates cannot be bypassed via API.
11. `roles:update` user cannot grant unheld permissions or Super Admin.
12. User cannot change own roles.
13. Last Super Admin cannot be removed.
14. Custom role with `tenders:read` only cannot write via API.
15. `ASSIGNED_TENDERS` role cannot read unassigned tender.
16. Revoked permission blocks the next call without logout.
17. Seed credentials and service-role key absent from `dist/`.
18. Seed run twice: no duplicates, password unchanged.
19. Anonymous S3/MinIO `GET` denied.
20. Expired presigned URL fails.
21. User without `outcomes:read` cannot get a result evidence file URL.
22. Another tender's version ID denied.
23. Presigned `PUT` cannot write a different key.
24. S3 credentials absent from bundle and responses.

---

# 11. Notifications

In-app notifications and database-backed reminders in v1. Email later.

**Triggers:** tender assigned, deadline near, task assigned/due/overdue, clarification deadline, approval requested/overdue/decided, document rejected/expiring, automatic check failed, final review requested/decided, submission recorded/failed, result recorded, hold review due.

**Fields:** recipient, tender, event, title, message, link, created, read, delivery status. No duplicates.

---

# 12. Audit

Capture: entity, tender, action, before, after, actor, time, reason, version, correlation ID.

Audit: tender edits, feasibility, estimates, approvals, checklist (incl. N/A), document uploads/reviews/downloads, automatic check, final review, submissions, results, user/role/permission changes. Use triggers or secured functions. No user updates or deletes.

---

# 13. UX

- Light neutral background, white surfaces, clear type, one primary colour.
- Status colours: green done, amber pending/near deadline, red rejected/blocked/overdue, blue in progress.
- Consistent status badges, tables for lists, panels for detail, timeline for stages.
- Drawers for quick actions; confirm consequential actions; tooltips for financial terms and statuses.
- Desktop first, responsive, keyboard accessible.
- Required-field markers, inline errors, unsaved-changes warning, save state, explicit Save Draft / Submit.
- Show blockers before advancing; always show next action.
- Version comparison for estimates and documents.
- Global search by ID, title, buyer, reference.
- Skeleton loading, useful empty states.
- Success toast only after the database confirms.

---

# 14. Business rules and edge cases

1. `NO_BID` at feasibility, estimation, approval or final review; reason + actor required.
2. `ON_HOLD` needs reason, owner, review date; stage preserved.
3. One current approved quotation version.
4. Changing an approved quotation needs a new version and re-approval.
5. Every document version retained.
6. Only reviewers (`document_reviews:update`) accept checklist items or mark N/A (reason required).
7. Mandatory items cannot be made optional.
8. Expired document flagged even if previously accepted.
9. Change to accepted documents or quotation after the automatic check invalidates check and final review.
10. Failed submission keeps prior attempts.
11. Award confirmed by authorized person with evidence and final price.
12. Deadline extension keeps original + revised with source.
13. Missing value/opening date shows "Not specified"; never invented.
14. Deadline maths uses tender timezone.
15. Tenders with approvals, submissions or audit history cannot be deleted; archive instead.

---

# 15. Phases

Build one phase at a time. Next phase starts only after acceptance passes. Each phase ends with a report: what was built, migrations, RLS policies, working screens, tests and results, limitations, next phase.

## Phase 0 — Architecture (no app code)
Page map, ERD + table definitions, status transition matrix, final permission matrix, RLS and storage strategy, open questions.

## Phase 1 — Foundation
- Vite + React app shell, layout, Supabase client, generated types.
- Auth: login, logout, reset, forced password change.
- Organizations, profiles, modules, permissions, 11 default roles + matrix (migration).
- Permission functions (3.9).
- `bootstrap-super-admin` Edge Function + `bootstrap_super_admin` DB function.
- Roles & Permissions screens; Users screens.
- Protected routes, permission-aware nav, initial RLS.
- `.env.example`, `supabase/functions/.env.example`; real files git-ignored.
- Dashboard shell.

**Accept:** auth works; bootstrap creates Super Admin, second run no-op; 11 roles + matrix present; custom role created, assigned and enforced in UI and API; tests 1, 11–18 pass.

## Phase 2 — Intake and screening
Tender CRUD, list/filters/search, sources, deadlines, duplicate warning, source documents, requirements, screening decision, timeline.
**Accept:** persisted, searchable, audited; no-bid/hold reasons enforced; scope respected.

## Phase 3 — Feasibility and risk
Six assessment sections, evidence, risk register, conditions, sign-off.
**Accept:** conditions/risks have owners and dates; cannot complete without required sign-offs.

## Phase 4 — Estimation
BOQ, cost heads, tax, markup/margin, terms, versions, approval submission.
**Accept:** calculations tested with known values; precision correct; approved versions locked.

## Phase 5 — Approvals
Templates, sequential/parallel steps, inbox, decisions, history, notifications.
**Accept:** assigned approvers only; no self-approval; revisions route back; version-bound.

## Phase 6 — Checklist and documents
Templates, tender checklist, S3/MinIO functions (7.1), versions, review, expiry, waivers.
**Accept:** tests 19–24 pass; upload ≠ accepted; rejected/expired block gates.

## Phase 7 — Bid preparation
Compliance matrix, technical and financial packages, versions, envelope config, role restrictions.
**Accept:** responses map to requirements; financial data restricted; versions traceable.

## Phase 8 — Validation and final review
Rule engine, results, warning acknowledgement, final review on exact versions.
**Accept:** failures block; warnings need acknowledgement; edits invalidate approval.

## Phase 9 — Submission and outcome
Attempts, portal details, acknowledgements, retries, events, outcomes, handover.
**Accept:** needs final approval; evidence kept; retries append; outcome verified.

## Phase 10 — Reports and hardening
Reports, metrics, notifications, reminders, audit views, CSV, performance and security review.
**Accept:** metrics match queries; all security tests pass; responsive and accessible.

## Simplification (manager's flow)
Migration `20261127001200_simplify_workflow.sql` reduced the build to the 9 stages in section 4. Removed: separate screening stage, risk register, feasibility sections/conditions, technical compliance matrix, bid packages/envelopes, financial bid versions, approval thresholds/parallel steps/reassignment, waivers via approval, document types, submission exceptions, post-submission event log, handover, reports page, document center, estimations list, role compare, task dependencies. Teams kept.

---

# 16. Testing

## Happy path
0. Bootstrap; Super Admin logs in and changes password.
1. Admin creates users, a custom role ("Bid Assistant": `tenders: (read)`, `documents: (read, create)`), assigns roles.
2. Manager registers tender → completes intake.
3. Team records requirements and feasibility notes → Feasible.
4. Finance prepares quotation v1 → revision requested → v2 approved.
5. Coordinator builds checklist → teams upload → reviewers accept/reject/mark N/A.
6. Automatic check runs → fails → documents fixed → passes.
7. Final reviewer requests correction → fixed → re-checked → approved.
8. Operator records submission + acknowledgement.
9. Manager records result → closes.

## Negative cases
Missing document, expired certificate, rejected document, unapproved quotation, quotation edited after approval, document changed after final review, unauthorized approval, submission before final review, deadline passed, submission failure + retry, deadline extension, hold/resume, not feasible, buyer cancellation, cross-org access, guessed file path, role revoked mid-session, custom role deactivated with users, system role reset to default, bootstrap with missing/weak password.

Automate workflow logic, constraints, RLS and file access tests (allowed and denied).

---

# 17. Out of scope (v1)

Portal scraping, automatic tender discovery, automatic portal submission, DSC generation, AI legal/compliance approval, BG/EMD issuance, payments, ERP/accounting, external portals, WhatsApp/SMS, OCR/AI extraction.

---

# 18. Decisions to confirm

Use labelled defaults until confirmed.

1. Single company or multiple entities?
2. Tender types handled?
3. Most-used portals?
4. Who are the approvers, and in what order?
5. Multiple roles per user? (Default: yes)
6. Self-approval exceptions?
7. Currencies and tax regimes?
8. Company mandatory document types?
9. Who sees quotation prices? (Default matrix in 3.3)
10. Which documents does the checklist template need per tender category?
11. Default deadline timezone?
12. Email notifications in v1?
13. Tender number format?
14. Retention and archival policy?
15. Branches/departments/business units?
16. Default permission matrix correct?
17. Tender Manager scope: all or assigned tenders?
18. Any action beyond CRUD needed (e.g. `export`)?
19. S3 or MinIO in production; if MinIO, where hosted and reachable over HTTPS?
20. Max file size and allowed types?
21. Object lock on submitted documents, and for how long?
22. Who owns bucket backups and retention?

---

# 19. References

- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase securing data](https://supabase.com/docs/guides/database/secure-data)
- [Supabase database functions](https://supabase.com/docs/guides/database/functions)
- [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets)
- [AWS S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ShareObjectPreSignedURL.html)
- [AWS S3 block public access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html)
- [MinIO docs](https://min.io/docs/minio/linux/index.html)
- [DoE procurement manuals](https://doe.gov.in/en/manuals)
- [Manual for Procurement of Goods 2024](https://doe.gov.in/files/circulars_document/Manual_Goods_2024.pdf)
- [GFR 2017](https://doe.gov.in/files/circulars_document/GFR2017_0_11zon_1.pdf)

Store each tender's actual clauses. Do not hard-code EMD rates, exemptions, certificates, formats or legal deadlines.

---

# 20. Success criteria

An authorized user can register, screen, assess, estimate, approve, collect documents, prepare bids, validate, review, submit with evidence, track outcome and hand over — with accurate status, owners, blockers, deadlines and full history at every point.

No lost versions, unexplained status changes, bypassed approvals, false completions, unauthorized file access, or tender marked submitted/awarded without evidence.
