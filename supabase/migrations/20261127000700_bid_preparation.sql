-- Phase 7: envelope config, bid packages + versions, technical compliance matrix, financial bid versions.

alter table public.tenders add column envelope_mode text not null default 'TWO_ENVELOPE'
  check (envelope_mode in ('SINGLE','TWO_ENVELOPE','CUSTOM'));

create table public.bid_packages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  package_type text not null check (package_type in ('TECHNICAL','FINANCIAL','GENERAL','CERTIFICATES','COMBINED','OTHER')),
  name text not null,
  module_key text not null check (module_key in ('technical_bid','financial_bid','documents')),
  created_at timestamptz not null default now(),
  unique (tender_id, name)
);

create table public.bid_package_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  package_id uuid not null references public.bid_packages(id) on delete cascade,
  version_no int not null,
  status text not null default 'DRAFT' check (status in ('DRAFT','FROZEN','SUPERSEDED')),
  content_hash text,
  notes text,
  frozen_by uuid references public.profiles(id),
  frozen_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  unique (package_id, version_no)
);

create table public.bid_package_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  package_version_id uuid not null references public.bid_package_versions(id) on delete cascade,
  document_version_id uuid not null references public.document_versions(id),
  label text,
  sort_order int not null default 0,
  unique (package_version_id, document_version_id)
);

create table public.technical_responses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  requirement_id uuid not null references public.tender_requirements(id) on delete cascade,
  compliance text not null default 'CLARIFICATION_REQUIRED' check (compliance in ('COMPLY','PARTIAL','DEVIATE','NOT_APPLICABLE','CLARIFICATION_REQUIRED')),
  response text,
  evidence_ref text,
  evidence_document_id uuid references public.documents(id),
  reviewer_comments text,
  deviation_status text not null default 'NONE' check (deviation_status in ('NONE','PENDING','APPROVED','REJECTED','CANCELLED')),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  unique (tender_id, requirement_id)
);
select public._attach_updated_at('technical_responses');

create table public.financial_bid_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  version_no int not null,
  estimate_version_id uuid not null references public.estimate_versions(id),
  status text not null default 'DRAFT' check (status in ('DRAFT','FROZEN','SUPERSEDED')),
  price_schedule_format text,
  authorized_signatory text,
  declarations text,
  total_quoted numeric(18,2) not null default 0,
  total_tax numeric(18,2) not null default 0,
  total_incl_tax numeric(18,2) not null default 0,
  estimate_quoted numeric(18,2) not null default 0,
  reconciliation_diff numeric(18,2) not null default 0,
  deviation_reason text,
  deviation_status text not null default 'NONE' check (deviation_status in ('NONE','PENDING','APPROVED','REJECTED','CANCELLED')),
  document_id uuid references public.documents(id),
  content_hash text,
  frozen_by uuid references public.profiles(id),
  frozen_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  unique (tender_id, version_no)
);

create table public.financial_bid_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  fb_version_id uuid not null references public.financial_bid_versions(id) on delete cascade,
  estimate_item_id uuid references public.estimate_items(id),
  item_no text not null,
  description text not null,
  unit text not null,
  quantity numeric(18,4) not null,
  unit_price numeric(18,2) not null check (unit_price >= 0),
  tax_rate_pct numeric(7,4) not null default 0,
  amount numeric(18,2) generated always as (round(quantity * unit_price, 2)) stored,
  tax_amount numeric(18,2) generated always as (round(round(quantity * unit_price, 2) * tax_rate_pct / 100, 2)) stored,
  sort_order int not null default 0
);

-- ---------- packages ----------
create or replace function public.set_envelope_mode(p_tender_id uuid, p_mode text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  if exists (select 1 from bid_package_versions where tender_id = p_tender_id and status = 'FROZEN') then
    raise exception 'Envelope mode cannot change after a package is frozen';
  end if;
  update tenders set envelope_mode = p_mode where id = p_tender_id;
  perform write_audit(current_org_id(), p_tender_id, 'tenders', p_tender_id::text, 'envelope_mode', null, jsonb_build_object('mode', p_mode));
end $$;

create or replace function public.ensure_bid_packages(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders;
begin
  if not (has_tender_permission(p_tender_id, 'technical_bid', 'read') or has_tender_permission(p_tender_id, 'financial_bid', 'read')) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  select * into v_t from tenders where id = p_tender_id;
  insert into bid_packages (organization_id, tender_id, package_type, name, module_key)
  select v_t.organization_id, p_tender_id, x.t, x.n, x.m from (values
    ('TECHNICAL', 'Technical envelope', 'technical_bid'),
    ('FINANCIAL', 'Financial envelope', 'financial_bid'),
    ('GENERAL', 'General forms and declarations', 'technical_bid'),
    ('CERTIFICATES', 'Supporting certificates', 'technical_bid')) x(t, n, m)
  on conflict (tender_id, name) do nothing;
  insert into bid_package_versions (organization_id, tender_id, package_id, version_no)
  select p.organization_id, p.tender_id, p.id, 1 from bid_packages p
  where p.tender_id = p_tender_id and not exists (select 1 from bid_package_versions v where v.package_id = p.id);
end $$;

create or replace function public._package_module(p_package_id uuid) returns text
language sql stable security definer set search_path = public as $$ select module_key from bid_packages where id = p_package_id $$;

create or replace function public.new_package_version(p_package_id uuid, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare p bid_packages; v_prev bid_package_versions; v_id uuid;
begin
  select * into p from bid_packages where id = p_package_id;
  perform require_tender_permission(p.tender_id, p.module_key, 'update');
  select * into v_prev from bid_package_versions where package_id = p_package_id order by version_no desc limit 1;
  if v_prev.status = 'DRAFT' then raise exception 'A draft version already exists'; end if;
  insert into bid_package_versions (organization_id, tender_id, package_id, version_no, notes, created_by)
  values (p.organization_id, p.tender_id, p.id, v_prev.version_no + 1, p_notes, auth.uid()) returning id into v_id;
  insert into bid_package_documents (organization_id, tender_id, package_version_id, document_version_id, label, sort_order)
  select organization_id, tender_id, v_id, document_version_id, label, sort_order from bid_package_documents where package_version_id = v_prev.id;
  return v_id;
end $$;

create or replace function public.package_content_hash(p_version_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select md5(coalesce(string_agg(document_version_id::text || ':' || coalesce(label, ''), ',' order by document_version_id), ''))
  from bid_package_documents where package_version_id = p_version_id
$$;

create or replace function public.freeze_package_version(p_version_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v bid_package_versions; p bid_packages;
begin
  select * into v from bid_package_versions where id = p_version_id for update;
  select * into p from bid_packages where id = v.package_id;
  perform require_tender_permission(v.tender_id, p.module_key, 'update');
  if v.status <> 'DRAFT' then raise exception 'Only draft versions can be frozen'; end if;
  if not exists (select 1 from bid_package_documents where package_version_id = p_version_id) then
    raise exception 'Add at least one file to the package' using errcode = '22023';
  end if;
  update bid_package_versions set status = 'SUPERSEDED' where package_id = v.package_id and status = 'FROZEN';
  update bid_package_versions set status = 'FROZEN', frozen_by = auth.uid(), frozen_at = now(), content_hash = package_content_hash(p_version_id)
  where id = p_version_id;
  perform write_audit(v.organization_id, v.tender_id, 'bid_package_versions', p_version_id::text, 'freeze', null,
    jsonb_build_object('package', p.name, 'version_no', v.version_no), null, v.version_no::text);
end $$;

-- Package documents editable only in DRAFT versions and only with documents from the same tender.
create or replace function public.package_document_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text; v_tender uuid; v_doc_tender uuid;
begin
  select status, tender_id into v_status, v_tender from bid_package_versions where id = coalesce(new.package_version_id, old.package_version_id);
  if v_status <> 'DRAFT' then raise exception 'Package version is %; create a new version', v_status using errcode = '42501'; end if;
  if tg_op <> 'DELETE' then
    select tender_id into v_doc_tender from document_versions where id = new.document_version_id and upload_status = 'UPLOADED';
    if v_doc_tender is distinct from v_tender then raise exception 'File must be an uploaded version from this tender'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_pkg_docs_guard before insert or update or delete on public.bid_package_documents for each row execute function public.package_document_guard();

-- ---------- technical responses ----------
create or replace function public.ensure_technical_responses(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_tender_permission(p_tender_id, 'technical_bid', 'read');
  insert into technical_responses (organization_id, tender_id, requirement_id)
  select organization_id, tender_id, id from tender_requirements where tender_id = p_tender_id
  on conflict (tender_id, requirement_id) do nothing;
end $$;

create or replace function public.technical_response_guard() returns trigger
language plpgsql as $$
begin
  if current_setting('tenderflow.bid_engine', true) is distinct from 'on' then
    if new.deviation_status is distinct from old.deviation_status then
      raise exception 'Deviation approval status changes through the approval workflow' using errcode = '42501';
    end if;
    -- Changing compliance after an approved/pending deviation resets it.
    if new.compliance is distinct from old.compliance or new.response is distinct from old.response then
      new.deviation_status := 'NONE';
    end if;
  end if;
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger trg_tech_resp_guard before update on public.technical_responses for each row execute function public.technical_response_guard();

create or replace function public.request_technical_deviation(p_response_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r technical_responses; v_req text;
begin
  perform require_reason(p_reason);
  select * into r from technical_responses where id = p_response_id;
  perform require_tender_permission(r.tender_id, 'technical_bid', 'update');
  if r.compliance not in ('PARTIAL','DEVIATE') then raise exception 'Only partial or deviating responses need deviation approval'; end if;
  select title into v_req from tender_requirements where id = r.requirement_id;
  perform set_config('tenderflow.bid_engine', 'on', true);
  update technical_responses set deviation_status = 'PENDING' where id = p_response_id;
  perform set_config('tenderflow.bid_engine', 'off', true);
  perform start_approval(r.tender_id, 'DEVIATION', 'technical_responses', p_response_id, null, md5(coalesce(r.compliance, '') || coalesce(r.response, '')),
    'Technical deviation: ' || v_req || ' — ' || p_reason);
end $$;

create or replace function public._apply_technical_deviation_outcome(p_id uuid, p_outcome text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('tenderflow.bid_engine', 'on', true);
  update technical_responses set deviation_status = case p_outcome when 'APPROVED' then 'APPROVED' when 'CANCELLED' then 'CANCELLED' else 'REJECTED' end,
    reviewer_comments = coalesce(p_comment, reviewer_comments)
  where id = p_id;
  perform set_config('tenderflow.bid_engine', 'off', true);
end $$;
revoke execute on function public._apply_technical_deviation_outcome(uuid, text, text) from public, anon, authenticated;

-- ---------- financial bid ----------
create or replace function public.create_financial_bid_version(p_tender_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_est uuid; ev estimate_versions; v_no int; v_id uuid; v_factor numeric;
begin
  perform require_tender_permission(p_tender_id, 'financial_bid', 'create');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('DOCUMENT_PREPARATION','BID_PREPARATION','APPROVED_FOR_BID') then
    raise exception 'Financial bid is prepared after approval (status is %)', v_t.overall_status;
  end if;
  if exists (select 1 from financial_bid_versions where tender_id = p_tender_id and status = 'DRAFT') then
    raise exception 'A draft financial bid already exists';
  end if;
  select current_approved_version_id into v_est from estimates where tender_id = p_tender_id;
  if v_est is null then raise exception 'No approved estimate version' using errcode = '22023'; end if;
  select * into ev from estimate_versions where id = v_est;
  v_factor := case when ev.total_cost = 0 then 1 else ev.quoted_price / ev.total_cost end;
  select coalesce(max(version_no), 0) + 1 into v_no from financial_bid_versions where tender_id = p_tender_id;

  insert into financial_bid_versions (organization_id, tender_id, version_no, estimate_version_id, estimate_quoted, created_by)
  values (v_t.organization_id, p_tender_id, v_no, v_est, ev.quoted_price, auth.uid()) returning id into v_id;

  -- Unit prices carry the approved pricing factor; indirect costs are spread across items by cost share.
  insert into financial_bid_items (organization_id, tender_id, fb_version_id, estimate_item_id, item_no, description, unit, quantity, unit_price, tax_rate_pct, sort_order)
  select i.organization_id, i.tender_id, v_id, i.id, i.item_no, i.description, i.unit, i.quantity,
    case when i.quantity = 0 then 0 else round(
      (i.direct_amount + i.overhead_amount + i.contingency_amount)
      * (1 + case when (ev.direct_cost + ev.overhead_total + ev.contingency_total) = 0 then 0 else ev.indirect_cost / (ev.direct_cost + ev.overhead_total + ev.contingency_total) end)
      * v_factor / i.quantity, 2) end,
    i.tax_rate_pct, i.sort_order
  from estimate_items i where i.version_id = v_est;

  perform recalc_financial_bid(v_id);
  return v_id;
end $$;

create or replace function public.recalc_financial_bid(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_q numeric; v_tax numeric; v_est numeric;
begin
  if not exists (select 1 from financial_bid_versions f where f.id = p_id and has_tender_permission(f.tender_id, 'financial_bid', 'read')) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  select coalesce(sum(amount), 0), coalesce(sum(tax_amount), 0) into v_q, v_tax from financial_bid_items where fb_version_id = p_id;
  select estimate_quoted into v_est from financial_bid_versions where id = p_id;
  perform set_config('tenderflow.bid_engine', 'on', true);
  update financial_bid_versions set total_quoted = v_q, total_tax = v_tax, total_incl_tax = v_q + v_tax, reconciliation_diff = v_q - v_est
  where id = p_id;
  perform set_config('tenderflow.bid_engine', 'off', true);
end $$;

create or replace function public.financial_bid_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if tg_table_name = 'financial_bid_items' then
    select status into v_status from financial_bid_versions where id = coalesce(new.fb_version_id, old.fb_version_id);
  else
    v_status := old.status;
    if current_setting('tenderflow.bid_engine', true) is distinct from 'on' and (
      new.status is distinct from old.status or new.deviation_status is distinct from old.deviation_status
      or new.total_quoted is distinct from old.total_quoted or new.estimate_version_id is distinct from old.estimate_version_id) then
      raise exception 'Use the financial bid actions to change status, totals or deviation' using errcode = '42501';
    end if;
  end if;
  if v_status <> 'DRAFT' and current_setting('tenderflow.bid_engine', true) is distinct from 'on' then
    raise exception 'Financial bid version is %; create a new version', v_status using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_fb_items_guard before insert or update or delete on public.financial_bid_items for each row execute function public.financial_bid_guard();
create trigger trg_fb_versions_guard before update on public.financial_bid_versions for each row execute function public.financial_bid_guard();

create or replace function public.request_financial_deviation(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare f financial_bid_versions;
begin
  perform require_reason(p_reason);
  select * into f from financial_bid_versions where id = p_id;
  perform require_tender_permission(f.tender_id, 'financial_bid', 'update');
  perform recalc_financial_bid(p_id);
  select * into f from financial_bid_versions where id = p_id;
  if f.reconciliation_diff = 0 then raise exception 'Financial bid matches the approved estimate; no deviation needed'; end if;
  perform set_config('tenderflow.bid_engine', 'on', true);
  update financial_bid_versions set deviation_reason = p_reason, deviation_status = 'PENDING' where id = p_id;
  perform set_config('tenderflow.bid_engine', 'off', true);
  perform start_approval(f.tender_id, 'DEVIATION', 'financial_bid_versions', p_id, f.version_no::text, f.total_quoted::text,
    'Financial bid differs from the approved estimate — ' || p_reason);
end $$;

create or replace function public._apply_financial_deviation_outcome(p_id uuid, p_outcome text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('tenderflow.bid_engine', 'on', true);
  update financial_bid_versions set deviation_status = case p_outcome when 'APPROVED' then 'APPROVED' when 'CANCELLED' then 'CANCELLED' else 'REJECTED' end
  where id = p_id;
  perform set_config('tenderflow.bid_engine', 'off', true);
end $$;
revoke execute on function public._apply_financial_deviation_outcome(uuid, text, text) from public, anon, authenticated;

create or replace function public.freeze_financial_bid(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f financial_bid_versions; v_current uuid;
begin
  select * into f from financial_bid_versions where id = p_id for update;
  perform require_tender_permission(f.tender_id, 'financial_bid', 'update');
  if f.status <> 'DRAFT' then raise exception 'Only draft versions can be frozen'; end if;
  select current_approved_version_id into v_current from estimates where tender_id = f.tender_id;
  if v_current is distinct from f.estimate_version_id then
    raise exception 'The approved estimate changed; create a new financial bid version' using errcode = '22023';
  end if;
  perform recalc_financial_bid(p_id);
  select * into f from financial_bid_versions where id = p_id;
  if f.reconciliation_diff <> 0 and f.deviation_status <> 'APPROVED' then
    raise exception 'Financial bid differs from the approved estimate by %; fix it or get the deviation approved', f.reconciliation_diff using errcode = '22023';
  end if;
  if coalesce(btrim(f.authorized_signatory), '') = '' or coalesce(btrim(f.price_schedule_format), '') = '' then
    raise exception 'Authorized signatory and price schedule format are required' using errcode = '22023';
  end if;
  perform set_config('tenderflow.bid_engine', 'on', true);
  update financial_bid_versions set status = 'SUPERSEDED' where tender_id = f.tender_id and status = 'FROZEN';
  update financial_bid_versions set status = 'FROZEN', frozen_by = auth.uid(), frozen_at = now(),
    content_hash = md5((select string_agg(item_no || ':' || quantity || ':' || unit_price || ':' || tax_rate_pct, ',' order by item_no) from financial_bid_items where fb_version_id = p_id)
      || coalesce(document_id::text, ''))
  where id = p_id;
  perform set_config('tenderflow.bid_engine', 'off', true);
  perform write_audit(f.organization_id, f.tender_id, 'financial_bid_versions', p_id::text, 'freeze', null,
    jsonb_build_object('version_no', f.version_no, 'total', f.total_quoted), null, f.version_no::text);
end $$;

create or replace function public.audit_entity_module(p_entity text) returns text
language sql immutable as $$
  select case
    when p_entity in ('estimates','estimate_versions','estimate_items','estimate_cost_heads','quotation_terms') then 'estimation'
    when p_entity in ('financial_bid_versions','financial_bid_items','bid_package_versions','bid_package_documents') then 'financial_bid'
    when p_entity in ('technical_responses') then 'technical_bid'
    when p_entity in ('approval_requests','approval_decisions','approval_reassignments') then 'approvals'
    when p_entity in ('risk_register') then 'risks'
    when p_entity in ('feasibility_assessments','feasibility_section_reviews','feasibility_conditions') then 'feasibility'
    when p_entity in ('tender_requirements','screening_decisions') then 'screening'
    when p_entity in ('tender_checklist_items','document_reviews') then 'checklist'
    when p_entity in ('submission_attempts','submission_files') then 'submission'
    when p_entity in ('final_reviews') then 'final_review'
    when p_entity in ('validation_runs','validation_results') then 'validation'
    when p_entity in ('post_submission_events','tender_outcomes','tender_handover_records') then 'outcomes'
    else 'tenders'
  end
$$;

-- ---------- RLS ----------
alter table public.bid_packages enable row level security;
create policy bid_packages_select on public.bid_packages for select to authenticated using (public.has_tender_permission(tender_id, module_key, 'read'));
revoke insert, update, delete on public.bid_packages from anon, authenticated;

alter table public.bid_package_versions enable row level security;
create policy bpv_select on public.bid_package_versions for select to authenticated
  using (public.has_tender_permission(tender_id, public._package_module(package_id), 'read'));
revoke insert, update, delete on public.bid_package_versions from anon, authenticated;

alter table public.bid_package_documents enable row level security;
create policy bpd_select on public.bid_package_documents for select to authenticated
  using (public.has_tender_permission(tender_id, public._package_module((select package_id from public.bid_package_versions v where v.id = package_version_id)), 'read'));
create policy bpd_insert on public.bid_package_documents for insert to authenticated
  with check (public.has_tender_permission(tender_id, public._package_module((select package_id from public.bid_package_versions v where v.id = package_version_id)), 'update'));
create policy bpd_delete on public.bid_package_documents for delete to authenticated
  using (public.has_tender_permission(tender_id, public._package_module((select package_id from public.bid_package_versions v where v.id = package_version_id)), 'update'));
revoke update on public.bid_package_documents from anon, authenticated;
create trigger trg_bpd_defaults before insert on public.bid_package_documents for each row execute function public.set_row_defaults();

select public._apply_tender_rls('technical_responses', 'technical_bid', 'ru');
revoke update on public.technical_responses from authenticated;
grant update (compliance, response, evidence_ref, evidence_document_id, reviewer_comments) on public.technical_responses to authenticated;

select public._apply_tender_rls('financial_bid_versions', 'financial_bid', 'ru');
revoke update on public.financial_bid_versions from authenticated;
grant update (price_schedule_format, authorized_signatory, declarations, document_id) on public.financial_bid_versions to authenticated;
select public._apply_tender_rls('financial_bid_items', 'financial_bid', 'ru');
revoke update on public.financial_bid_items from authenticated;
grant update (unit_price, tax_rate_pct) on public.financial_bid_items to authenticated;

select public._attach_audit(t) from unnest(array['bid_package_versions','bid_package_documents','technical_responses','financial_bid_versions','financial_bid_items']) t;
