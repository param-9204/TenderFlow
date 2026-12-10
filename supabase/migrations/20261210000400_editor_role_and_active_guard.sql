-- Add EDITOR role (assigned tenders only, write without delete/remove) and realtime profile updates for active status.
--
-- Roles:
--   ADMIN  - full access across every tender, users, settings, audit logs.
--   EDITOR - assigned tenders only; read, create, update across tender details, feasibility, estimation,
--            checklist, documents and document reviews, with NO delete/remove permissions.
--   MEMBER - assigned tenders only; read-only on dashboard, tenders, checklist and documents.
--
-- Keeps profiles.is_admin in sync with profiles.role so existing callers keep working.

-- ======================================================================
-- 1. profiles.role column + sync trigger
-- ======================================================================
alter table public.profiles add column if not exists role text;

update public.profiles
set role = case when is_admin then 'ADMIN' else 'MEMBER' end
where role is null or role not in ('ADMIN', 'EDITOR', 'MEMBER');

alter table public.profiles
  alter column role set default 'MEMBER',
  alter column role set not null;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('ADMIN', 'EDITOR', 'MEMBER'));

create or replace function public.profiles_sync_role() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- If caller explicitly passed is_admin = true without setting role = 'ADMIN', promote role to ADMIN.
    if coalesce(new.is_admin, false) and new.role <> 'ADMIN' then
      new.role := 'ADMIN';
    else
      new.is_admin := (new.role = 'ADMIN');
    end if;
  else
    if new.role is distinct from old.role then
      new.is_admin := (new.role = 'ADMIN');
    elsif new.is_admin is distinct from old.is_admin then
      new.role := case when new.is_admin then 'ADMIN' else 'MEMBER' end;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_profiles_sync_role on public.profiles;
create trigger trg_profiles_sync_role
  before insert or update on public.profiles
  for each row execute function public.profiles_sync_role();

revoke execute on function public.profiles_sync_role() from public, anon;

-- ======================================================================
-- 2. Role helpers and permission grants
-- ======================================================================
create or replace function public.is_admin(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p_user and is_active and role = 'ADMIN')
$$;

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
  where p.key in (
    'dashboard:read',
    'tenders:read', 'tenders:update',
    'feasibility:read', 'feasibility:create', 'feasibility:update',
    'estimation:read', 'estimation:create', 'estimation:update',
    'checklist:read', 'checklist:create', 'checklist:update',
    'documents:read', 'documents:create', 'documents:update',
    'document_reviews:read', 'document_reviews:update'
  )
  union all
  select p.module_key, p.action, 'ASSIGNED_TENDERS'::text
  from permissions p
  join profiles pr on pr.id = auth.uid() and pr.is_active and pr.role = 'MEMBER'
  where p.key in ('dashboard:read', 'tenders:read', 'checklist:read', 'documents:read')
$$;

-- ======================================================================
-- 3. Removing/archiving a document requires delete permission (not update)
-- ======================================================================
create or replace function public.archive_document(p_document_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v documents; v_status text;
begin
  select * into v from documents where id = p_document_id for update;
  if v.id is null then raise exception 'Document not found'; end if;
  perform require_tender_permission(v.tender_id, v.module_key, 'delete');
  if v.archived_at is not null then return; end if;
  select overall_status into v_status from tenders where id = v.tender_id;
  if v_status in ('SUBMITTED','STOPPED') then
    raise exception 'The tender is %; its documents are locked', lower(v_status) using errcode = '22023';
  end if;
  if exists (select 1 from tender_checklist_items where document_id = p_document_id) then
    raise exception 'A checklist item uses this document. Remove it from the checklist item first' using errcode = '22023';
  end if;
  update documents set archived_at = now() where id = p_document_id;
  perform write_audit(v.organization_id, v.tender_id, 'documents', p_document_id::text, 'archive', null,
    jsonb_build_object('title', v.title, 'category', v.category), nullif(btrim(p_reason), ''));
end $$;
revoke execute on function public.archive_document(uuid, text) from public, anon;
grant execute on function public.archive_document(uuid, text) to authenticated, service_role;

-- ======================================================================
-- 4. User role management, invite & bootstrap
-- ======================================================================
create or replace function public.set_user_role(p_user_id uuid, p_role text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_old_role text;
begin
  perform require_reason(p_reason);
  perform _require_admin();
  if p_user_id = auth.uid() then raise exception 'You cannot change your own access' using errcode = '42501'; end if;
  if p_role not in ('ADMIN', 'EDITOR', 'MEMBER') then
    raise exception 'Invalid role' using errcode = '22023';
  end if;
  select role into v_old_role from profiles where id = p_user_id and organization_id = current_org_id();
  if v_old_role is null then raise exception 'User not found'; end if;
  if v_old_role = 'ADMIN' and p_role <> 'ADMIN' and _other_active_admins(p_user_id) = 0 then
    raise exception 'Cannot remove the last admin';
  end if;
  update profiles set role = p_role, is_admin = (p_role = 'ADMIN') where id = p_user_id;
  perform write_audit(current_org_id(), null, 'profiles', p_user_id::text, 'set_role',
    jsonb_build_object('role', v_old_role), jsonb_build_object('role', p_role), p_reason);
end $$;
revoke execute on function public.set_user_role(uuid, text, text) from public, anon;
grant execute on function public.set_user_role(uuid, text, text) to authenticated, service_role;

create or replace function public.set_user_admin(p_user_id uuid, p_is_admin boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_reason(p_reason);
  perform _require_admin();
  if p_user_id = auth.uid() then raise exception 'You cannot change your own access' using errcode = '42501'; end if;
  if not exists (select 1 from profiles where id = p_user_id and organization_id = current_org_id()) then raise exception 'User not found'; end if;
  if not p_is_admin and _other_active_admins(p_user_id) = 0 then raise exception 'Cannot remove the last admin'; end if;
  update profiles
  set is_admin = p_is_admin,
      role = case when p_is_admin then 'ADMIN' else 'MEMBER' end
  where id = p_user_id;
  perform write_audit(current_org_id(), null, 'profiles', p_user_id::text, case when p_is_admin then 'make_admin' else 'remove_admin' end,
    null, jsonb_build_object('is_admin', p_is_admin), p_reason);
end $$;

drop function if exists public.create_invited_profile(uuid, uuid, text, text, boolean, uuid[]);
create function public.create_invited_profile(
  p_inviter uuid, p_user_id uuid, p_email text, p_full_name text, p_is_admin boolean, p_tender_ids uuid[], p_role text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_role text := coalesce(nullif(btrim(p_role), ''), case when coalesce(p_is_admin, false) then 'ADMIN' else 'MEMBER' end);
begin
  if v_role not in ('ADMIN', 'EDITOR', 'MEMBER') then
    raise exception 'Invalid role' using errcode = '22023';
  end if;
  select organization_id into v_org from profiles where id = p_inviter and is_active and role = 'ADMIN';
  if v_org is null then raise exception 'Only an active admin can invite users'; end if;
  insert into profiles (id, organization_id, email, full_name, must_change_password, is_admin, role)
  values (p_user_id, v_org, lower(p_email), coalesce(p_full_name, ''), true, v_role = 'ADMIN', v_role)
  on conflict (id) do nothing;
  if v_role <> 'ADMIN' then
    insert into tender_assignments (organization_id, tender_id, user_id, assigned_by)
    select v_org, t.id, p_user_id, p_inviter from tenders t
    where t.id = any(coalesce(p_tender_ids, '{}')) and t.organization_id = v_org;
  end if;
  insert into audit_logs (organization_id, entity_type, entity_id, action, new_data, actor_id, actor_label)
  values (v_org, 'profiles', p_user_id::text, 'invite',
    jsonb_build_object('email', p_email, 'role', v_role, 'is_admin', v_role = 'ADMIN',
      'tenders', case when v_role = 'ADMIN' then '{}' else coalesce(p_tender_ids, '{}') end),
    p_inviter, p_inviter::text);
end $$;
revoke execute on function public.create_invited_profile(uuid, uuid, text, text, boolean, uuid[], text) from public, anon, authenticated;
grant execute on function public.create_invited_profile(uuid, uuid, text, text, boolean, uuid[], text) to service_role;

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
  if exists (select 1 from profiles where organization_id = v_org and is_active and role = 'ADMIN') then
    if exists (select 1 from profiles where id = p_user_id and is_active and role = 'ADMIN') then return 'already_exists'; end if;
    raise exception 'An active admin already exists; invite users from the app' using errcode = 'P0001';
  end if;
  insert into profiles (id, organization_id, email, full_name, must_change_password, is_admin, role)
  values (p_user_id, v_org, lower(p_email), coalesce(p_full_name, ''), p_is_new_user, true, 'ADMIN')
  on conflict (id) do update set is_active = true, is_admin = true, role = 'ADMIN';
  perform write_audit(v_org, null, 'profiles', p_user_id::text, 'bootstrap_admin', null,
    jsonb_build_object('email', lower(p_email), 'new_user', p_is_new_user), null, null, 'system:bootstrap');
  return 'created';
end $$;
revoke execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) to service_role;

-- ======================================================================
-- 5. Enable Supabase Realtime on profiles so active sessions detect deactivation immediately
-- ======================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
     ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

notify pgrst, 'reload schema';
