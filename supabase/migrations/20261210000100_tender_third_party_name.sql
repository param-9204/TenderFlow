-- Tenders: name of the third party when third-party collaboration is yes.
--
-- third_party_name (text, up to 200 characters). Trimmed; blank becomes null. Cleared when collaboration is no, so a
-- name is never shown for a tender without a third party. Existing tenders: null. No data loss. Safe to run more than once.

alter table public.tenders add column if not exists third_party_name text;

alter table public.tenders drop constraint if exists tenders_third_party_name_check;
alter table public.tenders add constraint tenders_third_party_name_check
  check (third_party_name is null or (char_length(third_party_name) between 1 and 200 and third_party_collaboration));

create or replace function public.tenders_normalize_third_party() returns trigger
language plpgsql set search_path = public as $$
begin
  new.third_party_name := case when new.third_party_collaboration then nullif(btrim(new.third_party_name), '') end;
  return new;
end $$;

drop trigger if exists trg_tenders_third_party on public.tenders;
create trigger trg_tenders_third_party before insert or update of third_party_collaboration, third_party_name on public.tenders
  for each row execute function public.tenders_normalize_third_party();

revoke execute on function public.tenders_normalize_third_party() from public, anon;

grant update (third_party_name) on public.tenders to authenticated;  -- RLS: tenders update permission

-- Create also reads third_party_name (the trigger trims it and drops it when collaboration is no).
create or replace function public.create_tender(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := current_org_id(); v_id uuid; v_tz text; v_cur text; v_cats text[];
begin
  perform require_permission('tenders', 'create');
  select timezone, default_currency into v_tz, v_cur from organizations where id = v_org;
  v_cats := case when jsonb_typeof(p->'categories') = 'array'
                 then array(select jsonb_array_elements_text(p->'categories'))
                 else '{}'::text[] end;
  insert into tenders (organization_id, internal_number, title, description, buyer_name, buyer_department, buyer_reference, category, categories,
    third_party_collaboration, third_party_name, source_type,
    portal_name, portal_url, state, city, location, publication_date, submission_deadline_at, bid_opening_at, timezone, currency,
    estimated_value, emd_amount, tender_fee, bid_validity_days, completion_period, contact_name, contact_email, contact_phone,
    manager_id, priority, notes, is_demo, created_by, updated_by)
  values (v_org, next_tender_number(v_org), coalesce(nullif(btrim(p->>'title'), ''), 'Untitled tender'), nullif(btrim(p->>'description'), ''),
    nullif(btrim(p->>'buyer_name'), ''), p->>'buyer_department', nullif(btrim(p->>'buyer_reference'), ''),
    coalesce(v_cats[1], p->>'category', 'OTHER'), v_cats,
    coalesce((p->>'third_party_collaboration')::boolean, false), p->>'third_party_name', coalesce(p->>'source_type', 'OTHER'),
    p->>'portal_name', p->>'portal_url', p->>'state', p->>'city', p->>'location',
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
revoke execute on function public.create_tender(jsonb) from public, anon;
grant execute on function public.create_tender(jsonb) to authenticated, service_role;

-- List view: third_party_name appended (create or replace keeps the existing columns and their order).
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
   where d.tender_id = t.id and d.category = 'SOURCE' and d.archived_at is null and d.current_version_id is not null) as document_count,
  t.third_party_name
from public.tenders t
left join public.profiles p on p.id = t.manager_id
left join public.tender_stage_instances s on s.tender_id = t.id and s.stage_key = t.current_stage;

notify pgrst, 'reload schema';
