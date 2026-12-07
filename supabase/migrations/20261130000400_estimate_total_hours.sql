-- Estimate lines are entered as total hours.
--
-- Cost = total hours × rate. Developers split the work, so they change the duration, not the cost.
-- hours_per_dev becomes calculated (total ÷ developers) for display.
-- Existing lines keep their amounts: total_hours = old hours_per_dev × developers (what effort_hours already was).
-- Safe to run more than once.

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'estimate_items' and column_name = 'total_hours') then
    alter table public.estimate_items disable trigger user;  -- final versions are locked by trigger; this is a data conversion
    alter table public.estimate_items add column total_hours numeric(14,2) not null default 0;
    update public.estimate_items set total_hours = round(hours_per_dev * developers, 2);
    alter table public.estimate_items
      drop column effort_hours, drop column direct_amount, drop column overhead_amount, drop column contingency_amount,
      drop column hours_per_dev;
    alter table public.estimate_items enable trigger user;
  end if;
end $$;

alter table public.estimate_items drop constraint if exists estimate_items_total_hours_check;
alter table public.estimate_items add constraint estimate_items_total_hours_check check (total_hours >= 0);
alter table public.estimate_items
  add column if not exists hours_per_dev numeric(12,2) generated always as (round(total_hours / developers, 2)) stored,
  add column if not exists effort_hours numeric(14,2) generated always as (total_hours) stored,
  add column if not exists direct_amount numeric(18,2) generated always as (round(total_hours * hourly_rate, 2)) stored,
  add column if not exists overhead_amount numeric(18,2) generated always as (round(round(total_hours * hourly_rate, 2) * overhead_pct / 100, 2)) stored,
  add column if not exists contingency_amount numeric(18,2) generated always as (round(round(total_hours * hourly_rate, 2) * contingency_pct / 100, 2)) stored;
grant update (total_hours) on public.estimate_items to authenticated;

-- Content hashes cover the row JSON, which gained a column. Refresh stored hashes; amounts are unchanged.
alter table public.estimate_versions disable trigger user;  -- lock guard and audit: a technical refresh, not a user edit
update public.estimate_versions set content_hash = public.estimate_content_hash(id) where content_hash is not null;
alter table public.estimate_versions enable trigger user;

-- New version from an existing one copies total_hours (hours_per_dev is now generated and cannot be inserted).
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

  insert into estimate_versions (organization_id, tender_id, estimate_id, version_no, pricing_method, pricing_pct, assumptions, exclusions, notes, based_on_version_id, created_by)
  values (v_t.organization_id, p_tender_id, v_est.id, v_no, coalesce(v_from.pricing_method, 'MARKUP_ON_COST'), coalesce(v_from.pricing_pct, 0),
          v_from.assumptions, v_from.exclusions, v_from.notes, v_from.id, auth.uid())
  returning id into v_id;

  if v_from.id is not null then
    insert into estimate_items (organization_id, tender_id, version_id, item_no, title, description, role, total_hours, developers, hourly_rate,
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order)
    select organization_id, tender_id, v_id, item_no, title, description, role, total_hours, developers, hourly_rate,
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
revoke execute on function public.create_estimate_version(uuid, uuid) from public, anon;
grant execute on function public.create_estimate_version(uuid, uuid) to authenticated, service_role;

-- PostgREST caches the schema; reload so the app sees total_hours immediately.
notify pgrst, 'reload schema';
