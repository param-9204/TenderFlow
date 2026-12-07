-- Tender list sorting: priority and progress sort by meaning, not alphabetically.
--   priority_rank: Low 1 → Critical 4.
--   status_rank:   flow order, Draft 1 → Submitted 5; Stopped 6 (after the flow).
-- Columns are appended to the view (create or replace keeps the existing columns and their order).

create or replace view public.tender_list_v with (security_invoker = true) as
select t.id, t.organization_id, t.internal_number, t.title, t.buyer_name, t.buyer_reference, t.category, t.city, t.state,
  t.estimated_value, t.currency, t.submission_deadline_at, t.timezone, t.overall_status, t.current_stage, t.manager_id,
  p.full_name as manager_name, t.priority, t.updated_at, t.created_at, t.is_demo, t.archived_at, t.last_status_change_at,
  s.status as current_stage_status, t.stopped_reason,
  case t.priority when 'LOW' then 1 when 'MEDIUM' then 2 when 'HIGH' then 3 when 'CRITICAL' then 4 else 0 end as priority_rank,
  case t.overall_status when 'DRAFT' then 1 when 'FEASIBILITY_REVIEW' then 2 when 'ESTIMATION_IN_PROGRESS' then 3
    when 'DOCUMENT_PREPARATION' then 4 when 'SUBMITTED' then 5 when 'STOPPED' then 6 else 0 end as status_rank
from public.tenders t
left join public.profiles p on p.id = t.manager_id
left join public.tender_stage_instances s on s.tender_id = t.id and s.stage_key = t.current_stage;

notify pgrst, 'reload schema';
