# TenderFlow — Architecture (Phase 0)

Source spec: [TenderFlow_Build_Spec.md](../TenderFlow_Build_Spec.md).

## 1. Repository layout

```
src/
  app/            router, providers, layout
  components/ui/  shadcn-style primitives
  components/     shared business components
  features/<module>/  pages, hooks, services per module
  lib/            supabase client, permissions, money, dates, utils
  types/          domain types
supabase/
  migrations/     one migration per phase
  functions/      Edge Functions (Deno)
  tests/          pgTAP tests
docs/
```

## 2. Page map

| Route | Page | Permission |
|---|---|---|
| `/login`, `/forgot-password`, `/reset-password` | Auth | public |
| `/change-password` | Forced password change | signed in |
| `/` | Dashboard | `dashboard:read` |
| `/tenders` | Tender list | `tenders:read` |
| `/tenders/new` | Create tender | `tenders:create` |
| `/tenders/:id/:tab?` | Tender workspace: Overview, Feasibility, Estimation, Documents & checklist, Submitted, Activity | `tenders:read` + tab module |
| `/users`, `/users/:id` | Team: invite, admin/member, tender access, teams | `users:read` (admin) |
| `/settings` | Organization | `settings:read` (admin) |
| `/audit` | Audit log | `audit_logs:read` (admin) |

## 3. Data model (ERD summary)

```
organizations 1─* profiles (is_admin)
modules 1─* permissions            (fixed list; no roles)
organizations 1─* teams 1─* team_members
organizations 1─* tenders
tenders 1─* tender_stage_instances, tender_status_history, tender_deadlines, tender_assignments (user or team)
tenders 1─* feasibility_criteria; tenders 1─* feasibility_assessments (tender_requirements, feasibility_forms: kept, no longer shown)
tenders 1─1 estimates (final_version_id) 1─* estimate_versions 1─* estimate_items / estimate_cost_heads; 1─1 quotation_terms
tenders 1─* tender_checklist_items ─ documents 1─* document_versions 1─* document_reviews
tenders 1─1 tender_submissions (final quotation version + accepted document versions at submission)
comments, notifications, audit_logs → tenders
```

## 4. Key decisions

| Decision | Choice |
|---|---|
| Access | No roles. `profiles.is_admin`: admins hold every permission on every tender. Members hold `tenders/checklist/documents/dashboard:read` on tenders they are assigned to (`my_permission_grants()`) |
| Permission check | `has_permission(module, action)`, `has_tender_permission(tender_id, module, action)` — `SECURITY DEFINER`, used by every RLS policy |
| Writes with business rules | Database functions (`rpc`) in one transaction. Direct table writes only for simple drafts |
| Status changes | Only via workflow functions. `tenders.overall_status` not writable by clients |
| Money | `numeric(18,2)` + `currency char(3)`. Frontend uses `decimal.js` |
| Audit | Generic trigger `audit_row()` on business tables + explicit entries from functions. `audit_logs` insert-only |
| Types | Hand-written domain types until `supabase gen types` is available |
| Files | S3/MinIO via Edge Functions (spec 7.1) |

## 5. Overall status transitions

| From | To | Trigger |
|---|---|---|
| `DRAFT` | `FEASIBILITY_REVIEW` | `complete_intake` |
| `FEASIBILITY_REVIEW` | `ESTIMATION_IN_PROGRESS` | `record_feasibility_decision` FEASIBLE |
| `ESTIMATION_IN_PROGRESS` | `DOCUMENT_PREPARATION` | `finalize_quotation` |
| `DOCUMENT_PREPARATION` | `SUBMITTED` | `submit_tender` |
| any active | `STOPPED` | `stop_tender`, not feasible |

Enforced by the `tender_status_transitions` table. Full flow: [flow.md](flow.md).

## 6. Stage keys

`INTAKE`, `FEASIBILITY`, `ESTIMATION`, `DOCUMENTS`, `SUBMITTED`. One `tender_stage_instances` row per tender per stage, created with the tender.

## 7. RLS pattern

| Table type | SELECT | INSERT/UPDATE/DELETE |
|---|---|---|
| Org-level (users, settings) | same org + `has_permission(m,'read')` | admin-only functions |
| Tender child tables | `has_tender_permission(tender_id, m, 'read')` | `has_tender_permission(tender_id, m, action)` |
| Audit / history | `has_permission('audit_logs','read')` or tender read | none (functions/triggers only) |

## 8. Build deviations from the spec

| Spec | Built | Why |
|---|---|---|
| S3/MinIO storage in Phase 6 | Phase 2 | Documents are needed from the first stages |
| `tender_contacts`, `tender_sources` tables | Columns on `tenders` | One contact and source per tender in v1 |
| Full 11-stage spec | 6 stages (migration `..._simple_flow_no_roles.sql`) | Client's flow: no roles, approvals, tasks, templates, automatic check or result tracking |
## 9. Run locally

Full guide: [setup.md](setup.md). Summary:

```
npm install
cp .env.example .env                                    # publishable key only
cp supabase/functions/.env.example supabase/functions/.env
supabase start                                          # needs Docker
supabase db reset                                       # applies all migrations
supabase functions serve
npm run seed:admin:local
npm run dev
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db` (pgTAP, needs Supabase CLI + Docker).

Hosted: `supabase link`, `supabase db push`, `supabase secrets set --env-file supabase/functions/.env`, `supabase functions deploy`, then `npm run seed:admin:remote`. Enable `pg_cron` for daily reminders; schedule `storage-cleanup` (POST with the secret key in `apikey`) daily.

## 10. Defaults assumed (spec section 18)

Single organization; admins and view-only members (no roles); one submission record per tender; INR default currency; `Asia/Kolkata` default timezone; tender number `TF-YYYY-NNNN`; in-app notifications only; 50 MB max file; types: pdf, doc(x), xls(x), jpg, png, zip.
