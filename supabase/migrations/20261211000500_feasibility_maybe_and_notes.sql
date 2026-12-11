-- Feasibility: a third answer "Maybe", and notes on each criterion.
--   * Criteria (tender and score): status FEASIBLE / NOT_FEASIBLE / MAYBE, plus optional notes (up to 2000 chars).
--   * Tender decision: MAYBE records the answer and keeps the tender in feasibility review, so it can be
--     decided yes or no later. Yes and no behave as before.

-- 1. Criteria
alter table public.feasibility_criteria drop constraint if exists feasibility_criteria_status_check;
alter table public.feasibility_criteria add constraint feasibility_criteria_status_check
  check (status in ('FEASIBLE', 'NOT_FEASIBLE', 'MAYBE'));

alter table public.feasibility_criteria add column if not exists notes text;
alter table public.feasibility_criteria drop constraint if exists feasibility_criteria_notes_check;
alter table public.feasibility_criteria add constraint feasibility_criteria_notes_check
  check (notes is null or length(notes) <= 2000);

grant insert (notes) on public.feasibility_criteria to authenticated;
grant update (notes) on public.feasibility_criteria to authenticated;

-- 2. Decisions
alter table public.feasibility_assessments drop constraint if exists feasibility_assessments_result_check;
alter table public.feasibility_assessments add constraint feasibility_assessments_result_check
  check (result in ('FEASIBLE', 'NOT_FEASIBLE', 'MAYBE', 'NEED_INFO', 'HOLD'));

create or replace function public.record_feasibility_decision(p_tender_id uuid, p_decision text, p_reason text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_id uuid; v_final uuid; v_reason text := nullif(btrim(p_reason), '');
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'update');
  select * into v_t from tenders where id = p_tender_id for update;
  if v_t.id is null then raise exception 'Tender not found'; end if;
  if p_decision not in ('FEASIBLE', 'NOT_FEASIBLE', 'MAYBE') then
    raise exception 'Choose feasible, not feasible or maybe' using errcode = '22023';
  end if;
  if v_t.overall_status not in ('DRAFT', 'FEASIBILITY_REVIEW') then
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

  if p_decision = 'MAYBE' then
    -- Not decided yet: the tender stays in feasibility review.
    perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Maybe' || coalesce(': ' || v_reason, ''), 'feasibility_assessments', v_id);
    return;
  end if;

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
