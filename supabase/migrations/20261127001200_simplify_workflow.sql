-- Simplified workflow (manager's flow): 9 stages.
-- INTAKE → FEASIBILITY → ESTIMATION → APPROVAL → DOCUMENTS → VALIDATION → FINAL_REVIEW → SUBMISSION → RESULT
-- Removed: screening stage, risk register, feasibility sections/conditions, technical matrix, bid packages,
-- financial bid versions, approval thresholds/parallel/reassignment, checklist waivers via approval,
-- document types, submission exceptions, post-submission events, handover, reports (except dashboard), task dependencies.

-- ======================================================================
-- 1. Drop removed functions
-- ======================================================================
drop function if exists public.request_technical_deviation(uuid, text);
drop function if exists public._apply_technical_deviation_outcome(uuid, text, text);
drop function if exists public.ensure_technical_responses(uuid);
drop function if exists public.set_envelope_mode(uuid, text);
drop function if exists public.ensure_bid_packages(uuid);
drop function if exists public.new_package_version(uuid, text);
drop function if exists public.package_content_hash(uuid);
drop function if exists public.freeze_package_version(uuid);
drop function if exists public.create_financial_bid_version(uuid);
drop function if exists public.recalc_financial_bid(uuid);
drop function if exists public.request_financial_deviation(uuid, text);
drop function if exists public._apply_financial_deviation_outcome(uuid, text, text);
drop function if exists public.freeze_financial_bid(uuid);
drop function if exists public.request_submission_exception(uuid, text, text);
drop function if exists public._apply_submission_exception_outcome(uuid, text, text);
drop function if exists public._approved_exception(uuid, text);
drop function if exists public.add_post_submission_event(uuid, text, timestamptz, text, text, uuid, uuid, text, date);
drop function if exists public.accept_handover(uuid);
drop function if exists public.reassign_approval(uuid, uuid, text);
drop function if exists public.request_checklist_waiver(uuid, text, text);
drop function if exists public._apply_checklist_waiver_outcome(uuid, text, text);
drop function if exists public.complete_document_stage(uuid);
drop function if exists public.record_screening_decision(uuid, text, text, text, uuid, date);
drop function if exists public.start_screening(uuid);
drop function if exists public.ensure_feasibility_sections(uuid);
drop function if exists public.sign_off_feasibility_section(uuid, text, text);
drop function if exists public.record_feasibility_result(uuid, text, text, text);
drop function if exists public.return_to_bid_preparation(uuid, text);
drop function if exists public.report_pipeline();
drop function if exists public.report_stage_ageing();
drop function if exists public.report_approval_turnaround();
drop function if exists public.report_no_bid_reasons();
drop function if exists public.report_submissions();
drop function if exists public.report_estimate_vs_quote();
drop function if exists public.report_workload();

-- ======================================================================
-- 2. Drop removed tables (and their triggers/policies)
-- ======================================================================
drop view if exists public.document_center_v;
drop table if exists public.bid_package_documents cascade;
drop table if exists public.bid_package_versions cascade;
drop table if exists public.bid_packages cascade;
drop table if exists public.financial_bid_items cascade;
drop table if exists public.financial_bid_versions cascade;
drop table if exists public.technical_responses cascade;
drop table if exists public.post_submission_events cascade;
drop table if exists public.tender_handover_records cascade;
drop table if exists public.submission_exceptions cascade;
drop table if exists public.risk_register cascade;
drop table if exists public.feasibility_conditions cascade;
drop table if exists public.feasibility_section_reviews cascade;
drop table if exists public.screening_decisions cascade;
drop table if exists public.approval_reassignments cascade;
drop table if exists public.document_types cascade;

drop function if exists public._package_module(uuid);
drop function if exists public.package_document_guard();
drop function if exists public.financial_bid_guard();
drop function if exists public.technical_response_guard();
drop function if exists public.handover_guard();
drop function if exists public.feasibility_section_guard();

alter table public.tenders drop column if exists envelope_mode;
alter table public.submission_attempts drop column if exists late_exception_id, drop column if exists evidence_exception_id;
alter table public.tender_checklist_items drop column if exists document_type_id;
alter table public.checklist_template_items drop column if exists document_type_id;
alter table public.tasks drop column if exists depends_on_task_id;
alter table public.organizations drop column if exists required_feasibility_sections;

-- ======================================================================
-- 3. Modules and permissions
-- ======================================================================
-- Requirements move from the screening module to feasibility.
drop policy if exists tender_requirements_select on public.tender_requirements;
drop policy if exists tender_requirements_insert on public.tender_requirements;
drop policy if exists tender_requirements_update on public.tender_requirements;
drop policy if exists tender_requirements_delete on public.tender_requirements;
drop trigger if exists trg_tender_requirements_lock_parent on public.tender_requirements;
select public._apply_tender_rls('tender_requirements', 'feasibility', 'rw');

update public.documents set module_key = 'documents' where module_key in ('technical_bid','financial_bid');
alter table public.documents drop constraint if exists documents_module_key_check;
alter table public.documents add constraint documents_module_key_check
  check (module_key in ('documents','submission','outcomes','estimation','approvals'));

delete from public.role_permissions where permission_id in (
  select id from public.permissions where module_key in ('screening','risks','technical_bid','financial_bid','reports'));
delete from public.role_permission_defaults where permission_id in (
  select id from public.permissions where module_key in ('screening','risks','technical_bid','financial_bid','reports'));
delete from public.permissions where module_key in ('screening','risks','technical_bid','financial_bid','reports');
delete from public.modules where key in ('screening','risks','technical_bid','financial_bid','reports');
update public.modules set description = 'Requirements, feasibility form and decision' where key = 'feasibility';
update public.modules set description = 'Tender result (awarded / not awarded)' where key = 'outcomes';
-- Coordinators did screening; screening is now part of feasibility.
insert into public.role_permission_defaults (role_key, permission_id)
select 'tender_coordinator', id from public.permissions where key in ('feasibility:create','feasibility:update')
on conflict do nothing;
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where r.key = 'tender_coordinator' and r.is_system and p.key in ('feasibility:create','feasibility:update')
on conflict do nothing;

create or replace function public.audit_entity_module(p_entity text) returns text
language sql immutable as $$
  select case
    when p_entity in ('estimates','estimate_versions','estimate_items','estimate_cost_heads','quotation_terms') then 'estimation'
    when p_entity in ('approval_requests','approval_decisions') then 'approvals'
    when p_entity in ('feasibility_assessments','feasibility_forms','tender_requirements') then 'feasibility'
    when p_entity in ('tender_checklist_items','document_reviews') then 'checklist'
    when p_entity in ('submission_attempts','submission_files') then 'submission'
    when p_entity in ('final_reviews') then 'final_review'
    when p_entity in ('validation_runs','validation_results','readiness_confirmations') then 'validation'
    when p_entity in ('tender_outcomes') then 'outcomes'
    else 'tenders'
  end
$$;

-- ======================================================================
-- 4. Statuses and stages
-- ======================================================================
update public.tenders set overall_status = case overall_status
    when 'RECEIVED' then 'FEASIBILITY_REVIEW' when 'SCREENING' then 'FEASIBILITY_REVIEW'
    when 'BID_PREPARATION' then 'DOCUMENT_PREPARATION' when 'POST_SUBMISSION_TRACKING' then 'SUBMITTED'
    else overall_status end,
  hold_return_status = case hold_return_status
    when 'RECEIVED' then 'FEASIBILITY_REVIEW' when 'SCREENING' then 'FEASIBILITY_REVIEW'
    when 'BID_PREPARATION' then 'DOCUMENT_PREPARATION' when 'POST_SUBMISSION_TRACKING' then 'SUBMITTED'
    else hold_return_status end,
  current_stage = case current_stage
    when 'SCREENING' then 'FEASIBILITY' when 'BID_PREPARATION' then 'DOCUMENTS' when 'POST_SUBMISSION' then 'RESULT'
    else current_stage end;

alter table public.tenders drop constraint if exists chk_overall_status;
alter table public.tenders add constraint chk_overall_status check (overall_status in ('DRAFT','FEASIBILITY_REVIEW',
  'ESTIMATION_IN_PROGRESS','PENDING_APPROVAL','APPROVED_FOR_BID','DOCUMENT_PREPARATION','PRE_SUBMISSION_VALIDATION',
  'FINAL_REVIEW','READY_TO_SUBMIT','SUBMISSION_IN_PROGRESS','SUBMITTED','AWARDED','NOT_AWARDED','NO_BID','ON_HOLD','CANCELLED','CLOSED'));

alter table public.tender_stage_instances drop constraint if exists tender_stage_instances_stage_key_check;
delete from public.tender_stage_instances where stage_key in ('SCREENING','BID_PREPARATION');
update public.tender_stage_instances set stage_key = 'RESULT' where stage_key = 'POST_SUBMISSION';
update public.tender_stage_instances set sort_order = case stage_key
  when 'INTAKE' then 1 when 'FEASIBILITY' then 2 when 'ESTIMATION' then 3 when 'APPROVAL' then 4 when 'DOCUMENTS' then 5
  when 'VALIDATION' then 6 when 'FINAL_REVIEW' then 7 when 'SUBMISSION' then 8 when 'RESULT' then 9 end;
alter table public.tender_stage_instances add constraint tender_stage_instances_stage_key_check check (stage_key in
  ('INTAKE','FEASIBILITY','ESTIMATION','APPROVAL','DOCUMENTS','VALIDATION','FINAL_REVIEW','SUBMISSION','RESULT'));

delete from public.tender_status_transitions;
insert into public.tender_status_transitions values
  ('DRAFT','FEASIBILITY_REVIEW'),
  ('FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS'), ('FEASIBILITY_REVIEW','NO_BID'),
  ('ESTIMATION_IN_PROGRESS','PENDING_APPROVAL'), ('ESTIMATION_IN_PROGRESS','NO_BID'),
  ('PENDING_APPROVAL','APPROVED_FOR_BID'), ('PENDING_APPROVAL','ESTIMATION_IN_PROGRESS'), ('PENDING_APPROVAL','NO_BID'),
  ('APPROVED_FOR_BID','DOCUMENT_PREPARATION'),
  ('DOCUMENT_PREPARATION','PRE_SUBMISSION_VALIDATION'),
  ('PRE_SUBMISSION_VALIDATION','FINAL_REVIEW'), ('PRE_SUBMISSION_VALIDATION','DOCUMENT_PREPARATION'),
  ('FINAL_REVIEW','READY_TO_SUBMIT'), ('FINAL_REVIEW','DOCUMENT_PREPARATION'), ('FINAL_REVIEW','NO_BID'),
  ('READY_TO_SUBMIT','SUBMISSION_IN_PROGRESS'), ('READY_TO_SUBMIT','DOCUMENT_PREPARATION'),
  ('SUBMISSION_IN_PROGRESS','SUBMITTED'), ('SUBMISSION_IN_PROGRESS','READY_TO_SUBMIT'),
  ('SUBMITTED','AWARDED'), ('SUBMITTED','NOT_AWARDED'),
  ('AWARDED','CLOSED'), ('NOT_AWARDED','CLOSED'), ('NO_BID','CLOSED'), ('CANCELLED','CLOSED');

-- ======================================================================
-- 5. Tender creation and intake
-- ======================================================================
create table public.feasibility_forms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null unique references public.tenders(id) on delete cascade,
  technical_notes text,
  eligibility_notes text,
  operational_notes text,
  financial_notes text,
  legal_notes text,
  schedule_notes text,
  risk_notes text,
  owner_id uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
select public._attach_updated_at('feasibility_forms');
insert into public.feasibility_forms (organization_id, tender_id) select organization_id, id from public.tenders on conflict do nothing;
select public._apply_tender_rls('feasibility_forms', 'feasibility', 'ru');
revoke update on public.feasibility_forms from authenticated;
grant select on public.feasibility_forms to authenticated;
grant update (technical_notes, eligibility_notes, operational_notes, financial_notes, legal_notes, schedule_notes, risk_notes, owner_id)
  on public.feasibility_forms to authenticated;
create or replace function public.feasibility_form_stamp() returns trigger language plpgsql as $$
begin new.updated_by := auth.uid(); return new; end $$;
create trigger trg_feasibility_form_stamp before update on public.feasibility_forms for each row execute function public.feasibility_form_stamp();
select public._attach_audit('feasibility_forms');

alter table public.feasibility_assessments drop constraint if exists feasibility_assessments_result_check;
update public.feasibility_assessments set result = case result
  when 'FEASIBLE_WITH_CONDITIONS' then 'FEASIBLE' when 'PENDING_INFORMATION' then 'NEED_INFO' else result end;
alter table public.feasibility_assessments add constraint feasibility_assessments_result_check
  check (result in ('FEASIBLE','NOT_FEASIBLE','NEED_INFO','HOLD'));
alter table public.feasibility_assessments alter column recommendation drop not null;
alter table public.feasibility_assessments add column if not exists hold_owner_id uuid references public.profiles(id);
alter table public.feasibility_assessments add column if not exists hold_review_date date;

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
  select v_org, v_id, s.key, s.ord from unnest(array['INTAKE','FEASIBILITY','ESTIMATION','APPROVAL','DOCUMENTS',
    'VALIDATION','FINAL_REVIEW','SUBMISSION','RESULT']) with ordinality as s(key, ord);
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
  perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Feasibility check started');
  perform _transition(p_tender_id, 'FEASIBILITY_REVIEW', 'Intake complete', 'FEASIBILITY');
  insert into tasks (organization_id, tender_id, stage_key, title, assignee_id, priority, due_date, created_by)
  values (v_t.organization_id, p_tender_id, 'FEASIBILITY', 'Feasibility check: ' || v_t.title, v_t.manager_id, v_t.priority,
          least((v_t.submission_deadline_at at time zone v_t.timezone)::date, current_date + 3), auth.uid());
end $$;

-- ======================================================================
-- 6. Feasibility decision
-- ======================================================================
create or replace function public.record_feasibility_decision(
  p_tender_id uuid, p_decision text, p_reason text, p_notes text, p_hold_owner uuid, p_hold_review_date date
) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_f feasibility_forms; v_id uuid;
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'update');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status <> 'FEASIBILITY_REVIEW' then
    raise exception 'Feasibility decision is recorded during feasibility review (status %)', v_t.overall_status;
  end if;
  if p_decision not in ('FEASIBLE','NOT_FEASIBLE','NEED_INFO','HOLD') then raise exception 'Invalid decision'; end if;
  if p_decision <> 'FEASIBLE' then perform require_reason(p_reason); end if;
  if p_decision = 'FEASIBLE' then
    select * into v_f from feasibility_forms where tender_id = p_tender_id;
    if coalesce(btrim(v_f.technical_notes), '') = '' or coalesce(btrim(v_f.financial_notes), '') = '' then
      raise exception 'Fill at least the technical and financial notes before marking feasible' using errcode = '22023';
    end if;
  end if;
  if p_decision = 'HOLD' and (p_hold_owner is null or p_hold_review_date is null) then
    raise exception 'Hold requires an owner and review date';
  end if;

  insert into feasibility_assessments (organization_id, tender_id, result, recommendation, notes, decided_by, hold_owner_id, hold_review_date)
  values (v_t.organization_id, p_tender_id, p_decision, p_reason, p_notes, auth.uid(), p_hold_owner, p_hold_review_date)
  returning id into v_id;

  case p_decision
    when 'FEASIBLE' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'COMPLETED', coalesce(p_reason, 'Feasible'), 'feasibility_assessments', v_id);
      perform _set_stage(p_tender_id, 'ESTIMATION', 'IN_PROGRESS', 'Feasibility complete');
      perform _transition(p_tender_id, 'ESTIMATION_IN_PROGRESS', 'Feasible' || coalesce(': ' || p_reason, ''), 'ESTIMATION', 'feasibility_assessments', v_id);
    when 'NOT_FEASIBLE' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'COMPLETED', p_reason, 'feasibility_assessments', v_id);
      perform _transition(p_tender_id, 'NO_BID', 'Not feasible: ' || p_reason, 'FEASIBILITY', 'feasibility_assessments', v_id);
    when 'NEED_INFO' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'WAITING_FOR_INFORMATION', p_reason, 'feasibility_assessments', v_id);
    when 'HOLD' then
      perform hold_tender(p_tender_id, p_reason, p_hold_owner, p_hold_review_date);
  end case;
end $$;

create or replace function public.declare_no_bid(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS','PENDING_APPROVAL') then
    raise exception 'No-bid is recorded during feasibility, estimation or approval';
  end if;
  perform _transition(p_tender_id, 'NO_BID', p_reason);
end $$;

-- ======================================================================
-- 7. Approvals: one ordered sequence of approvers per organization
-- ======================================================================
delete from public.approval_decisions where request_id in (select id from public.approval_requests where source_entity <> 'estimate_versions');
delete from public.approval_requests where source_entity <> 'estimate_versions';
delete from public.approval_workflow_templates where approval_type <> 'BID_AND_ESTIMATE';
-- Keep the oldest template per organization.
delete from public.approval_workflow_templates t where exists (
  select 1 from public.approval_workflow_templates o where o.organization_id = t.organization_id and o.created_at < t.created_at);
alter table public.approval_workflow_templates drop column if exists tender_category, drop column if exists min_value,
  drop column if exists max_value, drop column if exists priority;
alter table public.approval_workflow_templates drop constraint if exists approval_workflow_templates_approval_type_check;
alter table public.approval_workflow_templates add constraint approval_workflow_templates_approval_type_check check (approval_type = 'BID_AND_ESTIMATE');
create unique index if not exists uq_approval_template_org on public.approval_workflow_templates(organization_id);
-- Strictly sequential: renumber steps 1..n and make order unique.
update public.approval_workflow_steps s set step_order = r.rn
from (select id, row_number() over (partition by template_id order by step_order, id) as rn from public.approval_workflow_steps) r
where r.id = s.id;
alter table public.approval_workflow_steps add constraint uq_step_order unique (template_id, step_order) deferrable initially deferred;

create or replace function public.seed_default_approval_templates(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_tpl uuid;
begin
  if exists (select 1 from approval_workflow_templates where organization_id = p_org) then return; end if;
  insert into approval_workflow_templates (organization_id, name, approval_type) values (p_org, 'Bid and quotation approval', 'BID_AND_ESTIMATE')
  returning id into v_tpl;
  insert into approval_workflow_steps (organization_id, template_id, step_order, name, approver_role_id)
  values (p_org, v_tpl, 1, 'Management approval', (select id from roles where key = 'approver' and is_system));
end $$;

create or replace function public.start_approval(
  p_tender_id uuid, p_type text, p_source_entity text, p_source_id uuid, p_source_version text, p_source_hash text, p_comment text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_tpl uuid; v_first int; v_batch uuid := gen_random_uuid(); v_base approval_requests;
begin
  select * into v_t from tenders where id = p_tender_id;
  select id into v_tpl from approval_workflow_templates where organization_id = v_t.organization_id and is_active;
  if v_tpl is null then raise exception 'No active approval sequence. Set approvers in Settings → Approvals'; end if;
  select min(step_order) into v_first from approval_workflow_steps where template_id = v_tpl and is_enabled;
  if v_first is null then raise exception 'The approval sequence has no enabled approvers'; end if;
  update approval_requests set status = 'CANCELLED', decision_comment = 'Superseded by a new submission'
  where source_entity = p_source_entity and source_id = p_source_id and status in ('PENDING','UNDER_REVIEW');
  v_base.organization_id := v_t.organization_id; v_base.tender_id := p_tender_id; v_base.approval_type := p_type;
  v_base.source_entity := p_source_entity; v_base.source_id := p_source_id; v_base.source_version := p_source_version;
  v_base.source_hash := p_source_hash; v_base.requested_by := auth.uid(); v_base.request_comment := p_comment;
  perform _open_approval_step(v_batch, v_tpl, v_first, v_base);
  perform write_audit(v_t.organization_id, p_tender_id, 'approval_requests', v_batch::text, 'start', null,
    jsonb_build_object('source', p_source_entity, 'source_id', p_source_id, 'version', p_source_version), p_comment, p_source_version);
  return v_batch;
end $$;
revoke execute on function public.start_approval(uuid, text, text, uuid, text, text, text) from public, anon, authenticated;

create or replace function public._apply_approval_outcome(p_batch uuid, p_outcome text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v estimate_versions; v_status text;
begin
  select * into r from approval_requests where batch_id = p_batch order by step_order desc, decided_at desc nulls last limit 1;
  if r.source_entity <> 'estimate_versions' then return; end if;
  select * into v from estimate_versions where id = r.source_id;
  select overall_status into v_status from tenders where id = r.tender_id;
  perform set_config('tenderflow.estimate_engine', 'on', true);
  if p_outcome = 'APPROVED' then
    update estimate_versions set status = 'SUPERSEDED' where estimate_id = v.estimate_id and status = 'APPROVED' and id <> v.id;
    update estimate_versions set status = 'APPROVED', approved_at = now() where id = v.id;
    update estimates set current_approved_version_id = v.id where id = v.estimate_id;
    perform _set_stage(r.tender_id, 'ESTIMATION', 'COMPLETED', 'Quotation v' || v.version_no || ' approved', 'estimate_versions', v.id, v.version_no::text);
    perform _set_stage(r.tender_id, 'APPROVAL', 'COMPLETED', 'Approvals complete', 'estimate_versions', v.id, v.version_no::text);
    if v_status = 'PENDING_APPROVAL' then
      perform _transition(r.tender_id, 'APPROVED_FOR_BID', 'Quotation v' || v.version_no || ' approved', 'DOCUMENTS', 'estimate_versions', v.id, v.version_no::text);
    end if;
    perform notify(r.requested_by, r.tender_id, 'APPROVAL_DECIDED', 'Approved: quotation v' || v.version_no, p_comment,
      '/tenders/' || r.tender_id || '/approvals', 'approval-done:' || p_batch);
  else
    update estimate_versions set status = case p_outcome when 'REJECTED' then 'REJECTED' when 'CANCELLED' then 'DRAFT' else 'REVISION_REQUESTED' end
    where id = v.id;
    perform _set_stage(r.tender_id, 'ESTIMATION', 'REVISION_REQUIRED', p_comment, 'estimate_versions', v.id, v.version_no::text);
    perform _set_stage(r.tender_id, 'APPROVAL', case p_outcome when 'REJECTED' then 'REJECTED' when 'CANCELLED' then 'NOT_STARTED' else 'REVISION_REQUIRED' end,
      p_comment, 'estimate_versions', v.id, v.version_no::text);
    if v_status = 'PENDING_APPROVAL' then
      perform _transition(r.tender_id, 'ESTIMATION_IN_PROGRESS', p_outcome || ': ' || coalesce(p_comment, ''), 'ESTIMATION', 'estimate_versions', v.id, v.version_no::text);
    end if;
    perform notify(v.submitted_by, r.tender_id, 'APPROVAL_DECIDED', 'Quotation v' || v.version_no || ': ' || lower(replace(p_outcome, '_', ' ')),
      p_comment, '/tenders/' || r.tender_id || '/estimation', 'est-outcome:' || p_batch);
  end if;
  perform set_config('tenderflow.estimate_engine', 'off', true);
end $$;
revoke execute on function public._apply_approval_outcome(uuid, text, text) from public, anon, authenticated;

-- ======================================================================
-- 8. Checklist: N/A by reviewer with reason (no approval loop)
-- ======================================================================
update public.tender_checklist_items set status = 'NOT_APPLICABLE' where status = 'WAIVED';
alter table public.tender_checklist_items drop constraint if exists tender_checklist_items_status_check;
alter table public.tender_checklist_items add constraint tender_checklist_items_status_check check (status in
  ('NOT_STARTED','REQUESTED','IN_PROGRESS','UPLOADED','UNDER_REVIEW','ACCEPTED','REJECTED','REVISION_REQUIRED','EXPIRED','NOT_APPLICABLE'));
alter table public.tender_checklist_items drop column if exists waiver_kind;
alter table public.tender_checklist_items drop column if exists waiver_status;
alter table public.tender_checklist_items rename column waiver_reason to na_reason;

create or replace function public.checklist_item_guard() returns trigger
language plpgsql as $$
begin
  if current_setting('tenderflow.checklist_engine', true) is distinct from 'on' and (
       new.status is distinct from old.status or new.accepted_version_id is distinct from old.accepted_version_id
    or new.reviewer_id is distinct from old.reviewer_id or new.rejection_reason is distinct from old.rejection_reason
    or new.na_reason is distinct from old.na_reason or new.approved_at is distinct from old.approved_at
    or new.document_id is distinct from old.document_id
    or (new.is_mandatory is distinct from old.is_mandatory and old.is_mandatory)
    or (new.expiry_date is distinct from old.expiry_date and old.status in ('ACCEPTED','EXPIRED'))) then
    raise exception 'Use the checklist actions to change status, review, N/A or linked document' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public._checklist_update(p_item_id uuid, p_patch jsonb) returns tender_checklist_items
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  perform set_config('tenderflow.checklist_engine', 'on', true);
  update tender_checklist_items set
    status = coalesce(p_patch->>'status', status),
    document_id = case when p_patch ? 'document_id' then (p_patch->>'document_id')::uuid else document_id end,
    accepted_version_id = case when p_patch ? 'accepted_version_id' then (p_patch->>'accepted_version_id')::uuid else accepted_version_id end,
    reviewer_id = case when p_patch ? 'reviewer_id' then (p_patch->>'reviewer_id')::uuid else reviewer_id end,
    review_comments = case when p_patch ? 'review_comments' then p_patch->>'review_comments' else review_comments end,
    rejection_reason = case when p_patch ? 'rejection_reason' then p_patch->>'rejection_reason' else rejection_reason end,
    na_reason = case when p_patch ? 'na_reason' then p_patch->>'na_reason' else na_reason end,
    approved_at = case when p_patch ? 'approved_at' then (p_patch->>'approved_at')::timestamptz else approved_at end
  where id = p_item_id returning * into v;
  perform set_config('tenderflow.checklist_engine', 'off', true);
  return v;
end $$;
revoke execute on function public._checklist_update(uuid, jsonb) from public, anon, authenticated;

create or replace function public.checklist_insert_guard() returns trigger
language plpgsql as $$
begin
  if current_setting('tenderflow.checklist_engine', true) is distinct from 'on' then
    new.status := 'NOT_STARTED'; new.accepted_version_id := null; new.document_id := null; new.approved_at := null; new.na_reason := null;
  end if;
  return new;
end $$;

create or replace function public.checklist_delete_guard() returns trigger
language plpgsql as $$
begin
  if old.status in ('ACCEPTED','NOT_APPLICABLE') then raise exception 'Accepted or N/A items cannot be deleted'; end if;
  return old;
end $$;

create or replace function public.mark_checklist_not_applicable(p_item_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  perform require_reason(p_reason);
  select * into v from tender_checklist_items where id = p_item_id for update;
  perform require_tender_permission(v.tender_id, 'document_reviews', 'update');
  if v.status in ('ACCEPTED','NOT_APPLICABLE') then raise exception 'Item is already %', v.status; end if;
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
  perform require_tender_permission(v.tender_id, 'document_reviews', 'update');
  if v.status not in ('NOT_APPLICABLE','ACCEPTED') then raise exception 'Only accepted or N/A items can be reopened'; end if;
  perform _checklist_update(p_item_id, jsonb_build_object('status', case when v.document_id is null then 'NOT_STARTED' else 'UPLOADED' end,
    'na_reason', null, 'accepted_version_id', null, 'approved_at', null));
  perform write_audit(v.organization_id, v.tender_id, 'tender_checklist_items', p_item_id::text, 'reopen', null, null, p_reason);
end $$;

create or replace function public.checklist_blockers(p_tender_id uuid)
returns table (item_id uuid, title text, status text, problem text)
language sql stable security definer set search_path = public as $$
  select id, title, status,
    case
      when status = 'EXPIRED' or (status = 'ACCEPTED' and expiry_date < current_date) then 'Expired'
      else 'Not accepted (' || lower(replace(status, '_', ' ')) || ')'
    end
  from tender_checklist_items
  where tender_id = p_tender_id and is_mandatory
    and (status not in ('ACCEPTED','NOT_APPLICABLE') or (status = 'ACCEPTED' and expiry_date < current_date))
$$;

create or replace function public.generate_checklist(p_tender_id uuid, p_template_id uuid, p_include_requirements boolean) returns int
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_n int := 0; v_k int;
begin
  perform require_tender_permission(p_tender_id, 'checklist', 'create');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('APPROVED_FOR_BID','DOCUMENT_PREPARATION','PRE_SUBMISSION_VALIDATION') then
    raise exception 'Checklist is built after approval (status is %)', v_t.overall_status;
  end if;
  if p_template_id is not null then
    insert into tender_checklist_items (organization_id, tender_id, template_item_id, title, description, category, is_mandatory,
      signature_required, notarization_required, original_required, sort_order, created_by)
    select v_t.organization_id, p_tender_id, i.id, i.title, i.description, i.category, i.is_mandatory,
      i.signature_required, i.notarization_required, i.original_required, i.sort_order, auth.uid()
    from checklist_template_items i join checklist_templates ct on ct.id = i.template_id
    where i.template_id = p_template_id and ct.organization_id = v_t.organization_id
    on conflict (tender_id, lower(title)) do nothing;
    get diagnostics v_n = row_count;
  end if;
  if p_include_requirements then
    insert into tender_checklist_items (organization_id, tender_id, requirement_id, title, description, category, clause_ref, is_mandatory, sort_order, created_by)
    select v_t.organization_id, p_tender_id, r.id, coalesce(r.evidence_required, r.title), r.title, r.category, r.clause_ref, r.is_mandatory, 1000 + r.sort_order, auth.uid()
    from tender_requirements r where r.tender_id = p_tender_id and coalesce(btrim(r.evidence_required), '') <> ''
    on conflict (tender_id, lower(title)) do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;
  if v_t.overall_status = 'APPROVED_FOR_BID' then
    perform _set_stage(p_tender_id, 'DOCUMENTS', 'IN_PROGRESS', 'Checklist generated');
    perform _transition(p_tender_id, 'DOCUMENT_PREPARATION', 'Checklist generated', 'DOCUMENTS');
  end if;
  return v_n;
end $$;

-- ======================================================================
-- 9. Automatic check (validation) and final review
-- ======================================================================
create or replace function public.bid_snapshot(p_tender_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'estimate_version_id', (select current_approved_version_id from estimates where tender_id = p_tender_id),
    'quote', (select ev.quoted_price from estimates e join estimate_versions ev on ev.id = e.current_approved_version_id where e.tender_id = p_tender_id),
    'accepted_documents', coalesce((select jsonb_agg(c.accepted_version_id order by c.id) from tender_checklist_items c
                                    where c.tender_id = p_tender_id and c.status = 'ACCEPTED'), '[]'::jsonb),
    'not_applicable', coalesce((select jsonb_agg(c.id order by c.id) from tender_checklist_items c
                                where c.tender_id = p_tender_id and c.status = 'NOT_APPLICABLE'), '[]'::jsonb)
  )
$$;

create or replace function public.run_validation(p_tender_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tenders; v_run uuid; v_ids uuid[]; v_n int; v_est uuid; v_result text; v_docs_ok boolean;
begin
  perform require_tender_permission(p_tender_id, 'validation', 'create');
  select * into t from tenders where id = p_tender_id for update;
  if t.overall_status not in ('DOCUMENT_PREPARATION','PRE_SUBMISSION_VALIDATION') then
    raise exception 'Automatic check runs after documents are prepared (status is %)', t.overall_status;
  end if;
  update validation_runs set is_current = false where tender_id = p_tender_id and is_current;
  insert into validation_runs (organization_id, tender_id, result, snapshot, run_by)
  values (t.organization_id, p_tender_id, 'NOT_RUN', bid_snapshot(p_tender_id), auth.uid()) returning id into v_run;

  perform _vr(v_run, t, 1, 'TENDER_FIELDS', 'Tender details complete',
    case when t.submission_deadline_at is null or t.manager_id is null or coalesce(t.buyer_name, '') = '' then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when t.submission_deadline_at is null or t.manager_id is null or coalesce(t.buyer_name, '') = '' then 'Deadline, manager or buyer missing' else 'Complete' end, 'tenders');

  select array_agg(item_id), count(*) into v_ids, v_n from checklist_blockers(p_tender_id);
  perform _vr(v_run, t, 2, 'CHECKLIST', 'All mandatory checklist items accepted or N/A', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' mandatory item(s) not accepted' else 'All mandatory items done' end, 'tender_checklist_items', v_ids);
  v_docs_ok := v_n = 0;

  select array_agg(id), count(*) into v_ids, v_n from tender_checklist_items
  where tender_id = p_tender_id and (status = 'EXPIRED' or (status = 'ACCEPTED' and expiry_date < current_date));
  perform _vr(v_run, t, 3, 'NO_EXPIRED', 'No expired documents', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' expired document(s)' else 'None expired' end, 'tender_checklist_items', v_ids);

  select array_agg(id), count(*) into v_ids, v_n from tender_checklist_items
  where tender_id = p_tender_id and status = 'ACCEPTED' and ((signature_required and not signature_confirmed) or (notarization_required and not notarization_confirmed));
  perform _vr(v_run, t, 4, 'SIGNATURES', 'Required signatures and stamps confirmed', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' item(s) without confirmed signature/stamp' else 'Confirmed by reviewers' end, 'tender_checklist_items', v_ids);

  select current_approved_version_id into v_est from estimates where tender_id = p_tender_id;
  perform _vr(v_run, t, 5, 'QUOTATION', 'Approved quotation in place', case when v_est is null then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_est is null then 'No approved quotation' else 'Approved quotation v' || (select version_no from estimate_versions where id = v_est) end, 'estimate_versions');

  select count(*) into v_n from approval_requests where tender_id = p_tender_id and status in ('PENDING','UNDER_REVIEW');
  perform _vr(v_run, t, 6, 'APPROVALS', 'No approvals pending', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' approval(s) pending' else 'None pending' end, 'approval_requests');

  perform _vr(v_run, t, 7, 'EMD', 'EMD / bid security evidence',
    case when coalesce(t.emd_amount, 0) = 0 then 'NOT_APPLICABLE'
         when exists (select 1 from tender_checklist_items where tender_id = p_tender_id and category = 'EMD' and status in ('ACCEPTED','NOT_APPLICABLE')) then 'PASS'
         else 'FAIL' end, 'BLOCKER',
    case when coalesce(t.emd_amount, 0) = 0 then 'No EMD on this tender' else 'Needs an accepted checklist item in category EMD' end);

  perform _vr(v_run, t, 8, 'TENDER_FEE', 'Tender fee evidence',
    case when coalesce(t.tender_fee, 0) = 0 then 'NOT_APPLICABLE'
         when exists (select 1 from tender_checklist_items where tender_id = p_tender_id and category = 'TENDER_FEE' and status in ('ACCEPTED','NOT_APPLICABLE')) then 'PASS'
         else 'FAIL' end, 'BLOCKER',
    case when coalesce(t.tender_fee, 0) = 0 then 'No tender fee' else 'Needs an accepted checklist item in category Tender fee' end);

  perform _vr(v_run, t, 9, 'BID_VALIDITY', 'Bid validity recorded', case when t.bid_validity_days is null then 'WARNING' else 'PASS' end, 'WARNING',
    case when t.bid_validity_days is null then 'Bid validity not recorded' else t.bid_validity_days || ' days' end);

  perform _vr(v_run, t, 10, 'PORTAL_DSC', 'Portal login and DSC ready', case when _confirmed(p_tender_id, 'PORTAL_DSC') then 'PASS' else 'FAIL' end, 'BLOCKER',
    case when _confirmed(p_tender_id, 'PORTAL_DSC') then 'Confirmed' else 'Confirm DSC validity and portal login' end);

  perform _vr(v_run, t, 11, 'DEADLINE', 'Deadline reconfirmed and not passed',
    case when t.submission_deadline_at < now() then 'FAIL' when _confirmed(p_tender_id, 'DEADLINE') then 'PASS' else 'FAIL' end, 'BLOCKER',
    case when t.submission_deadline_at < now() then 'Deadline has passed' when _confirmed(p_tender_id, 'DEADLINE') then 'Reconfirmed' else 'Reconfirm the deadline on the portal' end);

  select case when exists (select 1 from validation_results where run_id = v_run and result = 'FAIL') then 'FAIL'
              when exists (select 1 from validation_results where run_id = v_run and result = 'WARNING') then 'WARNINGS'
              else 'PASS' end into v_result;
  update validation_runs set result = v_result where id = v_run;

  perform _set_stage(p_tender_id, 'DOCUMENTS', case when v_docs_ok then 'COMPLETED' else 'IN_PROGRESS' end, 'Automatic check ' || v_result);
  if t.overall_status = 'DOCUMENT_PREPARATION' then
    perform _transition(p_tender_id, 'PRE_SUBMISSION_VALIDATION', 'Automatic check run', 'VALIDATION', 'validation_runs', v_run);
  end if;
  perform _set_stage(p_tender_id, 'VALIDATION', case v_result when 'FAIL' then 'BLOCKED' else 'IN_PROGRESS' end, 'Automatic check ' || v_result, 'validation_runs', v_run);
  if v_result = 'FAIL' then
    perform _notify_tender(p_tender_id, t.manager_id, 'VALIDATION_FAILED', 'Automatic check failed', t.title, 'val-fail:' || v_run);
  end if;
  return v_run;
end $$;

create or replace function public.return_to_documents(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'validation', 'update');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('PRE_SUBMISSION_VALIDATION','READY_TO_SUBMIT') then raise exception 'Not allowed in status %', v_status; end if;
  update validation_runs set is_current = false where tender_id = p_tender_id and is_current;
  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = p_reason where tender_id = p_tender_id and is_valid;
  perform _set_stage(p_tender_id, 'VALIDATION', 'NOT_STARTED', p_reason);
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'NOT_STARTED', p_reason);
  perform _set_stage(p_tender_id, 'DOCUMENTS', 'IN_PROGRESS', p_reason);
  perform _transition(p_tender_id, 'DOCUMENT_PREPARATION', p_reason, 'DOCUMENTS');
end $$;

create or replace function public.decide_final_review(p_review_id uuid, p_decision text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare r final_reviews; t tenders; v_preparer boolean; v_strict boolean;
begin
  select * into r from final_reviews where id = p_review_id for update;
  perform require_tender_permission(r.tender_id, 'final_review', 'update');
  select * into t from tenders where id = r.tender_id;
  if t.overall_status <> 'FINAL_REVIEW' or r.status <> 'IN_REVIEW' or not r.is_valid then raise exception 'This review is not open'; end if;
  if p_decision not in ('APPROVED_FOR_SUBMISSION','REVISION_REQUIRED','REJECTED') then raise exception 'Invalid decision'; end if;
  if p_decision <> 'APPROVED_FOR_SUBMISSION' then perform require_reason(p_comment); end if;
  if bid_snapshot(r.tender_id) <> r.snapshot then
    update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Documents or quotation changed during review' where id = r.id;
    raise exception 'Documents or quotation changed after the automatic check; return to documents and re-run';
  end if;
  -- Independence: the reviewer should not be the one who reviewed the documents or submitted the quotation.
  select exists (select 1 from tender_checklist_items where tender_id = r.tender_id and reviewer_id = auth.uid())
      or exists (select 1 from estimates e join estimate_versions ev on ev.id = e.current_approved_version_id
                 where e.tender_id = r.tender_id and ev.submitted_by = auth.uid())
    into v_preparer;
  select strict_final_review_independence into v_strict from organizations where id = r.organization_id;
  if v_preparer and v_strict then raise exception 'You prepared part of this bid; another reviewer must decide' using errcode = '42501'; end if;

  update final_reviews set status = p_decision, reviewer_id = auth.uid(), decision_comment = p_comment, decided_at = now(), independence_warning = v_preparer
  where id = r.id;
  case p_decision
    when 'APPROVED_FOR_SUBMISSION' then
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'COMPLETED', coalesce(p_comment, 'Approved for submission'), 'final_reviews', r.id);
      perform _transition(r.tender_id, 'READY_TO_SUBMIT', 'Approved for submission', 'SUBMISSION', 'final_reviews', r.id);
    when 'REVISION_REQUIRED' then
      update validation_runs set is_current = false where tender_id = r.tender_id and is_current;
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'REVISION_REQUIRED', p_comment, 'final_reviews', r.id);
      perform _set_stage(r.tender_id, 'VALIDATION', 'NOT_STARTED', 'Corrections requested in final review');
      perform _set_stage(r.tender_id, 'DOCUMENTS', 'REVISION_REQUIRED', p_comment, 'final_reviews', r.id);
      perform _transition(r.tender_id, 'DOCUMENT_PREPARATION', 'Final review: ' || p_comment, 'DOCUMENTS', 'final_reviews', r.id);
    when 'REJECTED' then
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'REJECTED', p_comment, 'final_reviews', r.id);
      perform _transition(r.tender_id, 'NO_BID', 'Stopped at final review: ' || p_comment, 'FINAL_REVIEW', 'final_reviews', r.id);
  end case;
  perform _notify_tender(r.tender_id, t.manager_id, 'FINAL_REVIEW_DECIDED', 'Final review: ' || lower(replace(p_decision, '_', ' ')), p_comment, 'fr-done:' || r.id);
end $$;

create or replace function public.check_bid_integrity(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text; v_snap jsonb;
begin
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('PRE_SUBMISSION_VALIDATION','FINAL_REVIEW','READY_TO_SUBMIT') then return; end if;
  select coalesce(
    (select snapshot from final_reviews where tender_id = p_tender_id and is_valid order by created_at desc limit 1),
    (select snapshot from validation_runs where tender_id = p_tender_id and is_current)) into v_snap;
  if v_snap is null or v_snap = bid_snapshot(p_tender_id) then return; end if;
  update validation_runs set is_current = false where tender_id = p_tender_id and is_current;
  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Documents or quotation changed' where tender_id = p_tender_id and is_valid;
  perform _set_stage(p_tender_id, 'VALIDATION', 'NOT_STARTED', 'Documents or quotation changed');
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'NOT_STARTED', 'Documents or quotation changed');
  perform _set_stage(p_tender_id, 'DOCUMENTS', 'IN_PROGRESS', 'Documents or quotation changed');
  perform _transition(p_tender_id, 'DOCUMENT_PREPARATION', 'Change after automatic check/review — re-check required', 'DOCUMENTS');
end $$;
revoke execute on function public.check_bid_integrity(uuid) from public, anon, authenticated;

-- ======================================================================
-- 10. Submission and result
-- ======================================================================
create or replace function public.start_submission_attempt(p_tender_id uuid, p_portal_name text, p_portal_url text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tenders; fr final_reviews; v_no int; v_id uuid;
begin
  perform require_tender_permission(p_tender_id, 'submission', 'create');
  select * into t from tenders where id = p_tender_id for update;
  if t.overall_status <> 'READY_TO_SUBMIT' then raise exception 'Tender is not ready to submit (status %)', t.overall_status using errcode = '22023'; end if;
  select * into fr from final_reviews where tender_id = p_tender_id order by created_at desc limit 1;
  if fr.id is null or fr.status <> 'APPROVED_FOR_SUBMISSION' or not fr.is_valid then
    raise exception 'Submission requires a valid final review approval' using errcode = '42501';
  end if;
  if fr.snapshot <> bid_snapshot(p_tender_id) then
    perform check_bid_integrity(p_tender_id);
    raise exception 'Documents or quotation changed after final review; re-check required';
  end if;
  if coalesce(btrim(p_portal_name), '') = '' then raise exception 'Portal name is required'; end if;
  if t.submission_deadline_at is not null and now() > t.submission_deadline_at then
    raise exception 'The submission deadline has passed' using errcode = '22023';
  end if;
  select coalesce(max(attempt_no), 0) + 1 into v_no from submission_attempts where tender_id = p_tender_id;
  insert into submission_attempts (organization_id, tender_id, attempt_no, final_review_id, snapshot, portal_name, portal_url, operator_id)
  values (t.organization_id, p_tender_id, v_no, fr.id, fr.snapshot, p_portal_name, p_portal_url, auth.uid()) returning id into v_id;
  -- Manifest: the accepted document versions approved in final review.
  insert into submission_files (organization_id, tender_id, attempt_id, document_version_id, kind)
  select t.organization_id, p_tender_id, v_id, c.accepted_version_id, 'MANIFEST'
  from tender_checklist_items c where c.tender_id = p_tender_id and c.status = 'ACCEPTED' and c.accepted_version_id is not null
  on conflict do nothing;
  perform _set_stage(p_tender_id, 'SUBMISSION', 'IN_PROGRESS', 'Attempt ' || v_no || ' started', 'submission_attempts', v_id, v_no::text);
  perform _transition(p_tender_id, 'SUBMISSION_IN_PROGRESS', 'Submission attempt ' || v_no, 'SUBMISSION', 'submission_attempts', v_id, v_no::text);
  return v_id;
end $$;

drop function if exists public.record_submission_result(uuid, boolean, timestamptz, text, text, text, text);
create or replace function public.record_submission_result(
  p_attempt_id uuid, p_success boolean, p_submitted_at timestamptz, p_ack_number text, p_transaction_id text, p_failure_reason text, p_notes text
) returns void
language plpgsql security definer set search_path = public as $$
declare a submission_attempts; t tenders;
begin
  select * into a from submission_attempts where id = p_attempt_id for update;
  perform require_tender_permission(a.tender_id, 'submission', 'update');
  if a.status <> 'SUBMISSION_IN_PROGRESS' then raise exception 'Attempt already recorded as %', a.status; end if;
  select * into t from tenders where id = a.tender_id;

  if not p_success then
    perform require_reason(p_failure_reason);
    update submission_attempts set status = 'SUBMISSION_FAILED', failure_reason = p_failure_reason, notes = p_notes, recorded_at = now(), recorded_by = auth.uid()
    where id = p_attempt_id;
    perform _set_stage(a.tender_id, 'SUBMISSION', 'BLOCKED', 'Attempt ' || a.attempt_no || ' failed: ' || p_failure_reason, 'submission_attempts', a.id, a.attempt_no::text);
    perform _transition(a.tender_id, 'READY_TO_SUBMIT', 'Submission attempt failed: ' || p_failure_reason, 'SUBMISSION', 'submission_attempts', a.id, a.attempt_no::text);
    perform _notify_tender(a.tender_id, t.manager_id, 'SUBMISSION_FAILED', 'Submission attempt failed', p_failure_reason, 'sub-fail:' || a.id);
    return;
  end if;

  if p_submitted_at is null then raise exception 'Submission time is required'; end if;
  if p_submitted_at > now() + interval '5 minutes' or p_submitted_at < a.started_at - interval '5 minutes' then
    raise exception 'Submission time must be between the attempt start and now (no backdating)' using errcode = '22023';
  end if;
  if t.submission_deadline_at is not null and p_submitted_at > t.submission_deadline_at then
    raise exception 'Submission time is after the deadline' using errcode = '22023';
  end if;
  if not exists (select 1 from submission_files where attempt_id = p_attempt_id and kind in ('ACKNOWLEDGEMENT','SCREENSHOT')) then
    raise exception 'Attach the portal acknowledgement or a screenshot first' using errcode = '22023';
  end if;
  update submission_attempts set status = case when coalesce(btrim(p_ack_number), '') <> '' then 'SUBMISSION_CONFIRMED' else 'SUBMITTED' end,
    submitted_at = p_submitted_at, ack_number = nullif(btrim(p_ack_number), ''), transaction_id = p_transaction_id, notes = p_notes,
    recorded_at = now(), recorded_by = auth.uid()
  where id = p_attempt_id;
  perform _set_stage(a.tender_id, 'SUBMISSION', 'COMPLETED', 'Submitted at ' || p_submitted_at, 'submission_attempts', a.id, a.attempt_no::text);
  perform _set_stage(a.tender_id, 'RESULT', 'IN_PROGRESS', 'Awaiting result');
  perform _transition(a.tender_id, 'SUBMITTED', 'Submission recorded with evidence', 'RESULT', 'submission_attempts', a.id, a.attempt_no::text);
  perform _notify_tender(a.tender_id, t.manager_id, 'SUBMISSION_RECORDED', 'Submission recorded', t.title, 'sub-ok:' || a.id);
end $$;

update public.tender_outcomes set outcome = 'NOT_AWARDED' where outcome in ('DISQUALIFIED','WITHDRAWN','NO_RESULT','CLOSED');
alter table public.tender_outcomes drop constraint if exists tender_outcomes_outcome_check;
alter table public.tender_outcomes add constraint tender_outcomes_outcome_check check (outcome in ('AWARDED','NOT_AWARDED','CANCELLED_BY_BUYER'));

drop function if exists public.record_outcome(uuid, text, text, text, uuid, numeric);
create or replace function public.record_outcome(
  p_tender_id uuid, p_outcome text, p_reason text, p_source text, p_evidence_document_id uuid, p_final_price numeric
) returns void
language plpgsql security definer set search_path = public as $$
declare t tenders;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'outcomes', 'update');
  select * into t from tenders where id = p_tender_id for update;
  if t.overall_status <> 'SUBMITTED' then raise exception 'Result is recorded after submission (status %)', t.overall_status; end if;
  if p_outcome not in ('AWARDED','NOT_AWARDED','CANCELLED_BY_BUYER') then raise exception 'Invalid result'; end if;
  if p_outcome = 'AWARDED' and (p_evidence_document_id is null or p_final_price is null) then
    raise exception 'An award needs the award letter and the final price' using errcode = '22023';
  end if;
  if p_evidence_document_id is not null and not exists (select 1 from documents where id = p_evidence_document_id and tender_id = p_tender_id) then
    raise exception 'Evidence document must belong to this tender';
  end if;
  update tender_outcomes set is_current = false where tender_id = p_tender_id and is_current;
  insert into tender_outcomes (organization_id, tender_id, outcome, reason, source, evidence_document_id, final_price, decided_by)
  values (t.organization_id, p_tender_id, p_outcome, p_reason, p_source, p_evidence_document_id, p_final_price, auth.uid());
  perform _set_stage(p_tender_id, 'RESULT', 'COMPLETED', p_outcome);
  perform _transition(p_tender_id, case when p_outcome = 'AWARDED' then 'AWARDED' else 'NOT_AWARDED' end, p_outcome || ': ' || p_reason, 'RESULT');
  perform _notify_tender(p_tender_id, t.manager_id, 'OUTCOME_UPDATED', 'Result: ' || lower(replace(p_outcome, '_', ' ')), p_reason, 'outcome:' || p_tender_id || ':' || p_outcome);
end $$;

create or replace function public.close_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  perform _transition(p_tender_id, 'CLOSED', p_reason);
end $$;

-- ======================================================================
-- 11. Tasks (no dependencies)
-- ======================================================================
create or replace function public.tasks_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.organization_id := (select organization_id from tenders where id = new.tender_id);
    new.created_by := coalesce(new.created_by, auth.uid());
  else
    if new.tender_id <> old.tender_id then raise exception 'A task cannot move to another tender'; end if;
    if auth.uid() is not null and not has_tender_permission(old.tender_id, 'tasks', 'update') and (
         new.title is distinct from old.title or new.description is distinct from old.description
      or new.assignee_id is distinct from old.assignee_id or new.team_id is distinct from old.team_id
      or new.priority is distinct from old.priority or new.due_date is distinct from old.due_date
      or new.start_date is distinct from old.start_date or new.stage_key is distinct from old.stage_key) then
      raise exception 'Only status and completion note can be changed on your own task' using errcode = '42501';
    end if;
  end if;
  if new.status = 'COMPLETED' and (tg_op = 'INSERT' or old.status <> 'COMPLETED') then
    new.completed_by := auth.uid(); new.completed_at := now();
  elsif new.status <> 'COMPLETED' then
    new.completed_by := null; new.completed_at := null;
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

-- ======================================================================
-- 12. Dashboard and reminders
-- ======================================================================
create or replace function public.dashboard_summary() returns jsonb
language sql stable security invoker set search_path = public as $$
  with t as (select * from tenders where archived_at is null),
  active as (select * from t where overall_status not in ('AWARDED','NOT_AWARDED','NO_BID','CANCELLED','CLOSED'))
  select jsonb_build_object(
    'active', (select count(*) from active),
    'feasibility', (select count(*) from t where overall_status in ('DRAFT','FEASIBILITY_REVIEW')),
    'estimating', (select count(*) from t where overall_status = 'ESTIMATION_IN_PROGRESS'),
    'pending_approval', (select count(*) from approval_requests where status in ('PENDING','UNDER_REVIEW')),
    'documents_pending', (select count(*) from tender_checklist_items c join active a on a.id = c.tender_id
                          where c.is_mandatory and c.status not in ('ACCEPTED','NOT_APPLICABLE')),
    'in_review', (select count(*) from t where overall_status in ('PRE_SUBMISSION_VALIDATION','FINAL_REVIEW')),
    'ready_to_submit', (select count(*) from t where overall_status = 'READY_TO_SUBMIT'),
    'submitted', (select count(*) from t where overall_status = 'SUBMITTED'),
    'awarded', (select count(*) from tender_outcomes o join t on t.id = o.tender_id where o.is_current and o.outcome = 'AWARDED'),
    'lost_or_no_bid', (select count(*) from t where overall_status in ('NOT_AWARDED','NO_BID')),
    'blocked', (select count(distinct s.tender_id) from tender_stage_instances s join active a on a.id = s.tender_id where s.status = 'BLOCKED'),
    'overdue_tasks', (select count(*) from tasks where status in ('TODO','IN_PROGRESS','WAITING') and due_date < current_date),
    'on_hold', (select count(*) from t where overall_status = 'ON_HOLD')
  )
$$;

create or replace function public.run_daily_reminders() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_expired int;
begin
  for r in
    select t.*, (t.submission_deadline_at at time zone t.timezone)::date - (now() at time zone t.timezone)::date as d
    from tenders t
    where t.archived_at is null and t.submission_deadline_at > now()
      and t.overall_status not in ('SUBMITTED','AWARDED','NOT_AWARDED','NO_BID','CANCELLED','CLOSED')
      and (t.submission_deadline_at at time zone t.timezone)::date - (now() at time zone t.timezone)::date in (1, 3, 7)
  loop
    perform notify(u, r.id, 'DEADLINE_APPROACHING', 'Submission deadline in ' || r.d || ' day(s)', r.title, '/tenders/' || r.id, 'deadline:' || r.id || ':' || r.d)
    from (select r.manager_id as u
          union select user_id from tender_assignments where tender_id = r.id and removed_at is null and user_id is not null
          union select tm.user_id from tender_assignments a join team_members tm on tm.team_id = a.team_id where a.tender_id = r.id and a.removed_at is null) x
    where u is not null;
    v_n := v_n + 1;
  end loop;
  for r in select * from tenders where archived_at is null and clarification_deadline_at between now() and now() + interval '2 days' loop
    perform notify(r.manager_id, r.id, 'CLARIFICATION_DEADLINE', 'Clarification deadline approaching', r.title, '/tenders/' || r.id, 'clar:' || r.id || ':' || r.clarification_deadline_at::date);
  end loop;
  for r in select * from tasks where status in ('TODO','IN_PROGRESS','WAITING') and assignee_id is not null and due_date <= current_date loop
    perform notify(r.assignee_id, r.tender_id, case when r.due_date < current_date then 'TASK_OVERDUE' else 'TASK_DUE' end,
      case when r.due_date < current_date then 'Task overdue: ' else 'Task due today: ' end || r.title, null, '/tasks', 'task-due:' || r.id || ':' || current_date);
  end loop;
  for r in select * from approval_requests where status in ('PENDING','UNDER_REVIEW') and due_date < current_date loop
    if r.approver_id is not null then
      perform notify(r.approver_id, r.tender_id, 'APPROVAL_OVERDUE', 'Approval overdue: ' || r.step_name, null, '/approvals', 'appr-overdue:' || r.id || ':' || current_date);
    end if;
    perform notify(r.requested_by, r.tender_id, 'APPROVAL_OVERDUE', 'Your approval request is overdue: ' || r.step_name, null, '/tenders/' || r.tender_id || '/approvals', 'appr-overdue-req:' || r.id || ':' || current_date);
  end loop;
  for r in select * from tenders where overall_status = 'ON_HOLD' and hold_review_date <= current_date loop
    perform notify(r.hold_owner_id, r.id, 'HOLD_REVIEW_DUE', 'Hold review due', r.title, '/tenders/' || r.id, 'hold:' || r.id || ':' || r.hold_review_date);
  end loop;
  v_expired := flag_expired_documents();
  return jsonb_build_object('deadline_tenders', v_n, 'expired_documents', v_expired);
end $$;
revoke execute on function public.run_daily_reminders() from public, anon, authenticated;
grant execute on function public.run_daily_reminders() to service_role;
