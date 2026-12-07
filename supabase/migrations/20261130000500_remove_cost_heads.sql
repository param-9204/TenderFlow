-- Remove additional cost heads (licences, hosting, travel…) from estimates.
--
-- The app no longer shows or edits them, so a cost head left on a draft would change the price with no way to see it.
--   * Draft versions: their cost heads are deleted and the version totals recalculated.
--   * Final and superseded versions: kept as finalised (locked; they are what was quoted).
--   * New versions no longer copy cost heads. Signed-in users can no longer add, change or delete them.
-- DATA LOSS (permanent): cost heads on draft versions (one row, 123,456.00, at the time of writing).

-- Draft versions only: final ones are locked by trigger and must keep their figures.
do $$
declare r record;
begin
  for r in select distinct h.version_id from public.estimate_cost_heads h
           join public.estimate_versions v on v.id = h.version_id where v.status = 'DRAFT' loop
    delete from public.estimate_cost_heads where version_id = r.version_id;
    perform public._recalculate_estimate_version(r.version_id);
  end loop;
end $$;

revoke insert, update, delete on public.estimate_cost_heads from authenticated;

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
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order)
    select organization_id, tender_id, v_id, item_no, title, description, role, total_hours, developers, hourly_rate,
      overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order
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
