-- Penalty, terms & conditions items per tender, with optional linked document.
-- Safe to run more than once.

create table if not exists public.tender_penalty_terms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  kind text not null default 'PENALTY' check (kind in ('PENALTY', 'TERMS')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text,
  clause_ref text,
  penalty_amount text,
  severity text not null default 'MEDIUM' check (severity in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  status text not null default 'OPEN' check (status in ('OPEN', 'ACKNOWLEDGED', 'MITIGATED', 'NOT_APPLICABLE')),
  owner_id uuid references public.profiles(id),
  due_date date,
  document_id uuid references public.documents(id) on delete set null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

create index if not exists idx_penalty_terms_tender
  on public.tender_penalty_terms(tender_id, kind, sort_order, created_at);

create or replace function public.tender_penalty_terms_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tender_id uuid := coalesce(new.tender_id, old.tender_id);
begin
  perform public._require_document_stage(v_tender_id);

  if tg_op = 'DELETE' then
    return old;
  end if;

  new.title := btrim(new.title);
  new.description := nullif(btrim(new.description), '');
  new.clause_ref := nullif(btrim(new.clause_ref), '');
  new.penalty_amount := nullif(btrim(new.penalty_amount), '');

  if tg_op = 'INSERT' then
    select organization_id into new.organization_id from public.tenders where id = new.tender_id;
    if new.organization_id is null then
      raise exception 'Tender not found' using errcode = '22023';
    end if;
    new.created_by := auth.uid();
  elsif tg_op = 'UPDATE' then
    new.organization_id := old.organization_id;
    new.tender_id := old.tender_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;

  if new.document_id is not null and not exists (
    select 1 from public.documents d
    where d.id = new.document_id and d.tender_id = new.tender_id and d.archived_at is null
  ) then
    raise exception 'Document does not belong to this tender' using errcode = '22023';
  end if;

  return new;
end $$;

revoke execute on function public.tender_penalty_terms_guard() from public, anon;

drop trigger if exists trg_tender_penalty_terms_guard on public.tender_penalty_terms;
create trigger trg_tender_penalty_terms_guard
  before insert or update or delete on public.tender_penalty_terms
  for each row execute function public.tender_penalty_terms_guard();

drop trigger if exists trg_tender_penalty_terms_audit on public.tender_penalty_terms;
create trigger trg_tender_penalty_terms_audit
  after insert or update or delete on public.tender_penalty_terms
  for each row execute function public.audit_row();

alter table public.tender_penalty_terms enable row level security;

drop policy if exists tender_penalty_terms_select on public.tender_penalty_terms;
drop policy if exists tender_penalty_terms_insert on public.tender_penalty_terms;
drop policy if exists tender_penalty_terms_update on public.tender_penalty_terms;
drop policy if exists tender_penalty_terms_delete on public.tender_penalty_terms;

create policy tender_penalty_terms_select on public.tender_penalty_terms for select to authenticated
  using (public.has_tender_permission(tender_id, 'documents', 'read'));
create policy tender_penalty_terms_insert on public.tender_penalty_terms for insert to authenticated
  with check (public.has_tender_permission(tender_id, 'documents', 'create'));
create policy tender_penalty_terms_update on public.tender_penalty_terms for update to authenticated
  using (public.has_tender_permission(tender_id, 'documents', 'update'))
  with check (public.has_tender_permission(tender_id, 'documents', 'update'));
create policy tender_penalty_terms_delete on public.tender_penalty_terms for delete to authenticated
  using (public.has_tender_permission(tender_id, 'documents', 'delete'));

revoke all on public.tender_penalty_terms from anon, authenticated;
grant select, delete on public.tender_penalty_terms to authenticated;
grant insert (tender_id, kind, title, description, clause_ref, penalty_amount, severity, status, owner_id, due_date, document_id, sort_order)
  on public.tender_penalty_terms to authenticated;
grant update (kind, title, description, clause_ref, penalty_amount, severity, status, owner_id, due_date, document_id, sort_order)
  on public.tender_penalty_terms to authenticated;
grant all on public.tender_penalty_terms to service_role;
