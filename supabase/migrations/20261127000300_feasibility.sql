-- Phase 3: feasibility sections, sign-off, conditions, result, risk register.

alter table public.organizations
  add column required_feasibility_sections text[] not null
  default array['TECHNICAL','ELIGIBILITY','OPERATIONAL','FINANCIAL','LEGAL','SCHEDULE'];
grant update (required_feasibility_sections) on public.organizations to authenticated;

create table public.feasibility_section_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  section text not null check (section in ('TECHNICAL','ELIGIBILITY','OPERATIONAL','FINANCIAL','LEGAL','SCHEDULE')),
  rating text check (rating in ('STRONG','ADEQUATE','WEAK','NOT_MET')),
  explanation text,
  evidence text,
  evidence_document_id uuid references public.documents(id),
  risk_note text,
  owner_id uuid references public.profiles(id),
  signed_off_by uuid references public.profiles(id),
  signed_off_at timestamptz,
  sign_off_comment text,
  updated_at timestamptz not null default now(),
  unique (tender_id, section)
);
select public._attach_updated_at('feasibility_section_reviews');

create table public.feasibility_conditions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  description text not null,
  owner_id uuid not null references public.profiles(id),
  due_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN','MET','WAIVED')),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

create table public.feasibility_assessments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  result text not null check (result in ('FEASIBLE','FEASIBLE_WITH_CONDITIONS','NOT_FEASIBLE','PENDING_INFORMATION')),
  recommendation text not null,
  notes text,
  decided_by uuid not null references public.profiles(id),
  decided_at timestamptz not null default now()
);

create table public.risk_register (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  title text not null,
  description text,
  category text not null,
  probability text not null check (probability in ('LOW','MEDIUM','HIGH')),
  impact text not null check (impact in ('LOW','MEDIUM','HIGH')),
  score int generated always as (
    (case probability when 'LOW' then 1 when 'MEDIUM' then 2 else 3 end) *
    (case impact when 'LOW' then 1 when 'MEDIUM' then 2 else 3 end)) stored,
  mitigation text,
  owner_id uuid references public.profiles(id),
  due_date date,
  residual_risk text check (residual_risk in ('LOW','MEDIUM','HIGH')),
  status text not null default 'OPEN' check (status in ('OPEN','MITIGATING','ACCEPTED','CLOSED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  constraint chk_risk_owner check (status = 'CLOSED' or (owner_id is not null and due_date is not null))
);
create index idx_risks_tender on public.risk_register(tender_id);
select public._attach_updated_at('risk_register');

-- Content edits after sign-off invalidate the sign-off.
create or replace function public.feasibility_section_guard() returns trigger
language plpgsql as $$
begin
  if old.signed_off_at is not null and (
       new.rating is distinct from old.rating or new.explanation is distinct from old.explanation
    or new.evidence is distinct from old.evidence or new.risk_note is distinct from old.risk_note
    or new.evidence_document_id is distinct from old.evidence_document_id)
    and new.signed_off_at is not distinct from old.signed_off_at then
    new.signed_off_at := null;
    new.signed_off_by := null;
    new.sign_off_comment := null;
  end if;
  return new;
end $$;
create trigger trg_feasibility_section_guard before update on public.feasibility_section_reviews
  for each row execute function public.feasibility_section_guard();

create or replace function public.ensure_feasibility_sections(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'read');
  insert into feasibility_section_reviews (organization_id, tender_id, section)
  select t.organization_id, t.id, s from tenders t
  cross join unnest(array['TECHNICAL','ELIGIBILITY','OPERATIONAL','FINANCIAL','LEGAL','SCHEDULE']) s
  where t.id = p_tender_id
  on conflict (tender_id, section) do nothing;
end $$;

create or replace function public.sign_off_feasibility_section(p_tender_id uuid, p_section text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare v feasibility_section_reviews;
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'update');
  select * into v from feasibility_section_reviews where tender_id = p_tender_id and section = p_section for update;
  if v.id is null then raise exception 'Section not found'; end if;
  if v.rating is null or coalesce(btrim(v.explanation), '') = '' or v.owner_id is null then
    raise exception 'Rating, explanation and owner are required before sign-off' using errcode = '22023';
  end if;
  update feasibility_section_reviews set signed_off_by = auth.uid(), signed_off_at = now(), sign_off_comment = p_comment
  where id = v.id;
  perform write_audit(v.organization_id, p_tender_id, 'feasibility_section_reviews', v.id::text, 'sign_off', null,
    jsonb_build_object('section', p_section, 'rating', v.rating), p_comment);
end $$;

create or replace function public.record_feasibility_result(p_tender_id uuid, p_result text, p_recommendation text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_t tenders;
  v_required text[];
  v_missing text;
  v_id uuid;
begin
  perform require_tender_permission(p_tender_id, 'feasibility', 'update');
  perform require_reason(p_recommendation);
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status <> 'FEASIBILITY_REVIEW' then
    raise exception 'Feasibility result not allowed in status %', v_t.overall_status;
  end if;

  if p_result <> 'PENDING_INFORMATION' then
    select required_feasibility_sections into v_required from organizations where id = v_t.organization_id;
    select string_agg(s, ', ') into v_missing from unnest(v_required) s
    where not exists (select 1 from feasibility_section_reviews r where r.tender_id = p_tender_id and r.section = s and r.signed_off_at is not null);
    if v_missing is not null then
      raise exception 'Sign-off missing for: %', v_missing using errcode = '22023';
    end if;
  end if;

  if p_result = 'FEASIBLE_WITH_CONDITIONS' and not exists (
    select 1 from feasibility_conditions where tender_id = p_tender_id and status = 'OPEN') then
    raise exception 'Feasible with conditions requires at least one open condition with owner and due date' using errcode = '22023';
  end if;

  insert into feasibility_assessments (organization_id, tender_id, result, recommendation, notes, decided_by)
  values (v_t.organization_id, p_tender_id, p_result, p_recommendation, p_notes, auth.uid()) returning id into v_id;

  case p_result
    when 'FEASIBLE', 'FEASIBLE_WITH_CONDITIONS' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'COMPLETED', p_recommendation, 'feasibility_assessments', v_id);
      perform _set_stage(p_tender_id, 'ESTIMATION', 'IN_PROGRESS', 'Feasibility complete');
      perform _transition(p_tender_id, 'ESTIMATION_IN_PROGRESS', p_result || ': ' || p_recommendation, 'ESTIMATION', 'feasibility_assessments', v_id);
    when 'NOT_FEASIBLE' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'COMPLETED', p_recommendation, 'feasibility_assessments', v_id);
      perform _transition(p_tender_id, 'NO_BID', 'Not feasible: ' || p_recommendation, 'FEASIBILITY', 'feasibility_assessments', v_id);
    when 'PENDING_INFORMATION' then
      perform _set_stage(p_tender_id, 'FEASIBILITY', 'WAITING_FOR_INFORMATION', p_recommendation, 'feasibility_assessments', v_id);
  end case;
end $$;

-- Generic no-bid from feasibility or approval stages (screening has its own decision).
create or replace function public.declare_no_bid(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('FEASIBILITY_REVIEW','PENDING_APPROVAL','FINAL_REVIEW') then
    raise exception 'No-bid is recorded at screening, feasibility, approval or final review';
  end if;
  perform _transition(p_tender_id, 'NO_BID', p_reason);
end $$;

-- RLS
select public._apply_tender_rls('feasibility_section_reviews', 'feasibility', 'ru');
select public._apply_tender_rls('feasibility_conditions', 'feasibility', 'rw');
select public._apply_tender_rls('feasibility_assessments', 'feasibility', 'r');
select public._apply_tender_rls('risk_register', 'risks', 'rw');
revoke update on public.feasibility_section_reviews from authenticated;
grant update (rating, explanation, evidence, evidence_document_id, risk_note, owner_id) on public.feasibility_section_reviews to authenticated;

create trigger trg_conditions_defaults before insert on public.feasibility_conditions for each row execute function public.set_row_defaults();
create trigger trg_risks_defaults before insert on public.risk_register for each row execute function public.set_row_defaults();

select public._attach_audit(t) from unnest(array['feasibility_section_reviews','feasibility_conditions','feasibility_assessments','risk_register']) t;
