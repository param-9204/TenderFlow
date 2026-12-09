-- Estimate lines get a category: Development hours, AMC or Other. Each category shows in its own table.
--
--   DEVELOPMENT: total hours × hourly rate, plus overhead; tax.
--   AMC:         total hours (whole contract) × hourly rate, plus overhead; tax. contract_years is recorded, not multiplied.
--   OTHER:       total hours × hourly rate + fixed_amount, plus overhead; tax.
-- direct_amount = round(total_hours × hourly_rate + fixed_amount, 2). fixed_amount is 0 except on OTHER lines, so existing
-- amounts do not change. Role and developers are no longer edited in the app; the columns stay (defaults OTHER / 1).
-- Existing lines become DEVELOPMENT. No data loss. Safe to run more than once.

alter table public.estimate_items
  add column if not exists line_category text not null default 'DEVELOPMENT',
  add column if not exists contract_years smallint,
  add column if not exists fixed_amount numeric(18,2) not null default 0;

alter table public.estimate_items
  drop constraint if exists estimate_items_line_category_check,
  drop constraint if exists estimate_items_contract_years_check,
  drop constraint if exists estimate_items_fixed_amount_check;
alter table public.estimate_items
  add constraint estimate_items_line_category_check check (line_category in ('DEVELOPMENT','AMC','OTHER')),
  add constraint estimate_items_contract_years_check check (contract_years is null or (line_category = 'AMC' and contract_years between 1 and 99)),
  add constraint estimate_items_fixed_amount_check check (fixed_amount >= 0 and (line_category = 'OTHER' or fixed_amount = 0));

-- Changing a line's category clears the fields that category does not have, so its cost matches what is shown.
create or replace function public.estimate_items_line_category() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.line_category <> 'OTHER' then new.fixed_amount := 0; end if;
  if new.line_category <> 'AMC' then new.contract_years := null; end if;
  return new;
end $$;
revoke execute on function public.estimate_items_line_category() from public, anon;
drop trigger if exists trg_items_line_category on public.estimate_items;
create trigger trg_items_line_category before insert or update on public.estimate_items
  for each row execute function public.estimate_items_line_category();

-- Amounts include fixed_amount. Generated columns cannot be altered in place: drop and add again (same values for existing rows).
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'estimate_items' and column_name = 'direct_amount'
      and generation_expression like '%fixed_amount%'
  ) then
    alter table public.estimate_items drop column direct_amount, drop column overhead_amount, drop column contingency_amount;
    alter table public.estimate_items
      add column direct_amount numeric(18,2) generated always as (round(total_hours * hourly_rate + fixed_amount, 2)) stored,
      add column overhead_amount numeric(18,2) generated always as (round(round(total_hours * hourly_rate + fixed_amount, 2) * overhead_pct / 100, 2)) stored,
      add column contingency_amount numeric(18,2) generated always as (round(round(total_hours * hourly_rate + fixed_amount, 2) * contingency_pct / 100, 2)) stored;
  end if;
end $$;

grant update (line_category, contract_years, fixed_amount) on public.estimate_items to authenticated;

-- Content hashes cover the row JSON, which gained columns. Refresh stored hashes; amounts are unchanged.
alter table public.estimate_versions disable trigger user;  -- lock guard and audit: a technical refresh, not a user edit
update public.estimate_versions set content_hash = public.estimate_content_hash(id) where content_hash is not null;
alter table public.estimate_versions enable trigger user;

-- New version from an existing one copies the line category, contract years and fixed amount.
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

  -- Estimate lines and commercial terms are copied; cost heads are not (removed from the app).
  if v_from.id is not null then
    insert into estimate_items (organization_id, tender_id, version_id, item_no, title, description, role, total_hours, developers, hourly_rate,
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order, line_category, contract_years, fixed_amount)
    select organization_id, tender_id, v_id, item_no, title, description, role, total_hours, developers, hourly_rate,
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order, line_category, contract_years, fixed_amount
    from estimate_items where version_id = v_from.id;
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

notify pgrst, 'reload schema';
