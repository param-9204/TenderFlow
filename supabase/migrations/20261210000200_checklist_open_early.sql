-- The document checklist can be built from the start of a tender (draft, feasibility, estimation),
-- not only once it reaches document preparation. It stays locked once submitted or stopped.
-- Marking the tender as submitted still requires document preparation (submit_tender checks that itself).
-- Every checklist action (insert/update/delete guards, link, review, N/A, reopen, progress, generate)
-- goes through this one helper, so only its rule changes.

create or replace function public._require_document_stage(p_tender_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_status text;
begin
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status is null or v_status not in ('DRAFT','FEASIBILITY_REVIEW','ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION') then
    raise exception 'The checklist is locked (status is %)', lower(replace(coalesce(v_status, 'unknown'), '_', ' '))
      using errcode = '22023';
  end if;
end $$;
revoke execute on function public._require_document_stage(uuid) from public, anon, authenticated;
