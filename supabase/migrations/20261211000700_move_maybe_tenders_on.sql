-- One-off catch-up for 20261211000600: tenders saved as "Maybe" under the earlier rule are still in feasibility review.
-- Under the new rule a Maybe completes feasibility, so move each of them on exactly as record_feasibility_decision does:
-- to estimation, or straight to documents when the quotation is already final.
-- Safe to run more than once: it only touches tenders that are in FEASIBILITY_REVIEW with MAYBE as the latest answer.

do $$
declare
  r record;
  v_final uuid;
  v_moved int := 0;
begin
  for r in
    select t.id as tender_id, a.id as assessment_id,
           'Maybe' || coalesce(': ' || nullif(btrim(a.recommendation), ''), '') as label
    from public.tenders t
    join lateral (
      select fa.id, fa.result, fa.recommendation
      from public.feasibility_assessments fa
      where fa.tender_id = t.id
      order by fa.decided_at desc, fa.id desc
      limit 1
    ) a on true
    where t.overall_status = 'FEASIBILITY_REVIEW' and a.result = 'MAYBE'
  loop
    perform public._set_stage(r.tender_id, 'FEASIBILITY', 'COMPLETED', r.label, 'feasibility_assessments', r.assessment_id);
    perform public._transition(r.tender_id, 'ESTIMATION_IN_PROGRESS', r.label, 'ESTIMATION', 'feasibility_assessments', r.assessment_id);

    select final_version_id into v_final from public.estimates where tender_id = r.tender_id;
    if v_final is null then
      perform public._set_stage(r.tender_id, 'ESTIMATION', 'IN_PROGRESS', 'Feasibility complete');
    else
      perform public._set_stage(r.tender_id, 'ESTIMATION', 'COMPLETED', 'Quotation already final', 'estimate_versions', v_final);
      perform public._set_stage(r.tender_id, 'DOCUMENTS', 'IN_PROGRESS', 'Quotation already final');
      perform public._transition(r.tender_id, 'DOCUMENT_PREPARATION', 'Quotation already final', 'DOCUMENTS', 'estimate_versions', v_final);
    end if;
    v_moved := v_moved + 1;
  end loop;
  raise notice 'Moved % tender(s) saved as maybe out of feasibility review', v_moved;
end $$;
