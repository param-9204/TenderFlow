-- Tender list: every column sortable, newest tenders first by default.
--   document_count: tender documents (received with the tender) that are uploaded and not removed; same count as the
--   Documents column. Appended to the view (create or replace keeps the existing columns and their order).
--   Indexes for the default order (created_at desc) and the document count.

create or replace view public.tender_list_v with (security_invoker = true) as
select t.id, t.organization_id, t.internal_number, t.title, t.buyer_name, t.buyer_reference, t.category, t.city, t.state,
  t.estimated_value, t.currency, t.submission_deadline_at, t.timezone, t.overall_status, t.current_stage, t.manager_id,
  p.full_name as manager_name, t.priority, t.updated_at, t.created_at, t.is_demo, t.archived_at, t.last_status_change_at,
  s.status as current_stage_status, t.stopped_reason,
  case t.priority when 'LOW' then 1 when 'MEDIUM' then 2 when 'HIGH' then 3 when 'CRITICAL' then 4 else 0 end as priority_rank,
  case t.overall_status when 'DRAFT' then 1 when 'FEASIBILITY_REVIEW' then 2 when 'ESTIMATION_IN_PROGRESS' then 3
    when 'DOCUMENT_PREPARATION' then 4 when 'SUBMITTED' then 5 when 'STOPPED' then 6 else 0 end as status_rank,
  t.categories, t.third_party_collaboration,
  (select count(*)::int from public.documents d
   where d.tender_id = t.id and d.category = 'SOURCE' and d.archived_at is null and d.current_version_id is not null) as document_count
from public.tenders t
left join public.profiles p on p.id = t.manager_id
left join public.tender_stage_instances s on s.tender_id = t.id and s.stage_key = t.current_stage;

create index if not exists idx_tenders_org_created on public.tenders (organization_id, created_at desc);
create index if not exists idx_documents_tender_category on public.documents (tender_id, category) where archived_at is null;

notify pgrst, 'reload schema';
