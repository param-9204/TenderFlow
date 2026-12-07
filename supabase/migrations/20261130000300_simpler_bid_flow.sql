-- Simpler bid flow.
--
-- Flow:    Intake -> Feasibility -> Estimation & quotation -> Documents & checklist -> Submitted (5 stages).
--          Final review is removed: "Mark as submitted" on the documents stage records the submission.
-- Changes:
--   1. Final review removed. Tenders in final review go back to documents. Submissions are recorded in tender_submissions
--      with the exact checklist document versions.
--   2. Feasibility is one decision (feasible yes / no) plus a list of criteria (title, description, feasible or not).
--      Deciding from Draft completes intake on the way.
--   3. Estimation is open from Draft onwards: a quotation can be built and finalised before feasibility is decided.
--      Finalising no longer needs reviewed commercial terms or assumptions. New versions start with 0% markup.
--   4. Intake has no required fields. A blank title is stored as "Untitled tender"; buyer is optional.
--   5. Estimate lines: title optional, item number assigned automatically.
--   6. Documents can be archived (removed from the tender) while it is active, unless a checklist item uses them.
--   7. Reminders no longer use the clarification deadline (no longer captured).
--
-- DATA LOSS (permanent): table final_reviews (review decisions; the status history keeps who moved the tender and when),
-- column organizations.strict_final_review_independence, the final_review permission module.
-- DATA CHANGED: open draft quotation versions are reset to 0% markup and recalculated (the markup control is removed;
-- a hidden markup would change the price with no way to see or edit it). Final and superseded versions keep their figures.
-- KEPT (no longer shown): tender_requirements, feasibility_forms notes, quotation_terms, removed tender fields
-- (document download date, pre-bid meeting, clarification deadline, EMD type, performance security).

create or replace function pg_temp.drop_fns(p_names text[]) returns void language plpgsql as $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any(p_names) loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end $$;

-- ======================================================================
-- 1. Remove final review
-- ======================================================================

-- Tenders in final review go back to documents. Technical move: the status engine has no FINAL_REVIEW -> DOCUMENT
-- transition once this migration runs, so the rows are updated directly and the history is written by hand.
insert into public.tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason)
select organization_id, id, 'OVERALL', 'DOCUMENTS', 'FINAL_REVIEW', 'DOCUMENT_PREPARATION', 'Final review removed; back to documents'
from public.tenders where overall_status = 'FINAL_REVIEW';

update public.tender_stage_instances s set status = 'IN_PROGRESS', completed_at = null
from public.tenders t where t.id = s.tender_id and t.overall_status = 'FINAL_REVIEW' and s.stage_key = 'DOCUMENTS';

-- Tenders stopped at final review: the stop moves to the documents stage.
update public.tender_stage_instances s set status = 'STOPPED', completed_at = null
from public.tenders t where t.id = s.tender_id and t.overall_status = 'STOPPED' and t.current_stage = 'FINAL_REVIEW' and s.stage_key = 'DOCUMENTS';

alter table public.tenders disable trigger user;  -- technical move: no update guard, audit or notifications
update public.tenders set overall_status = 'DOCUMENT_PREPARATION', current_stage = 'DOCUMENTS', last_status_change_at = now()
where overall_status = 'FINAL_REVIEW';
update public.tenders set current_stage = 'DOCUMENTS' where current_stage = 'FINAL_REVIEW';
alter table public.tenders enable trigger user;

alter table public.tenders drop constraint if exists chk_overall_status;
alter table public.tenders add constraint chk_overall_status check (overall_status in
  ('DRAFT','FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION','SUBMITTED','STOPPED'));

delete from public.tender_stage_instances where stage_key = 'FINAL_REVIEW';
update public.tender_stage_instances set sort_order = 5 where stage_key = 'SUBMITTED';
alter table public.tender_stage_instances drop constraint if exists tender_stage_instances_stage_key_check;
alter table public.tender_stage_instances add constraint tender_stage_instances_stage_key_check check (stage_key in
  ('INTAKE','FEASIBILITY','ESTIMATION','DOCUMENTS','SUBMITTED'));

delete from public.tender_status_transitions where from_status = 'FINAL_REVIEW' or to_status = 'FINAL_REVIEW';
insert into public.tender_status_transitions values ('DOCUMENT_PREPARATION','SUBMITTED') on conflict do nothing;

select pg_temp.drop_fns(array[
  'submit_for_final_review', 'return_to_documents', 'decide_final_review',
  'check_bid_integrity', 'trg_bid_integrity',  -- cascade drops the integrity triggers on checklist items and estimates
  'bid_snapshot',
  'generate_checklist', '_checklist_from_requirements'  -- requirements are no longer captured
]);

drop table if exists public.final_reviews cascade;
alter table public.organizations drop column if exists strict_final_review_independence;
delete from public.permissions where module_key = 'final_review';
delete from public.modules where key = 'final_review';

-- Stopping no longer touches final reviews.
create or replace function public._stop(p_tender_id uuid, p_reason text, p_related_entity text default null, p_related_id uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders;
begin
  select * into v_t from tenders where id = p_tender_id;
  perform _set_stage(p_tender_id, v_t.current_stage, 'STOPPED', p_reason, p_related_entity, p_related_id);
  perform _transition(p_tender_id, 'STOPPED', p_reason, v_t.current_stage, p_related_entity, p_related_id);
  update tenders set stopped_reason = p_reason where id = p_tender_id;
end $$;
revoke execute on function public._stop(uuid, text, text, uuid) from public, anon, authenticated;

-- ======================================================================
-- 2. Submissions
-- ======================================================================
-- One row per submitted tender: who, when, the final quotation version and the exact checklist document versions.
-- The quoted price is not copied here: members can read submissions, and prices stay behind the estimation permission.
create table if not exists public.tender_submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null unique references public.tenders(id) on delete cascade,
  quotation_version_id uuid references public.estimate_versions(id),
  documents jsonb not null default '[]'::jsonb check (jsonb_typeof(documents) = 'array'),
  note text check (note is null or length(note) <= 2000),
  submitted_by uuid references public.profiles(id),
  submitted_at timestamptz not null default now()
);
alter table public.tender_submissions enable row level security;
drop policy if exists tender_submissions_select on public.tender_submissions;
create policy tender_submissions_select on public.tender_submissions for select to authenticated
  using (public.has_tender_permission(tender_id, 'tenders', 'read'));
revoke all on public.tender_submissions from anon;
revoke insert, update, delete on public.tender_submissions from authenticated;
grant select on public.tender_submissions to authenticated;
grant all on public.tender_submissions to service_role;
drop trigger if exists trg_tender_submissions_audit on public.tender_submissions;
create trigger trg_tender_submissions_audit after insert or update or delete on public.tender_submissions
  for each row execute function public.audit_row();

-- What goes into the submission: accepted items with their accepted version, and not-applicable items with the reason.
create or replace function public._submission_documents(p_tender_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'item_id', c.id, 'title', c.title, 'category', c.category, 'clause_ref', c.clause_ref, 'is_mandatory', c.is_mandatory,
      'status', c.status, 'na_reason', c.na_reason, 'document_id', c.document_id, 'version_id', v.id,
      'version_no', v.version_no, 'filename', v.original_filename, 'mime_type', v.mime_type, 'size_bytes', v.size_bytes)
    order by c.sort_order, c.created_at), '[]'::jsonb)
  from tender_checklist_items c
  left join document_versions v on v.id = c.accepted_version_id
  where c.tender_id = p_tender_id and c.status in ('ACCEPTED','NOT_APPLICABLE')
$$;
revoke execute on function public._submission_documents(uuid) from public, anon, authenticated;

-- Documents ready: checklist not empty, every mandatory item accepted or N/A, final quotation in place.
-- No deadline check: this records a submission made on the portal, which enforces its own deadline.
create or replace function public.submit_tender(p_tender_id uuid, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tenders; v_n int; v_final uuid; v_id uuid;
begin
  perform require_tender_permission(p_tender_id, 'checklist', 'update');
  select * into t from tenders where id = p_tender_id for update;
  if t.id is null then raise exception 'Tender not found'; end if;
  if t.overall_status <> 'DOCUMENT_PREPARATION' then
    raise exception 'A tender is submitted from documents and checklist (status is %)', lower(replace(t.overall_status, '_', ' ')) using errcode = '22023';
  end if;
  if not exists (select 1 from tender_checklist_items where tender_id = p_tender_id) then
    raise exception 'The checklist is empty. Add the documents this tender needs first' using errcode = '22023';
  end if;
  select count(*) into v_n from checklist_blockers(p_tender_id);
  if v_n > 0 then raise exception '% mandatory checklist item(s) are not accepted yet', v_n using errcode = '22023'; end if;
  select final_version_id into v_final from estimates where tender_id = p_tender_id;
  if v_final is null then raise exception 'Mark a quotation as final first' using errcode = '22023'; end if;
  if p_note is not null and length(p_note) > 2000 then raise exception 'Note can be up to 2000 characters' using errcode = '22023'; end if;

  insert into tender_submissions (organization_id, tender_id, quotation_version_id, documents, note, submitted_by)
  values (t.organization_id, p_tender_id, v_final, _submission_documents(p_tender_id), nullif(btrim(p_note), ''), auth.uid())
  returning id into v_id;
  perform _set_stage(p_tender_id, 'DOCUMENTS', 'COMPLETED', 'All documents ready', 'tender_submissions', v_id);
  perform _set_stage(p_tender_id, 'SUBMITTED', 'COMPLETED', 'Submitted', 'tender_submissions', v_id);
  perform _transition(p_tender_id, 'SUBMITTED', coalesce('Submitted: ' || nullif(btrim(p_note), ''), 'Submitted'), 'SUBMITTED', 'tender_submissions', v_id);
  perform _notify_tender(p_tender_id, t.manager_id, 'TENDER_SUBMITTED', 'Tender submitted', t.title, 'submitted:' || p_tender_id);
  return v_id;
end $$;
revoke execute on function public.submit_tender(uuid, text) from public, anon;
grant execute on function public.submit_tender(uuid, text) to authenticated, service_role;

-- Backfill tenders submitted before this migration from their (locked) checklist and status history.
insert into public.tender_submissions (organization_id, tender_id, quotation_version_id, documents, submitted_by, submitted_at)
select t.organization_id, t.id, e.final_version_id, public._submission_documents(t.id), h.actor_id, coalesce(h.created_at, t.last_status_change_at)
from public.tenders t
left join public.estimates e on e.tender_id = t.id
left join lateral (select actor_id, created_at from public.tender_status_history
                   where tender_id = t.id and scope = 'OVERALL' and to_status = 'SUBMITTED' order by created_at desc limit 1) h on true
where t.overall_status = 'SUBMITTED'
on conflict (tender_id) do nothing;

-- ======================================================================
-- 3. Feasibility: one decision plus criteria
-- ======================================================================
create table if not exists public.feasibility_criteria (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text check (description is null or length(description) <= 2000),
  status text not null default 'FEASIBLE' check (status in ('FEASIBLE','NOT_FEASIBLE')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index if not exists idx_feasibility_criteria_tender on public.feasibility_criteria (tender_id, sort_order, created_at);

-- Server-set fields, and criteria change only while the tender is active.
create or replace function public.feasibility_criteria_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  select overall_status into v_status from tenders where id = coalesce(new.tender_id, old.tender_id);
  if v_status in ('SUBMITTED','STOPPED') then
    raise exception 'The tender is %; its feasibility criteria are locked', lower(v_status) using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    new.organization_id := (select organization_id from tenders where id = new.tender_id);
    new.created_by := auth.uid();
  elsif tg_op = 'UPDATE' then
    new.organization_id := old.organization_id; new.tender_id := old.tender_id;
    new.created_by := old.created_by; new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_feasibility_criteria_guard on public.feasibility_criteria;
create trigger trg_feasibility_criteria_guard before insert or update or delete on public.feasibility_criteria
  for each row execute function public.feasibility_criteria_guard();
drop trigger if exists trg_feasibility_criteria_audit on public.feasibility_criteria;
create trigger trg_feasibility_criteria_audit after insert or update or delete on public.feasibility_criteria
  for each row execute function public.audit_row();

alter table public.feasibility_criteria enable row level security;
drop policy if exists feasibility_criteria_select on public.feasibility_criteria;
drop policy if exists feasibility_criteria_insert on public.feasibility_criteria;
drop policy if exists feasibility_criteria_update on public.feasibility_criteria;
drop policy if exists feasibility_criteria_delete on public.feasibility_criteria;
create policy feasibility_criteria_select on public.feasibility_criteria for select to authenticated
  using (public.has_tender_permission(tender_id, 'feasibility', 'read'));
create policy feasibility_criteria_insert on public.feasibility_criteria for insert to authenticated
  with check (public.has_tender_permission(tender_id, 'feasibility', 'create'));
create policy feasibility_criteria_update on public.feasibility_criteria for update to authenticated
  using (public.has_tender_permission(tender_id, 'feasibility', 'update')) with check (public.has_tender_permission(tender_id, 'feasibility', 'update'));
create policy feasibility_criteria_delete on public.feasibility_criteria for delete to authenticated
  using (public.has_tender_permission(tender_id, 'feasibility', 'delete'));
revoke all on public.feasibility_criteria from anon;
revoke all on public.feasibility_criteria from authenticated;
grant select, delete on public.feasibility_criteria to authenticated;
grant insert (tender_id, title, description, status, sort_order) on public.feasibility_criteria to authenticated;
grant update (title, description, status, sort_order) on public.feasibility_criteria to authenticated;
grant all on public.feasibility_criteria to service_role;

-- Feasible yes / no. From Draft, intake completes on the way. Yes moves to estimation, or straight to documents when a
-- final quotation already exists. No stops the tender.
create or replace function public.record_feasibility_decision(p_tender_id uuid, p_decision text, p_reason text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_id uuid; v_final uuid; v_reason text := nullif(btrim(p_reason), '');
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'update');
  select * into v_t from tenders where id = p_tender_id for update;
  if v_t.id is null then raise exception 'Tender not found'; end if;
  if p_decision not in ('FEASIBLE','NOT_FEASIBLE') then raise exception 'Choose feasible or not feasible' using errcode = '22023'; end if;
  if v_t.overall_status not in ('DRAFT','FEASIBILITY_REVIEW') then
    raise exception 'Feasibility is already decided (status is %)', lower(replace(v_t.overall_status, '_', ' ')) using errcode = '22023';
  end if;
  if v_reason is not null and length(v_reason) > 2000 then raise exception 'Reason can be up to 2000 characters' using errcode = '22023'; end if;

  if v_t.overall_status = 'DRAFT' then
    perform _set_stage(p_tender_id, 'INTAKE', 'COMPLETED', 'Intake complete');
    perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Feasibility started');
    perform _transition(p_tender_id, 'FEASIBILITY_REVIEW', 'Intake complete', 'FEASIBILITY');
  end if;

  insert into feasibility_assessments (organization_id, tender_id, result, recommendation, notes, decided_by)
  values (v_t.organization_id, p_tender_id, p_decision, v_reason, p_notes, auth.uid())
  returning id into v_id;

  if p_decision = 'NOT_FEASIBLE' then
    perform _stop(p_tender_id, 'Not feasible' || coalesce(': ' || v_reason, ''), 'feasibility_assessments', v_id);
    return;
  end if;

  perform _set_stage(p_tender_id, 'FEASIBILITY', 'COMPLETED', coalesce(v_reason, 'Feasible'), 'feasibility_assessments', v_id);
  perform _transition(p_tender_id, 'ESTIMATION_IN_PROGRESS', 'Feasible' || coalesce(': ' || v_reason, ''), 'ESTIMATION', 'feasibility_assessments', v_id);
  select final_version_id into v_final from estimates where tender_id = p_tender_id;
  if v_final is null then
    perform _set_stage(p_tender_id, 'ESTIMATION', 'IN_PROGRESS', 'Feasibility complete');
  else
    perform _set_stage(p_tender_id, 'ESTIMATION', 'COMPLETED', 'Quotation already final', 'estimate_versions', v_final);
    perform _set_stage(p_tender_id, 'DOCUMENTS', 'IN_PROGRESS', 'Quotation already final');
    perform _transition(p_tender_id, 'DOCUMENT_PREPARATION', 'Quotation already final', 'DOCUMENTS', 'estimate_versions', v_final);
  end if;
end $$;
revoke execute on function public.record_feasibility_decision(uuid, text, text, text) from public, anon;
grant execute on function public.record_feasibility_decision(uuid, text, text, text) to authenticated, service_role;

-- ======================================================================
-- 4. Estimation open from Draft
-- ======================================================================
create or replace function public.create_estimate_version(p_tender_id uuid, p_from_version_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_est estimates; v_t tenders; v_no int; v_id uuid; v_from estimate_versions;
begin
  perform require_tender_permission(p_tender_id, 'estimation', 'create');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('DRAFT','FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION') then
    raise exception 'The quotation cannot change while the tender is %', lower(replace(v_t.overall_status, '_', ' ')) using errcode = '22023';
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

  -- Markup is no longer edited in the app: a new version carries the source's markup, or none.
  insert into estimate_versions (organization_id, tender_id, estimate_id, version_no, pricing_method, pricing_pct, assumptions, exclusions, notes, based_on_version_id, created_by)
  values (v_t.organization_id, p_tender_id, v_est.id, v_no, coalesce(v_from.pricing_method, 'MARKUP_ON_COST'), coalesce(v_from.pricing_pct, 0),
          v_from.assumptions, v_from.exclusions, v_from.notes, v_from.id, auth.uid())
  returning id into v_id;

  if v_from.id is not null then
    insert into estimate_items (organization_id, tender_id, version_id, item_no, title, description, role, hours_per_dev, developers, hourly_rate,
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order)
    select organization_id, tender_id, v_id, item_no, title, description, role, hours_per_dev, developers, hourly_rate,
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order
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

-- Needs at least one line. From estimation, the tender moves to documents; earlier, the version is locked as the final
-- quotation and the tender moves on when feasibility is decided.
create or replace function public.finalize_quotation(p_version_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v estimate_versions; v_t tenders;
begin
  select * into v from estimate_versions where id = p_version_id for update;
  if v.id is null then raise exception 'Version not found'; end if;
  perform require_tender_permission(v.tender_id, 'estimation', 'update');
  if v.status <> 'DRAFT' then raise exception 'Only a draft version can be finalised'; end if;
  if not exists (select 1 from estimate_items where version_id = p_version_id) then raise exception 'Add at least one estimate line' using errcode = '22023'; end if;
  select * into v_t from tenders where id = v.tender_id;
  if v_t.overall_status not in ('DRAFT','FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION') then
    raise exception 'The quotation cannot change while the tender is %', lower(replace(v_t.overall_status, '_', ' ')) using errcode = '22023';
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
  end if;
end $$;
revoke execute on function public.create_estimate_version(uuid, uuid), public.finalize_quotation(uuid) from public, anon;
grant execute on function public.create_estimate_version(uuid, uuid), public.finalize_quotation(uuid) to authenticated, service_role;

-- Open drafts: no hidden markup (see header).
do $$
declare r record;
begin
  for r in select id from public.estimate_versions where status = 'DRAFT' and pricing_pct <> 0 loop
    update public.estimate_versions set pricing_pct = 0 where id = r.id;
    perform public._recalculate_estimate_version(r.id);
  end loop;
end $$;

-- Estimate lines: optional title, automatic item number.
alter table public.estimate_items drop constraint if exists estimate_items_title_len;
alter table public.estimate_items alter column title drop not null;
alter table public.estimate_items add constraint estimate_items_title_len check (title is null or length(title) <= 200);

create or replace function public.estimate_item_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_next int;
begin
  new.title := nullif(btrim(new.title), '');
  if coalesce(btrim(new.item_no), '') = '' then
    select coalesce(max(case when item_no ~ '^\d{1,9}$' then item_no::int end), 0) + 1 into v_next
    from estimate_items where version_id = new.version_id;
    new.item_no := v_next::text;
  end if;
  return new;
end $$;
drop trigger if exists trg_estimate_item_defaults on public.estimate_items;
create trigger trg_estimate_item_defaults before insert or update of title, item_no on public.estimate_items
  for each row execute function public.estimate_item_defaults();
alter table public.estimate_items alter column item_no set default '';


-- ======================================================================
-- 5. Intake without required fields
-- ======================================================================
alter table public.tenders alter column buyer_name drop not null;

create or replace function public.tenders_normalize() returns trigger
language plpgsql as $$
begin
  new.title := coalesce(nullif(btrim(new.title), ''), 'Untitled tender');
  new.buyer_name := nullif(btrim(new.buyer_name), '');
  return new;
end $$;
drop trigger if exists trg_tenders_normalize on public.tenders;
create trigger trg_tenders_normalize before insert or update of title, buyer_name on public.tenders
  for each row execute function public.tenders_normalize();

create or replace function public.complete_intake(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select overall_status into v_status from tenders where id = p_tender_id for update;
  if v_status is null then raise exception 'Tender not found'; end if;
  if v_status <> 'DRAFT' then raise exception 'Intake already completed'; end if;
  perform _set_stage(p_tender_id, 'INTAKE', 'COMPLETED', 'Intake complete');
  perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Feasibility started');
  perform _transition(p_tender_id, 'FEASIBILITY_REVIEW', 'Intake complete', 'FEASIBILITY');
end $$;

-- Five stages. Removed fields are no longer read from the payload.
create or replace function public.create_tender(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := current_org_id(); v_id uuid; v_tz text; v_cur text;
begin
  perform require_permission('tenders', 'create');
  select timezone, default_currency into v_tz, v_cur from organizations where id = v_org;
  insert into tenders (organization_id, internal_number, title, description, buyer_name, buyer_department, buyer_reference, category, source_type,
    portal_name, portal_url, state, city, location, publication_date, submission_deadline_at, bid_opening_at, timezone, currency,
    estimated_value, emd_amount, tender_fee, bid_validity_days, completion_period, contact_name, contact_email, contact_phone,
    manager_id, priority, notes, is_demo, created_by, updated_by)
  values (v_org, next_tender_number(v_org), coalesce(nullif(btrim(p->>'title'), ''), 'Untitled tender'), nullif(btrim(p->>'description'), ''),
    nullif(btrim(p->>'buyer_name'), ''), p->>'buyer_department', nullif(btrim(p->>'buyer_reference'), ''),
    coalesce(p->>'category', 'OTHER'), coalesce(p->>'source_type', 'OTHER'), p->>'portal_name', p->>'portal_url', p->>'state', p->>'city', p->>'location',
    (p->>'publication_date')::date, (p->>'submission_deadline_at')::timestamptz, (p->>'bid_opening_at')::timestamptz,
    coalesce(nullif(p->>'timezone', ''), v_tz, 'Asia/Kolkata'), coalesce(nullif(p->>'currency', ''), v_cur, 'INR'),
    (p->>'estimated_value')::numeric, (p->>'emd_amount')::numeric, (p->>'tender_fee')::numeric, (p->>'bid_validity_days')::int,
    p->>'completion_period', p->>'contact_name', p->>'contact_email', p->>'contact_phone', (p->>'manager_id')::uuid,
    coalesce(p->>'priority', 'MEDIUM'), p->>'notes', coalesce((p->>'is_demo')::boolean, false), auth.uid(), auth.uid())
  returning id into v_id;

  insert into tender_stage_instances (organization_id, tender_id, stage_key, sort_order)
  select v_org, v_id, s.key, s.ord from unnest(array['INTAKE','FEASIBILITY','ESTIMATION','DOCUMENTS','SUBMITTED']) with ordinality as s(key, ord);
  insert into feasibility_forms (organization_id, tender_id) values (v_org, v_id);
  perform _set_stage(v_id, 'INTAKE', 'IN_PROGRESS', 'Tender created');
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, to_status, reason, actor_id)
  values (v_org, v_id, 'OVERALL', 'INTAKE', 'DRAFT', 'Tender created', auth.uid());
  perform _notify_tender(v_id, (p->>'manager_id')::uuid, 'TENDER_ASSIGNED', 'Tender assigned to you', (select title from tenders where id = v_id), 'assign:' || v_id);
  return v_id;
end $$;
revoke execute on function public.create_tender(jsonb), public.complete_intake(uuid) from public, anon;
grant execute on function public.create_tender(jsonb), public.complete_intake(uuid) to authenticated, service_role;

-- ======================================================================
-- 6. Remove a document from the tender
-- ======================================================================
-- Archives (soft-deletes) the document and keeps its versions for the audit trail. Blocked while a checklist item uses it,
-- and once the tender is submitted or stopped.
create or replace function public.archive_document(p_document_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v documents; v_status text;
begin
  select * into v from documents where id = p_document_id for update;
  if v.id is null then raise exception 'Document not found'; end if;
  perform require_tender_permission(v.tender_id, v.module_key, 'update');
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
-- 7. Dashboard and reminders
-- ======================================================================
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
  v_expired := flag_expired_documents();
  return jsonb_build_object('deadline_tenders', v_n, 'expired_documents', v_expired);
end $$;
revoke execute on function public.run_daily_reminders() from public, anon, authenticated;
grant execute on function public.run_daily_reminders() to service_role;
