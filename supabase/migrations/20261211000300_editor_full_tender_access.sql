-- Editors can do everything inside the tenders an admin has given them, except delete (or archive) the tender.
--
-- Roles after this migration:
--   ADMIN  - every action on every tender, plus users, settings, audit log, tender access and tender delete.
--   EDITOR - on assigned tenders only: every tender-level module and action (create, update and delete
--            criteria, estimates, checklist items, documents, versions, penalty terms, reviews, stop, submit),
--            except tenders:delete (delete / archive the tender) and tenders:create (new tenders).
--            No org-wide modules: users, roles, settings, audit_logs, reports.
--            Who has access to a tender stays admin-only (set_tender_assignments).
--   MEMBER - unchanged: read-only on assigned tenders.
--
-- The tender's Activity tab reads audit_logs through audit_select_tender, which already limits rows to the
-- caller's assigned tenders and modules, so editors see it without the org-wide audit_logs:read permission.

create or replace function public.my_permission_grants()
returns table (module_key text, action text, data_scope text)
language sql stable security definer set search_path = public as $$
  select p.module_key, p.action, 'ALL_TENDERS'::text
  from permissions p
  where public.is_admin()
  union all
  select p.module_key, p.action, 'ASSIGNED_TENDERS'::text
  from permissions p
  join profiles pr on pr.id = auth.uid() and pr.is_active and pr.role = 'EDITOR'
  where p.module_key not in ('users', 'roles', 'settings', 'audit_logs', 'reports')
    and p.key not in ('tenders:create', 'tenders:delete')
  union all
  select p.module_key, p.action, 'ASSIGNED_TENDERS'::text
  from permissions p
  join profiles pr on pr.id = auth.uid() and pr.is_active and pr.role = 'MEMBER'
  where p.key in ('dashboard:read', 'tenders:read', 'checklist:read', 'documents:read')
$$;
