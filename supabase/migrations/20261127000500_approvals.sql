-- Phase 5: approval templates, steps, requests, decisions, reassignment, outcome routing.

create table public.approval_workflow_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  approval_type text not null check (approval_type in ('BID_AND_ESTIMATE','WAIVER','DEVIATION','EXCEPTION')),
  tender_category text,
  min_value numeric(18,2),
  max_value numeric(18,2),
  priority int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select public._attach_updated_at('approval_workflow_templates');

create table public.approval_workflow_steps (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  template_id uuid not null references public.approval_workflow_templates(id) on delete cascade,
  step_order int not null check (step_order > 0), -- same order = parallel
  name text not null,
  approver_user_id uuid references public.profiles(id),
  approver_role_id uuid references public.roles(id),
  due_days int not null default 2 check (due_days >= 0),
  is_enabled boolean not null default true,
  constraint chk_step_approver check ((approver_user_id is null) <> (approver_role_id is null))
);

create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  batch_id uuid not null,
  approval_type text not null,
  source_entity text not null,
  source_id uuid not null,
  source_version text,
  source_hash text,
  template_id uuid references public.approval_workflow_templates(id),
  step_id uuid references public.approval_workflow_steps(id),
  step_order int not null,
  step_name text not null,
  requested_by uuid not null references public.profiles(id),
  request_comment text,
  approver_id uuid references public.profiles(id),
  approver_role_id uuid references public.roles(id),
  status text not null default 'PENDING' check (status in ('DRAFT','PENDING','UNDER_REVIEW','APPROVED','REJECTED','REVISION_REQUESTED','CANCELLED')),
  due_date date,
  submitted_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_comment text,
  is_stale boolean not null default false,
  created_at timestamptz not null default now()
);
create index idx_approval_requests_tender on public.approval_requests(tender_id);
create index idx_approval_requests_approver on public.approval_requests(approver_id, status);
create index idx_approval_requests_role on public.approval_requests(approver_role_id, status);
create index idx_approval_requests_batch on public.approval_requests(batch_id);

create table public.approval_decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  request_id uuid not null references public.approval_requests(id) on delete cascade,
  decision text not null check (decision in ('UNDER_REVIEW','APPROVED','REJECTED','REVISION_REQUESTED','CANCELLED')),
  comment text,
  source_version text,
  decided_by uuid not null references public.profiles(id),
  decided_at timestamptz not null default now()
);

create table public.approval_reassignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  request_id uuid not null references public.approval_requests(id) on delete cascade,
  from_approver_id uuid,
  from_role_id uuid,
  to_approver_id uuid not null references public.profiles(id),
  reason text not null,
  reassigned_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ---------- default templates per organization (configurable) ----------
create or replace function public.seed_default_approval_templates(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_tpl uuid; v_role uuid := (select id from roles where key = 'approver' and is_system); v_type text;
begin
  foreach v_type in array array['BID_AND_ESTIMATE','WAIVER','DEVIATION','EXCEPTION'] loop
    if not exists (select 1 from approval_workflow_templates where organization_id = p_org and approval_type = v_type) then
      insert into approval_workflow_templates (organization_id, name, approval_type)
      values (p_org, 'Default ' || lower(replace(v_type, '_', ' ')) || ' approval', v_type) returning id into v_tpl;
      insert into approval_workflow_steps (organization_id, template_id, step_order, name, approver_role_id)
      values (p_org, v_tpl, 1, case v_type when 'BID_AND_ESTIMATE' then 'Management / authorized signatory' else 'Approver' end, v_role);
    end if;
  end loop;
end $$;
revoke execute on function public.seed_default_approval_templates(uuid) from public, anon, authenticated;

create or replace function public.organizations_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform seed_default_approval_templates(new.id);
  return new;
end $$;
create trigger trg_org_seed_templates after insert on public.organizations for each row execute function public.organizations_after_insert();
select public.seed_default_approval_templates(id) from public.organizations;

-- ---------- eligibility ----------
create or replace function public.is_eligible_approver(p_request_id uuid, p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from approval_requests r
    join organizations o on o.id = r.organization_id
    where r.id = p_request_id
      and (r.approver_id = p_user or (r.approver_id is null and exists (
        select 1 from user_roles ur join roles ro on ro.id = ur.role_id and ro.is_active
        where ur.user_id = p_user and ur.revoked_at is null and ur.role_id = r.approver_role_id)))
      and (r.requested_by <> p_user or o.allow_self_approval)
  )
$$;

create or replace function public._open_approval_step(p_batch uuid, p_template uuid, p_order int, p_base approval_requests) returns int
language plpgsql security definer set search_path = public as $$
declare s record; v_count int := 0; v_id uuid;
begin
  for s in select * from approval_workflow_steps where template_id = p_template and step_order = p_order and is_enabled loop
    insert into approval_requests (organization_id, tender_id, batch_id, approval_type, source_entity, source_id, source_version, source_hash,
      template_id, step_id, step_order, step_name, requested_by, request_comment, approver_id, approver_role_id, due_date)
    values (p_base.organization_id, p_base.tender_id, p_batch, p_base.approval_type, p_base.source_entity, p_base.source_id, p_base.source_version,
      p_base.source_hash, p_template, s.id, s.step_order, s.name, p_base.requested_by, p_base.request_comment, s.approver_user_id, s.approver_role_id,
      current_date + s.due_days)
    returning id into v_id;
    v_count := v_count + 1;
    if s.approver_user_id is not null then
      perform notify(s.approver_user_id, p_base.tender_id, 'APPROVAL_REQUESTED', 'Approval requested: ' || s.name,
        p_base.approval_type || ' v' || coalesce(p_base.source_version, '-'), '/approvals', 'approval:' || v_id);
    else
      perform notify(ur.user_id, p_base.tender_id, 'APPROVAL_REQUESTED', 'Approval requested: ' || s.name,
        p_base.approval_type || ' v' || coalesce(p_base.source_version, '-'), '/approvals', 'approval:' || v_id)
      from user_roles ur join profiles p on p.id = ur.user_id and p.is_active and p.organization_id = p_base.organization_id
      where ur.role_id = s.approver_role_id and ur.revoked_at is null and ur.user_id <> p_base.requested_by;
    end if;
  end loop;
  return v_count;
end $$;
revoke execute on function public._open_approval_step(uuid, uuid, int, approval_requests) from public, anon, authenticated;

-- Starts an approval batch for a source record. Called by stage functions (not directly by clients).
create or replace function public.start_approval(
  p_tender_id uuid, p_type text, p_source_entity text, p_source_id uuid, p_source_version text, p_source_hash text, p_comment text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_t tenders; v_value numeric; v_tpl uuid; v_first int; v_batch uuid := gen_random_uuid(); v_base approval_requests;
begin
  select * into v_t from tenders where id = p_tender_id;
  v_value := case when p_source_entity = 'estimate_versions'
    then (select quoted_price from estimate_versions where id = p_source_id) else v_t.estimated_value end;
  select id into v_tpl from approval_workflow_templates
  where organization_id = v_t.organization_id and approval_type = p_type and is_active
    and (tender_category is null or tender_category = v_t.category)
    and (min_value is null or coalesce(v_value, 0) >= min_value)
    and (max_value is null or coalesce(v_value, 0) <= max_value)
  order by priority desc, (tender_category is not null) desc, created_at limit 1;
  if v_tpl is null then raise exception 'No active % approval workflow matches this tender', p_type; end if;
  select min(step_order) into v_first from approval_workflow_steps where template_id = v_tpl and is_enabled;
  if v_first is null then raise exception 'Approval workflow has no enabled steps'; end if;

  -- Any open batch for the same source is cancelled (a new version supersedes it).
  update approval_requests set status = 'CANCELLED', decision_comment = 'Superseded by a new submission'
  where source_entity = p_source_entity and source_id = p_source_id and status in ('PENDING','UNDER_REVIEW');

  v_base.organization_id := v_t.organization_id; v_base.tender_id := p_tender_id; v_base.approval_type := p_type;
  v_base.source_entity := p_source_entity; v_base.source_id := p_source_id; v_base.source_version := p_source_version;
  v_base.source_hash := p_source_hash; v_base.requested_by := auth.uid(); v_base.request_comment := p_comment;
  perform _open_approval_step(v_batch, v_tpl, v_first, v_base);
  perform write_audit(v_t.organization_id, p_tender_id, 'approval_requests', v_batch::text, 'start', null,
    jsonb_build_object('type', p_type, 'source', p_source_entity, 'source_id', p_source_id, 'version', p_source_version), p_comment, p_source_version);
  return v_batch;
end $$;
revoke execute on function public.start_approval(uuid, text, text, uuid, text, text, text) from public, anon, authenticated;

-- Applies the final outcome of a batch to its source record.
create or replace function public._apply_approval_outcome(p_batch uuid, p_outcome text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v estimate_versions; v_status text;
begin
  select * into r from approval_requests where batch_id = p_batch order by step_order desc, decided_at desc nulls last limit 1;

  if r.source_entity = 'estimate_versions' then
    select * into v from estimate_versions where id = r.source_id;
    select overall_status into v_status from tenders where id = r.tender_id;
    perform set_config('tenderflow.estimate_engine', 'on', true);
    if p_outcome = 'APPROVED' then
      update estimate_versions set status = 'SUPERSEDED' where estimate_id = v.estimate_id and status = 'APPROVED' and id <> v.id;
      update estimate_versions set status = 'APPROVED', approved_at = now() where id = v.id;
      update estimates set current_approved_version_id = v.id where id = v.estimate_id;
      perform _set_stage(r.tender_id, 'ESTIMATION', 'COMPLETED', 'Estimate v' || v.version_no || ' approved', 'estimate_versions', v.id, v.version_no::text);
      perform _set_stage(r.tender_id, 'APPROVAL', 'COMPLETED', 'Approvals complete', 'estimate_versions', v.id, v.version_no::text);
      if v_status = 'PENDING_APPROVAL' then
        perform _transition(r.tender_id, 'APPROVED_FOR_BID', 'Bid and estimate v' || v.version_no || ' approved', 'DOCUMENTS', 'estimate_versions', v.id, v.version_no::text);
      end if;
    elsif p_outcome in ('REVISION_REQUESTED','REJECTED','CANCELLED') then
      update estimate_versions set status = case p_outcome when 'REJECTED' then 'REJECTED' when 'CANCELLED' then 'DRAFT' else 'REVISION_REQUESTED' end
      where id = v.id;
      perform _set_stage(r.tender_id, 'ESTIMATION', 'REVISION_REQUIRED', p_comment, 'estimate_versions', v.id, v.version_no::text);
      perform _set_stage(r.tender_id, 'APPROVAL', case p_outcome when 'REJECTED' then 'REJECTED' when 'CANCELLED' then 'NOT_STARTED' else 'REVISION_REQUIRED' end,
        p_comment, 'estimate_versions', v.id, v.version_no::text);
      if v_status = 'PENDING_APPROVAL' then
        perform _transition(r.tender_id, 'ESTIMATION_IN_PROGRESS', p_outcome || ': ' || coalesce(p_comment, ''), 'ESTIMATION', 'estimate_versions', v.id, v.version_no::text);
      end if;
      perform notify(v.submitted_by, r.tender_id, 'APPROVAL_DECIDED', 'Estimate v' || v.version_no || ': ' || lower(replace(p_outcome, '_', ' ')),
        p_comment, '/tenders/' || r.tender_id || '/estimation', 'est-outcome:' || p_batch);
    end if;
    perform set_config('tenderflow.estimate_engine', 'off', true);
  elsif r.source_entity = 'tender_checklist_items' then
    perform _apply_checklist_waiver_outcome(r.source_id, p_outcome, p_comment);
  elsif r.source_entity = 'technical_responses' then
    perform _apply_technical_deviation_outcome(r.source_id, p_outcome, p_comment);
  elsif r.source_entity = 'financial_bid_versions' then
    perform _apply_financial_deviation_outcome(r.source_id, p_outcome, p_comment);
  elsif r.source_entity = 'submission_exceptions' then
    perform _apply_submission_exception_outcome(r.source_id, p_outcome, p_comment);
  end if;

  if p_outcome = 'APPROVED' then
    perform notify(r.requested_by, r.tender_id, 'APPROVAL_DECIDED', 'Approved: ' || r.approval_type, p_comment,
      '/tenders/' || r.tender_id || '/approvals', 'approval-done:' || p_batch);
  end if;
end $$;
revoke execute on function public._apply_approval_outcome(uuid, text, text) from public, anon, authenticated;

create or replace function public.decide_approval(p_request_id uuid, p_decision text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_hash text; v_next int;
begin
  perform require_permission('approval_decisions', 'update');
  select * into r from approval_requests where id = p_request_id for update;
  if r.id is null then raise exception 'Approval request not found'; end if;
  if r.organization_id <> current_org_id() then raise exception 'Approval request not found'; end if;
  if not is_eligible_approver(p_request_id) then
    raise exception 'You are not the assigned approver, or self-approval is not allowed' using errcode = '42501';
  end if;
  if r.status not in ('PENDING','UNDER_REVIEW') then raise exception 'Request is already %', r.status; end if;
  if p_decision not in ('UNDER_REVIEW','APPROVED','REJECTED','REVISION_REQUESTED') then raise exception 'Invalid decision'; end if;
  if p_decision in ('REJECTED','REVISION_REQUESTED') then perform require_reason(p_comment); end if;

  -- Staleness: the source must be unchanged since submission.
  if r.source_entity = 'estimate_versions' then
    v_hash := estimate_content_hash(r.source_id);
    if v_hash is distinct from r.source_hash then
      update approval_requests set is_stale = true where batch_id = r.batch_id;
      raise exception 'The estimate changed after submission; this approval is stale';
    end if;
  end if;

  insert into approval_decisions (organization_id, tender_id, request_id, decision, comment, source_version, decided_by)
  values (r.organization_id, r.tender_id, r.id, p_decision, p_comment, r.source_version, auth.uid());

  if p_decision = 'UNDER_REVIEW' then
    update approval_requests set status = 'UNDER_REVIEW', approver_id = coalesce(approver_id, auth.uid()) where id = r.id;
    return;
  end if;

  update approval_requests set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_comment = p_comment where id = r.id;

  if p_decision in ('REJECTED','REVISION_REQUESTED') then
    update approval_requests set status = 'CANCELLED', decision_comment = 'Closed: another approver decided ' || p_decision
    where batch_id = r.batch_id and status in ('PENDING','UNDER_REVIEW');
    perform _apply_approval_outcome(r.batch_id, p_decision, p_comment);
    return;
  end if;

  -- Approved: wait for parallel steps, then open the next step or finish.
  if exists (select 1 from approval_requests where batch_id = r.batch_id and step_order = r.step_order and status in ('PENDING','UNDER_REVIEW')) then
    return;
  end if;
  select min(step_order) into v_next from approval_workflow_steps where template_id = r.template_id and is_enabled and step_order > r.step_order;
  if v_next is not null then
    perform _open_approval_step(r.batch_id, r.template_id, v_next, r);
  else
    perform _apply_approval_outcome(r.batch_id, 'APPROVED', p_comment);
  end if;
end $$;

create or replace function public.cancel_approval_batch(p_request_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests;
begin
  perform require_reason(p_reason);
  select * into r from approval_requests where id = p_request_id;
  if r.id is null then raise exception 'Not found'; end if;
  if r.requested_by <> auth.uid() then perform require_tender_permission(r.tender_id, 'approvals', 'delete'); end if;
  if not exists (select 1 from approval_requests where batch_id = r.batch_id and status in ('PENDING','UNDER_REVIEW')) then
    raise exception 'Nothing pending to cancel';
  end if;
  update approval_requests set status = 'CANCELLED', decision_comment = p_reason where batch_id = r.batch_id and status in ('PENDING','UNDER_REVIEW');
  insert into approval_decisions (organization_id, tender_id, request_id, decision, comment, source_version, decided_by)
  values (r.organization_id, r.tender_id, r.id, 'CANCELLED', p_reason, r.source_version, auth.uid());
  perform _apply_approval_outcome(r.batch_id, 'CANCELLED', p_reason);
end $$;

create or replace function public.reassign_approval(p_request_id uuid, p_to uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests;
begin
  perform require_reason(p_reason);
  select * into r from approval_requests where id = p_request_id for update;
  perform require_tender_permission(r.tender_id, 'approvals', 'update');
  if r.status not in ('PENDING','UNDER_REVIEW') then raise exception 'Only pending requests can be reassigned'; end if;
  if p_to = r.requested_by and not (select allow_self_approval from organizations where id = r.organization_id) then
    raise exception 'Cannot reassign to the requester';
  end if;
  if not exists (
    select 1 from user_roles ur join role_permissions rp on rp.role_id = ur.role_id join permissions p on p.id = rp.permission_id
    join roles ro on ro.id = ur.role_id and ro.is_active
    where ur.user_id = p_to and ur.revoked_at is null and (p.key = 'approval_decisions:update' or ro.is_super_admin)) then
    raise exception 'New approver must hold approval_decisions:update';
  end if;
  insert into approval_reassignments (organization_id, tender_id, request_id, from_approver_id, from_role_id, to_approver_id, reason, reassigned_by)
  values (r.organization_id, r.tender_id, r.id, r.approver_id, r.approver_role_id, p_to, p_reason, auth.uid());
  update approval_requests set approver_id = p_to, status = 'PENDING' where id = r.id;
  perform notify(p_to, r.tender_id, 'APPROVAL_REQUESTED', 'Approval reassigned to you: ' || r.step_name, p_reason, '/approvals', 'approval:' || r.id || ':' || p_to);
end $$;

-- ---------- RLS ----------
alter table public.approval_workflow_templates enable row level security;
alter table public.approval_workflow_steps enable row level security;
create policy tpl_select on public.approval_workflow_templates for select to authenticated
  using (organization_id = (select current_org_id()) and ((select has_permission('settings','read')) or (select has_permission('approvals','read'))));
create policy tpl_write on public.approval_workflow_templates for all to authenticated
  using (organization_id = (select current_org_id()) and (select has_permission('settings','update')))
  with check (organization_id = (select current_org_id()) and (select has_permission('settings','update')));
create policy steps_select on public.approval_workflow_steps for select to authenticated
  using (organization_id = (select current_org_id()) and ((select has_permission('settings','read')) or (select has_permission('approvals','read'))));
create policy steps_write on public.approval_workflow_steps for all to authenticated
  using (organization_id = (select current_org_id()) and (select has_permission('settings','update')))
  with check (organization_id = (select current_org_id()) and (select has_permission('settings','update')));
create trigger trg_tpl_defaults before insert on public.approval_workflow_templates for each row execute function public.set_row_defaults();
create trigger trg_steps_defaults before insert on public.approval_workflow_steps for each row execute function public.set_row_defaults();

alter table public.approval_requests enable row level security;
create policy approval_requests_select on public.approval_requests for select to authenticated
  using (public.has_tender_permission(tender_id, 'approvals', 'read') or public.is_eligible_approver(id));
revoke insert, update, delete on public.approval_requests from anon, authenticated;

alter table public.approval_decisions enable row level security;
create policy approval_decisions_select on public.approval_decisions for select to authenticated
  using (public.has_tender_permission(tender_id, 'approvals', 'read') or public.is_eligible_approver(request_id));
revoke insert, update, delete on public.approval_decisions from anon, authenticated;

select public._apply_tender_rls('approval_reassignments', 'approvals', 'r');

-- Approvers see the tender they must decide on (read only), even outside their data scope.
create or replace function public.is_tender_assigned(p_tender_id uuid, p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tenders t where t.id = p_tender_id and (t.manager_id = p_user or t.created_by = p_user or t.hold_owner_id = p_user))
    or exists (select 1 from tender_assignments a where a.tender_id = p_tender_id and a.removed_at is null
               and (a.user_id = p_user or a.team_id in (select team_id from team_members where user_id = p_user)))
    or exists (select 1 from tasks k where k.tender_id = p_tender_id and k.assignee_id = p_user)
    or exists (select 1 from tender_stage_instances s where s.tender_id = p_tender_id and s.owner_id = p_user)
    or exists (select 1 from approval_requests r where r.tender_id = p_tender_id and r.status in ('PENDING','UNDER_REVIEW')
               and public.is_eligible_approver(r.id, p_user))
$$;

select public._attach_audit(t) from unnest(array['approval_workflow_templates','approval_workflow_steps','approval_decisions','approval_reassignments']) t;
