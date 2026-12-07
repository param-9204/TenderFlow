-- Phase 1: organizations, profiles, roles, permissions, audit, bootstrap.

-- ---------- helpers ----------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- core tables ----------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'Asia/Kolkata',
  default_currency char(3) not null default 'INR',
  allow_self_approval boolean not null default false,
  strict_final_review_independence boolean not null default false,
  tender_number_prefix text not null default 'TF',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_organizations_updated before update on public.organizations
  for each row execute function public.set_updated_at();

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  email text not null,
  full_name text not null default '',
  phone text,
  is_active boolean not null default true,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_profiles_org on public.profiles(organization_id);
create unique index uq_profiles_email on public.profiles(lower(email));
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.modules (
  key text primary key,
  name text not null,
  description text not null default '',
  allowed_actions text[] not null,
  sort_order int not null,
  is_active boolean not null default true,
  constraint chk_modules_actions check (allowed_actions <@ array['read','create','update','delete']::text[])
);

create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  module_key text not null references public.modules(key),
  action text not null check (action in ('read','create','update','delete')),
  key text generated always as (module_key || ':' || action) stored,
  unique (module_key, action)
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id), -- null = system role
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,49}$'),
  name text not null,
  description text not null default '',
  is_system boolean not null default false,
  is_super_admin boolean not null default false,
  data_scope text not null default 'ASSIGNED_TENDERS' check (data_scope in ('ALL_TENDERS','ASSIGNED_TENDERS')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  constraint chk_roles_system_org check (is_system = (organization_id is null))
);
create unique index uq_roles_key on public.roles(coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), key);
create trigger trg_roles_updated before update on public.roles
  for each row execute function public.set_updated_at();

create table public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id),
  primary key (role_id, permission_id)
);

create table public.role_permission_defaults (
  role_key text not null,
  permission_id uuid not null references public.permissions(id),
  primary key (role_key, permission_id)
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id),
  organization_id uuid not null references public.organizations(id),
  assigned_by uuid references auth.users(id),
  assigned_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id),
  revoked_at timestamptz,
  revoke_reason text
);
create unique index uq_user_roles_active on public.user_roles(user_id, role_id) where revoked_at is null;
create index idx_user_roles_user on public.user_roles(user_id) where revoked_at is null;

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  description text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name)
);
create trigger trg_teams_updated before update on public.teams
  for each row execute function public.set_updated_at();

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (team_id, user_id)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations(id),
  tender_id uuid,
  entity_type text not null,
  entity_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  actor_id uuid,
  actor_label text,
  reason text,
  related_version text,
  correlation_id uuid,
  created_at timestamptz not null default now()
);
create index idx_audit_org_created on public.audit_logs(organization_id, created_at desc);
create index idx_audit_tender on public.audit_logs(tender_id, created_at desc);
create index idx_audit_entity on public.audit_logs(entity_type, entity_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  tender_id uuid,
  event_type text not null,
  title text not null,
  message text not null default '',
  link text,
  dedupe_key text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create unique index uq_notifications_dedupe on public.notifications(recipient_id, dedupe_key) where dedupe_key is not null;
create index idx_notifications_recipient on public.notifications(recipient_id, created_at desc);

-- ---------- seed: modules, permissions, system roles, default matrix ----------
insert into public.modules (key, name, description, allowed_actions, sort_order) values
  ('dashboard','Dashboard','Metrics and widgets', array['read'], 1),
  ('tenders','Tenders','Register, intake, deadlines, sources, contacts', array['read','create','update','delete'], 2),
  ('screening','Screening','Requirements and screening decision', array['read','create','update','delete'], 3),
  ('feasibility','Feasibility','Assessments and sign-off', array['read','create','update','delete'], 4),
  ('risks','Risks','Risk register', array['read','create','update','delete'], 5),
  ('estimation','Estimation','BOQ, cost heads, pricing, versions, terms', array['read','create','update','delete'], 6),
  ('approvals','Approvals','Raise, view, cancel approval requests', array['read','create','update','delete'], 7),
  ('approval_decisions','Approval decisions','Approve, reject, request revision', array['read','update'], 8),
  ('checklist','Checklist','Checklist items, waivers, N/A requests', array['read','create','update','delete'], 9),
  ('documents','Documents','Upload, versions, download', array['read','create','update','delete'], 10),
  ('document_reviews','Document reviews','Accept or reject documents', array['read','update'], 11),
  ('technical_bid','Technical bid','Compliance matrix and technical package', array['read','create','update','delete'], 12),
  ('financial_bid','Financial bid','Financial package and price schedules', array['read','create','update','delete'], 13),
  ('validation','Validation','Run and acknowledge validation', array['read','create','update'], 14),
  ('final_review','Final review','Final review decisions', array['read','update'], 15),
  ('submission','Submission','Submission attempts and evidence', array['read','create','update'], 16),
  ('outcomes','Outcomes','Post-submission events, outcome, handover', array['read','create','update'], 17),
  ('tasks','Tasks','Tasks and assignments', array['read','create','update','delete'], 18),
  ('reports','Reports','Reports and CSV export', array['read'], 19),
  ('users','Users','Invite, activate, assign roles', array['read','create','update','delete'], 20),
  ('roles','Roles','Role and permission management', array['read','create','update','delete'], 21),
  ('settings','Settings','Templates, master data, organization settings', array['read','create','update','delete'], 22),
  ('audit_logs','Audit logs','Audit history', array['read'], 23);

insert into public.permissions (module_key, action)
select m.key, a from public.modules m cross join lateral unnest(m.allowed_actions) a;

insert into public.roles (key, name, description, is_system, is_super_admin, data_scope) values
  ('super_admin','Super Admin','Org, users, roles, settings, all tenders', true, true, 'ALL_TENDERS'),
  ('tender_manager','Tender Manager','Own tenders, coordinate, assign, track deadlines', true, false, 'ALL_TENDERS'),
  ('tender_coordinator','Tender Coordinator','Register tenders, extract requirements, prepare documents', true, false, 'ASSIGNED_TENDERS'),
  ('technical_team','Technical Team','Technical feasibility and responses', true, false, 'ASSIGNED_TENDERS'),
  ('operations_team','Operations Team','Manpower, equipment, schedule feasibility', true, false, 'ASSIGNED_TENDERS'),
  ('finance_team','Finance Team','BOQ, costing, pricing, financial bid', true, false, 'ASSIGNED_TENDERS'),
  ('legal_team','Legal / Compliance','Eligibility, declarations, contract risk', true, false, 'ASSIGNED_TENDERS'),
  ('approver','Approver','Decide assigned approvals', true, false, 'ASSIGNED_TENDERS'),
  ('final_reviewer','Final Reviewer','Independent package review', true, false, 'ASSIGNED_TENDERS'),
  ('submission_operator','Submission Operator','Portal submission and evidence', true, false, 'ASSIGNED_TENDERS'),
  ('viewer','Viewer / Management','Read-only', true, false, 'ALL_TENDERS');

-- Columns: SA, TM, Coord, Tech, Ops, Fin, Legal, Appr, FR, SubOp, View
with role_keys(role_key, idx) as (
  select * from unnest(array['super_admin','tender_manager','tender_coordinator','technical_team','operations_team',
    'finance_team','legal_team','approver','final_reviewer','submission_operator','viewer']) with ordinality
),
matrix(module_key, codes) as (values
  ('dashboard',          array['R','R','R','R','R','R','R','R','R','R','R']),
  ('tenders',            array['RCUD','RCU','RCU','R','R','R','R','R','R','R','R']),
  ('screening',          array['RCUD','RCU','RCU','RU','RU','R','RU','R','R','-','R']),
  ('feasibility',        array['RCUD','RCU','R','RCU','RCU','RCU','RCU','R','R','-','R']),
  ('risks',              array['RCUD','RCU','RC','RCU','RCU','RCU','RCU','R','R','-','R']),
  ('estimation',         array['RCUD','R','-','-','-','RCU','-','R','R','-','-']),
  ('approvals',          array['RCUD','RCU','RC','RC','RC','RC','RC','R','R','-','R']),
  ('approval_decisions', array['RU','-','-','-','-','-','-','RU','-','-','-']),
  ('checklist',          array['RCUD','RCU','RCU','RU','RU','RU','RU','R','R','R','R']),
  ('documents',          array['RCUD','RCU','RCU','RCU','RCU','RCU','RCU','R','R','RC','R']),
  ('document_reviews',   array['RU','RU','-','RU','RU','RU','RU','-','RU','-','-']),
  ('technical_bid',      array['RCUD','RCU','RCU','RCU','R','-','R','R','R','R','-']),
  ('financial_bid',      array['RCUD','R','-','-','-','RCU','-','R','R','R','-']),
  ('validation',         array['RCU','RCU','RC','R','R','R','R','R','RU','R','R']),
  ('final_review',       array['RU','R','-','-','-','-','-','-','RU','R','-']),
  ('submission',         array['RCU','R','-','-','-','-','-','-','R','RCU','R']),
  ('outcomes',           array['RCU','RCU','RC','R','R','R','R','R','R','RC','R']),
  ('tasks',              array['RCUD','RCUD','RCU','RCU','RCU','RCU','RCU','RU','RU','RU','R']),
  ('reports',            array['R','R','R','R','R','R','R','R','R','-','R']),
  ('users',              array['RCUD','R','-','-','-','-','-','-','-','-','-']),
  ('roles',              array['RCUD','-','-','-','-','-','-','-','-','-','-']),
  ('settings',           array['RCUD','R','-','-','-','-','-','-','-','-','-']),
  ('audit_logs',         array['R','R','-','-','-','-','-','-','-','-','-'])
)
insert into public.role_permission_defaults (role_key, permission_id)
select rk.role_key, p.id
from matrix m
cross join lateral unnest(m.codes) with ordinality as c(code, idx)
join role_keys rk on rk.idx = c.idx
join public.permissions p on p.module_key = m.module_key
  and position(upper(left(p.action, 1)) in c.code) > 0;

insert into public.role_permissions (role_id, permission_id)
select r.id, d.permission_id
from public.role_permission_defaults d join public.roles r on r.key = d.role_key and r.is_system;

-- ---------- identity & permission functions ----------
create or replace function public.current_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select organization_id from profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_super_admin(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_roles ur
    join roles r on r.id = ur.role_id and r.is_active and r.is_super_admin
    join profiles pr on pr.id = ur.user_id and pr.is_active
    where ur.user_id = p_user and ur.revoked_at is null)
$$;

create or replace function public.my_permission_grants()
returns table (module_key text, action text, data_scope text)
language sql stable security definer set search_path = public as $$
  select p.module_key, p.action, r.data_scope
  from user_roles ur
  join profiles pr on pr.id = ur.user_id and pr.is_active
  join roles r on r.id = ur.role_id and r.is_active and not r.is_super_admin
  join role_permissions rp on rp.role_id = r.id
  join permissions p on p.id = rp.permission_id
  where ur.user_id = auth.uid() and ur.revoked_at is null
  union
  select p.module_key, p.action, 'ALL_TENDERS'
  from permissions p
  where public.is_super_admin()
$$;

create or replace function public.has_permission(p_module text, p_action text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from my_permission_grants() g where g.module_key = p_module and g.action = p_action)
$$;

create or replace function public.get_my_permissions() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(module_key, actions), '{}'::jsonb)
  from (
    select module_key, jsonb_agg(distinct action) as actions
    from my_permission_grants() group by module_key
  ) t
$$;

create or replace function public.role_permissions_json(p_role_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(module_key, actions), '{}'::jsonb)
  from (
    select p.module_key, jsonb_agg(p.action order by p.action) as actions
    from role_permissions rp join permissions p on p.id = rp.permission_id
    where rp.role_id = p_role_id group by p.module_key
  ) t
$$;

create or replace function public.write_audit(
  p_org uuid, p_tender uuid, p_entity text, p_entity_id text, p_action text,
  p_old jsonb, p_new jsonb, p_reason text default null, p_version text default null, p_actor_label text default null
) returns void
language sql security definer set search_path = public as $$
  insert into audit_logs (organization_id, tender_id, entity_type, entity_id, action, old_data, new_data,
                          actor_id, actor_label, reason, related_version)
  values (p_org, p_tender, p_entity, p_entity_id, p_action, p_old, p_new,
          auth.uid(), coalesce(p_actor_label, auth.uid()::text, 'system'), p_reason, p_version)
$$;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_tender uuid := case when tg_table_name = 'tenders' then (v_row->>'id')::uuid else (v_row->>'tender_id')::uuid end;
begin
  perform write_audit(
    (v_row->>'organization_id')::uuid, v_tender, tg_table_name, v_row->>'id', lower(tg_op),
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return null;
end $$;

create or replace function public.require_permission(p_module text, p_action text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not has_permission(p_module, p_action) then
    raise exception 'Permission denied: %:%', p_module, p_action using errcode = '42501';
  end if;
end $$;

create or replace function public.require_reason(p_reason text) returns void
language plpgsql immutable as $$
begin
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
end $$;

-- Applies a permissions JSON to a role after validation. Internal.
create or replace function public._apply_role_permissions(p_role_id uuid, p_permissions jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_module text;
  v_action text;
  v_perm uuid;
  v_ids uuid[] := '{}';
begin
  if jsonb_typeof(p_permissions) <> 'object' then
    raise exception 'Permissions must be an object of module -> actions';
  end if;
  for v_module in select jsonb_object_keys(p_permissions) loop
    if exists (select 1 from jsonb_array_elements_text(p_permissions->v_module) a where a <> 'read')
       and not (p_permissions->v_module) ? 'read' then
      raise exception 'Module % grants write actions without read', v_module;
    end if;
    for v_action in select jsonb_array_elements_text(p_permissions->v_module) loop
      select id into v_perm from permissions where module_key = v_module and action = v_action;
      if v_perm is null then
        raise exception 'Invalid permission %:%', v_module, v_action;
      end if;
      if not is_super_admin() and not has_permission(v_module, v_action) then
        raise exception 'Cannot grant %:% — you do not hold it', v_module, v_action using errcode = '42501';
      end if;
      v_ids := v_ids || v_perm;
    end loop;
  end loop;
  delete from role_permissions where role_id = p_role_id;
  insert into role_permissions (role_id, permission_id) select p_role_id, unnest(v_ids) on conflict do nothing;
end $$;
revoke execute on function public._apply_role_permissions(uuid, jsonb) from public, anon, authenticated;

create or replace function public._get_role_for_edit(p_role_id uuid) returns public.roles
language plpgsql stable security definer set search_path = public as $$
declare v_role roles;
begin
  select * into v_role from roles where id = p_role_id
    and (organization_id is null or organization_id = current_org_id());
  if v_role.id is null then raise exception 'Role not found'; end if;
  return v_role;
end $$;
revoke execute on function public._get_role_for_edit(uuid) from public, anon, authenticated;

-- ---------- role management RPCs ----------
create or replace function public.upsert_role(
  p_id uuid, p_key text, p_name text, p_description text, p_data_scope text,
  p_is_active boolean, p_permissions jsonb, p_reason text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_role roles;
  v_old jsonb;
  v_id uuid;
begin
  perform require_reason(p_reason);
  if p_id is null then
    perform require_permission('roles', 'create');
    insert into roles (organization_id, key, name, description, data_scope, is_active, created_by, updated_by)
    values (current_org_id(), p_key, p_name, coalesce(p_description, ''), p_data_scope, coalesce(p_is_active, true), auth.uid(), auth.uid())
    returning id into v_id;
    perform _apply_role_permissions(v_id, p_permissions);
    perform write_audit(current_org_id(), null, 'roles', v_id::text, 'create', null,
      jsonb_build_object('key', p_key, 'name', p_name, 'data_scope', p_data_scope, 'permissions', role_permissions_json(v_id)), p_reason);
    return v_id;
  end if;

  perform require_permission('roles', 'update');
  v_role := _get_role_for_edit(p_id);
  v_old := to_jsonb(v_role) || jsonb_build_object('permissions', role_permissions_json(p_id));

  if v_role.is_super_admin then
    update roles set name = p_name, description = coalesce(p_description, ''), updated_by = auth.uid() where id = p_id;
  else
    if v_role.is_system and p_key is distinct from v_role.key then
      raise exception 'System role key cannot change';
    end if;
    if v_role.is_system and p_is_active is false then
      raise exception 'System roles cannot be deactivated';
    end if;
    update roles set key = p_key, name = p_name, description = coalesce(p_description, ''),
      data_scope = p_data_scope, is_active = coalesce(p_is_active, is_active), updated_by = auth.uid()
    where id = p_id;
    if p_permissions is not null then
      perform _apply_role_permissions(p_id, p_permissions);
    end if;
  end if;

  perform write_audit(current_org_id(), null, 'roles', p_id::text, 'update', v_old,
    (select to_jsonb(r) from roles r where id = p_id) || jsonb_build_object('permissions', role_permissions_json(p_id)), p_reason);
  return p_id;
end $$;

create or replace function public.reset_role_to_default(p_role_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_role roles; v_old jsonb;
begin
  perform require_reason(p_reason);
  perform require_permission('roles', 'update');
  v_role := _get_role_for_edit(p_role_id);
  if not v_role.is_system or v_role.is_super_admin then
    raise exception 'Only editable system roles can be reset';
  end if;
  v_old := role_permissions_json(p_role_id);
  delete from role_permissions where role_id = p_role_id;
  insert into role_permissions (role_id, permission_id)
    select p_role_id, permission_id from role_permission_defaults where role_key = v_role.key;
  perform write_audit(current_org_id(), null, 'roles', p_role_id::text, 'reset_to_default',
    jsonb_build_object('permissions', v_old), jsonb_build_object('permissions', role_permissions_json(p_role_id)), p_reason);
end $$;

create or replace function public.delete_role(p_role_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_role roles;
begin
  perform require_reason(p_reason);
  perform require_permission('roles', 'delete');
  v_role := _get_role_for_edit(p_role_id);
  if v_role.is_system then raise exception 'System roles cannot be deleted'; end if;
  if exists (select 1 from user_roles where role_id = p_role_id) then
    raise exception 'Role has been assigned before; deactivate it instead';
  end if;
  perform write_audit(current_org_id(), null, 'roles', p_role_id::text, 'delete',
    to_jsonb(v_role) || jsonb_build_object('permissions', role_permissions_json(p_role_id)), null, p_reason);
  delete from roles where id = p_role_id;
end $$;

-- ---------- user management RPCs ----------
create or replace function public._other_active_super_admins(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(distinct ur.user_id)::int from user_roles ur
  join roles r on r.id = ur.role_id and r.is_super_admin and r.is_active
  join profiles p on p.id = ur.user_id and p.is_active
  where ur.revoked_at is null and ur.user_id <> p_user and p.organization_id = current_org_id()
$$;
revoke execute on function public._other_active_super_admins(uuid) from public, anon, authenticated;

create or replace function public.assign_user_role(p_user_id uuid, p_role_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_role roles; v_missing text;
begin
  perform require_reason(p_reason);
  perform require_permission('users', 'update');
  if p_user_id = auth.uid() then raise exception 'You cannot change your own roles' using errcode = '42501'; end if;
  if not exists (select 1 from profiles where id = p_user_id and organization_id = current_org_id()) then
    raise exception 'User not found';
  end if;
  v_role := _get_role_for_edit(p_role_id);
  if not v_role.is_active then raise exception 'Role is inactive'; end if;
  if v_role.is_super_admin and not is_super_admin() then
    raise exception 'Only a Super Admin can assign Super Admin' using errcode = '42501';
  end if;
  if not is_super_admin() then
    select string_agg(p.key, ', ') into v_missing
    from role_permissions rp join permissions p on p.id = rp.permission_id
    where rp.role_id = p_role_id and not has_permission(p.module_key, p.action);
    if v_missing is not null then
      raise exception 'Cannot assign a role with permissions you do not hold: %', v_missing using errcode = '42501';
    end if;
  end if;
  insert into user_roles (user_id, role_id, organization_id, assigned_by)
  values (p_user_id, p_role_id, current_org_id(), auth.uid())
  on conflict (user_id, role_id) where revoked_at is null do nothing;
  perform write_audit(current_org_id(), null, 'user_roles', p_user_id::text, 'assign', null,
    jsonb_build_object('role_id', p_role_id, 'role_key', v_role.key), p_reason);
end $$;

create or replace function public.revoke_user_role(p_user_id uuid, p_role_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_role roles;
begin
  perform require_reason(p_reason);
  perform require_permission('users', 'update');
  if p_user_id = auth.uid() then raise exception 'You cannot change your own roles' using errcode = '42501'; end if;
  v_role := _get_role_for_edit(p_role_id);
  if v_role.is_super_admin then
    if not is_super_admin() then raise exception 'Only a Super Admin can remove Super Admin' using errcode = '42501'; end if;
    if _other_active_super_admins(p_user_id) = 0 then raise exception 'Cannot remove the last active Super Admin'; end if;
  end if;
  update user_roles set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = p_reason
  where user_id = p_user_id and role_id = p_role_id and revoked_at is null;
  perform write_audit(current_org_id(), null, 'user_roles', p_user_id::text, 'revoke',
    jsonb_build_object('role_id', p_role_id, 'role_key', v_role.key), null, p_reason);
end $$;

create or replace function public.set_user_active(p_user_id uuid, p_active boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_reason(p_reason);
  perform require_permission('users', 'update');
  if p_user_id = auth.uid() then raise exception 'You cannot deactivate yourself'; end if;
  if not exists (select 1 from profiles where id = p_user_id and organization_id = current_org_id()) then
    raise exception 'User not found';
  end if;
  if not p_active and is_super_admin(p_user_id) and _other_active_super_admins(p_user_id) = 0 then
    raise exception 'Cannot deactivate the last active Super Admin';
  end if;
  update profiles set is_active = p_active where id = p_user_id;
  perform write_audit(current_org_id(), null, 'profiles', p_user_id::text, case when p_active then 'activate' else 'deactivate' end,
    null, jsonb_build_object('is_active', p_active), p_reason);
end $$;

create or replace function public.update_profile(p_user_id uuid, p_full_name text, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user_id <> auth.uid() then perform require_permission('users', 'update'); end if;
  update profiles set full_name = p_full_name, phone = p_phone
  where id = p_user_id and organization_id = current_org_id();
end $$;

create or replace function public.complete_password_change() returns void
language sql security definer set search_path = public as $$
  update profiles set must_change_password = false where id = auth.uid()
$$;

-- Called by invite-user Edge Function (service role) after auth.admin.inviteUserByEmail.
create or replace function public.create_invited_profile(
  p_inviter uuid, p_user_id uuid, p_email text, p_full_name text, p_role_ids uuid[]
) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select organization_id into v_org from profiles where id = p_inviter and is_active;
  if v_org is null then raise exception 'Inviter not found'; end if;
  insert into profiles (id, organization_id, email, full_name, must_change_password)
  values (p_user_id, v_org, lower(p_email), coalesce(p_full_name, ''), true)
  on conflict (id) do nothing;
  insert into user_roles (user_id, role_id, organization_id, assigned_by)
  select p_user_id, r, v_org, p_inviter from unnest(p_role_ids) r
  on conflict (user_id, role_id) where revoked_at is null do nothing;
  insert into audit_logs (organization_id, entity_type, entity_id, action, new_data, actor_id, actor_label)
  values (v_org, 'profiles', p_user_id::text, 'invite',
    jsonb_build_object('email', p_email, 'role_ids', p_role_ids), p_inviter, p_inviter::text);
end $$;
revoke execute on function public.create_invited_profile(uuid, uuid, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.create_invited_profile(uuid, uuid, text, text, uuid[]) to service_role;

-- Checks whether p_inviter may grant all p_role_ids (used by invite-user).
create or replace function public.can_inviter_grant_roles(p_inviter uuid, p_role_ids uuid[]) returns boolean
language sql stable security definer set search_path = public as $$
  with inviter_perms as (
    select p.id from user_roles ur
    join roles r on r.id = ur.role_id and r.is_active
    join role_permissions rp on rp.role_id = r.id
    join permissions p on p.id = rp.permission_id
    where ur.user_id = p_inviter and ur.revoked_at is null
  ),
  inviter_is_sa as (select public.is_super_admin(p_inviter) as v),
  inviter_can_invite as (
    select (select v from inviter_is_sa) or exists (
      select 1 from user_roles ur join roles r on r.id = ur.role_id and r.is_active
      join role_permissions rp on rp.role_id = r.id join permissions p on p.id = rp.permission_id
      where ur.user_id = p_inviter and ur.revoked_at is null and p.key = 'users:create') as v
  )
  select (select v from inviter_can_invite)
    and ((select v from inviter_is_sa) or (
      not exists (select 1 from roles where id = any(p_role_ids) and is_super_admin)
      and not exists (
        select 1 from role_permissions rp where rp.role_id = any(p_role_ids)
          and rp.permission_id not in (select id from inviter_perms))))
$$;
revoke execute on function public.can_inviter_grant_roles(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.can_inviter_grant_roles(uuid, uuid[]) to service_role;

-- ---------- teams ----------
create or replace function public.upsert_team(p_id uuid, p_name text, p_description text, p_member_ids uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id;
begin
  perform require_permission('users', 'update');
  if v_id is null then
    insert into teams (organization_id, name, description) values (current_org_id(), p_name, coalesce(p_description, ''))
    returning id into v_id;
  else
    update teams set name = p_name, description = coalesce(p_description, '')
    where id = v_id and organization_id = current_org_id();
  end if;
  delete from team_members where team_id = v_id;
  insert into team_members (team_id, user_id)
    select v_id, m from unnest(coalesce(p_member_ids, '{}')) m
    where exists (select 1 from profiles where id = m and organization_id = current_org_id());
  perform write_audit(current_org_id(), null, 'teams', v_id::text, 'upsert', null,
    jsonb_build_object('name', p_name, 'members', p_member_ids));
  return v_id;
end $$;

-- ---------- bootstrap (service role only) ----------
create or replace function public.bootstrap_super_admin(
  p_user_id uuid, p_email text, p_full_name text, p_org_name text, p_timezone text, p_is_new_user boolean
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_role uuid;
  v_had_role boolean;
begin
  select id into v_role from roles where key = 'super_admin' and is_system;
  if v_role is null then raise exception 'super_admin role missing: run migrations first'; end if;

  select id into v_org from organizations order by created_at limit 1;
  if v_org is null then
    insert into organizations (name, timezone) values (p_org_name, coalesce(p_timezone, 'Asia/Kolkata')) returning id into v_org;
  end if;

  insert into profiles (id, organization_id, email, full_name, must_change_password)
  values (p_user_id, v_org, lower(p_email), coalesce(p_full_name, ''), p_is_new_user)
  on conflict (id) do update set is_active = true;

  select exists (select 1 from user_roles where user_id = p_user_id and role_id = v_role and revoked_at is null) into v_had_role;
  if not v_had_role then
    insert into user_roles (user_id, role_id, organization_id) values (p_user_id, v_role, v_org);
  end if;

  if p_is_new_user or not v_had_role then
    perform write_audit(v_org, null, 'profiles', p_user_id::text, 'bootstrap_super_admin', null,
      jsonb_build_object('email', lower(p_email), 'new_user', p_is_new_user), null, null, 'system:bootstrap');
    return 'created';
  end if;
  return 'already_exists';
end $$;
revoke execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) to service_role;

revoke execute on function public.write_audit(uuid, uuid, text, text, text, jsonb, jsonb, text, text, text) from public, anon, authenticated;
revoke execute on function public.audit_row() from public, anon, authenticated;

-- ---------- RLS ----------
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.modules enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.role_permission_defaults enable row level security;
alter table public.user_roles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notifications enable row level security;

create policy org_select on public.organizations for select to authenticated using (id = (select current_org_id()));
create policy org_update on public.organizations for update to authenticated
  using (id = (select current_org_id()) and (select has_permission('settings','update')))
  with check (id = (select current_org_id()));

create policy profiles_select on public.profiles for select to authenticated
  using (organization_id = (select current_org_id()) or id = auth.uid());

create policy modules_select on public.modules for select to authenticated using (true);
create policy permissions_select on public.permissions for select to authenticated using (true);

create policy roles_select on public.roles for select to authenticated
  using ((organization_id is null or organization_id = (select current_org_id()))
    and ((select has_permission('roles','read')) or (select has_permission('users','read'))));
create policy role_permissions_select on public.role_permissions for select to authenticated
  using ((select has_permission('roles','read')) or (select has_permission('users','read')));
create policy role_defaults_select on public.role_permission_defaults for select to authenticated
  using ((select has_permission('roles','read')));

create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = auth.uid() or (organization_id = (select current_org_id())
    and ((select has_permission('users','read')) or (select has_permission('roles','read')))));

create policy teams_select on public.teams for select to authenticated using (organization_id = (select current_org_id()));
create policy team_members_select on public.team_members for select to authenticated
  using (exists (select 1 from teams t where t.id = team_id and t.organization_id = (select current_org_id())));

-- Writes only through security-definer functions; direct DML is refused, not silently filtered.
revoke insert, update, delete on public.organizations, public.profiles, public.modules, public.permissions,
  public.roles, public.role_permissions, public.role_permission_defaults, public.user_roles,
  public.teams, public.team_members, public.audit_logs, public.notifications from anon, authenticated;
grant update (name, timezone, default_currency, allow_self_approval, strict_final_review_independence, tender_number_prefix)
  on public.organizations to authenticated;

create policy audit_select on public.audit_logs for select to authenticated
  using (organization_id = (select current_org_id()) and (select has_permission('audit_logs','read')));

create policy notifications_select on public.notifications for select to authenticated using (recipient_id = auth.uid());

create or replace function public.mark_notifications_read(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now()
  where recipient_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids))
$$;

create or replace function public.notify(
  p_recipient uuid, p_tender uuid, p_event text, p_title text, p_message text, p_link text, p_dedupe text default null
) returns void
language sql security definer set search_path = public as $$
  insert into notifications (organization_id, recipient_id, tender_id, event_type, title, message, link, dedupe_key)
  select organization_id, p_recipient, p_tender, p_event, p_title, coalesce(p_message, ''), p_link, p_dedupe
  from profiles where id = p_recipient and is_active
  on conflict (recipient_id, dedupe_key) where dedupe_key is not null do nothing
$$;
revoke execute on function public.notify(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
