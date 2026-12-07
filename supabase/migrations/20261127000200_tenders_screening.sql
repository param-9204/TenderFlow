-- Phase 2: tenders, stages, status engine, assignments, documents (S3 metadata), requirements, screening, tasks, comments.

-- ---------- RLS/audit helpers reused by later migrations ----------
create or replace function public._attach_audit(p_table text) returns void
language plpgsql as $$
begin
  execute format('create trigger trg_%s_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', p_table, p_table);
end $$;

create or replace function public._attach_updated_at(p_table text) returns void
language plpgsql as $$
begin
  execute format('create trigger trg_%s_updated before update on public.%I for each row execute function public.set_updated_at()', p_table, p_table);
end $$;

-- Rows never move between tenders or organizations.
create or replace function public.lock_parent_keys() returns trigger
language plpgsql as $$
begin
  if new.tender_id is distinct from old.tender_id or new.organization_id is distinct from old.organization_id then
    raise exception 'tender_id and organization_id cannot change' using errcode = '42501';
  end if;
  return new;
end $$;

-- Standard tender-child RLS: read/create/update/delete map to module actions within tender scope.
-- p_mode: 'rw' (direct CRUD), 'ru' (no direct insert/delete), 'r' (read only; writes via functions).
create or replace function public._apply_tender_rls(p_table text, p_module text, p_mode text default 'rw') returns void
language plpgsql as $$
begin
  execute format('alter table public.%I enable row level security', p_table);
  execute format('create policy %I on public.%I for select to authenticated using (public.has_tender_permission(tender_id, %L, ''read''))',
    p_table || '_select', p_table, p_module);
  if p_mode in ('rw', 'ru') then
    execute format('create policy %I on public.%I for update to authenticated using (public.has_tender_permission(tender_id, %L, ''update'')) with check (public.has_tender_permission(tender_id, %L, ''update''))',
      p_table || '_update', p_table, p_module, p_module);
    execute format('create trigger trg_%s_lock_parent before update on public.%I for each row execute function public.lock_parent_keys()', p_table, p_table);
  end if;
  if p_mode = 'rw' then
    execute format('create policy %I on public.%I for insert to authenticated with check (public.has_tender_permission(tender_id, %L, ''create''))',
      p_table || '_insert', p_table, p_module);
    execute format('create policy %I on public.%I for delete to authenticated using (public.has_tender_permission(tender_id, %L, ''delete''))',
      p_table || '_delete', p_table, p_module);
  end if;
  if p_mode = 'ru' then
    execute format('revoke insert, delete on public.%I from anon, authenticated', p_table);
  elsif p_mode = 'r' then
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', p_table);
  end if;
  execute format('revoke all on public.%I from anon', p_table);
end $$;

-- Sets organization_id/created_by from the session for direct inserts.
-- Sets organization_id from the parent tender (never from client input) and created_by from the session.
create or replace function public.set_row_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_row jsonb := to_jsonb(new); v_patch jsonb := '{}';
begin
  if v_row ? 'tender_id' and v_row->>'tender_id' is not null then
    v_patch := v_patch || jsonb_build_object('organization_id', (select organization_id from tenders where id = (v_row->>'tender_id')::uuid));
  elsif v_row->>'organization_id' is null then
    v_patch := v_patch || jsonb_build_object('organization_id', current_org_id());
  end if;
  if v_row ? 'created_by' and v_row->>'created_by' is null then
    v_patch := v_patch || jsonb_build_object('created_by', auth.uid());
  end if;
  new := jsonb_populate_record(new, v_patch);
  return new;
end $$;

-- ---------- tenders ----------
create table public.tender_number_counters (
  organization_id uuid not null references public.organizations(id),
  year int not null,
  last_value int not null default 0,
  primary key (organization_id, year)
);

create table public.tenders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  internal_number text not null,
  title text not null,
  buyer_name text not null,
  buyer_department text,
  buyer_reference text,
  category text not null check (category in ('WORKS','GOODS','SERVICES','CONSULTANCY','MAINTENANCE','SUPPLY','OTHER')),
  source_type text not null check (source_type in ('GOV_PORTAL','GEM','EPROCUREMENT','WEBSITE','EMAIL','NEWSPAPER','REFERRAL','OTHER')),
  portal_name text,
  portal_url text,
  state text,
  city text,
  location text,
  publication_date date,
  document_download_date date,
  prebid_meeting_at timestamptz,
  clarification_deadline_at timestamptz,
  submission_deadline_at timestamptz,
  bid_opening_at timestamptz,
  timezone text not null default 'Asia/Kolkata',
  currency char(3) not null default 'INR',
  estimated_value numeric(18,2) check (estimated_value >= 0),
  emd_amount numeric(18,2) check (emd_amount >= 0),
  emd_type text,
  tender_fee numeric(18,2) check (tender_fee >= 0),
  performance_security text,
  bid_validity_days int check (bid_validity_days > 0),
  completion_period text,
  contact_name text,
  contact_email text,
  contact_phone text,
  manager_id uuid references public.profiles(id),
  priority text not null default 'MEDIUM' check (priority in ('LOW','MEDIUM','HIGH','CRITICAL')),
  notes text,
  no_source_documents_reason text,
  overall_status text not null default 'DRAFT',
  current_stage text not null default 'INTAKE',
  hold_return_status text,
  hold_reason text,
  hold_owner_id uuid references public.profiles(id),
  hold_review_date date,
  last_status_change_at timestamptz not null default now(),
  is_demo boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  unique (organization_id, internal_number),
  constraint chk_overall_status check (overall_status in ('DRAFT','RECEIVED','SCREENING','FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS',
    'PENDING_APPROVAL','APPROVED_FOR_BID','DOCUMENT_PREPARATION','BID_PREPARATION','PRE_SUBMISSION_VALIDATION','FINAL_REVIEW',
    'READY_TO_SUBMIT','SUBMISSION_IN_PROGRESS','SUBMITTED','POST_SUBMISSION_TRACKING','AWARDED','NOT_AWARDED','NO_BID',
    'ON_HOLD','CANCELLED','CLOSED')),
  constraint chk_hold check (overall_status <> 'ON_HOLD' or (hold_reason is not null and hold_owner_id is not null and hold_review_date is not null and hold_return_status is not null))
);
create index idx_tenders_org_status on public.tenders(organization_id, overall_status);
create index idx_tenders_deadline on public.tenders(organization_id, submission_deadline_at);
create index idx_tenders_manager on public.tenders(manager_id);
create index idx_tenders_buyer_ref on public.tenders(organization_id, lower(buyer_reference));
create index idx_tenders_search on public.tenders using gin (to_tsvector('simple', coalesce(internal_number,'') || ' ' || title || ' ' || buyer_name || ' ' || coalesce(buyer_reference,'')));
select public._attach_updated_at('tenders');

create table public.tender_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  user_id uuid references public.profiles(id),
  team_id uuid references public.teams(id),
  assignment_role text not null default 'MEMBER',
  assigned_by uuid references public.profiles(id),
  assigned_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles(id),
  constraint chk_assignment_target check ((user_id is null) <> (team_id is null))
);
create index idx_assign_tender on public.tender_assignments(tender_id) where removed_at is null;
create index idx_assign_user on public.tender_assignments(user_id) where removed_at is null;

create table public.tender_stage_instances (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  stage_key text not null check (stage_key in ('INTAKE','SCREENING','FEASIBILITY','ESTIMATION','APPROVAL','DOCUMENTS',
    'BID_PREPARATION','VALIDATION','FINAL_REVIEW','SUBMISSION','POST_SUBMISSION')),
  sort_order int not null,
  status text not null default 'NOT_STARTED' check (status in ('NOT_STARTED','IN_PROGRESS','WAITING_FOR_INFORMATION','PENDING_REVIEW',
    'PENDING_APPROVAL','APPROVED','REVISION_REQUIRED','BLOCKED','COMPLETED','SKIPPED_WITH_APPROVAL','REJECTED')),
  owner_id uuid references public.profiles(id),
  started_at timestamptz,
  due_at timestamptz,
  completed_at timestamptz,
  blocked_reason text,
  updated_at timestamptz not null default now(),
  unique (tender_id, stage_key)
);
select public._attach_updated_at('tender_stage_instances');

create table public.tender_status_history (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  scope text not null check (scope in ('OVERALL','STAGE')),
  stage_key text,
  from_status text,
  to_status text not null,
  reason text,
  related_entity text,
  related_id uuid,
  related_version text,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index idx_status_history_tender on public.tender_status_history(tender_id, created_at desc);

create table public.tender_status_transitions (
  from_status text not null,
  to_status text not null,
  primary key (from_status, to_status)
);
insert into public.tender_status_transitions values
  ('DRAFT','RECEIVED'), ('RECEIVED','SCREENING'),
  ('SCREENING','FEASIBILITY_REVIEW'), ('SCREENING','NO_BID'),
  ('FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS'), ('FEASIBILITY_REVIEW','NO_BID'),
  ('ESTIMATION_IN_PROGRESS','PENDING_APPROVAL'),
  ('PENDING_APPROVAL','APPROVED_FOR_BID'), ('PENDING_APPROVAL','ESTIMATION_IN_PROGRESS'), ('PENDING_APPROVAL','NO_BID'),
  ('APPROVED_FOR_BID','DOCUMENT_PREPARATION'),
  ('DOCUMENT_PREPARATION','BID_PREPARATION'),
  ('BID_PREPARATION','PRE_SUBMISSION_VALIDATION'), ('BID_PREPARATION','DOCUMENT_PREPARATION'),
  ('PRE_SUBMISSION_VALIDATION','FINAL_REVIEW'), ('PRE_SUBMISSION_VALIDATION','BID_PREPARATION'),
  ('FINAL_REVIEW','READY_TO_SUBMIT'), ('FINAL_REVIEW','BID_PREPARATION'), ('FINAL_REVIEW','NO_BID'),
  ('READY_TO_SUBMIT','SUBMISSION_IN_PROGRESS'), ('READY_TO_SUBMIT','BID_PREPARATION'),
  ('SUBMISSION_IN_PROGRESS','SUBMITTED'), ('SUBMISSION_IN_PROGRESS','READY_TO_SUBMIT'),
  ('SUBMITTED','POST_SUBMISSION_TRACKING'),
  ('POST_SUBMISSION_TRACKING','AWARDED'), ('POST_SUBMISSION_TRACKING','NOT_AWARDED'),
  ('AWARDED','CLOSED'), ('NOT_AWARDED','CLOSED'), ('NO_BID','CLOSED'), ('CANCELLED','CLOSED');

create table public.tender_deadlines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  deadline_kind text not null check (deadline_kind in ('SUBMISSION','CLARIFICATION','PREBID','BID_OPENING')),
  previous_at timestamptz,
  new_at timestamptz,
  source text not null,
  reason text not null,
  evidence_document_id uuid,
  changed_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ---------- documents (metadata; bytes in S3/MinIO) ----------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  module_key text not null default 'documents' check (module_key in ('documents','technical_bid','financial_bid','submission','outcomes','estimation','approvals')),
  category text not null,
  title text not null,
  current_version_id uuid,
  review_status text not null default 'NOT_REVIEWED' check (review_status in ('NOT_REVIEWED','UNDER_REVIEW','ACCEPTED','REJECTED','REVISION_REQUIRED')),
  expiry_date date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index idx_documents_tender on public.documents(tender_id);
select public._attach_updated_at('documents');

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  version_no int not null,
  object_key text not null unique,
  original_filename text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  sha256 text,
  etag text,
  s3_version_id text,
  upload_status text not null default 'PENDING' check (upload_status in ('PENDING','UPLOADED','FAILED')),
  uploaded_by uuid not null references public.profiles(id),
  uploaded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (document_id, version_no)
);
create index idx_docver_pending on public.document_versions(created_at) where upload_status = 'PENDING';
alter table public.documents add constraint fk_documents_current_version
  foreign key (current_version_id) references public.document_versions(id) deferrable initially deferred;
alter table public.tender_deadlines add constraint fk_deadline_evidence
  foreign key (evidence_document_id) references public.documents(id);

-- ---------- requirements & screening ----------
create table public.tender_requirements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  title text not null,
  description text,
  category text not null,
  clause_ref text,
  is_mandatory boolean not null default true,
  evaluation_method text,
  assessment text,
  evidence_required text,
  responsible_team_id uuid references public.teams(id),
  risk_note text,
  clarification_needed boolean not null default false,
  reviewer_comments text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index idx_requirements_tender on public.tender_requirements(tender_id);
select public._attach_updated_at('tender_requirements');

create table public.screening_decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  decision text not null check (decision in ('PROCEED_TO_FEASIBILITY','NEED_CLARIFICATION','HOLD','NO_BID')),
  reason text,
  notes text,
  hold_owner_id uuid references public.profiles(id),
  hold_review_date date,
  decided_by uuid not null references public.profiles(id),
  decided_at timestamptz not null default now(),
  constraint chk_no_bid_reason check (decision <> 'NO_BID' or coalesce(btrim(reason), '') <> ''),
  constraint chk_hold_fields check (decision <> 'HOLD' or (hold_owner_id is not null and hold_review_date is not null))
);

-- ---------- tasks & comments ----------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  stage_key text,
  title text not null,
  description text,
  assignee_id uuid references public.profiles(id),
  team_id uuid references public.teams(id),
  priority text not null default 'MEDIUM' check (priority in ('LOW','MEDIUM','HIGH','CRITICAL')),
  start_date date,
  due_date date,
  status text not null default 'TODO' check (status in ('TODO','IN_PROGRESS','WAITING','COMPLETED','CANCELLED')),
  depends_on_task_id uuid references public.tasks(id),
  related_entity text,
  related_id uuid,
  completion_note text,
  completed_by uuid references public.profiles(id),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index idx_tasks_assignee on public.tasks(assignee_id, status);
create index idx_tasks_tender on public.tasks(tender_id);
create index idx_tasks_due on public.tasks(organization_id, due_date) where status not in ('COMPLETED','CANCELLED');
select public._attach_updated_at('tasks');

create table public.task_assignment_history (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  tender_id uuid not null,
  from_assignee uuid,
  to_assignee uuid,
  changed_by uuid,
  created_at timestamptz not null default now()
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  entity_type text not null,
  entity_id uuid,
  body text not null check (length(btrim(body)) > 0),
  author_id uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);
create index idx_comments_entity on public.comments(tender_id, entity_type, entity_id);

-- ---------- access functions ----------
create or replace function public.is_tender_assigned(p_tender_id uuid, p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenders t where t.id = p_tender_id and (t.manager_id = p_user or t.created_by = p_user or t.hold_owner_id = p_user))
    or exists (select 1 from tender_assignments a where a.tender_id = p_tender_id and a.removed_at is null
               and (a.user_id = p_user or a.team_id in (select team_id from team_members where user_id = p_user)))
    or exists (select 1 from tasks k where k.tender_id = p_tender_id and k.assignee_id = p_user)
    or exists (select 1 from tender_stage_instances s where s.tender_id = p_tender_id and s.owner_id = p_user)
$$;

create or replace function public.has_tender_permission(p_tender_id uuid, p_module text, p_action text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from my_permission_grants() g
    join tenders t on t.id = p_tender_id and t.organization_id = current_org_id()
    where g.module_key = p_module and g.action = p_action
      and (g.data_scope = 'ALL_TENDERS' or is_tender_assigned(p_tender_id))
  )
$$;

create or replace function public.require_tender_permission(p_tender_id uuid, p_module text, p_action text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not has_tender_permission(p_tender_id, p_module, p_action) then
    raise exception 'Permission denied: %:% on this tender', p_module, p_action using errcode = '42501';
  end if;
end $$;

-- Maps audit entity types to the module that governs reading them (financial history stays restricted).
create or replace function public.audit_entity_module(p_entity text) returns text
language sql immutable as $$
  select case
    when p_entity in ('estimates','estimate_versions','estimate_items','estimate_cost_heads','quotation_terms') then 'estimation'
    when p_entity in ('financial_bid_items') then 'financial_bid'
    when p_entity in ('approval_requests','approval_decisions') then 'approvals'
    when p_entity in ('risk_register') then 'risks'
    when p_entity in ('feasibility_assessments','feasibility_section_reviews','feasibility_conditions') then 'feasibility'
    when p_entity in ('tender_requirements','screening_decisions') then 'screening'
    when p_entity in ('submission_attempts','submission_files') then 'submission'
    when p_entity in ('final_reviews') then 'final_review'
    else 'tenders'
  end
$$;

create policy audit_select_tender on public.audit_logs for select to authenticated
  using (tender_id is not null and public.has_tender_permission(tender_id, public.audit_entity_module(entity_type), 'read'));

-- ---------- status engine ----------
create or replace function public._set_stage(
  p_tender_id uuid, p_stage text, p_status text, p_reason text default null,
  p_related_entity text default null, p_related_id uuid default null, p_version text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_old text; v_org uuid;
begin
  select status, organization_id into v_old, v_org from tender_stage_instances where tender_id = p_tender_id and stage_key = p_stage for update;
  if v_old is null then raise exception 'Stage % not found', p_stage; end if;
  if v_old = p_status then return; end if;
  update tender_stage_instances set status = p_status,
    started_at = coalesce(started_at, case when p_status <> 'NOT_STARTED' then now() end),
    completed_at = case when p_status in ('COMPLETED','SKIPPED_WITH_APPROVAL') then now() else null end,
    blocked_reason = case when p_status = 'BLOCKED' then p_reason else null end
  where tender_id = p_tender_id and stage_key = p_stage;
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason, related_entity, related_id, related_version, actor_id)
  values (v_org, p_tender_id, 'STAGE', p_stage, v_old, p_status, p_reason, p_related_entity, p_related_id, p_version, auth.uid());
end $$;

create or replace function public._transition(
  p_tender_id uuid, p_to text, p_reason text default null, p_stage text default null,
  p_related_entity text default null, p_related_id uuid default null, p_version text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders;
begin
  select * into v_t from tenders where id = p_tender_id for update;
  if v_t.id is null then raise exception 'Tender not found'; end if;
  if v_t.overall_status = p_to then return; end if;
  if v_t.overall_status = 'ON_HOLD' then raise exception 'Tender is on hold; resume it first'; end if;
  if not exists (select 1 from tender_status_transitions where from_status = v_t.overall_status and to_status = p_to) then
    raise exception 'Transition % -> % is not allowed', v_t.overall_status, p_to using errcode = '22023';
  end if;
  update tenders set overall_status = p_to, current_stage = coalesce(p_stage, current_stage), last_status_change_at = now(), updated_by = auth.uid()
  where id = p_tender_id;
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason, related_entity, related_id, related_version, actor_id)
  values (v_t.organization_id, p_tender_id, 'OVERALL', coalesce(p_stage, v_t.current_stage), v_t.overall_status, p_to, p_reason, p_related_entity, p_related_id, p_version, auth.uid());
end $$;

revoke execute on function public._set_stage(uuid, text, text, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function public._transition(uuid, text, text, text, text, uuid, text) from public, anon, authenticated;

create or replace function public._notify_tender(p_tender_id uuid, p_user uuid, p_event text, p_title text, p_message text, p_dedupe text default null) returns void
language sql security definer set search_path = public as $$
  select notify(p_user, p_tender_id, p_event, p_title, p_message, '/tenders/' || p_tender_id, p_dedupe)
  where p_user is not null and p_user is distinct from auth.uid()
$$;
revoke execute on function public._notify_tender(uuid, uuid, text, text, text, text) from public, anon, authenticated;

-- ---------- tender RPCs ----------
create or replace function public.next_tender_number(p_org uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_year int := extract(year from now() at time zone 'UTC'); v_n int; v_prefix text;
begin
  select tender_number_prefix into v_prefix from organizations where id = p_org;
  insert into tender_number_counters (organization_id, year, last_value) values (p_org, v_year, 1)
  on conflict (organization_id, year) do update set last_value = tender_number_counters.last_value + 1
  returning last_value into v_n;
  return format('%s-%s-%s', v_prefix, v_year, lpad(v_n::text, 4, '0'));
end $$;
revoke execute on function public.next_tender_number(uuid) from public, anon, authenticated;

create or replace function public.find_duplicate_tenders(p_buyer_reference text, p_exclude uuid default null)
returns table (id uuid, internal_number text, title text, buyer_name text)
language sql stable security definer set search_path = public as $$
  select t.id, t.internal_number, t.title, t.buyer_name from tenders t
  where t.organization_id = current_org_id() and coalesce(btrim(p_buyer_reference), '') <> ''
    and lower(t.buyer_reference) = lower(btrim(p_buyer_reference))
    and (p_exclude is null or t.id <> p_exclude) and t.archived_at is null
$$;

create or replace function public.create_tender(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := current_org_id(); v_id uuid; v_tz text;
begin
  perform require_permission('tenders', 'create');
  select timezone into v_tz from organizations where id = v_org;
  insert into tenders (organization_id, internal_number, title, buyer_name, buyer_department, buyer_reference, category, source_type,
    portal_name, portal_url, state, city, location, publication_date, document_download_date, prebid_meeting_at,
    clarification_deadline_at, submission_deadline_at, bid_opening_at, timezone, currency, estimated_value, emd_amount, emd_type,
    tender_fee, performance_security, bid_validity_days, completion_period, contact_name, contact_email, contact_phone,
    manager_id, priority, notes, is_demo, created_by, updated_by)
  values (v_org, next_tender_number(v_org), p->>'title', p->>'buyer_name', p->>'buyer_department', nullif(btrim(p->>'buyer_reference'), ''),
    p->>'category', p->>'source_type', p->>'portal_name', p->>'portal_url', p->>'state', p->>'city', p->>'location',
    (p->>'publication_date')::date, (p->>'document_download_date')::date, (p->>'prebid_meeting_at')::timestamptz,
    (p->>'clarification_deadline_at')::timestamptz, (p->>'submission_deadline_at')::timestamptz, (p->>'bid_opening_at')::timestamptz,
    coalesce(p->>'timezone', v_tz), coalesce(p->>'currency', 'INR'), (p->>'estimated_value')::numeric, (p->>'emd_amount')::numeric,
    p->>'emd_type', (p->>'tender_fee')::numeric, p->>'performance_security', (p->>'bid_validity_days')::int, p->>'completion_period',
    p->>'contact_name', p->>'contact_email', p->>'contact_phone', (p->>'manager_id')::uuid, coalesce(p->>'priority', 'MEDIUM'),
    p->>'notes', coalesce((p->>'is_demo')::boolean, false), auth.uid(), auth.uid())
  returning id into v_id;

  insert into tender_stage_instances (organization_id, tender_id, stage_key, sort_order)
  select v_org, v_id, s.key, s.ord from unnest(array['INTAKE','SCREENING','FEASIBILITY','ESTIMATION','APPROVAL','DOCUMENTS',
    'BID_PREPARATION','VALIDATION','FINAL_REVIEW','SUBMISSION','POST_SUBMISSION']) with ordinality as s(key, ord);
  perform _set_stage(v_id, 'INTAKE', 'IN_PROGRESS', 'Tender created');
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, to_status, reason, actor_id)
  values (v_org, v_id, 'OVERALL', 'INTAKE', 'DRAFT', 'Tender created', auth.uid());

  perform _notify_tender(v_id, (p->>'manager_id')::uuid, 'TENDER_ASSIGNED', 'Tender assigned to you', p->>'title', 'assign:' || v_id);
  return v_id;
end $$;

create or replace function public.complete_intake(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_missing text[] := '{}';
begin
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status <> 'DRAFT' then raise exception 'Intake already completed'; end if;
  if v_t.submission_deadline_at is null then v_missing := v_missing || 'submission deadline'; end if;
  if v_t.manager_id is null then v_missing := v_missing || 'tender manager'; end if;
  if coalesce(v_t.buyer_name, '') = '' then v_missing := v_missing || 'buyer'; end if;
  if coalesce(btrim(v_t.no_source_documents_reason), '') = '' and not exists (
    select 1 from documents d join document_versions v on v.id = d.current_version_id and v.upload_status = 'UPLOADED'
    where d.tender_id = p_tender_id and d.category = 'SOURCE') then
    v_missing := v_missing || 'source document or reason for absence';
  end if;
  if array_length(v_missing, 1) > 0 then
    raise exception 'Cannot complete intake. Missing: %', array_to_string(v_missing, ', ') using errcode = '22023';
  end if;

  perform _set_stage(p_tender_id, 'INTAKE', 'COMPLETED', 'Intake complete');
  perform _transition(p_tender_id, 'RECEIVED', 'Intake complete', 'SCREENING');
  insert into tasks (organization_id, tender_id, stage_key, title, assignee_id, priority, due_date, created_by)
  values (v_t.organization_id, p_tender_id, 'SCREENING', 'Initial screening: ' || v_t.title, v_t.manager_id, v_t.priority,
          least((v_t.submission_deadline_at at time zone v_t.timezone)::date, current_date + 3), auth.uid());
  perform _notify_tender(p_tender_id, v_t.manager_id, 'TASK_ASSIGNED', 'Screening task assigned', v_t.title);
end $$;

create or replace function public.start_screening(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_tender_permission(p_tender_id, 'screening', 'update');
  perform _set_stage(p_tender_id, 'SCREENING', 'IN_PROGRESS', 'Screening started');
  perform _transition(p_tender_id, 'SCREENING', 'Screening started', 'SCREENING');
end $$;

create or replace function public.hold_tender(p_tender_id uuid, p_reason text, p_owner uuid, p_review_date date) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  if p_owner is null or p_review_date is null then raise exception 'Hold requires an owner and review date'; end if;
  select * into v_t from tenders where id = p_tender_id for update;
  if v_t.overall_status in ('ON_HOLD','AWARDED','NOT_AWARDED','NO_BID','CANCELLED','CLOSED','DRAFT') then
    raise exception 'Cannot hold a tender in status %', v_t.overall_status;
  end if;
  update tenders set overall_status = 'ON_HOLD', hold_return_status = v_t.overall_status, hold_reason = p_reason,
    hold_owner_id = p_owner, hold_review_date = p_review_date, last_status_change_at = now() where id = p_tender_id;
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason, actor_id)
  values (v_t.organization_id, p_tender_id, 'OVERALL', v_t.current_stage, v_t.overall_status, 'ON_HOLD', p_reason, auth.uid());
  perform _notify_tender(p_tender_id, p_owner, 'TENDER_ON_HOLD', 'Tender on hold — you own the review', p_reason);
end $$;

create or replace function public.resume_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select * into v_t from tenders where id = p_tender_id for update;
  if v_t.overall_status <> 'ON_HOLD' then raise exception 'Tender is not on hold'; end if;
  update tenders set overall_status = v_t.hold_return_status, hold_return_status = null, hold_reason = null,
    hold_owner_id = null, hold_review_date = null, last_status_change_at = now() where id = p_tender_id;
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason, actor_id)
  values (v_t.organization_id, p_tender_id, 'OVERALL', v_t.current_stage, 'ON_HOLD', v_t.hold_return_status, p_reason, auth.uid());
end $$;

create or replace function public.cancel_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'delete');
  select * into v_t from tenders where id = p_tender_id for update;
  if v_t.overall_status in ('AWARDED','NOT_AWARDED','CANCELLED','CLOSED') then raise exception 'Tender already finalised'; end if;
  update tenders set overall_status = 'CANCELLED', last_status_change_at = now(), hold_return_status = null, hold_reason = null,
    hold_owner_id = null, hold_review_date = null where id = p_tender_id;
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason, actor_id)
  values (v_t.organization_id, p_tender_id, 'OVERALL', v_t.current_stage, v_t.overall_status, 'CANCELLED', p_reason, auth.uid());
end $$;

create or replace function public.close_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  perform _transition(p_tender_id, 'CLOSED', p_reason);
end $$;

create or replace function public.archive_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'delete');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('CLOSED','CANCELLED','NO_BID','DRAFT') then
    raise exception 'Only closed, cancelled, no-bid or draft tenders can be archived';
  end if;
  update tenders set archived_at = now() where id = p_tender_id;
  perform write_audit(current_org_id(), p_tender_id, 'tenders', p_tender_id::text, 'archive', null, null, p_reason);
end $$;

create or replace function public.extend_deadline(p_tender_id uuid, p_kind text, p_new_at timestamptz, p_source text, p_reason text, p_evidence_document_id uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_prev timestamptz; v_col text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  if coalesce(btrim(p_source), '') = '' then raise exception 'Source of the change is required'; end if;
  v_col := case p_kind when 'SUBMISSION' then 'submission_deadline_at' when 'CLARIFICATION' then 'clarification_deadline_at'
    when 'PREBID' then 'prebid_meeting_at' when 'BID_OPENING' then 'bid_opening_at' end;
  if v_col is null then raise exception 'Unknown deadline kind'; end if;
  select * into v_t from tenders where id = p_tender_id for update;
  perform set_config('tenderflow.deadline_change', 'on', true);
  execute format('select %I from tenders where id = $1', v_col) into v_prev using p_tender_id;
  insert into tender_deadlines (organization_id, tender_id, deadline_kind, previous_at, new_at, source, reason, evidence_document_id, changed_by)
  values (v_t.organization_id, p_tender_id, p_kind, v_prev, p_new_at, p_source, p_reason, p_evidence_document_id, auth.uid());
  execute format('update tenders set %I = $1 where id = $2', v_col) using p_new_at, p_tender_id;
  perform set_config('tenderflow.deadline_change', 'off', true);
end $$;

create or replace function public.set_tender_assignments(p_tender_id uuid, p_user_ids uuid[], p_team_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_new uuid;
begin
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select organization_id into v_org from tenders where id = p_tender_id;
  update tender_assignments set removed_at = now(), removed_by = auth.uid()
  where tender_id = p_tender_id and removed_at is null
    and not (coalesce(user_id = any(p_user_ids), false) or coalesce(team_id = any(p_team_ids), false));
  for v_new in select unnest(coalesce(p_user_ids, '{}')) except select user_id from tender_assignments where tender_id = p_tender_id and removed_at is null and user_id is not null loop
    insert into tender_assignments (organization_id, tender_id, user_id, assigned_by) values (v_org, p_tender_id, v_new, auth.uid());
    perform _notify_tender(p_tender_id, v_new, 'TENDER_ASSIGNED', 'You were added to a tender', null, 'assign:' || p_tender_id);
  end loop;
  insert into tender_assignments (organization_id, tender_id, team_id, assigned_by)
  select v_org, p_tender_id, t, auth.uid() from unnest(coalesce(p_team_ids, '{}')) t
  where not exists (select 1 from tender_assignments a where a.tender_id = p_tender_id and a.team_id = t and a.removed_at is null);
  perform write_audit(v_org, p_tender_id, 'tender_assignments', p_tender_id::text, 'set', null,
    jsonb_build_object('users', p_user_ids, 'teams', p_team_ids));
end $$;

-- ---------- screening ----------
create or replace function public.record_screening_decision(
  p_tender_id uuid, p_decision text, p_reason text, p_notes text, p_hold_owner uuid, p_hold_review_date date
) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_id uuid;
begin
  perform require_tender_permission(p_tender_id, 'screening', 'update');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('RECEIVED','SCREENING') then
    raise exception 'Screening decision not allowed in status %', v_t.overall_status;
  end if;
  if v_t.overall_status = 'RECEIVED' then perform start_screening(p_tender_id); end if;

  insert into screening_decisions (organization_id, tender_id, decision, reason, notes, hold_owner_id, hold_review_date, decided_by)
  values (v_t.organization_id, p_tender_id, p_decision, p_reason, p_notes, p_hold_owner, p_hold_review_date, auth.uid())
  returning id into v_id;

  case p_decision
    when 'PROCEED_TO_FEASIBILITY' then
      perform _set_stage(p_tender_id, 'SCREENING', 'COMPLETED', p_reason, 'screening_decisions', v_id);
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Screening passed');
      perform _transition(p_tender_id, 'FEASIBILITY_REVIEW', coalesce(p_reason, 'Proceed to feasibility'), 'FEASIBILITY', 'screening_decisions', v_id);
    when 'NEED_CLARIFICATION' then
      perform _set_stage(p_tender_id, 'SCREENING', 'WAITING_FOR_INFORMATION', p_reason, 'screening_decisions', v_id);
    when 'HOLD' then
      perform hold_tender(p_tender_id, coalesce(p_reason, 'Screening hold'), p_hold_owner, p_hold_review_date);
    when 'NO_BID' then
      perform _set_stage(p_tender_id, 'SCREENING', 'COMPLETED', p_reason, 'screening_decisions', v_id);
      perform _transition(p_tender_id, 'NO_BID', p_reason, 'SCREENING', 'screening_decisions', v_id);
  end case;
end $$;

-- ---------- documents ----------
create or replace function public.begin_document_upload(
  p_tender_id uuid, p_document_id uuid, p_module_key text, p_category text, p_title text,
  p_filename text, p_mime_type text, p_size_bytes bigint, p_max_bytes bigint
) returns table (version_id uuid, document_id uuid, object_key text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_doc documents;
  v_org uuid;
  v_version_no int;
  v_vid uuid := gen_random_uuid();
  v_allowed text[] := array['application/pdf','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','image/jpeg','image/png','application/zip',
    'application/x-zip-compressed','text/csv'];
begin
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > p_max_bytes then
    raise exception 'File size must be between 1 byte and % MB', p_max_bytes / 1048576 using errcode = '22023';
  end if;
  if not (p_mime_type = any(v_allowed)) then
    raise exception 'File type % is not allowed', p_mime_type using errcode = '22023';
  end if;

  if p_document_id is not null then
    select * into v_doc from documents where id = p_document_id;
    if v_doc.id is null then raise exception 'Document not found'; end if;
    if v_doc.archived_at is not null then raise exception 'Document is archived'; end if;
    perform require_tender_permission(v_doc.tender_id, v_doc.module_key, 'create');
  else
    perform require_tender_permission(p_tender_id, coalesce(p_module_key, 'documents'), 'create');
    select organization_id into v_org from tenders where id = p_tender_id;
    insert into documents (organization_id, tender_id, module_key, category, title, created_by)
    values (v_org, p_tender_id, coalesce(p_module_key, 'documents'), p_category, coalesce(nullif(btrim(p_title), ''), p_filename), auth.uid())
    returning * into v_doc;
  end if;

  select coalesce(max(version_no), 0) + 1 into v_version_no from document_versions where document_versions.document_id = v_doc.id;
  insert into document_versions (id, organization_id, tender_id, document_id, version_no, object_key, original_filename, mime_type, size_bytes, uploaded_by)
  values (v_vid, v_doc.organization_id, v_doc.tender_id, v_doc.id, v_version_no,
          format('%s/%s/%s/%s/%s', v_doc.organization_id, v_doc.tender_id, lower(v_doc.category), v_doc.id, v_vid),
          p_filename, p_mime_type, p_size_bytes, auth.uid());
  return query select v_vid, v_doc.id, format('%s/%s/%s/%s/%s', v_doc.organization_id, v_doc.tender_id, lower(v_doc.category), v_doc.id, v_vid);
end $$;

create or replace function public.get_pending_upload(p_version_id uuid) returns table (object_key text, mime_type text, size_bytes bigint)
language sql stable security definer set search_path = public as $$
  select v.object_key, v.mime_type, v.size_bytes from document_versions v
  where v.id = p_version_id and v.uploaded_by = auth.uid() and v.upload_status = 'PENDING'
$$;

create or replace function public.finalize_document_upload(p_version_id uuid, p_sha256 text, p_etag text, p_s3_version_id text, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare dv_row document_versions;
begin
  select * into dv_row from document_versions where id = p_version_id and uploaded_by = auth.uid() and upload_status = 'PENDING' for update;
  if dv_row.id is null then raise exception 'Pending upload not found'; end if;
  if not p_ok then
    update document_versions set upload_status = 'FAILED' where id = p_version_id;
    return;
  end if;
  update document_versions set upload_status = 'UPLOADED', sha256 = p_sha256, etag = p_etag, s3_version_id = p_s3_version_id, uploaded_at = now()
  where id = p_version_id;
  update documents set current_version_id = p_version_id,
    review_status = case when review_status = 'NOT_REVIEWED' then 'NOT_REVIEWED' else 'UNDER_REVIEW' end
  where id = dv_row.document_id;
  perform write_audit(dv_row.organization_id, dv_row.tender_id, 'document_versions', p_version_id::text, 'upload', null,
    jsonb_build_object('document_id', dv_row.document_id, 'version_no', dv_row.version_no, 'filename', dv_row.original_filename, 'sha256', p_sha256),
    null, dv_row.version_no::text);
end $$;

create or replace function public.authorize_document_downloads(p_version_ids uuid[])
returns table (version_id uuid, object_key text, filename text, mime_type text, allowed boolean)
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if array_length(p_version_ids, 1) > 50 then raise exception 'At most 50 files per request'; end if;
  for r in
    select v.id, v.object_key, v.original_filename, v.mime_type, v.tender_id, v.organization_id, d.module_key, v.upload_status
    from unnest(p_version_ids) ids(id)
    left join document_versions v on v.id = ids.id
    left join documents d on d.id = v.document_id
  loop
    if r.id is not null and r.upload_status = 'UPLOADED' and has_tender_permission(r.tender_id, r.module_key, 'read') then
      perform write_audit(r.organization_id, r.tender_id, 'document_versions', r.id::text, 'download', null, null);
      version_id := r.id; object_key := r.object_key; filename := r.original_filename; mime_type := r.mime_type; allowed := true;
    else
      version_id := r.id; object_key := null; filename := null; mime_type := null; allowed := false;
    end if;
    return next;
  end loop;
end $$;

-- Service role: stale pending uploads for cleanup.
create or replace function public.expire_pending_uploads(p_older_than interval default interval '24 hours')
returns table (version_id uuid, object_key text)
language sql security definer set search_path = public as $$
  update document_versions set upload_status = 'FAILED'
  where upload_status = 'PENDING' and created_at < now() - p_older_than
  returning id, object_key
$$;
revoke execute on function public.expire_pending_uploads(interval) from public, anon, authenticated;
grant execute on function public.expire_pending_uploads(interval) to service_role;

-- ---------- tasks triggers ----------
create or replace function public.tasks_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.organization_id := (select organization_id from tenders where id = new.tender_id);
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    if new.tender_id <> old.tender_id then raise exception 'A task cannot move to another tender'; end if;
    -- Assignees without tasks:update may only change status and completion note.
    if auth.uid() is not null and not has_tender_permission(old.tender_id, 'tasks', 'update') and (
         new.title is distinct from old.title or new.description is distinct from old.description
      or new.assignee_id is distinct from old.assignee_id or new.team_id is distinct from old.team_id
      or new.priority is distinct from old.priority or new.due_date is distinct from old.due_date
      or new.start_date is distinct from old.start_date or new.stage_key is distinct from old.stage_key
      or new.depends_on_task_id is distinct from old.depends_on_task_id) then
      raise exception 'Only status and completion note can be changed on your own task' using errcode = '42501';
    end if;
  end if;
  if new.status = 'COMPLETED' and (tg_op = 'INSERT' or old.status <> 'COMPLETED') then
    new.completed_by := auth.uid();
    new.completed_at := now();
  elsif new.status <> 'COMPLETED' then
    new.completed_by := null;
    new.completed_at := null;
  end if;
  if tg_op = 'UPDATE' and new.assignee_id is distinct from old.assignee_id then
    insert into task_assignment_history (task_id, tender_id, from_assignee, to_assignee, changed_by)
    values (new.id, new.tender_id, old.assignee_id, new.assignee_id, auth.uid());
    perform _notify_tender(new.tender_id, new.assignee_id, 'TASK_ASSIGNED', 'Task assigned: ' || new.title, null, 'task:' || new.id || ':' || coalesce(new.assignee_id::text, ''));
  elsif tg_op = 'INSERT' and new.assignee_id is not null then
    perform _notify_tender(new.tender_id, new.assignee_id, 'TASK_ASSIGNED', 'Task assigned: ' || new.title, null, 'task:' || new.id || ':' || new.assignee_id);
  end if;
  return new;
end $$;
create trigger trg_tasks_before before insert or update on public.tasks for each row execute function public.tasks_before_write();
create trigger trg_tasks_lock_parent before update on public.tasks for each row execute function public.lock_parent_keys();

-- ---------- list view ----------
create view public.tender_list_v with (security_invoker = true) as
select t.id, t.organization_id, t.internal_number, t.title, t.buyer_name, t.buyer_reference, t.category, t.city, t.state,
  t.estimated_value, t.currency, t.submission_deadline_at, t.timezone, t.overall_status, t.current_stage, t.manager_id,
  p.full_name as manager_name, t.priority, t.updated_at, t.created_at, t.is_demo, t.archived_at, t.last_status_change_at,
  s.status as current_stage_status
from public.tenders t
left join public.profiles p on p.id = t.manager_id
left join public.tender_stage_instances s on s.tender_id = t.id and s.stage_key = t.current_stage;

-- ---------- RLS ----------
alter table public.tenders enable row level security;
create policy tenders_select on public.tenders for select to authenticated
  using (public.has_tender_permission(id, 'tenders', 'read'));
create policy tenders_update on public.tenders for update to authenticated
  using (public.has_tender_permission(id, 'tenders', 'update')) with check (public.has_tender_permission(id, 'tenders', 'update'));
revoke insert, update, delete on public.tenders from anon, authenticated;
grant update (title, buyer_name, buyer_department, buyer_reference, category, source_type, portal_name, portal_url, state, city,
  location, publication_date, document_download_date, timezone, currency, estimated_value, emd_amount, emd_type, tender_fee,
  performance_security, bid_validity_days, completion_period, contact_name, contact_email, contact_phone, manager_id, priority,
  notes, no_source_documents_reason) on public.tenders to authenticated;
-- Deadlines change only through extend_deadline once intake is complete (trigger below).

create or replace function public.tenders_guard_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid();
  if old.overall_status <> 'DRAFT' and coalesce(current_setting('tenderflow.deadline_change', true), 'off') <> 'on' and (
       new.submission_deadline_at is distinct from old.submission_deadline_at
    or new.clarification_deadline_at is distinct from old.clarification_deadline_at
    or new.prebid_meeting_at is distinct from old.prebid_meeting_at
    or new.bid_opening_at is distinct from old.bid_opening_at) then
    raise exception 'Use the deadline change action so the original deadline is preserved';
  end if;
  if new.manager_id is distinct from old.manager_id and new.manager_id is not null then
    perform _notify_tender(new.id, new.manager_id, 'TENDER_ASSIGNED', 'Tender assigned to you', new.title, 'assign:' || new.id || ':' || new.manager_id);
  end if;
  return new;
end $$;
create trigger trg_tenders_guard before update on public.tenders for each row execute function public.tenders_guard_update();
grant update (prebid_meeting_at, clarification_deadline_at, submission_deadline_at, bid_opening_at) on public.tenders to authenticated;

select public._apply_tender_rls('tender_assignments', 'tenders', 'r');
select public._apply_tender_rls('tender_stage_instances', 'tenders', 'r');
select public._apply_tender_rls('tender_status_history', 'tenders', 'r');
select public._apply_tender_rls('tender_deadlines', 'tenders', 'r');
select public._apply_tender_rls('tender_requirements', 'screening', 'rw');
select public._apply_tender_rls('screening_decisions', 'screening', 'r');
select public._apply_tender_rls('task_assignment_history', 'tasks', 'r');

-- Documents: access follows each document's governing module.
alter table public.documents enable row level security;
create policy documents_select on public.documents for select to authenticated
  using (public.has_tender_permission(tender_id, module_key, 'read'));
create policy documents_update on public.documents for update to authenticated
  using (public.has_tender_permission(tender_id, module_key, 'update')) with check (public.has_tender_permission(tender_id, module_key, 'update'));
revoke insert, update, delete on public.documents from anon, authenticated;
grant update (title, category, expiry_date) on public.documents to authenticated;

alter table public.document_versions enable row level security;
create policy docver_select on public.document_versions for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and public.has_tender_permission(d.tender_id, d.module_key, 'read')));
revoke insert, update, delete on public.document_versions from anon, authenticated;

-- Tasks: scope-based access, plus assignees always see and update their own tasks.
alter table public.tasks enable row level security;
create policy tasks_select on public.tasks for select to authenticated
  using (assignee_id = auth.uid() or public.has_tender_permission(tender_id, 'tasks', 'read'));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.has_tender_permission(tender_id, 'tasks', 'create'));
create policy tasks_update on public.tasks for update to authenticated
  using (assignee_id = auth.uid() or public.has_tender_permission(tender_id, 'tasks', 'update'))
  with check (assignee_id = auth.uid() or public.has_tender_permission(tender_id, 'tasks', 'update'));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.has_tender_permission(tender_id, 'tasks', 'delete') and status = 'TODO');

alter table public.comments enable row level security;
create policy comments_select on public.comments for select to authenticated
  using (public.has_tender_permission(tender_id, 'tenders', 'read'));
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = auth.uid() and public.has_tender_permission(tender_id, 'tenders', 'read'));
revoke update, delete on public.comments from anon, authenticated;
create trigger trg_comments_defaults before insert on public.comments for each row execute function public.set_row_defaults();
create trigger trg_requirements_defaults before insert on public.tender_requirements for each row execute function public.set_row_defaults();

revoke all on public.tender_number_counters, public.tender_status_transitions from anon, authenticated;
grant select on public.tender_status_transitions to authenticated;
alter table public.tender_number_counters enable row level security;
alter table public.tender_status_transitions enable row level security;
create policy transitions_select on public.tender_status_transitions for select to authenticated using (true);

-- ---------- audit triggers ----------
select public._attach_audit(t) from unnest(array['tenders','tender_assignments','tender_requirements','screening_decisions','tasks','documents','tender_deadlines']) t;
