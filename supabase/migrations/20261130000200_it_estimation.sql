-- IT effort estimation.
--
-- Estimate lines: title, role, hours per developer, number of developers, hourly rate.
--   effort_hours = hours_per_dev × developers; direct_amount = effort_hours × hourly_rate. Overhead, contingency and tax stay.
-- Hourly rates by role: organizations.role_rates (admin, Settings). A line can override the rate.
-- Cost heads, tender categories: IT lists. Tenders get a description (full overview).
--
-- Existing lines are converted without changing their amounts: title = description, hours_per_dev = quantity, developers = 1,
-- hourly_rate = sum of the old unit rates, role = OTHER. Stored version totals are not recalculated.
-- DATA LOSS (permanent): estimate_items.unit and the six construction rate columns (their sum is kept as hourly_rate).
-- Old cost heads other than licences / warranty become OTHER, with the old head kept in the description.

-- ======================================================================
-- 1. Roles and hourly rates
-- ======================================================================
create or replace function public.estimate_roles() returns text[]
language sql immutable as $$
  select array['FRONTEND','BACKEND','FULL_STACK','MOBILE','UI_UX','QA','DEVOPS','BUSINESS_ANALYST','PROJECT_MANAGER','OTHER']
$$;

-- Keys must be known roles; values decimal strings with up to 2 decimals.
create or replace function public._valid_role_rates(p jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p) = 'object' and coalesce((
    select bool_and(key = any(public.estimate_roles()) and jsonb_typeof(value) = 'string' and value #>> '{}' ~ '^\d{1,16}(\.\d{1,2})?$')
    from jsonb_each(p)), true)
$$;

alter table public.organizations add column if not exists role_rates jsonb not null default '{}'::jsonb;
alter table public.organizations drop constraint if exists organizations_role_rates_valid;
alter table public.organizations add constraint organizations_role_rates_valid check (public._valid_role_rates(role_rates));
grant update (role_rates) on public.organizations to authenticated;  -- RLS org_update: admins only

-- ======================================================================
-- 2. Estimate lines
-- ======================================================================
-- Safe to run more than once: the conversion only runs while the old construction columns still exist.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'estimate_items' and column_name = 'quantity') then
    alter table public.estimate_items disable trigger user;  -- final versions are locked by trigger; this is a data conversion

    alter table public.estimate_items
      drop column if exists direct_amount,
      drop column if exists overhead_amount,
      drop column if exists contingency_amount;

    alter table public.estimate_items
      add column if not exists title text,
      add column if not exists role text not null default 'OTHER',
      add column if not exists hours_per_dev numeric(12,2) not null default 0,
      add column if not exists developers integer not null default 1,
      add column if not exists hourly_rate numeric(18,2) not null default 0,
      alter column description drop not null;

    -- Dynamic SQL: these old columns do not exist on a second run.
    execute $sql$
      update public.estimate_items set
        title = left(description, 200),
        description = null,
        hours_per_dev = round(least(quantity, 9999999999.99), 2),
        hourly_rate = material_rate + labour_rate + equipment_rate + transport_rate + subcontract_rate + other_rate
    $sql$;

    alter table public.estimate_items
      drop column unit, drop column quantity,
      drop column material_rate, drop column labour_rate, drop column equipment_rate,
      drop column transport_rate, drop column subcontract_rate, drop column other_rate;

    alter table public.estimate_items enable trigger user;
  end if;
end $$;

alter table public.estimate_items
  add column if not exists title text,
  add column if not exists role text not null default 'OTHER',
  add column if not exists hours_per_dev numeric(12,2) not null default 0,
  add column if not exists developers integer not null default 1,
  add column if not exists hourly_rate numeric(18,2) not null default 0,
  alter column description drop not null;
alter table public.estimate_items alter column title set not null;

alter table public.estimate_items
  drop constraint if exists estimate_items_title_len,
  drop constraint if exists estimate_items_role_check,
  drop constraint if exists estimate_items_hours_check,
  drop constraint if exists estimate_items_developers_check,
  drop constraint if exists estimate_items_hourly_rate_check;
alter table public.estimate_items
  add constraint estimate_items_title_len check (length(btrim(title)) between 1 and 200),
  add constraint estimate_items_role_check check (role = any(public.estimate_roles())),
  add constraint estimate_items_hours_check check (hours_per_dev >= 0),
  add constraint estimate_items_developers_check check (developers between 1 and 500),
  add constraint estimate_items_hourly_rate_check check (hourly_rate >= 0);

alter table public.estimate_items
  add column if not exists effort_hours numeric(14,2) generated always as (round(hours_per_dev * developers, 2)) stored,
  add column if not exists direct_amount numeric(18,2) generated always as (round(hours_per_dev * developers * hourly_rate, 2)) stored,
  add column if not exists overhead_amount numeric(18,2) generated always as (round(round(hours_per_dev * developers * hourly_rate, 2) * overhead_pct / 100, 2)) stored,
  add column if not exists contingency_amount numeric(18,2) generated always as (round(round(hours_per_dev * developers * hourly_rate, 2) * contingency_pct / 100, 2)) stored;

grant update (title, description, role, hours_per_dev, developers, hourly_rate) on public.estimate_items to authenticated;

-- ======================================================================
-- 3. Cost heads
-- ======================================================================
alter table public.estimate_cost_heads disable trigger user;
alter table public.estimate_cost_heads drop constraint if exists estimate_cost_heads_head_check;
update public.estimate_cost_heads set
  description = case when head in ('LICENSES','WARRANTY') then description
                     else nullif(btrim(initcap(replace(head, '_', ' ')) || coalesce(': ' || description, '')), '') end,
  head = case head when 'LICENSES' then 'SOFTWARE_LICENSES' when 'WARRANTY' then 'SUPPORT_MAINTENANCE' else 'OTHER' end
where head not in ('SOFTWARE_LICENSES','CLOUD_HOSTING','THIRD_PARTY_SERVICES','TRAVEL','SUPPORT_MAINTENANCE','OTHER');
alter table public.estimate_cost_heads add constraint estimate_cost_heads_head_check
  check (head in ('SOFTWARE_LICENSES','CLOUD_HOSTING','THIRD_PARTY_SERVICES','TRAVEL','SUPPORT_MAINTENANCE','OTHER'));
alter table public.estimate_cost_heads enable trigger user;

-- Content hashes cover the row JSON, so the new columns change them. Refresh stored hashes; totals stay as they were.
-- (Final review compares bid_snapshot, not this hash, so tenders in review are not sent back.)
alter table public.estimate_versions disable trigger user;  -- lock guard and audit: a technical refresh, not a user edit
update public.estimate_versions set content_hash = public.estimate_content_hash(id) where content_hash is not null;
alter table public.estimate_versions enable trigger user;

-- New version from an existing one: copy the IT columns.
create or replace function public.create_estimate_version(p_tender_id uuid, p_from_version_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_est estimates; v_t tenders; v_no int; v_id uuid; v_from estimate_versions;
begin
  perform require_tender_permission(p_tender_id, 'estimation', 'create');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION') then
    raise exception 'Quotations are prepared during estimation or document preparation (status is %)', lower(replace(v_t.overall_status, '_', ' '));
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

  insert into estimate_versions (organization_id, tender_id, estimate_id, version_no, pricing_method, pricing_pct, assumptions, exclusions, notes, based_on_version_id, created_by)
  values (v_t.organization_id, p_tender_id, v_est.id, v_no, coalesce(v_from.pricing_method, 'MARKUP_ON_COST'), coalesce(v_from.pricing_pct, 10),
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

-- Wording: the app now speaks of estimate lines, not BOQ items.
create or replace function public.finalize_quotation(p_version_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v estimate_versions; v_t tenders; v_terms quotation_terms;
begin
  select * into v from estimate_versions where id = p_version_id for update;
  if v.id is null then raise exception 'Version not found'; end if;
  perform require_tender_permission(v.tender_id, 'estimation', 'update');
  if v.status <> 'DRAFT' then raise exception 'Only a draft version can be finalised'; end if;
  if not exists (select 1 from estimate_items where version_id = p_version_id) then raise exception 'Add at least one estimate line' using errcode = '22023'; end if;
  select * into v_terms from quotation_terms where version_id = p_version_id;
  if v_terms.id is null or not v_terms.reviewed then raise exception 'Review the commercial terms first' using errcode = '22023'; end if;
  if coalesce(btrim(v.assumptions), '') = '' then raise exception 'Record the estimate assumptions first' using errcode = '22023'; end if;
  select * into v_t from tenders where id = v.tender_id;
  if v_t.overall_status not in ('ESTIMATION_IN_PROGRESS','DOCUMENT_PREPARATION') then
    raise exception 'The quotation cannot change while the tender is %', lower(replace(v_t.overall_status, '_', ' '));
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
    perform _checklist_from_requirements(v.tender_id);
  end if;
end $$;

-- ======================================================================
-- 4. Tender categories
-- ======================================================================
alter table public.tenders drop constraint if exists tenders_category_check;
alter table public.tenders disable trigger user;  -- technical rename: no update guard, audit or notifications
update public.tenders set category = case category
    when 'MAINTENANCE' then 'MAINTENANCE_SUPPORT'
    when 'CONSULTANCY' then 'CONSULTING'
    when 'SERVICES' then 'CUSTOM_SOFTWARE'
    else 'OTHER' end
where category not in ('WEB_APP','MOBILE_APP','CUSTOM_SOFTWARE','MAINTENANCE_SUPPORT','STAFF_AUGMENTATION','CONSULTING','OTHER');
alter table public.tenders enable trigger user;
alter table public.tenders add constraint tenders_category_check
  check (category in ('WEB_APP','MOBILE_APP','CUSTOM_SOFTWARE','MAINTENANCE_SUPPORT','STAFF_AUGMENTATION','CONSULTING','OTHER'));

-- Function grants follow the cleanup migration: no anon/PUBLIC.
revoke execute on function public.estimate_roles() from public, anon;
revoke execute on function public._valid_role_rates(jsonb) from public, anon;
grant execute on function public.estimate_roles(), public._valid_role_rates(jsonb) to authenticated, service_role;
revoke execute on function public.create_estimate_version(uuid, uuid), public.finalize_quotation(uuid) from public, anon;
grant execute on function public.create_estimate_version(uuid, uuid), public.finalize_quotation(uuid) to authenticated, service_role;

-- ======================================================================
-- 5. Tender description: full overview of the tender (scope, modules, technology, integrations, timelines)
-- ======================================================================
alter table public.tenders add column if not exists description text;
alter table public.tenders drop constraint if exists tenders_description_len;
alter table public.tenders add constraint tenders_description_len check (description is null or length(description) <= 10000);
grant update (description) on public.tenders to authenticated;  -- RLS: tenders update permission (admins)

create or replace function public.create_tender(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid := current_org_id(); v_id uuid; v_tz text;
begin
  perform require_permission('tenders', 'create');
  select timezone into v_tz from organizations where id = v_org;
  insert into tenders (organization_id, internal_number, title, description, buyer_name, buyer_department, buyer_reference, category, source_type,
    portal_name, portal_url, state, city, location, publication_date, document_download_date, prebid_meeting_at,
    clarification_deadline_at, submission_deadline_at, bid_opening_at, timezone, currency, estimated_value, emd_amount, emd_type,
    tender_fee, performance_security, bid_validity_days, completion_period, contact_name, contact_email, contact_phone,
    manager_id, priority, notes, is_demo, created_by, updated_by)
  values (v_org, next_tender_number(v_org), p->>'title', nullif(btrim(p->>'description'), ''), p->>'buyer_name', p->>'buyer_department',
    nullif(btrim(p->>'buyer_reference'), ''),
    p->>'category', p->>'source_type', p->>'portal_name', p->>'portal_url', p->>'state', p->>'city', p->>'location',
    (p->>'publication_date')::date, (p->>'document_download_date')::date, (p->>'prebid_meeting_at')::timestamptz,
    (p->>'clarification_deadline_at')::timestamptz, (p->>'submission_deadline_at')::timestamptz, (p->>'bid_opening_at')::timestamptz,
    coalesce(p->>'timezone', v_tz), coalesce(p->>'currency', 'INR'), (p->>'estimated_value')::numeric, (p->>'emd_amount')::numeric,
    p->>'emd_type', (p->>'tender_fee')::numeric, p->>'performance_security', (p->>'bid_validity_days')::int, p->>'completion_period',
    p->>'contact_name', p->>'contact_email', p->>'contact_phone', (p->>'manager_id')::uuid, coalesce(p->>'priority', 'MEDIUM'),
    p->>'notes', coalesce((p->>'is_demo')::boolean, false), auth.uid(), auth.uid())
  returning id into v_id;

  insert into tender_stage_instances (organization_id, tender_id, stage_key, sort_order)
  select v_org, v_id, s.key, s.ord from unnest(array['INTAKE','FEASIBILITY','ESTIMATION','DOCUMENTS','FINAL_REVIEW','SUBMITTED']) with ordinality as s(key, ord);
  insert into feasibility_forms (organization_id, tender_id) values (v_org, v_id);
  perform _set_stage(v_id, 'INTAKE', 'IN_PROGRESS', 'Tender created');
  insert into tender_status_history (organization_id, tender_id, scope, stage_key, to_status, reason, actor_id)
  values (v_org, v_id, 'OVERALL', 'INTAKE', 'DRAFT', 'Tender created', auth.uid());
  perform _notify_tender(v_id, (p->>'manager_id')::uuid, 'TENDER_ASSIGNED', 'Tender assigned to you', p->>'title', 'assign:' || v_id);
  return v_id;
end $$;
revoke execute on function public.create_tender(jsonb) from public, anon;
grant execute on function public.create_tender(jsonb) to authenticated, service_role;
