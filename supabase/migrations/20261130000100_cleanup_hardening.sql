-- Cleanup and hardening after the simple-flow migration.
--
-- 1. Security: tender-scoped checks on functions that leaked data across tenders/orgs; no anonymous EXECUTE;
--    downloads pinned to the S3 object version; bootstrap cannot re-promote while an admin exists.
-- 2. Data rules: portal_url must be http(s); document category must be a slug (it is part of the S3 object key).
-- 3. Indexes on foreign keys used by RLS checks and app filters.
-- 4. Remove leftovers of removed features: 8 unused functions, 6 unused columns.
--
-- DATA LOSS (permanent): columns feasibility_assessments.hold_owner_id, hold_review_date, tender_assignments.assignment_role,
-- audit_logs.correlation_id, tender_stage_instances.due_at, modules.allowed_actions. No code reads or writes them.
-- tenders.no_source_documents_reason (intake no longer asks for source documents, section 5).
-- portal_url values that are not http(s) links are cleared.

create or replace function pg_temp.drop_fns(p_names text[]) returns void language plpgsql as $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any(p_names) loop
    execute format('drop function if exists %s', r.sig);
  end loop;
end $$;

-- ======================================================================
-- 1. Security
-- ======================================================================

-- Was SECURITY DEFINER with no access check: anyone with a tender id could list its checklist.
create or replace function public.checklist_blockers(p_tender_id uuid)
returns table (item_id uuid, title text, status text, problem text)
language sql stable security definer set search_path = public as $$
  select id, title, status,
    case when status = 'EXPIRED' or (status = 'ACCEPTED' and expiry_date < current_date) then 'Expired'
         else 'Not accepted yet (' || lower(replace(status, '_', ' ')) || ')' end
  from tender_checklist_items
  where tender_id = p_tender_id and is_mandatory
    and public.has_tender_permission(p_tender_id, 'checklist', 'read')
    and (status not in ('ACCEPTED','NOT_APPLICABLE') or (status = 'ACCEPTED' and expiry_date < current_date))
$$;

-- Members only see duplicates among tenders they can read.
create or replace function public.find_duplicate_tenders(p_buyer_reference text, p_exclude uuid default null)
returns table (id uuid, internal_number text, title text, buyer_name text)
language sql stable security definer set search_path = public as $$
  select t.id, t.internal_number, t.title, t.buyer_name from tenders t
  where t.organization_id = current_org_id() and coalesce(btrim(p_buyer_reference), '') <> ''
    and lower(t.buyer_reference) = lower(btrim(p_buyer_reference))
    and (p_exclude is null or t.id <> p_exclude) and t.archived_at is null
    and public.has_tender_permission(t.id, 'tenders', 'read')
$$;

-- No anonymous EXECUTE on any app function. Signed-in users keep what they had (RLS policies call several of these);
-- service_role keeps everything. Extension-owned functions are left alone.
do $$
declare r record; v_auth boolean;
begin
  for r in
    select p.oid::regprocedure as sig, p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    v_auth := has_function_privilege('authenticated', r.oid, 'EXECUTE');
    execute format('revoke execute on function %s from public, anon', r.sig);
    if v_auth then execute format('grant execute on function %s to authenticated', r.sig); end if;
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;

-- Internal only: called by SECURITY DEFINER workflow functions, never by the app. Returns the final quoted price.
revoke execute on function public.bid_snapshot(uuid) from authenticated;
revoke execute on function public.estimate_content_hash(uuid) from authenticated;

-- Future functions: no EXECUTE for anon or PUBLIC by default.
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- Downloads: also return the S3 version id so the presigned URL serves the finalized object, not a later overwrite.
drop function if exists public.authorize_document_downloads(uuid[]);
create function public.authorize_document_downloads(p_version_ids uuid[])
returns table (version_id uuid, object_key text, filename text, mime_type text, s3_version_id text, allowed boolean)
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if array_length(p_version_ids, 1) > 50 then raise exception 'At most 50 files per request' using errcode = '22023'; end if;
  for r in
    select v.id, v.object_key, v.original_filename, v.mime_type, v.s3_version_id, v.tender_id, v.organization_id, d.module_key, v.upload_status
    from unnest(p_version_ids) ids(id)
    left join document_versions v on v.id = ids.id
    left join documents d on d.id = v.document_id
  loop
    if r.id is not null and r.upload_status = 'UPLOADED' and has_tender_permission(r.tender_id, r.module_key, 'read') then
      perform write_audit(r.organization_id, r.tender_id, 'document_versions', r.id::text, 'download', null, null);
      version_id := r.id; object_key := r.object_key; filename := r.original_filename; mime_type := r.mime_type;
      s3_version_id := r.s3_version_id; allowed := true;
    else
      version_id := r.id; object_key := null; filename := null; mime_type := null; s3_version_id := null; allowed := false;
    end if;
    return next;
  end loop;
end $$;
revoke execute on function public.authorize_document_downloads(uuid[]) from public, anon;
grant execute on function public.authorize_document_downloads(uuid[]) to authenticated, service_role;

-- Bootstrap runs once. It no longer re-activates or re-promotes a user while an active admin exists,
-- so the bootstrap secret cannot undo an admin's decision. Recovery (no active admin left) still works.
create or replace function public.bootstrap_super_admin(
  p_user_id uuid, p_email text, p_full_name text, p_org_name text, p_timezone text, p_is_new_user boolean
) returns text
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  perform pg_advisory_xact_lock(hashtext('tenderflow.bootstrap_super_admin'));
  select id into v_org from organizations order by created_at limit 1;
  if v_org is null then
    insert into organizations (name, timezone) values (p_org_name, coalesce(p_timezone, 'Asia/Kolkata')) returning id into v_org;
  end if;
  if exists (select 1 from profiles where organization_id = v_org and is_active and is_admin) then
    if exists (select 1 from profiles where id = p_user_id and is_active and is_admin) then return 'already_exists'; end if;
    raise exception 'An active admin already exists; invite users from the app' using errcode = 'P0001';
  end if;
  insert into profiles (id, organization_id, email, full_name, must_change_password, is_admin)
  values (p_user_id, v_org, lower(p_email), coalesce(p_full_name, ''), p_is_new_user, true)
  on conflict (id) do update set is_active = true, is_admin = true;
  perform write_audit(v_org, null, 'profiles', p_user_id::text, 'bootstrap_admin', null,
    jsonb_build_object('email', lower(p_email), 'new_user', p_is_new_user), null, null, 'system:bootstrap');
  return 'created';
end $$;
revoke execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) to service_role;

-- ======================================================================
-- 2. Data rules
-- ======================================================================

-- Rendered as a link in the app: block javascript:, data: and other schemes.
update public.tenders set portal_url = null where portal_url is not null and portal_url !~* '^https?://';
alter table public.tenders drop constraint if exists tenders_portal_url_http;
alter table public.tenders add constraint tenders_portal_url_http
  check (portal_url is null or (portal_url ~* '^https?://[^\s]+$' and length(portal_url) <= 2048));

-- Category becomes a segment of the S3 object key. NOT VALID: existing rows are not re-checked.
alter table public.documents drop constraint if exists documents_category_slug;
alter table public.documents add constraint documents_category_slug
  check (category ~ '^[A-Z0-9_]{1,40}$') not valid;

-- ======================================================================
-- 3. Indexes on foreign keys
-- ======================================================================
-- Checked on every RLS evaluation via is_tender_assigned().
create index if not exists idx_tenders_created_by on public.tenders (created_by);
create index if not exists idx_team_members_user_id on public.team_members (user_id);
create index if not exists idx_tender_assignments_team_id on public.tender_assignments (team_id) where removed_at is null;
-- Filtered by the app.
create index if not exists idx_estimate_versions_tender_id on public.estimate_versions (tender_id);
create index if not exists idx_estimate_cost_heads_version_id on public.estimate_cost_heads (version_id);
create index if not exists idx_feasibility_assessments_tender_id on public.feasibility_assessments (tender_id);
create index if not exists idx_tender_deadlines_tender_id on public.tender_deadlines (tender_id);
-- Joins and cascades.
create index if not exists idx_checklist_items_document_id on public.tender_checklist_items (document_id);
create index if not exists idx_checklist_items_requirement_id on public.tender_checklist_items (requirement_id);
create index if not exists idx_document_reviews_tender_id on public.document_reviews (tender_id);
create index if not exists idx_document_reviews_checklist_item_id on public.document_reviews (checklist_item_id);
create index if not exists idx_document_versions_tender_id on public.document_versions (tender_id);
create index if not exists idx_quotation_terms_tender_id on public.quotation_terms (tender_id);
create index if not exists idx_estimate_items_tender_id on public.estimate_items (tender_id);
create index if not exists idx_estimate_cost_heads_tender_id on public.estimate_cost_heads (tender_id);

-- ======================================================================
-- 4. Leftovers of removed features
-- ======================================================================
select pg_temp.drop_fns(array[
  'set_checklist_progress',   -- no caller
  'update_profile',           -- no caller
  'is_super_admin',           -- alias of is_admin, no caller
  'audit_entity_module',      -- no policy uses it since audit became admin-only
  '_apply_org_rls', '_apply_tender_rls', '_attach_audit', '_attach_updated_at'  -- migration-time helpers
]);

alter table public.feasibility_assessments drop column if exists hold_owner_id, drop column if exists hold_review_date;
alter table public.tender_assignments drop column if exists assignment_role;
alter table public.audit_logs drop column if exists correlation_id;
alter table public.tender_stage_instances drop column if exists due_at;
alter table public.modules drop column if exists allowed_actions;

-- ======================================================================
-- 5. Intake no longer needs a source document
-- ======================================================================
-- The company prepares the bid documents itself; intake needs only the deadline, owner and buyer.
create or replace function public.complete_intake(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_missing text[] := '{}';
begin
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status <> 'DRAFT' then raise exception 'Intake already completed'; end if;
  if v_t.submission_deadline_at is null then v_missing := array_append(v_missing, 'submission deadline'); end if;
  if v_t.manager_id is null then v_missing := array_append(v_missing, 'tender owner'); end if;
  if coalesce(btrim(v_t.buyer_name), '') = '' then v_missing := array_append(v_missing, 'buyer'); end if;
  if array_length(v_missing, 1) > 0 then
    raise exception 'Cannot complete intake. Missing: %', array_to_string(v_missing, ', ') using errcode = '22023';
  end if;
  perform _set_stage(p_tender_id, 'INTAKE', 'COMPLETED', 'Intake complete');
  perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Feasibility started');
  perform _transition(p_tender_id, 'FEASIBILITY_REVIEW', 'Intake complete', 'FEASIBILITY');
end $$;

alter table public.tenders drop column if exists no_source_documents_reason;
