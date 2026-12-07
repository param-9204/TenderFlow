-- Simple flow, no roles.
--
-- Flow:    Intake -> Feasibility -> Estimation & quotation -> Documents & checklist -> Final review -> Submitted.
--          Any active tender can be stopped with a reason (STOPPED).
-- Access:  Admins (profiles.is_admin) do everything.
--          Other users see only the tenders they are added to, read-only: summary, checklist and documents.
-- Removed: roles and role editing, quotation approvals, tasks, checklist templates, automatic check,
--          submission attempts, result tracking, hold / cancel / close.
--
-- DATA LOSS (permanent): role assignments, approval requests, tasks, checklist templates, automatic check runs,
-- submission attempts and results. Tender statuses move to the new flow (section 3). Users who were Super Admin
-- become admins; everyone else becomes a member (an admin can promote them in Team / Users).

create or replace function pg_temp.drop_fns(p_names text[]) returns void language plpgsql as $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any(p_names) loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end $$;

-- ======================================================================
-- 1. Users: admin flag replaces roles
-- ======================================================================
alter table public.profiles add column if not exists is_admin boolean not null default false;

update public.profiles p set is_admin = true
where exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
              where ur.user_id = p.id and ur.revoked_at is null and r.is_super_admin and r.is_active);

-- Every organization keeps at least one admin: the oldest active user.
update public.profiles p set is_admin = true
where p.id in (
  select distinct on (organization_id) id from public.profiles
  where is_active and organization_id not in (select organization_id from public.profiles where is_admin and is_active)
  order by organization_id, created_at);

create or replace function public.is_admin(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p_user and is_active and is_admin)
$$;

-- Kept under the old name for any caller not yet moved.
create or replace function public.is_super_admin(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin(p_user)
$$;

-- Admins: every permission on every tender. Members: read the tenders they are added to (summary, checklist, documents).
create or replace function public.my_permission_grants()
returns table (module_key text, action text, data_scope text)
language sql stable security definer set search_path = public as $$
  select p.module_key, p.action, 'ALL_TENDERS'::text from permissions p where public.is_admin()
  union all
  select p.module_key, p.action, 'ASSIGNED_TENDERS'::text from permissions p
  where not public.is_admin()
    and exists (select 1 from profiles where id = auth.uid() and is_active)
    and p.key in ('dashboard:read', 'tenders:read', 'checklist:read', 'documents:read')
$$;

-- Members are added to tenders directly or through a team; managers and creators always have access.
create or replace function public.is_tender_assigned(p_tender_id uuid, p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenders t where t.id = p_tender_id and (t.manager_id = p_user or t.created_by = p_user))
    or exists (select 1 from tender_assignments a where a.tender_id = p_tender_id and a.removed_at is null
               and (a.user_id = p_user or a.team_id in (select team_id from team_members where user_id = p_user)))
$$;

create or replace function public._require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only an admin can do this' using errcode = '42501'; end if;
end $$;
revoke execute on function public._require_admin() from public, anon, authenticated;

create or replace function public._other_active_admins(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from profiles
  where is_admin and is_active and id <> p_user and organization_id = (select organization_id from profiles where id = p_user)
$$;
revoke execute on function public._other_active_admins(uuid) from public, anon, authenticated;

create or replace function public.set_user_admin(p_user_id uuid, p_is_admin boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_reason(p_reason);
  perform _require_admin();
  if p_user_id = auth.uid() then raise exception 'You cannot change your own access' using errcode = '42501'; end if;
  if not exists (select 1 from profiles where id = p_user_id and organization_id = current_org_id()) then raise exception 'User not found'; end if;
  if not p_is_admin and _other_active_admins(p_user_id) = 0 then raise exception 'Cannot remove the last admin'; end if;
  update profiles set is_admin = p_is_admin where id = p_user_id;
  perform write_audit(current_org_id(), null, 'profiles', p_user_id::text, case when p_is_admin then 'make_admin' else 'remove_admin' end,
    null, jsonb_build_object('is_admin', p_is_admin), p_reason);
end $$;

create or replace function public.set_user_active(p_user_id uuid, p_active boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_reason(p_reason);
  perform _require_admin();
  if p_user_id = auth.uid() then raise exception 'You cannot deactivate yourself'; end if;
  if not exists (select 1 from profiles where id = p_user_id and organization_id = current_org_id()) then raise exception 'User not found'; end if;
  if not p_active and is_admin(p_user_id) and _other_active_admins(p_user_id) = 0 then
    raise exception 'Cannot deactivate the last admin';
  end if;
  update profiles set is_active = p_active where id = p_user_id;
  perform write_audit(current_org_id(), null, 'profiles', p_user_id::text, case when p_active then 'activate' else 'deactivate' end,
    null, jsonb_build_object('is_active', p_active), p_reason);
end $$;

-- Which tenders a user is added to (direct assignments only; team access is managed per team).
create or replace function public.set_user_tenders(p_user_id uuid, p_tender_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid := current_org_id(); v_t uuid;
begin
  perform _require_admin();
  if not exists (select 1 from profiles where id = p_user_id and organization_id = v_org) then raise exception 'User not found'; end if;
  update tender_assignments set removed_at = now(), removed_by = auth.uid()
  where user_id = p_user_id and removed_at is null and not (tender_id = any(coalesce(p_tender_ids, '{}')));
  for v_t in
    select t.id from tenders t where t.id = any(coalesce(p_tender_ids, '{}')) and t.organization_id = v_org
      and not exists (select 1 from tender_assignments a where a.tender_id = t.id and a.user_id = p_user_id and a.removed_at is null)
  loop
    insert into tender_assignments (organization_id, tender_id, user_id, assigned_by) values (v_org, v_t, p_user_id, auth.uid());
    perform _notify_tender(v_t, p_user_id, 'TENDER_ASSIGNED', 'You were added to a tender', null, 'assign:' || v_t || ':' || p_user_id);
  end loop;
  perform write_audit(v_org, null, 'tender_assignments', p_user_id::text, 'set_user_tenders', null, jsonb_build_object('tenders', p_tender_ids));
end $$;

create or replace function public.set_tender_assignments(p_tender_id uuid, p_user_ids uuid[], p_team_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_new uuid;
begin
  perform _require_admin();
  select organization_id into v_org from tenders where id = p_tender_id and organization_id = current_org_id();
  if v_org is null then raise exception 'Tender not found'; end if;
  update tender_assignments set removed_at = now(), removed_by = auth.uid()
  where tender_id = p_tender_id and removed_at is null
    and not (coalesce(user_id = any(p_user_ids), false) or coalesce(team_id = any(p_team_ids), false));
  for v_new in select unnest(coalesce(p_user_ids, '{}')) except select user_id from tender_assignments where tender_id = p_tender_id and removed_at is null and user_id is not null loop
    insert into tender_assignments (organization_id, tender_id, user_id, assigned_by) values (v_org, p_tender_id, v_new, auth.uid());
    perform _notify_tender(p_tender_id, v_new, 'TENDER_ASSIGNED', 'You were added to a tender', null, 'assign:' || p_tender_id || ':' || v_new);
  end loop;
  insert into tender_assignments (organization_id, tender_id, team_id, assigned_by)
  select v_org, p_tender_id, t, auth.uid() from unnest(coalesce(p_team_ids, '{}')) t
  where not exists (select 1 from tender_assignments a where a.tender_id = p_tender_id and a.team_id = t and a.removed_at is null);
  perform write_audit(v_org, p_tender_id, 'tender_assignments', p_tender_id::text, 'set', null,
    jsonb_build_object('users', p_user_ids, 'teams', p_team_ids));
end $$;

create or replace function public.upsert_team(p_id uuid, p_name text, p_description text, p_member_ids uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id;
begin
  perform _require_admin();
  if v_id is null then
    insert into teams (organization_id, name, description) values (current_org_id(), p_name, coalesce(p_description, '')) returning id into v_id;
  else
    update teams set name = p_name, description = coalesce(p_description, '') where id = v_id and organization_id = current_org_id();
  end if;
  delete from team_members where team_id = v_id;
  insert into team_members (team_id, user_id)
  select v_id, m from unnest(coalesce(p_member_ids, '{}')) m
  where exists (select 1 from profiles where id = m and organization_id = current_org_id());
  perform write_audit(current_org_id(), null, 'teams', v_id::text, 'upsert', null, jsonb_build_object('name', p_name, 'members', p_member_ids));
  return v_id;
end $$;

-- Called by the invite-user Edge Function (service role) after auth.admin.inviteUserByEmail.
select pg_temp.drop_fns(array['create_invited_profile', 'can_inviter_grant_roles']);
create function public.create_invited_profile(
  p_inviter uuid, p_user_id uuid, p_email text, p_full_name text, p_is_admin boolean, p_tender_ids uuid[]
) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select organization_id into v_org from profiles where id = p_inviter and is_active and is_admin;
  if v_org is null then raise exception 'Only an active admin can invite users'; end if;
  insert into profiles (id, organization_id, email, full_name, must_change_password, is_admin)
  values (p_user_id, v_org, lower(p_email), coalesce(p_full_name, ''), true, coalesce(p_is_admin, false))
  on conflict (id) do nothing;
  insert into tender_assignments (organization_id, tender_id, user_id, assigned_by)
  select v_org, t.id, p_user_id, p_inviter from tenders t
  where t.id = any(coalesce(p_tender_ids, '{}')) and t.organization_id = v_org;
  insert into audit_logs (organization_id, entity_type, entity_id, action, new_data, actor_id, actor_label)
  values (v_org, 'profiles', p_user_id::text, 'invite',
    jsonb_build_object('email', p_email, 'is_admin', coalesce(p_is_admin, false), 'tenders', p_tender_ids), p_inviter, p_inviter::text);
end $$;
revoke execute on function public.create_invited_profile(uuid, uuid, text, text, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.create_invited_profile(uuid, uuid, text, text, boolean, uuid[]) to service_role;
grant execute on function public.is_admin(uuid) to service_role;

create or replace function public.bootstrap_super_admin(
  p_user_id uuid, p_email text, p_full_name text, p_org_name text, p_timezone text, p_is_new_user boolean
) returns text
language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_was_admin boolean;
begin
  select id into v_org from organizations order by created_at limit 1;
  if v_org is null then
    insert into organizations (name, timezone) values (p_org_name, coalesce(p_timezone, 'Asia/Kolkata')) returning id into v_org;
  end if;
  select is_admin into v_was_admin from profiles where id = p_user_id;
  insert into profiles (id, organization_id, email, full_name, must_change_password, is_admin)
  values (p_user_id, v_org, lower(p_email), coalesce(p_full_name, ''), p_is_new_user, true)
  on conflict (id) do update set is_active = true, is_admin = true;
  if p_is_new_user or not coalesce(v_was_admin, false) then
    perform write_audit(v_org, null, 'profiles', p_user_id::text, 'bootstrap_admin', null,
      jsonb_build_object('email', lower(p_email), 'new_user', p_is_new_user), null, null, 'system:bootstrap');
    return 'created';
  end if;
  return 'already_exists';
end $$;
revoke execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.bootstrap_super_admin(uuid, text, text, text, text, boolean) to service_role;

-- Audit history is for admins only (members read the tender, not its change log).
drop policy if exists audit_select_tender on public.audit_logs;

-- ======================================================================
-- 2. Quotation versions: DRAFT -> FINAL (no approval)
-- ======================================================================
select set_config('tenderflow.estimate_engine', 'on', false);
drop index if exists public.uq_one_approved_version;
alter table public.estimate_versions drop constraint if exists estimate_versions_status_check;
update public.estimate_versions set status = case status
  when 'APPROVED' then 'FINAL' when 'SUBMITTED' then 'DRAFT' when 'REVISION_REQUESTED' then 'DRAFT' when 'REJECTED' then 'SUPERSEDED'
  else status end;
-- One open draft per tender: keep the newest, supersede older ones.
update public.estimate_versions v set status = 'SUPERSEDED'
where v.status = 'DRAFT' and exists (select 1 from public.estimate_versions n where n.estimate_id = v.estimate_id and n.status = 'DRAFT' and n.version_no > v.version_no);
alter table public.estimate_versions add constraint estimate_versions_status_check check (status in ('DRAFT','FINAL','SUPERSEDED'));
create unique index uq_one_final_version on public.estimate_versions(estimate_id) where status = 'FINAL';
create unique index uq_one_draft_version on public.estimate_versions(estimate_id) where status = 'DRAFT';
alter table public.estimate_versions rename column approved_at to finalized_at;
alter table public.estimate_versions rename column submitted_by to finalized_by;
alter table public.estimate_versions drop column if exists submitted_at;
alter table public.estimates rename column current_approved_version_id to final_version_id;
alter table public.estimates drop constraint if exists fk_estimates_approved;
alter table public.estimates add constraint fk_estimates_final foreign key (final_version_id) references public.estimate_versions(id);
select set_config('tenderflow.estimate_engine', 'off', false);

-- ======================================================================
-- 3. Tender statuses and stages
-- ======================================================================
create temp table _status_map as
select t.id, t.organization_id, t.overall_status as old_status, t.current_stage as old_stage,
  coalesce(case when t.overall_status = 'ON_HOLD' then t.hold_return_status end, t.overall_status) as src,
  exists (select 1 from public.submission_attempts a where a.tender_id = t.id and a.status in ('SUBMITTED','SUBMISSION_CONFIRMED')) as was_submitted,
  (select h.reason from public.tender_status_history h where h.tender_id = t.id and h.scope = 'OVERALL'
     and h.to_status in ('NO_BID','CANCELLED') order by h.created_at desc limit 1) as stop_reason
from public.tenders t;

alter table public.tenders drop constraint if exists chk_hold;
alter table public.tenders drop constraint if exists chk_overall_status;
alter table public.tenders add column if not exists stopped_reason text;

update public.tenders t set overall_status = case
    when m.src in ('ESTIMATION_IN_PROGRESS','PENDING_APPROVAL') then 'ESTIMATION_IN_PROGRESS'
    when m.src in ('APPROVED_FOR_BID','DOCUMENT_PREPARATION','PRE_SUBMISSION_VALIDATION') then 'DOCUMENT_PREPARATION'
    when m.src in ('READY_TO_SUBMIT','SUBMISSION_IN_PROGRESS','SUBMITTED','AWARDED','NOT_AWARDED') then 'SUBMITTED'
    when m.src in ('NO_BID','CANCELLED') then 'STOPPED'
    when m.src = 'CLOSED' then case when m.was_submitted then 'SUBMITTED' else 'STOPPED' end
    else m.src end
from _status_map m where m.id = t.id;

update public.tenders t set stopped_reason = coalesce(m.stop_reason, 'Stopped before the simplified flow (' || lower(replace(m.src, '_', ' ')) || ')')
from _status_map m where m.id = t.id and t.overall_status = 'STOPPED';

alter table public.tenders drop column if exists hold_return_status, drop column if exists hold_reason,
  drop column if exists hold_owner_id, drop column if exists hold_review_date;
alter table public.tenders add constraint chk_overall_status check (overall_status in
  ('DRAFT','FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION','FINAL_REVIEW','SUBMITTED','STOPPED'));

-- Stages
alter table public.tender_stage_instances drop constraint if exists tender_stage_instances_stage_key_check;
alter table public.tender_stage_instances drop constraint if exists tender_stage_instances_status_check;
delete from public.tender_stage_instances where stage_key in ('APPROVAL','VALIDATION','SUBMISSION','RESULT');
insert into public.tender_stage_instances (organization_id, tender_id, stage_key, sort_order)
select organization_id, id, 'SUBMITTED', 6 from public.tenders on conflict (tender_id, stage_key) do nothing;
update public.tender_stage_instances set sort_order = case stage_key
  when 'INTAKE' then 1 when 'FEASIBILITY' then 2 when 'ESTIMATION' then 3 when 'DOCUMENTS' then 4 when 'FINAL_REVIEW' then 5 when 'SUBMITTED' then 6 end;
update public.tender_stage_instances set status = case status
  when 'PENDING_REVIEW' then 'IN_PROGRESS' when 'PENDING_APPROVAL' then 'IN_PROGRESS' when 'APPROVED' then 'IN_PROGRESS'
  when 'BLOCKED' then 'IN_PROGRESS' when 'SKIPPED_WITH_APPROVAL' then 'COMPLETED' when 'REJECTED' then 'STOPPED' else status end,
  blocked_reason = null;

update public.tenders t set current_stage = case t.overall_status
    when 'DRAFT' then 'INTAKE' when 'FEASIBILITY_REVIEW' then 'FEASIBILITY' when 'ESTIMATION_IN_PROGRESS' then 'ESTIMATION'
    when 'DOCUMENT_PREPARATION' then 'DOCUMENTS' when 'FINAL_REVIEW' then 'FINAL_REVIEW' when 'SUBMITTED' then 'SUBMITTED'
    else case t.current_stage when 'APPROVAL' then 'ESTIMATION' when 'VALIDATION' then 'DOCUMENTS' when 'SUBMISSION' then 'FINAL_REVIEW'
         when 'RESULT' then 'SUBMITTED' else t.current_stage end
  end;

-- Earlier stages done, current stage open (or done when submitted), later stages not started.
update public.tender_stage_instances s set
  status = case
    when s.sort_order < c.sort_order then 'COMPLETED'
    when s.sort_order > c.sort_order then 'NOT_STARTED'
    when t.overall_status = 'SUBMITTED' then 'COMPLETED'
    when t.overall_status = 'STOPPED' then 'STOPPED'
    when s.status in ('WAITING_FOR_INFORMATION','REVISION_REQUIRED') then s.status
    else 'IN_PROGRESS' end,
  started_at = case when s.sort_order <= c.sort_order then coalesce(s.started_at, t.last_status_change_at) end,
  completed_at = case when s.sort_order < c.sort_order or (s.sort_order = c.sort_order and t.overall_status = 'SUBMITTED')
                      then coalesce(s.completed_at, t.last_status_change_at) end
from public.tenders t, public.tender_stage_instances c
where t.id = s.tender_id and c.tender_id = t.id and c.stage_key = t.current_stage;

alter table public.tender_stage_instances add constraint tender_stage_instances_stage_key_check check (stage_key in
  ('INTAKE','FEASIBILITY','ESTIMATION','DOCUMENTS','FINAL_REVIEW','SUBMITTED'));
alter table public.tender_stage_instances add constraint tender_stage_instances_status_check check (status in
  ('NOT_STARTED','IN_PROGRESS','WAITING_FOR_INFORMATION','REVISION_REQUIRED','COMPLETED','STOPPED'));

insert into public.tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason)
select m.organization_id, t.id, 'OVERALL', t.current_stage, m.old_status, t.overall_status, 'Moved to the simplified flow'
from _status_map m join public.tenders t on t.id = m.id where t.overall_status <> m.old_status;
drop table _status_map;

delete from public.tender_status_transitions;
insert into public.tender_status_transitions values
  ('DRAFT','FEASIBILITY_REVIEW'),
  ('FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS'),
  ('ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION'),
  ('DOCUMENT_PREPARATION','FINAL_REVIEW'),
  ('FINAL_REVIEW','SUBMITTED'), ('FINAL_REVIEW','DOCUMENT_PREPARATION'),
  ('DRAFT','STOPPED'), ('FEASIBILITY_REVIEW','STOPPED'), ('ESTIMATION_IN_PROGRESS','STOPPED'),
  ('DOCUMENT_PREPARATION','STOPPED'), ('FINAL_REVIEW','STOPPED');

-- Final reviews no longer depend on an automatic check run.
alter table public.final_reviews drop column if exists validation_run_id;

-- ======================================================================
-- 4. Remove approvals, tasks, templates, automatic check, submission attempts, results, roles
-- ======================================================================
update public.documents set module_key = 'documents' where module_key in ('submission','outcomes','approvals');
alter table public.documents drop constraint if exists documents_module_key_check;
alter table public.documents add constraint documents_module_key_check check (module_key in ('documents','estimation'));

alter table public.tender_checklist_items drop column if exists template_item_id;
alter table public.organizations drop column if exists allow_self_approval;

select pg_temp.drop_fns(array[
  -- roles
  'role_permissions_json','_apply_role_permissions','_get_role_for_edit','upsert_role','reset_role_to_default','delete_role',
  '_other_active_super_admins','assign_user_role','revoke_user_role',
  -- approvals
  'seed_default_approval_templates','organizations_after_insert','is_eligible_approver','_open_approval_step','start_approval',
  '_apply_approval_outcome','decide_approval','cancel_approval_batch','reassign_approval','submit_estimate_for_approval',
  'request_checklist_waiver','_apply_checklist_waiver_outcome',
  -- tasks
  'tasks_before_write',
  -- automatic check
  '_vr','_confirmed','run_validation','acknowledge_validation_warning','set_readiness_confirmation','complete_validation',
  'return_to_bid_preparation','complete_document_stage',
  -- submission and result
  'start_submission_attempt','record_submission_result','confirm_submission','record_outcome','request_submission_exception',
  '_apply_submission_exception_outcome','_approved_exception','add_post_submission_event','accept_handover','handover_guard',
  'report_outcomes','report_pipeline_by_stage',
  -- hold / cancel / close / no-bid
  'hold_tender','resume_tender','cancel_tender','close_tender','declare_no_bid',
  -- replaced with new signatures below
  'record_feasibility_decision','generate_checklist'
]);

drop table if exists public.approval_decisions cascade;
drop table if exists public.approval_requests cascade;
drop table if exists public.approval_workflow_steps cascade;
drop table if exists public.approval_workflow_templates cascade;
drop table if exists public.task_assignment_history cascade;
drop table if exists public.tasks cascade;
drop table if exists public.checklist_template_items cascade;
drop table if exists public.checklist_templates cascade;
drop table if exists public.validation_results cascade;
drop table if exists public.validation_runs cascade;
drop table if exists public.readiness_confirmations cascade;
drop table if exists public.submission_files cascade;
drop table if exists public.submission_attempts cascade;
drop table if exists public.tender_outcomes cascade;
drop table if exists public.user_roles cascade;
drop table if exists public.role_permissions cascade;
drop table if exists public.role_permission_defaults cascade;
drop table if exists public.roles cascade;

delete from public.permissions where module_key in ('approvals','approval_decisions','tasks','roles','validation','submission','outcomes');
delete from public.modules where key in ('approvals','approval_decisions','tasks','roles','validation','submission','outcomes');
update public.modules set description = 'Invite users, admin access, tender access' where key = 'users';
update public.modules set description = 'Organization settings' where key = 'settings';

create or replace function public.audit_entity_module(p_entity text) returns text
language sql immutable as $$
  select case
    when p_entity in ('estimates','estimate_versions','estimate_items','estimate_cost_heads','quotation_terms') then 'estimation'
    when p_entity in ('feasibility_assessments','feasibility_forms','tender_requirements') then 'feasibility'
    when p_entity in ('tender_checklist_items','document_reviews') then 'checklist'
    when p_entity in ('final_reviews') then 'final_review'
    else 'tenders'
  end
$$;

-- ======================================================================
-- 5. Status engine
-- ======================================================================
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
  if not exists (select 1 from tender_status_transitions where from_status = v_t.overall_status and to_status = p_to) then
    raise exception 'Cannot move from % to %', lower(replace(v_t.overall_status, '_', ' ')), lower(replace(p_to, '_', ' ')) using errcode = '22023';
  end if;
  update tenders set overall_status = p_to, current_stage = coalesce(p_stage, current_stage), last_status_change_at = now(), updated_by = auth.uid()
  where id = p_tender_id;
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason, related_entity, related_id, related_version, actor_id)
  values (v_t.organization_id, p_tender_id, 'OVERALL', coalesce(p_stage, v_t.current_stage), v_t.overall_status, p_to, p_reason, p_related_entity, p_related_id, p_version, auth.uid());
end $$;
revoke execute on function public._transition(uuid, text, text, text, text, uuid, text) from public, anon, authenticated;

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
  select v_org, v_id, s.key, s.ord from unnest(array['INTAKE','FEASIBILITY','ESTIMATION','DOCUMENTS','FINAL_REVIEW','SUBMITTED']) with ordinality as s(key, ord);
  insert into feasibility_forms (organization_id, tender_id) values (v_org, v_id);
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
  -- array_append: `text[] || 'literal'` would parse the literal as an array and fail.
  if v_t.submission_deadline_at is null then v_missing := array_append(v_missing, 'submission deadline'); end if;
  if v_t.manager_id is null then v_missing := array_append(v_missing, 'tender owner'); end if;
  if coalesce(v_t.buyer_name, '') = '' then v_missing := array_append(v_missing, 'buyer'); end if;
  if coalesce(btrim(v_t.no_source_documents_reason), '') = '' and not exists (
    select 1 from documents d join document_versions v on v.id = d.current_version_id and v.upload_status = 'UPLOADED'
    where d.tender_id = p_tender_id and d.category = 'SOURCE') then
    v_missing := array_append(v_missing, 'source document or reason for absence');
  end if;
  if array_length(v_missing, 1) > 0 then
    raise exception 'Cannot complete intake. Missing: %', array_to_string(v_missing, ', ') using errcode = '22023';
  end if;
  perform _set_stage(p_tender_id, 'INTAKE', 'COMPLETED', 'Intake complete');
  perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Feasibility started');
  perform _transition(p_tender_id, 'FEASIBILITY_REVIEW', 'Intake complete', 'FEASIBILITY');
end $$;

create or replace function public._stop(p_tender_id uuid, p_reason text, p_related_entity text default null, p_related_id uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders;
begin
  select * into v_t from tenders where id = p_tender_id;
  perform _set_stage(p_tender_id, v_t.current_stage, 'STOPPED', p_reason, p_related_entity, p_related_id);
  perform _transition(p_tender_id, 'STOPPED', p_reason, v_t.current_stage, p_related_entity, p_related_id);
  update tenders set stopped_reason = p_reason where id = p_tender_id;
  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Tender stopped'
  where tender_id = p_tender_id and is_valid and status = 'IN_REVIEW';
end $$;
revoke execute on function public._stop(uuid, text, text, uuid) from public, anon, authenticated;

create or replace function public.stop_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status in ('SUBMITTED','STOPPED') then raise exception 'Tender is already %', lower(v_status); end if;
  perform _stop(p_tender_id, p_reason);
end $$;

create or replace function public.archive_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'delete');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('DRAFT','SUBMITTED','STOPPED') then raise exception 'Only draft, submitted or stopped tenders can be archived'; end if;
  update tenders set archived_at = now() where id = p_tender_id;
  perform write_audit(current_org_id(), p_tender_id, 'tenders', p_tender_id::text, 'archive', null, null, p_reason);
end $$;

-- ======================================================================
-- 6. Feasibility
-- ======================================================================
create function public.record_feasibility_decision(p_tender_id uuid, p_decision text, p_reason text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_f feasibility_forms; v_id uuid;
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'update');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status <> 'FEASIBILITY_REVIEW' then
    raise exception 'The feasibility decision is recorded during feasibility (status is %)', lower(replace(v_t.overall_status, '_', ' '));
  end if;
  if p_decision not in ('FEASIBLE','NOT_FEASIBLE','NEED_INFO') then raise exception 'Invalid decision'; end if;
  if p_decision <> 'FEASIBLE' then perform require_reason(p_reason); end if;
  if p_decision = 'FEASIBLE' then
    select * into v_f from feasibility_forms where tender_id = p_tender_id;
    if coalesce(btrim(v_f.technical_notes), '') = '' or coalesce(btrim(v_f.financial_notes), '') = '' then
      raise exception 'Fill in at least the technical and financial notes before marking feasible' using errcode = '22023';
    end if;
  end if;

  insert into feasibility_assessments (organization_id, tender_id, result, recommendation, notes, decided_by)
  values (v_t.organization_id, p_tender_id, p_decision, p_reason, p_notes, auth.uid())
  returning id into v_id;

  case p_decision
    when 'FEASIBLE' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'COMPLETED', coalesce(p_reason, 'Feasible'), 'feasibility_assessments', v_id);
      perform _set_stage(p_tender_id, 'ESTIMATION', 'IN_PROGRESS', 'Feasibility complete');
      perform _transition(p_tender_id, 'ESTIMATION_IN_PROGRESS', 'Feasible' || coalesce(': ' || p_reason, ''), 'ESTIMATION', 'feasibility_assessments', v_id);
    when 'NOT_FEASIBLE' then
      perform _stop(p_tender_id, 'Not feasible: ' || p_reason, 'feasibility_assessments', v_id);
    when 'NEED_INFO' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'WAITING_FOR_INFORMATION', p_reason, 'feasibility_assessments', v_id);
  end case;
end $$;

-- ======================================================================
-- 7. Estimation and quotation: draft, then final. Finalising moves the tender to documents.
-- ======================================================================
create or replace function public.estimate_content_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text; v_vid uuid := coalesce(new.version_id, old.version_id);
begin
  select status into v_status from estimate_versions where id = v_vid;
  if v_status is distinct from 'DRAFT' then
    raise exception 'This quotation version is % and locked. Create a new version to make changes.', lower(coalesce(v_status, 'missing')) using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.estimate_version_guard() returns trigger
language plpgsql as $$
begin
  if old.status <> 'DRAFT' and current_setting('tenderflow.estimate_engine', true) is distinct from 'on' then
    raise exception 'This quotation version is % and locked', lower(old.status) using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.create_estimate_version(p_tender_id uuid, p_from_version_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_est estimates; v_t tenders; v_no int; v_id uuid; v_from estimate_versions;
begin
  perform require_tender_permission(p_tender_id, 'estimation', 'create');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION') then
    raise exception 'Quotations are prepared during estimation or document preparation (status is %)', lower(replace(v_t.overall_status, '_', ' '));
  end if;
  if exists (select 1 from estimate_versions where tender_id = p_tender_id and status = 'DRAFT') then
    raise exception 'A draft version already exists';
  end if;

  insert into estimates (organization_id, tender_id, currency, created_by) values (v_t.organization_id, p_tender_id, v_t.currency, auth.uid())
  on conflict (tender_id) do nothing;
  select * into v_est from estimates where tender_id = p_tender_id;
  select coalesce(max(version_no), 0) + 1 into v_no from estimate_versions where estimate_id = v_est.id;
  if p_from_version_id is not null then
    select * into v_from from estimate_versions where id = p_from_version_id and estimate_id = v_est.id;
    if v_from.id is null then raise exception 'Source version not found'; end if;
  end if;

  insert into estimate_versions (organization_id, tender_id, estimate_id, version_no, pricing_method, pricing_pct, assumptions, exclusions, notes, based_on_version_id, created_by)
  values (v_t.organization_id, p_tender_id, v_est.id, v_no, coalesce(v_from.pricing_method, 'MARKUP_ON_COST'), coalesce(v_from.pricing_pct, 10),
          v_from.assumptions, v_from.exclusions, v_from.notes, v_from.id, auth.uid())
  returning id into v_id;

  if v_from.id is not null then
    insert into estimate_items (organization_id, tender_id, version_id, item_no, description, unit, quantity, material_rate, labour_rate, equipment_rate,
      transport_rate, subcontract_rate, other_rate, overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order)
    select organization_id, tender_id, v_id, item_no, description, unit, quantity, material_rate, labour_rate, equipment_rate,
      transport_rate, subcontract_rate, other_rate, overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order
    from estimate_items where version_id = v_from.id;
    insert into estimate_cost_heads (organization_id, tender_id, version_id, head, description, amount)
    select organization_id, tender_id, v_id, head, description, amount from estimate_cost_heads where version_id = v_from.id;
    insert into quotation_terms (organization_id, tender_id, version_id, payment_terms, advance_payment, retention, performance_security,
      delivery_schedule, warranty, price_validity, taxes_duties, exclusions, notes)
    select organization_id, tender_id, v_id, payment_terms, advance_payment, retention, performance_security,
      delivery_schedule, warranty, price_validity, taxes_duties, exclusions, notes from quotation_terms where version_id = v_from.id;
  else
    insert into quotation_terms (organization_id, tender_id, version_id) values (v_t.organization_id, p_tender_id, v_id);
  end if;
  perform _recalculate_estimate_version(v_id);
  if v_t.overall_status = 'ESTIMATION_IN_PROGRESS' then
    perform _set_stage(p_tender_id, 'ESTIMATION', 'IN_PROGRESS', 'Quotation v' || v_no || ' started');
  end if;
  return v_id;
end $$;

-- Locks the version as the quotation for this bid. From estimation, the tender moves to documents and the checklist
-- is started from the requirement evidence.
create or replace function public.finalize_quotation(p_version_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v estimate_versions; v_t tenders; v_terms quotation_terms;
begin
  select * into v from estimate_versions where id = p_version_id for update;
  if v.id is null then raise exception 'Version not found'; end if;
  perform require_tender_permission(v.tender_id, 'estimation', 'update');
  if v.status <> 'DRAFT' then raise exception 'Only a draft version can be finalised'; end if;
  if not exists (select 1 from estimate_items where version_id = p_version_id) then raise exception 'Add at least one BOQ item' using errcode = '22023'; end if;
  select * into v_terms from quotation_terms where version_id = p_version_id;
  if v_terms.id is null or not v_terms.reviewed then raise exception 'Review the commercial terms first' using errcode = '22023'; end if;
  if coalesce(btrim(v.assumptions), '') = '' then raise exception 'Record the estimate assumptions first' using errcode = '22023'; end if;
  select * into v_t from tenders where id = v.tender_id;
  if v_t.overall_status not in ('ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION') then
    raise exception 'The quotation cannot change while the tender is %', lower(replace(v_t.overall_status, '_', ' '));
  end if;

  perform _recalculate_estimate_version(p_version_id);
  perform set_config('tenderflow.estimate_engine', 'on', true);
  update estimate_versions set status = 'SUPERSEDED' where estimate_id = v.estimate_id and status = 'FINAL';
  update estimate_versions set status = 'FINAL', finalized_by = auth.uid(), finalized_at = now(), content_hash = estimate_content_hash(p_version_id)
  where id = p_version_id;
  perform set_config('tenderflow.estimate_engine', 'off', true);
  update estimates set final_version_id = p_version_id where id = v.estimate_id;

  perform _set_stage(v.tender_id, 'ESTIMATION', 'COMPLETED', 'Quotation v' || v.version_no || ' final', 'estimate_versions', p_version_id, v.version_no::text);
  if v_t.overall_status = 'ESTIMATION_IN_PROGRESS' then
    perform _set_stage(v.tender_id, 'DOCUMENTS', 'IN_PROGRESS', 'Quotation final');
    perform _transition(v.tender_id, 'DOCUMENT_PREPARATION', 'Quotation v' || v.version_no || ' final', 'DOCUMENTS', 'estimate_versions', p_version_id, v.version_no::text);
    perform _checklist_from_requirements(v.tender_id);
  end if;
end $$;

-- ======================================================================
-- 8. Documents and checklist (built per tender; no templates)
-- ======================================================================
create or replace function public._require_document_stage(p_tender_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_status text;
begin
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status is distinct from 'DOCUMENT_PREPARATION' then
    raise exception 'The checklist can change only during document preparation (status is %)', lower(replace(coalesce(v_status, 'unknown'), '_', ' '))
      using errcode = '22023';
  end if;
end $$;
revoke execute on function public._require_document_stage(uuid) from public, anon, authenticated;

create or replace function public._checklist_from_requirements(p_tender_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  insert into tender_checklist_items (organization_id, tender_id, requirement_id, title, description, category, clause_ref, is_mandatory, sort_order, created_by)
  select r.organization_id, p_tender_id, r.id, coalesce(nullif(btrim(r.evidence_required), ''), r.title), r.title,
    case r.category when 'EMD' then 'EMD' when 'Tender fee' then 'TENDER_FEE' when 'Similar work' then 'EXPERIENCE'
      when 'Turnover' then 'FINANCIAL_STATEMENT' when 'Certifications' then 'CERTIFICATE' when 'Forms / affidavits' then 'DECLARATION'
      when 'Manpower' then 'PERSONNEL' when 'Equipment' then 'EQUIPMENT' else 'OTHER' end,
    r.clause_ref, r.is_mandatory, 1000 + r.sort_order, auth.uid()
  from tender_requirements r
  where r.tender_id = p_tender_id and coalesce(btrim(r.evidence_required), '') <> ''
    and not exists (select 1 from tender_checklist_items c where c.requirement_id = r.id)
  on conflict (tender_id, lower(title)) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public._checklist_from_requirements(uuid) from public, anon, authenticated;

create function public.generate_checklist(p_tender_id uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform require_tender_permission(p_tender_id, 'checklist', 'create');
  perform _require_document_stage(p_tender_id);
  return _checklist_from_requirements(p_tender_id);
end $$;

create or replace function public.checklist_item_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('tenderflow.checklist_engine', true) is distinct from 'on' then
    perform _require_document_stage(old.tender_id);
    if new.status is distinct from old.status or new.accepted_version_id is distinct from old.accepted_version_id
      or new.reviewer_id is distinct from old.reviewer_id or new.rejection_reason is distinct from old.rejection_reason
      or new.na_reason is distinct from old.na_reason or new.approved_at is distinct from old.approved_at
      or new.document_id is distinct from old.document_id
      or (new.is_mandatory is distinct from old.is_mandatory and old.is_mandatory)
      or (new.expiry_date is distinct from old.expiry_date and old.status in ('ACCEPTED','EXPIRED')) then
      raise exception 'Use the checklist actions to change status, review, N/A or the linked document' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function public.checklist_insert_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('tenderflow.checklist_engine', true) is distinct from 'on' then
    if auth.uid() is not null then perform _require_document_stage(new.tender_id); end if;
    new.status := 'NOT_STARTED'; new.accepted_version_id := null; new.document_id := null; new.approved_at := null; new.na_reason := null;
  end if;
  return new;
end $$;

create or replace function public.checklist_delete_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform _require_document_stage(old.tender_id);
  if old.status in ('ACCEPTED','NOT_APPLICABLE') then raise exception 'Accepted or N/A items cannot be deleted; reopen them first'; end if;
  return old;
end $$;

create or replace function public.link_checklist_document(p_item_id uuid, p_document_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items; v_doc documents;
begin
  select * into v from tender_checklist_items where id = p_item_id;
  if v.id is null then raise exception 'Checklist item not found'; end if;
  perform require_tender_permission(v.tender_id, 'checklist', 'update');
  perform _require_document_stage(v.tender_id);
  select * into v_doc from documents where id = p_document_id;
  if v_doc.tender_id is distinct from v.tender_id then raise exception 'Document belongs to another tender'; end if;
  if v.status = 'NOT_APPLICABLE' then raise exception 'Item is not applicable; reopen it first'; end if;
  perform _checklist_update(p_item_id, jsonb_build_object('document_id', p_document_id,
    'status', case when v_doc.current_version_id is not null then 'UPLOADED' else 'IN_PROGRESS' end,
    'accepted_version_id', null, 'rejection_reason', null));
end $$;

create or replace function public.set_checklist_progress(p_item_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  select * into v from tender_checklist_items where id = p_item_id;
  if v.id is null then raise exception 'Checklist item not found'; end if;
  perform require_tender_permission(v.tender_id, 'checklist', 'update');
  perform _require_document_stage(v.tender_id);
  if p_status not in ('REQUESTED','IN_PROGRESS','UNDER_REVIEW') then raise exception 'Use review or N/A for %', p_status; end if;
  if p_status = 'UNDER_REVIEW' and (v.document_id is null or not exists (
    select 1 from documents d where d.id = v.document_id and d.current_version_id is not null)) then
    raise exception 'Upload a document before sending for review' using errcode = '22023';
  end if;
  if v.status in ('ACCEPTED','NOT_APPLICABLE') then raise exception 'Item is already %', lower(replace(v.status, '_', ' ')); end if;
  perform _checklist_update(p_item_id, jsonb_build_object('status', p_status));
  if p_status = 'REQUESTED' and v.owner_id is not null then
    perform _notify_tender(v.tender_id, v.owner_id, 'DOCUMENT_REQUESTED', 'Document requested: ' || v.title, null, 'chk-req:' || p_item_id);
  end if;
end $$;

create or replace function public.review_checklist_item(p_item_id uuid, p_decision text, p_comments text, p_signature_ok boolean, p_notarization_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items; v_doc documents; v_ver document_versions;
begin
  select * into v from tender_checklist_items where id = p_item_id for update;
  if v.id is null then raise exception 'Checklist item not found'; end if;
  perform require_tender_permission(v.tender_id, 'document_reviews', 'update');
  perform _require_document_stage(v.tender_id);
  if v.document_id is null then raise exception 'No document linked'; end if;
  select * into v_doc from documents where id = v.document_id;
  select * into v_ver from document_versions where id = v_doc.current_version_id;
  if v_ver.id is null or v_ver.upload_status <> 'UPLOADED' then raise exception 'No uploaded version to review'; end if;
  if p_decision not in ('ACCEPTED','REJECTED','REVISION_REQUIRED') then raise exception 'Invalid decision'; end if;
  if p_decision <> 'ACCEPTED' then perform require_reason(p_comments); end if;
  if p_decision = 'ACCEPTED' then
    if v.expiry_date is not null and v.expiry_date < current_date then
      raise exception 'Document expired on %; it cannot be accepted', v.expiry_date using errcode = '22023';
    end if;
    if v.signature_required and not coalesce(p_signature_ok, false) then raise exception 'Confirm the required signature is present'; end if;
    if v.notarization_required and not coalesce(p_notarization_ok, false) then raise exception 'Confirm the required notarization is present'; end if;
  end if;

  insert into document_reviews (organization_id, tender_id, checklist_item_id, document_id, version_id, decision, comments, reviewer_id)
  values (v.organization_id, v.tender_id, p_item_id, v.document_id, v_ver.id, p_decision, p_comments, auth.uid());
  update documents set review_status = p_decision where id = v.document_id;
  perform set_config('tenderflow.checklist_engine', 'on', true);
  update tender_checklist_items set signature_confirmed = coalesce(p_signature_ok, false), notarization_confirmed = coalesce(p_notarization_ok, false)
  where id = p_item_id;
  perform set_config('tenderflow.checklist_engine', 'off', true);
  perform _checklist_update(p_item_id, jsonb_build_object(
    'status', p_decision, 'reviewer_id', auth.uid(), 'review_comments', p_comments,
    'rejection_reason', case when p_decision = 'ACCEPTED' then null else p_comments end,
    'accepted_version_id', case when p_decision = 'ACCEPTED' then v_ver.id else null end,
    'approved_at', case when p_decision = 'ACCEPTED' then now() else null end));
  if p_decision <> 'ACCEPTED' then
    perform _notify_tender(v.tender_id, coalesce(v.owner_id, v_ver.uploaded_by), 'DOCUMENT_REJECTED',
      'Document ' || lower(replace(p_decision, '_', ' ')) || ': ' || v.title, p_comments, 'doc-rej:' || v_ver.id);
  end if;
end $$;

create or replace function public.mark_checklist_not_applicable(p_item_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  perform require_reason(p_reason);
  select * into v from tender_checklist_items where id = p_item_id for update;
  if v.id is null then raise exception 'Checklist item not found'; end if;
  perform require_tender_permission(v.tender_id, 'document_reviews', 'update');
  perform _require_document_stage(v.tender_id);
  if v.status in ('ACCEPTED','NOT_APPLICABLE') then raise exception 'Item is already %', lower(replace(v.status, '_', ' ')); end if;
  perform _checklist_update(p_item_id, jsonb_build_object('status', 'NOT_APPLICABLE', 'na_reason', p_reason, 'reviewer_id', auth.uid(), 'approved_at', now()));
  perform write_audit(v.organization_id, v.tender_id, 'tender_checklist_items', p_item_id::text, 'not_applicable', null,
    jsonb_build_object('title', v.title, 'mandatory', v.is_mandatory), p_reason);
end $$;

create or replace function public.reopen_checklist_item(p_item_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  perform require_reason(p_reason);
  select * into v from tender_checklist_items where id = p_item_id for update;
  if v.id is null then raise exception 'Checklist item not found'; end if;
  perform require_tender_permission(v.tender_id, 'document_reviews', 'update');
  perform _require_document_stage(v.tender_id);
  if v.status not in ('NOT_APPLICABLE','ACCEPTED') then raise exception 'Only accepted or N/A items can be reopened'; end if;
  perform _checklist_update(p_item_id, jsonb_build_object('status', case when v.document_id is null then 'NOT_STARTED' else 'UPLOADED' end,
    'na_reason', null, 'accepted_version_id', null, 'approved_at', null));
  perform write_audit(v.organization_id, v.tender_id, 'tender_checklist_items', p_item_id::text, 'reopen', null, null, p_reason);
end $$;

create or replace function public.checklist_blockers(p_tender_id uuid)
returns table (item_id uuid, title text, status text, problem text)
language sql stable security definer set search_path = public as $$
  select id, title, status,
    case when status = 'EXPIRED' or (status = 'ACCEPTED' and expiry_date < current_date) then 'Expired'
         else 'Not accepted yet (' || lower(replace(status, '_', ' ')) || ')' end
  from tender_checklist_items
  where tender_id = p_tender_id and is_mandatory
    and (status not in ('ACCEPTED','NOT_APPLICABLE') or (status = 'ACCEPTED' and expiry_date < current_date))
$$;

-- Uploads stop once the tender is submitted or stopped.
create or replace function public.begin_document_upload(
  p_tender_id uuid, p_document_id uuid, p_module_key text, p_category text, p_title text,
  p_filename text, p_mime_type text, p_size_bytes bigint, p_max_bytes bigint
) returns table (version_id uuid, document_id uuid, object_key text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_doc documents;
  v_org uuid;
  v_status text;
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
  end if;
  select overall_status into v_status from tenders where id = coalesce(v_doc.tender_id, p_tender_id);
  if v_status in ('SUBMITTED','STOPPED') then
    raise exception 'The tender is %; its documents are locked', lower(v_status) using errcode = '22023';
  end if;
  if p_document_id is null then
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

-- ======================================================================
-- 9. Final review -> Submitted
-- ======================================================================
create or replace function public.bid_snapshot(p_tender_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'estimate_version_id', (select final_version_id from estimates where tender_id = p_tender_id),
    'quote', (select ev.quoted_price from estimates e join estimate_versions ev on ev.id = e.final_version_id where e.tender_id = p_tender_id),
    'accepted_documents', coalesce((select jsonb_agg(c.accepted_version_id order by c.id) from tender_checklist_items c
                                    where c.tender_id = p_tender_id and c.status = 'ACCEPTED'), '[]'::jsonb),
    'not_applicable', coalesce((select jsonb_agg(c.id order by c.id) from tender_checklist_items c
                                where c.tender_id = p_tender_id and c.status = 'NOT_APPLICABLE'), '[]'::jsonb)
  )
$$;

-- Documents ready: every mandatory item accepted or N/A, final quotation in place. Opens the final review.
create or replace function public.submit_for_final_review(p_tender_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tenders; v_n int; v_review uuid;
begin
  perform require_tender_permission(p_tender_id, 'checklist', 'update');
  select * into t from tenders where id = p_tender_id for update;
  if t.overall_status <> 'DOCUMENT_PREPARATION' then
    raise exception 'Documents are submitted for review from document preparation (status is %)', lower(replace(t.overall_status, '_', ' '));
  end if;
  if not exists (select 1 from tender_checklist_items where tender_id = p_tender_id) then
    raise exception 'The checklist is empty. Add the documents this tender needs first' using errcode = '22023';
  end if;
  select count(*) into v_n from checklist_blockers(p_tender_id);
  if v_n > 0 then raise exception '% mandatory checklist item(s) are not accepted yet', v_n using errcode = '22023'; end if;
  if (select final_version_id from estimates where tender_id = p_tender_id) is null then
    raise exception 'Finalise the quotation first' using errcode = '22023';
  end if;
  if t.submission_deadline_at is not null and t.submission_deadline_at < now() then
    raise exception 'The submission deadline has passed. Change the deadline if the buyer extended it' using errcode = '22023';
  end if;

  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Replaced by a new submission'
  where tender_id = p_tender_id and is_valid and status = 'IN_REVIEW';
  insert into final_reviews (organization_id, tender_id, snapshot) values (t.organization_id, p_tender_id, bid_snapshot(p_tender_id))
  returning id into v_review;
  perform _set_stage(p_tender_id, 'DOCUMENTS', 'COMPLETED', 'All documents ready', 'final_reviews', v_review);
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'IN_PROGRESS', 'Submitted for final review', 'final_reviews', v_review);
  perform _transition(p_tender_id, 'FINAL_REVIEW', 'Documents submitted for final review', 'FINAL_REVIEW', 'final_reviews', v_review);
  perform notify(p.id, p_tender_id, 'FINAL_REVIEW_REQUESTED', 'Final review requested', t.title, '/tenders/' || p_tender_id || '/final-review', 'fr:' || v_review)
  from profiles p where p.organization_id = t.organization_id and p.is_active and p.is_admin and p.id <> auth.uid();
  return v_review;
end $$;

create or replace function public.return_to_documents(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'checklist', 'update');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status <> 'FINAL_REVIEW' then raise exception 'Only a tender in final review can go back to documents'; end if;
  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = p_reason where tender_id = p_tender_id and is_valid and status = 'IN_REVIEW';
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'NOT_STARTED', p_reason);
  perform _set_stage(p_tender_id, 'DOCUMENTS', 'IN_PROGRESS', p_reason);
  perform _transition(p_tender_id, 'DOCUMENT_PREPARATION', p_reason, 'DOCUMENTS');
end $$;

drop function if exists public.decide_final_review(uuid, text, text);
create function public.decide_final_review(p_review_id uuid, p_decision text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare r final_reviews; t tenders; v_preparer boolean; v_strict boolean;
begin
  select * into r from final_reviews where id = p_review_id for update;
  if r.id is null then raise exception 'Review not found'; end if;
  perform require_tender_permission(r.tender_id, 'final_review', 'update');
  select * into t from tenders where id = r.tender_id;
  if t.overall_status <> 'FINAL_REVIEW' or r.status <> 'IN_REVIEW' or not r.is_valid then raise exception 'This review is not open'; end if;
  if p_decision not in ('APPROVED_FOR_SUBMISSION','REVISION_REQUIRED','REJECTED') then raise exception 'Invalid decision'; end if;
  if p_decision <> 'APPROVED_FOR_SUBMISSION' then perform require_reason(p_comment); end if;
  if bid_snapshot(r.tender_id) <> r.snapshot then
    update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Documents or quotation changed during review' where id = r.id;
    raise exception 'Documents or the quotation changed after this review opened; send the tender back to documents';
  end if;
  select exists (select 1 from tender_checklist_items where tender_id = r.tender_id and reviewer_id = auth.uid())
      or exists (select 1 from estimates e join estimate_versions ev on ev.id = e.final_version_id
                 where e.tender_id = r.tender_id and ev.finalized_by = auth.uid())
    into v_preparer;
  select strict_final_review_independence into v_strict from organizations where id = r.organization_id;
  if v_preparer and v_strict then raise exception 'You prepared part of this bid; another person must review it' using errcode = '42501'; end if;

  update final_reviews set status = p_decision, reviewer_id = auth.uid(), decision_comment = p_comment, decided_at = now(), independence_warning = v_preparer
  where id = r.id;
  case p_decision
    when 'APPROVED_FOR_SUBMISSION' then
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'COMPLETED', coalesce(p_comment, 'Approved'), 'final_reviews', r.id);
      perform _set_stage(r.tender_id, 'SUBMITTED', 'COMPLETED', 'Submitted', 'final_reviews', r.id);
      perform _transition(r.tender_id, 'SUBMITTED', coalesce('Final review approved: ' || p_comment, 'Final review approved'), 'SUBMITTED', 'final_reviews', r.id);
    when 'REVISION_REQUIRED' then
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'NOT_STARTED', p_comment, 'final_reviews', r.id);
      perform _set_stage(r.tender_id, 'DOCUMENTS', 'REVISION_REQUIRED', p_comment, 'final_reviews', r.id);
      perform _transition(r.tender_id, 'DOCUMENT_PREPARATION', 'Final review: ' || p_comment, 'DOCUMENTS', 'final_reviews', r.id);
    when 'REJECTED' then
      perform _stop(r.tender_id, 'Stopped at final review: ' || p_comment, 'final_reviews', r.id);
  end case;
  perform _notify_tender(r.tender_id, t.manager_id, 'FINAL_REVIEW_DECIDED', 'Final review: ' || lower(replace(p_decision, '_', ' ')), p_comment, 'fr-done:' || r.id);
end $$;

-- A change to accepted documents or the final quotation during final review sends the tender back to documents.
create or replace function public.check_bid_integrity(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text; v_snap jsonb;
begin
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status is distinct from 'FINAL_REVIEW' then return; end if;
  select snapshot into v_snap from final_reviews where tender_id = p_tender_id and is_valid and status = 'IN_REVIEW' order by created_at desc limit 1;
  if v_snap is null or v_snap = bid_snapshot(p_tender_id) then return; end if;
  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Documents or quotation changed' where tender_id = p_tender_id and is_valid and status = 'IN_REVIEW';
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'NOT_STARTED', 'Documents or quotation changed');
  perform _set_stage(p_tender_id, 'DOCUMENTS', 'IN_PROGRESS', 'Documents or quotation changed');
  perform _transition(p_tender_id, 'DOCUMENT_PREPARATION', 'Changed during final review; review again', 'DOCUMENTS');
end $$;
revoke execute on function public.check_bid_integrity(uuid) from public, anon, authenticated;

-- ======================================================================
-- 10. List view, dashboard, reminders
-- ======================================================================
create or replace view public.tender_list_v with (security_invoker = true) as
select t.id, t.organization_id, t.internal_number, t.title, t.buyer_name, t.buyer_reference, t.category, t.city, t.state,
  t.estimated_value, t.currency, t.submission_deadline_at, t.timezone, t.overall_status, t.current_stage, t.manager_id,
  p.full_name as manager_name, t.priority, t.updated_at, t.created_at, t.is_demo, t.archived_at, t.last_status_change_at,
  s.status as current_stage_status, t.stopped_reason
from public.tenders t
left join public.profiles p on p.id = t.manager_id
left join public.tender_stage_instances s on s.tender_id = t.id and s.stage_key = t.current_stage;

create or replace function public.dashboard_summary() returns jsonb
language sql stable security invoker set search_path = public as $$
  with t as (select * from tenders where archived_at is null),
  active as (select * from t where overall_status not in ('SUBMITTED','STOPPED'))
  select jsonb_build_object(
    'active', (select count(*) from active),
    'draft', (select count(*) from t where overall_status = 'DRAFT'),
    'feasibility', (select count(*) from t where overall_status = 'FEASIBILITY_REVIEW'),
    'estimation', (select count(*) from t where overall_status = 'ESTIMATION_IN_PROGRESS'),
    'documents', (select count(*) from t where overall_status = 'DOCUMENT_PREPARATION'),
    'final_review', (select count(*) from t where overall_status = 'FINAL_REVIEW'),
    'submitted', (select count(*) from t where overall_status = 'SUBMITTED'),
    'stopped', (select count(*) from t where overall_status = 'STOPPED'),
    'documents_pending', (select count(*) from tender_checklist_items c join active a on a.id = c.tender_id
                          where c.is_mandatory and c.status not in ('ACCEPTED','NOT_APPLICABLE')),
    'due_7_days', (select count(*) from active where submission_deadline_at between now() and now() + interval '7 days'),
    'overdue', (select count(*) from active where submission_deadline_at < now())
  )
$$;

create or replace function public.run_daily_reminders() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_expired int;
begin
  for r in
    select t.*, (t.submission_deadline_at at time zone t.timezone)::date - (now() at time zone t.timezone)::date as d
    from tenders t
    where t.archived_at is null and t.submission_deadline_at > now() and t.overall_status not in ('SUBMITTED','STOPPED')
      and (t.submission_deadline_at at time zone t.timezone)::date - (now() at time zone t.timezone)::date in (1, 3, 7)
  loop
    perform notify(u, r.id, 'DEADLINE_APPROACHING', 'Submission deadline in ' || r.d || ' day(s)', r.title, '/tenders/' || r.id, 'deadline:' || r.id || ':' || r.d)
    from (select r.manager_id as u
          union select p.id from profiles p where p.organization_id = r.organization_id and p.is_admin and p.is_active) x
    where u is not null;
    v_n := v_n + 1;
  end loop;
  for r in select * from tenders where archived_at is null and overall_status not in ('SUBMITTED','STOPPED')
           and clarification_deadline_at between now() and now() + interval '2 days' loop
    perform notify(r.manager_id, r.id, 'CLARIFICATION_DEADLINE', 'Clarification deadline approaching', r.title, '/tenders/' || r.id, 'clar:' || r.id || ':' || r.clarification_deadline_at::date);
  end loop;
  v_expired := flag_expired_documents();
  return jsonb_build_object('deadline_tenders', v_n, 'expired_documents', v_expired);
end $$;
revoke execute on function public.run_daily_reminders() from public, anon, authenticated;
grant execute on function public.run_daily_reminders() to service_role;
