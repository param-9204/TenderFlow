-- Estimate line fields by category (replaces the AMC and Other pricing of 20261209000200).
--
--   DEVELOPMENT ("Development costs"): total hours × hourly rate. Unchanged.
--   AMC:   contract years, yearly rate. Total rate = yearly rate × contract years (blank years count as 1).
--   OTHER: direct amount (fixed_amount; what is priced) and year-wise amount (for information). No overhead, no tax:
--          the line total is the direct amount.
-- Development and AMC: overhead % on the direct amount, tax % per line.
--
-- Existing AMC and Other lines are converted without changing any amount, final versions included:
--   AMC:   yearly rate = hours × rate ÷ years when that divides exactly to the paisa; otherwise years = 1 and
--          yearly rate = hours × rate. Hours and hourly rate become 0.
--   OTHER: direct amount = hours × rate + fixed amount. Hours and hourly rate become 0.
-- Stored version totals therefore stay correct.
-- Other lines on DRAFT versions lose their overhead and tax (set to 0) and those versions are recalculated; final and
-- superseded versions keep their figures as quoted. A new version made from one drops them on copy.
-- Safe to run more than once.

alter table public.estimate_items
  add column if not exists yearly_rate numeric(18,2) not null default 0,
  add column if not exists yearwise_amount numeric(18,2);

-- Data conversion: final versions are locked by trigger; amounts are kept exactly.
alter table public.estimate_items disable trigger user;

update public.estimate_items set
  fixed_amount = round(total_hours * hourly_rate + fixed_amount, 2),
  total_hours = 0, hourly_rate = 0
where line_category = 'OTHER' and (total_hours <> 0 or hourly_rate <> 0);

update public.estimate_items set
  contract_years = case when round(round(total_hours * hourly_rate, 2) / coalesce(contract_years, 1), 2) * coalesce(contract_years, 1)
                              = round(total_hours * hourly_rate, 2)
                        then coalesce(contract_years, 1) else 1 end,
  yearly_rate = case when round(round(total_hours * hourly_rate, 2) / coalesce(contract_years, 1), 2) * coalesce(contract_years, 1)
                           = round(total_hours * hourly_rate, 2)
                     then round(round(total_hours * hourly_rate, 2) / coalesce(contract_years, 1), 2)
                     else round(total_hours * hourly_rate, 2) end,
  total_hours = 0, hourly_rate = 0
where line_category = 'AMC' and (total_hours <> 0 or hourly_rate <> 0);

update public.estimate_items set contract_years = 1 where line_category = 'AMC' and contract_years is null;

alter table public.estimate_items enable trigger user;

alter table public.estimate_items
  drop constraint if exists estimate_items_yearly_rate_check,
  drop constraint if exists estimate_items_yearwise_amount_check;
alter table public.estimate_items
  add constraint estimate_items_yearly_rate_check check (yearly_rate >= 0 and (line_category = 'AMC' or yearly_rate = 0)),
  add constraint estimate_items_yearwise_amount_check check (yearwise_amount is null or (yearwise_amount >= 0 and line_category = 'OTHER'));

-- Each category keeps only its own fields, so the cost always matches what is shown.
create or replace function public.estimate_items_line_category() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.line_category = 'AMC' then
    new.total_hours := 0; new.hourly_rate := 0; new.fixed_amount := 0; new.yearwise_amount := null;
    new.contract_years := coalesce(new.contract_years, 1);
  elsif new.line_category = 'OTHER' then
    new.total_hours := 0; new.hourly_rate := 0; new.yearly_rate := 0; new.contract_years := null;
    new.overhead_pct := 0; new.contingency_pct := 0; new.tax_rate_pct := 0;
  else
    new.fixed_amount := 0; new.yearly_rate := 0; new.contract_years := null; new.yearwise_amount := null;
  end if;
  return new;
end $$;

-- Direct amount by category. Generated columns cannot be altered in place: drop and add again.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'estimate_items' and column_name = 'direct_amount'
      and generation_expression like '%yearly_rate%'
  ) then
    alter table public.estimate_items drop column direct_amount, drop column overhead_amount, drop column contingency_amount;
    alter table public.estimate_items
      add column direct_amount numeric(18,2) generated always as (round(
        total_hours * hourly_rate + fixed_amount + yearly_rate * coalesce(contract_years, 1), 2)) stored,
      add column overhead_amount numeric(18,2) generated always as (round(round(
        total_hours * hourly_rate + fixed_amount + yearly_rate * coalesce(contract_years, 1), 2) * overhead_pct / 100, 2)) stored,
      add column contingency_amount numeric(18,2) generated always as (round(round(
        total_hours * hourly_rate + fixed_amount + yearly_rate * coalesce(contract_years, 1), 2) * contingency_pct / 100, 2)) stored;
  end if;
end $$;

grant update (yearly_rate, yearwise_amount) on public.estimate_items to authenticated;

-- Other lines have no overhead or tax. Drafts only (final versions keep what was quoted); their totals are refreshed.
do $$
declare r record;
begin
  for r in select distinct i.version_id from public.estimate_items i join public.estimate_versions v on v.id = i.version_id
           where v.status = 'DRAFT' and i.line_category = 'OTHER'
             and (i.overhead_pct <> 0 or i.contingency_pct <> 0 or i.tax_rate_pct <> 0) loop
    update public.estimate_items set overhead_pct = 0, contingency_pct = 0, tax_rate_pct = 0
    where version_id = r.version_id and line_category = 'OTHER';
    perform public._recalculate_estimate_version(r.version_id);
  end loop;
end $$;

-- Content hashes cover the row JSON, which changed. Refresh stored hashes; amounts are unchanged.
alter table public.estimate_versions disable trigger user;  -- lock guard and audit: a technical refresh, not a user edit
update public.estimate_versions set content_hash = public.estimate_content_hash(id) where content_hash is not null;
alter table public.estimate_versions enable trigger user;

-- New version from an existing one copies the new fields too.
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
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order, line_category, contract_years, fixed_amount,
      yearly_rate, yearwise_amount)
    select organization_id, tender_id, v_id, item_no, title, description, role, total_hours, developers, hourly_rate,
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order, line_category, contract_years, fixed_amount,
      yearly_rate, yearwise_amount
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
