-- Feasibility "Maybe" now moves the tender on, like "Yes":
--   * FEASIBLE or MAYBE: feasibility is completed and the tender goes to estimation (or straight to documents when the
--     quotation is already final). NOT_FEASIBLE stops the tender, as before.
--   * While the latest answer is MAYBE and the tender is still active (estimation or documents), the answer can be
--     settled later: FEASIBLE or MAYBE is recorded (the stage stays where it is), NOT_FEASIBLE stops the tender.
--   * Every answer is kept in feasibility_assessments, so the history shows how the decision changed.
-- Replaces the version from 20261211000500 (where MAYBE kept the tender in feasibility review).

create or replace function public.record_feasibility_decision(p_tender_id uuid, p_decision text, p_reason text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_t tenders;
  v_id uuid;
  v_final uuid;
  v_latest text;
  v_reason text := nullif(btrim(p_reason), '');
  v_label text;
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'update');
  select * into v_t from tenders where id = p_tender_id for update;
  if v_t.id is null then raise exception 'Tender not found'; end if;
  if p_decision not in ('FEASIBLE', 'NOT_FEASIBLE', 'MAYBE') then
    raise exception 'Choose feasible, maybe or not feasible' using errcode = '22023';
  end if;
  if v_reason is not null and length(v_reason) > 2000 then raise exception 'Reason can be up to 2000 characters' using errcode = '22023'; end if;

  select result into v_latest from feasibility_assessments
  where tender_id = p_tender_id order by decided_at desc, id desc limit 1;

  v_label := case p_decision when 'FEASIBLE' then 'Feasible' when 'MAYBE' then 'Maybe' else 'Not feasible' end
             || coalesce(': ' || v_reason, '');

  -- Settling an earlier "maybe" after the tender has moved on.
  if v_t.overall_status in ('ESTIMATION_IN_PROGRESS', 'DOCUMENT_PREPARATION') then
    if v_latest is distinct from 'MAYBE' then
      raise exception 'Feasibility is already decided (status is %)', lower(replace(v_t.overall_status, '_', ' ')) using errcode = '22023';
    end if;
    insert into feasibility_assessments (organization_id, tender_id, result, recommendation, notes, decided_by)
    values (v_t.organization_id, p_tender_id, p_decision, v_reason, p_notes, auth.uid())
    returning id into v_id;
    if p_decision = 'NOT_FEASIBLE' then
      perform _stop(p_tender_id, v_label, 'feasibility_assessments', v_id);
    else
      insert into tender_status_history (organization_id, tender_id, scope, stage_key, from_status, to_status, reason, related_entity, related_id, actor_id)
      values (v_t.organization_id, p_tender_id, 'STAGE', 'FEASIBILITY', 'COMPLETED', 'COMPLETED', v_label, 'feasibility_assessments', v_id, auth.uid());
    end if;
    return;
  end if;

  if v_t.overall_status not in ('DRAFT', 'FEASIBILITY_REVIEW') then
    raise exception 'Feasibility is already decided (status is %)', lower(replace(v_t.overall_status, '_', ' ')) using errcode = '22023';
  end if;

  if v_t.overall_status = 'DRAFT' then
    perform _set_stage(p_tender_id, 'INTAKE', 'COMPLETED', 'Intake complete');
    perform _set_stage(p_tender_id, 'FEASIBILITY', 'IN_PROGRESS', 'Feasibility started');
    perform _transition(p_tender_id, 'FEASIBILITY_REVIEW', 'Intake complete', 'FEASIBILITY');
  end if;

  insert into feasibility_assessments (organization_id, tender_id, result, recommendation, notes, decided_by)
  values (v_t.organization_id, p_tender_id, p_decision, v_reason, p_notes, auth.uid())
  returning id into v_id;

  if p_decision = 'NOT_FEASIBLE' then
    perform _stop(p_tender_id, v_label, 'feasibility_assessments', v_id);
    return;
  end if;

  -- FEASIBLE or MAYBE: feasibility is done and the tender moves on.
  perform _set_stage(p_tender_id, 'FEASIBILITY', 'COMPLETED', v_label, 'feasibility_assessments', v_id);
  perform _transition(p_tender_id, 'ESTIMATION_IN_PROGRESS', v_label, 'ESTIMATION', 'feasibility_assessments', v_id);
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
