-- Tenders: several categories per tender, and a third-party collaboration flag.
--
-- categories (text[]) holds every category chosen on the form. category (text) stays as the first one, kept in sync by
-- trigger, so older readers keep working. A client that still writes only category gets categories = {category}.
-- third_party_collaboration: yes / no. Shown on the dashboard when yes.
-- Existing tenders: categories = {category}, third_party_collaboration = false. No data loss. Safe to run more than once.

create or replace function public.tender_categories() returns text[]
language sql immutable as $$
  select array['WEB_APP','MOBILE_APP','CUSTOM_SOFTWARE','MAINTENANCE_SUPPORT','STAFF_AUGMENTATION','CONSULTING','OTHER']
$$;

alter table public.tenders
  add column if not exists categories text[],
  add column if not exists third_party_collaboration boolean not null default false;

alter table public.tenders disable trigger user;  -- backfill: no update guard, audit or notifications
update public.tenders set categories = array[category] where categories is null or cardinality(categories) = 0;
alter table public.tenders enable trigger user;

alter table public.tenders
  alter column categories set default '{}',
  alter column categories set not null;

alter table public.tenders drop constraint if exists tenders_categories_check;
alter table public.tenders add constraint tenders_categories_check
  check (cardinality(categories) between 1 and 7 and categories <@ public.tender_categories());

-- Removes blanks and duplicates (first position wins), fills an empty list, and keeps category = categories[1].
create or replace function public.tenders_sync_categories() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.categories is not distinct from old.categories and new.category is distinct from old.category then
    new.categories := array[new.category];
  end if;
  new.categories := coalesce((
    select array_agg(c order by o)
    from (select c, min(o) as o from unnest(new.categories) with ordinality as u(c, o) where nullif(btrim(c), '') is not null group by c) d
  ), '{}');
  if cardinality(new.categories) = 0 then
    new.categories := array[case when tg_op = 'INSERT' then coalesce(new.category, 'OTHER') else 'OTHER' end];
  end if;
  new.category := new.categories[1];
  return new;
end $$;

drop trigger if exists trg_tenders_categories on public.tenders;
create trigger trg_tenders_categories before insert or update of category, categories on public.tenders
  for each row execute function public.tenders_sync_categories();

grant update (categories, third_party_collaboration) on public.tenders to authenticated;  -- RLS: tenders update permission

-- Create reads categories (array) and third_party_collaboration; a single category is still accepted.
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
    third_party_collaboration, source_type,
    portal_name, portal_url, state, city, location, publication_date, submission_deadline_at, bid_opening_at, timezone, currency,
    estimated_value, emd_amount, tender_fee, bid_validity_days, completion_period, contact_name, contact_email, contact_phone,
    manager_id, priority, notes, is_demo, created_by, updated_by)
  values (v_org, next_tender_number(v_org), coalesce(nullif(btrim(p->>'title'), ''), 'Untitled tender'), nullif(btrim(p->>'description'), ''),
    nullif(btrim(p->>'buyer_name'), ''), p->>'buyer_department', nullif(btrim(p->>'buyer_reference'), ''),
    coalesce(v_cats[1], p->>'category', 'OTHER'), v_cats,
    coalesce((p->>'third_party_collaboration')::boolean, false), coalesce(p->>'source_type', 'OTHER'),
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
revoke execute on function public.tender_categories(), public.tenders_sync_categories() from public, anon;
grant execute on function public.tender_categories() to authenticated, service_role;

-- List view: new columns appended (create or replace keeps the existing columns and their order).
create or replace view public.tender_list_v with (security_invoker = true) as
select t.id, t.organization_id, t.internal_number, t.title, t.buyer_name, t.buyer_reference, t.category, t.city, t.state,
  t.estimated_value, t.currency, t.submission_deadline_at, t.timezone, t.overall_status, t.current_stage, t.manager_id,
  p.full_name as manager_name, t.priority, t.updated_at, t.created_at, t.is_demo, t.archived_at, t.last_status_change_at,
  s.status as current_stage_status, t.stopped_reason,
  case t.priority when 'LOW' then 1 when 'MEDIUM' then 2 when 'HIGH' then 3 when 'CRITICAL' then 4 else 0 end as priority_rank,
  case t.overall_status when 'DRAFT' then 1 when 'FEASIBILITY_REVIEW' then 2 when 'ESTIMATION_IN_PROGRESS' then 3
    when 'DOCUMENT_PREPARATION' then 4 when 'SUBMITTED' then 5 when 'STOPPED' then 6 else 0 end as status_rank,
  t.categories, t.third_party_collaboration
from public.tenders t
left join public.profiles p on p.id = t.manager_id
left join public.tender_stage_instances s on s.tender_id = t.id and s.stage_key = t.current_stage;

-- Category filter on the list: categories @> {X}.
create index if not exists idx_tenders_categories on public.tenders using gin (categories);

notify pgrst, 'reload schema';
