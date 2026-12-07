-- Phase 4: estimates, versions, BOQ items, cost heads, commercial terms, pricing.

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null unique references public.tenders(id) on delete cascade,
  currency char(3) not null,
  current_approved_version_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

create table public.estimate_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  estimate_id uuid not null references public.estimates(id) on delete cascade,
  version_no int not null,
  status text not null default 'DRAFT' check (status in ('DRAFT','SUBMITTED','APPROVED','REJECTED','REVISION_REQUESTED','SUPERSEDED')),
  pricing_method text not null default 'MARKUP_ON_COST' check (pricing_method in ('MARKUP_ON_COST','MARGIN_ON_PRICE')),
  pricing_pct numeric(7,4) not null default 10 check (pricing_pct >= 0 and pricing_pct < 100),
  assumptions text,
  exclusions text,
  notes text,
  direct_cost numeric(18,2) not null default 0,
  overhead_total numeric(18,2) not null default 0,
  contingency_total numeric(18,2) not null default 0,
  indirect_cost numeric(18,2) not null default 0,
  total_cost numeric(18,2) not null default 0,
  quoted_price numeric(18,2) not null default 0,
  profit numeric(18,2) not null default 0,
  tax_total numeric(18,2) not null default 0,
  quoted_price_incl_tax numeric(18,2) not null default 0,
  content_hash text,
  based_on_version_id uuid references public.estimate_versions(id),
  submitted_by uuid references public.profiles(id),
  submitted_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  unique (estimate_id, version_no)
);
create unique index uq_one_approved_version on public.estimate_versions(estimate_id) where status = 'APPROVED';
select public._attach_updated_at('estimate_versions');
alter table public.estimates add constraint fk_estimates_approved foreign key (current_approved_version_id) references public.estimate_versions(id);

create table public.estimate_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  version_id uuid not null references public.estimate_versions(id) on delete cascade,
  item_no text not null,
  description text not null,
  unit text not null,
  quantity numeric(18,4) not null check (quantity >= 0),
  material_rate numeric(18,2) not null default 0 check (material_rate >= 0),
  labour_rate numeric(18,2) not null default 0 check (labour_rate >= 0),
  equipment_rate numeric(18,2) not null default 0 check (equipment_rate >= 0),
  transport_rate numeric(18,2) not null default 0 check (transport_rate >= 0),
  subcontract_rate numeric(18,2) not null default 0 check (subcontract_rate >= 0),
  other_rate numeric(18,2) not null default 0 check (other_rate >= 0),
  overhead_pct numeric(7,4) not null default 0 check (overhead_pct >= 0),
  contingency_pct numeric(7,4) not null default 0 check (contingency_pct >= 0),
  tax_rate_pct numeric(7,4) not null default 0 check (tax_rate_pct >= 0),
  rate_basis text,
  notes text,
  sort_order int not null default 0,
  direct_amount numeric(18,2) generated always as (round(quantity * (material_rate + labour_rate + equipment_rate + transport_rate + subcontract_rate + other_rate), 2)) stored,
  overhead_amount numeric(18,2) generated always as (round(round(quantity * (material_rate + labour_rate + equipment_rate + transport_rate + subcontract_rate + other_rate), 2) * overhead_pct / 100, 2)) stored,
  contingency_amount numeric(18,2) generated always as (round(round(quantity * (material_rate + labour_rate + equipment_rate + transport_rate + subcontract_rate + other_rate), 2) * contingency_pct / 100, 2)) stored,
  created_at timestamptz not null default now()
);
create index idx_estimate_items_version on public.estimate_items(version_id);

create table public.estimate_cost_heads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  version_id uuid not null references public.estimate_versions(id) on delete cascade,
  head text not null check (head in ('MOBILIZATION','SITE_ESTABLISHMENT','TESTING','FREIGHT','INSURANCE','LICENSES','FINANCIAL_CHARGES',
    'EMD_FUNDING','WARRANTY','ESCALATION','RISK_CONTINGENCY','OTHER')),
  description text,
  amount numeric(18,2) not null check (amount >= 0),
  created_at timestamptz not null default now()
);

create table public.quotation_terms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  version_id uuid not null unique references public.estimate_versions(id) on delete cascade,
  payment_terms text,
  advance_payment text,
  retention text,
  performance_security text,
  delivery_schedule text,
  warranty text,
  price_validity text,
  taxes_duties text,
  exclusions text,
  notes text,
  reviewed boolean not null default false
);

-- Content of a version is editable only while DRAFT or REVISION_REQUESTED.
create or replace function public.estimate_content_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text; v_vid uuid := coalesce(new.version_id, old.version_id);
begin
  select status into v_status from estimate_versions where id = v_vid;
  if v_status not in ('DRAFT','REVISION_REQUESTED') then
    raise exception 'Version is % and locked. Create a new version to make changes.', v_status using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_items_guard before insert or update or delete on public.estimate_items for each row execute function public.estimate_content_guard();
create trigger trg_heads_guard before insert or update or delete on public.estimate_cost_heads for each row execute function public.estimate_content_guard();
create trigger trg_terms_guard before insert or update or delete on public.quotation_terms for each row execute function public.estimate_content_guard();

create or replace function public.estimate_version_guard() returns trigger
language plpgsql as $$
begin
  if old.status not in ('DRAFT','REVISION_REQUESTED') and current_setting('tenderflow.estimate_engine', true) is distinct from 'on' then
    raise exception 'Version is % and locked', old.status using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_version_guard before update on public.estimate_versions for each row execute function public.estimate_version_guard();

-- ---------- pricing ----------
-- Tax: applied to the quoted price, allocated across BOQ items in proportion to item cost (cost heads carry the items' weighted rate).
create or replace function public._recalculate_estimate_version(p_version_id uuid) returns public.estimate_versions
language plpgsql security definer set search_path = public as $$
declare
  v estimate_versions;
  v_direct numeric; v_oh numeric; v_cont numeric; v_ind numeric; v_cost numeric; v_price numeric; v_items_cost numeric; v_tax numeric;
begin
  select * into v from estimate_versions where id = p_version_id;
  select coalesce(sum(direct_amount), 0), coalesce(sum(overhead_amount), 0), coalesce(sum(contingency_amount), 0)
    into v_direct, v_oh, v_cont from estimate_items where version_id = p_version_id;
  select coalesce(sum(amount), 0) into v_ind from estimate_cost_heads where version_id = p_version_id;
  v_cost := v_direct + v_oh + v_cont + v_ind;
  v_price := case v.pricing_method
    when 'MARKUP_ON_COST' then round(v_cost * (1 + v.pricing_pct / 100), 2)
    else round(v_cost / (1 - v.pricing_pct / 100), 2) end;
  v_items_cost := v_direct + v_oh + v_cont;
  if v_items_cost > 0 then
    select coalesce(sum(round(v_price * (direct_amount + overhead_amount + contingency_amount) / v_items_cost * tax_rate_pct / 100, 2)), 0)
      into v_tax from estimate_items where version_id = p_version_id;
  else
    v_tax := 0;
  end if;

  perform set_config('tenderflow.estimate_engine', 'on', true);
  update estimate_versions set direct_cost = v_direct, overhead_total = v_oh, contingency_total = v_cont, indirect_cost = v_ind,
    total_cost = v_cost, quoted_price = v_price, profit = v_price - v_cost, tax_total = v_tax, quoted_price_incl_tax = v_price + v_tax
  where id = p_version_id returning * into v;
  perform set_config('tenderflow.estimate_engine', 'off', true);
  return v;
end $$;

-- Public wrapper with permission check; internal callers use _recalculate_estimate_version.
create or replace function public.recalculate_estimate_version(p_version_id uuid) returns public.estimate_versions
language plpgsql security definer set search_path = public as $$
declare v_tender uuid;
begin
  select tender_id into v_tender from estimate_versions where id = p_version_id;
  perform require_tender_permission(v_tender, 'estimation', 'update');
  return _recalculate_estimate_version(p_version_id);
end $$;
revoke execute on function public._recalculate_estimate_version(uuid) from public, anon, authenticated;

create or replace function public.estimate_content_hash(p_version_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select md5(coalesce((select jsonb_agg(to_jsonb(i) - 'id' - 'created_at' order by i.sort_order, i.item_no) from estimate_items i where i.version_id = p_version_id)::text, '')
    || coalesce((select jsonb_agg(to_jsonb(h) - 'id' - 'created_at' order by h.head, h.amount) from estimate_cost_heads h where h.version_id = p_version_id)::text, '')
    || coalesce((select (to_jsonb(q) - 'id')::text from quotation_terms q where q.version_id = p_version_id), '')
    || (select pricing_method || pricing_pct::text from estimate_versions where id = p_version_id))
$$;

create or replace function public.create_estimate_version(p_tender_id uuid, p_from_version_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_est estimates; v_t tenders; v_no int; v_id uuid; v_from estimate_versions;
begin
  perform require_tender_permission(p_tender_id, 'estimation', 'create');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('ESTIMATION_IN_PROGRESS','PENDING_APPROVAL','APPROVED_FOR_BID','DOCUMENT_PREPARATION','BID_PREPARATION') then
    raise exception 'Estimates can be created from the estimation stage onward (status is %)', v_t.overall_status;
  end if;
  if exists (select 1 from estimate_versions ev join estimates e on e.id = ev.estimate_id
             where e.tender_id = p_tender_id and ev.status in ('DRAFT','SUBMITTED','REVISION_REQUESTED')) then
    raise exception 'An open estimate version already exists';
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
    insert into estimate_items (organization_id, tender_id, version_id, item_no, description, unit, quantity, material_rate, labour_rate, equipment_rate,
      transport_rate, subcontract_rate, other_rate, overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order)
    select organization_id, tender_id, v_id, item_no, description, unit, quantity, material_rate, labour_rate, equipment_rate,
      transport_rate, subcontract_rate, other_rate, overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order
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
  if v_t.overall_status in ('APPROVED_FOR_BID','DOCUMENT_PREPARATION','BID_PREPARATION') then
    perform write_audit(v_t.organization_id, p_tender_id, 'estimate_versions', v_id::text, 'revision_after_approval', null,
      jsonb_build_object('version_no', v_no, 'based_on', p_from_version_id), 'New version after approval; re-approval required before use', v_no::text);
  end if;
  return v_id;
end $$;

create or replace function public.update_estimate_version_header(
  p_version_id uuid, p_method text, p_pct numeric, p_assumptions text, p_exclusions text, p_notes text
) returns public.estimate_versions
language plpgsql security definer set search_path = public as $$
declare v estimate_versions;
begin
  select * into v from estimate_versions where id = p_version_id;
  perform require_tender_permission(v.tender_id, 'estimation', 'update');
  update estimate_versions set pricing_method = p_method, pricing_pct = p_pct, assumptions = p_assumptions, exclusions = p_exclusions, notes = p_notes
  where id = p_version_id;
  return _recalculate_estimate_version(p_version_id);
end $$;

create or replace function public.submit_estimate_for_approval(p_version_id uuid, p_comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v estimate_versions; v_t tenders; v_terms quotation_terms;
begin
  select * into v from estimate_versions where id = p_version_id for update;
  perform require_tender_permission(v.tender_id, 'estimation', 'update');
  if v.status not in ('DRAFT','REVISION_REQUESTED') then raise exception 'Only draft or revised versions can be submitted'; end if;
  if not exists (select 1 from estimate_items where version_id = p_version_id) then
    raise exception 'Add at least one BOQ item' using errcode = '22023';
  end if;
  select * into v_terms from quotation_terms where version_id = p_version_id;
  if v_terms.id is null or not v_terms.reviewed then
    raise exception 'Commercial terms must be reviewed before submission' using errcode = '22023';
  end if;
  if coalesce(btrim(v.assumptions), '') = '' then
    raise exception 'Record the estimate assumptions before submission' using errcode = '22023';
  end if;
  select * into v_t from tenders where id = v.tender_id;
  if v_t.overall_status not in ('ESTIMATION_IN_PROGRESS','APPROVED_FOR_BID','DOCUMENT_PREPARATION','BID_PREPARATION') then
    raise exception 'Estimate cannot be submitted in status %', v_t.overall_status;
  end if;

  perform _recalculate_estimate_version(p_version_id);
  perform set_config('tenderflow.estimate_engine', 'on', true);
  update estimate_versions set status = 'SUBMITTED', submitted_by = auth.uid(), submitted_at = now(),
    content_hash = estimate_content_hash(p_version_id) where id = p_version_id;
  perform set_config('tenderflow.estimate_engine', 'off', true);

  -- Routes to the approval engine (Phase 5).
  perform start_approval(v.tender_id, 'BID_AND_ESTIMATE', 'estimate_versions', p_version_id, v.version_no::text,
    estimate_content_hash(p_version_id), p_comment);

  perform _set_stage(v.tender_id, 'ESTIMATION', 'PENDING_APPROVAL', 'Estimate v' || v.version_no || ' submitted', 'estimate_versions', p_version_id, v.version_no::text);
  perform _set_stage(v.tender_id, 'APPROVAL', 'IN_PROGRESS', 'Approval started', 'estimate_versions', p_version_id, v.version_no::text);
  if v_t.overall_status = 'ESTIMATION_IN_PROGRESS' then
    perform _transition(v.tender_id, 'PENDING_APPROVAL', 'Estimate v' || v.version_no || ' submitted', 'APPROVAL', 'estimate_versions', p_version_id, v.version_no::text);
  end if;
end $$;

-- RLS: all financial estimate data is governed by the estimation module.
select public._apply_tender_rls('estimates', 'estimation', 'r');
select public._apply_tender_rls('estimate_versions', 'estimation', 'r');
select public._apply_tender_rls('estimate_items', 'estimation', 'rw');
select public._apply_tender_rls('estimate_cost_heads', 'estimation', 'rw');
select public._apply_tender_rls('quotation_terms', 'estimation', 'ru');
revoke update on public.quotation_terms from authenticated;
grant update (payment_terms, advance_payment, retention, performance_security, delivery_schedule, warranty, price_validity,
  taxes_duties, exclusions, notes, reviewed) on public.quotation_terms to authenticated;
revoke update on public.estimate_items from authenticated;
grant update (item_no, description, unit, quantity, material_rate, labour_rate, equipment_rate, transport_rate, subcontract_rate,
  other_rate, overhead_pct, contingency_pct, tax_rate_pct, rate_basis, notes, sort_order) on public.estimate_items to authenticated;
revoke update on public.estimate_cost_heads from authenticated;
grant update (head, description, amount) on public.estimate_cost_heads to authenticated;

create trigger trg_items_defaults before insert on public.estimate_items for each row execute function public.set_row_defaults();
create trigger trg_heads_defaults before insert on public.estimate_cost_heads for each row execute function public.set_row_defaults();

-- Items must belong to the same tender as their version.
create or replace function public.estimate_child_tender_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select tender_id from estimate_versions where id = new.version_id) <> new.tender_id then
    raise exception 'Version does not belong to this tender';
  end if;
  return new;
end $$;
create trigger trg_items_tender before insert or update on public.estimate_items for each row execute function public.estimate_child_tender_check();
create trigger trg_heads_tender before insert or update on public.estimate_cost_heads for each row execute function public.estimate_child_tender_check();

select public._attach_audit(t) from unnest(array['estimate_versions','estimate_items','estimate_cost_heads','quotation_terms']) t;
