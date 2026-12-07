-- Phase 6: document types, checklist templates, tender checklist, document reviews, expiry, waivers.

create table public.document_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  category text not null,
  default_validity_days int,
  is_active boolean not null default true,
  unique (organization_id, name)
);

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null,
  tender_category text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.checklist_template_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  template_id uuid not null references public.checklist_templates(id) on delete cascade,
  title text not null,
  description text,
  category text not null,
  is_mandatory boolean not null default true,
  document_type_id uuid references public.document_types(id),
  signature_required boolean not null default false,
  notarization_required boolean not null default false,
  original_required boolean not null default false,
  sort_order int not null default 0
);

create table public.tender_checklist_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  template_item_id uuid references public.checklist_template_items(id),
  requirement_id uuid references public.tender_requirements(id),
  title text not null,
  description text,
  category text not null,
  clause_ref text,
  is_mandatory boolean not null default true,
  document_type_id uuid references public.document_types(id),
  owner_id uuid references public.profiles(id),
  team_id uuid references public.teams(id),
  due_date date,
  status text not null default 'NOT_STARTED' check (status in ('NOT_STARTED','REQUESTED','IN_PROGRESS','UPLOADED','UNDER_REVIEW',
    'ACCEPTED','REJECTED','REVISION_REQUIRED','EXPIRED','NOT_APPLICABLE','WAIVED')),
  document_id uuid references public.documents(id),
  accepted_version_id uuid references public.document_versions(id),
  expiry_date date,
  signature_required boolean not null default false,
  notarization_required boolean not null default false,
  original_required boolean not null default false,
  signature_confirmed boolean not null default false,
  notarization_confirmed boolean not null default false,
  reviewer_id uuid references public.profiles(id),
  review_comments text,
  rejection_reason text,
  waiver_kind text check (waiver_kind in ('NOT_APPLICABLE','WAIVED')),
  waiver_reason text,
  waiver_status text not null default 'NONE' check (waiver_status in ('NONE','PENDING','APPROVED','REJECTED','CANCELLED')),
  approved_at timestamptz,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create unique index uq_checklist_title on public.tender_checklist_items(tender_id, lower(title));
create index idx_checklist_tender on public.tender_checklist_items(tender_id, status);
create index idx_checklist_expiry on public.tender_checklist_items(expiry_date) where status = 'ACCEPTED';
select public._attach_updated_at('tender_checklist_items');

create table public.document_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  checklist_item_id uuid references public.tender_checklist_items(id) on delete cascade,
  document_id uuid not null references public.documents(id),
  version_id uuid references public.document_versions(id),
  decision text not null check (decision in ('ACCEPTED','REJECTED','REVISION_REQUIRED')),
  comments text,
  reviewer_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- Status, review and waiver fields change only through functions.
create or replace function public.checklist_item_guard() returns trigger
language plpgsql as $$
begin
  if current_setting('tenderflow.checklist_engine', true) is distinct from 'on' and (
       new.status is distinct from old.status or new.accepted_version_id is distinct from old.accepted_version_id
    or new.reviewer_id is distinct from old.reviewer_id or new.rejection_reason is distinct from old.rejection_reason
    or new.waiver_status is distinct from old.waiver_status or new.waiver_kind is distinct from old.waiver_kind
    or new.approved_at is distinct from old.approved_at or new.document_id is distinct from old.document_id
    or (new.is_mandatory is distinct from old.is_mandatory and old.is_mandatory)
    or (new.expiry_date is distinct from old.expiry_date and old.status in ('ACCEPTED','EXPIRED'))) then
    raise exception 'Use the checklist actions to change status, review, waiver or linked document' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_checklist_guard before update on public.tender_checklist_items for each row execute function public.checklist_item_guard();

create or replace function public._checklist_update(p_item_id uuid, p_patch jsonb) returns tender_checklist_items
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  perform set_config('tenderflow.checklist_engine', 'on', true);
  update tender_checklist_items set
    status = coalesce(p_patch->>'status', status),
    document_id = case when p_patch ? 'document_id' then (p_patch->>'document_id')::uuid else document_id end,
    accepted_version_id = case when p_patch ? 'accepted_version_id' then (p_patch->>'accepted_version_id')::uuid else accepted_version_id end,
    reviewer_id = case when p_patch ? 'reviewer_id' then (p_patch->>'reviewer_id')::uuid else reviewer_id end,
    review_comments = case when p_patch ? 'review_comments' then p_patch->>'review_comments' else review_comments end,
    rejection_reason = case when p_patch ? 'rejection_reason' then p_patch->>'rejection_reason' else rejection_reason end,
    waiver_kind = case when p_patch ? 'waiver_kind' then p_patch->>'waiver_kind' else waiver_kind end,
    waiver_reason = case when p_patch ? 'waiver_reason' then p_patch->>'waiver_reason' else waiver_reason end,
    waiver_status = coalesce(p_patch->>'waiver_status', waiver_status),
    approved_at = case when p_patch ? 'approved_at' then (p_patch->>'approved_at')::timestamptz else approved_at end
  where id = p_item_id returning * into v;
  perform set_config('tenderflow.checklist_engine', 'off', true);
  return v;
end $$;
revoke execute on function public._checklist_update(uuid, jsonb) from public, anon, authenticated;

create or replace function public.generate_checklist(p_tender_id uuid, p_template_id uuid, p_include_requirements boolean) returns int
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_n int := 0; v_k int;
begin
  perform require_tender_permission(p_tender_id, 'checklist', 'create');
  select * into v_t from tenders where id = p_tender_id;
  if v_t.overall_status not in ('APPROVED_FOR_BID','DOCUMENT_PREPARATION','BID_PREPARATION') then
    raise exception 'Checklist is built after bid approval (status is %)', v_t.overall_status;
  end if;
  if p_template_id is not null then
    insert into tender_checklist_items (organization_id, tender_id, template_item_id, title, description, category, is_mandatory, document_type_id,
      signature_required, notarization_required, original_required, sort_order, created_by)
    select v_t.organization_id, p_tender_id, i.id, i.title, i.description, i.category, i.is_mandatory, i.document_type_id,
      i.signature_required, i.notarization_required, i.original_required, i.sort_order, auth.uid()
    from checklist_template_items i join checklist_templates ct on ct.id = i.template_id
    where i.template_id = p_template_id and ct.organization_id = v_t.organization_id
    on conflict (tender_id, lower(title)) do nothing;
    get diagnostics v_n = row_count;
  end if;
  if p_include_requirements then
    insert into tender_checklist_items (organization_id, tender_id, requirement_id, title, description, category, clause_ref, is_mandatory, sort_order, created_by)
    select v_t.organization_id, p_tender_id, r.id, coalesce(r.evidence_required, r.title), r.title, r.category, r.clause_ref, r.is_mandatory, 1000 + r.sort_order, auth.uid()
    from tender_requirements r where r.tender_id = p_tender_id and coalesce(btrim(r.evidence_required), '') <> ''
    on conflict (tender_id, lower(title)) do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;
  if v_t.overall_status = 'APPROVED_FOR_BID' then
    perform _set_stage(p_tender_id, 'DOCUMENTS', 'IN_PROGRESS', 'Checklist generated');
    perform _transition(p_tender_id, 'DOCUMENT_PREPARATION', 'Checklist generated', 'DOCUMENTS');
  end if;
  return v_n;
end $$;

create or replace function public.link_checklist_document(p_item_id uuid, p_document_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items; v_doc documents;
begin
  select * into v from tender_checklist_items where id = p_item_id;
  perform require_tender_permission(v.tender_id, 'checklist', 'update');
  select * into v_doc from documents where id = p_document_id;
  if v_doc.tender_id <> v.tender_id then raise exception 'Document belongs to another tender'; end if;
  if v.status in ('NOT_APPLICABLE','WAIVED') then raise exception 'Item is %', v.status; end if;
  perform _checklist_update(p_item_id, jsonb_build_object('document_id', p_document_id,
    'status', case when v_doc.current_version_id is not null then 'UPLOADED' else 'IN_PROGRESS' end,
    'accepted_version_id', null, 'rejection_reason', null));
end $$;

create or replace function public.set_checklist_progress(p_item_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  select * into v from tender_checklist_items where id = p_item_id;
  perform require_tender_permission(v.tender_id, 'checklist', 'update');
  if p_status not in ('REQUESTED','IN_PROGRESS','UNDER_REVIEW') then raise exception 'Use review or waiver actions for %', p_status; end if;
  if p_status = 'UNDER_REVIEW' and (v.document_id is null or not exists (
    select 1 from documents d where d.id = v.document_id and d.current_version_id is not null)) then
    raise exception 'Upload a document before sending for review' using errcode = '22023';
  end if;
  if v.status in ('ACCEPTED','NOT_APPLICABLE','WAIVED') then raise exception 'Item is already %', v.status; end if;
  perform _checklist_update(p_item_id, jsonb_build_object('status', p_status));
  if p_status = 'REQUESTED' and v.owner_id is not null then
    perform _notify_tender(v.tender_id, v.owner_id, 'DOCUMENT_REQUESTED', 'Document requested: ' || v.title, null, 'chk-req:' || p_item_id);
  end if;
end $$;

create or replace function public.review_checklist_item(p_item_id uuid, p_decision text, p_comments text, p_signature_ok boolean, p_notarization_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items; v_doc documents; v_ver document_versions;
begin
  select * into v from tender_checklist_items where id = p_item_id for update;
  perform require_tender_permission(v.tender_id, 'document_reviews', 'update');
  if v.document_id is null then raise exception 'No document linked'; end if;
  select * into v_doc from documents where id = v.document_id;
  select * into v_ver from document_versions where id = v_doc.current_version_id;
  if v_ver.id is null or v_ver.upload_status <> 'UPLOADED' then raise exception 'No uploaded version to review'; end if;
  if p_decision not in ('ACCEPTED','REJECTED','REVISION_REQUIRED') then raise exception 'Invalid decision'; end if;
  if p_decision <> 'ACCEPTED' then perform require_reason(p_comments); end if;
  if p_decision = 'ACCEPTED' then
    if v.expiry_date is not null and v.expiry_date < current_date then
      raise exception 'Document expired on %; it cannot be accepted', v.expiry_date using errcode = '22023';
    end if;
    if v.signature_required and not coalesce(p_signature_ok, false) then raise exception 'Confirm the required signature is present'; end if;
    if v.notarization_required and not coalesce(p_notarization_ok, false) then raise exception 'Confirm the required notarization is present'; end if;
  end if;

  insert into document_reviews (organization_id, tender_id, checklist_item_id, document_id, version_id, decision, comments, reviewer_id)
  values (v.organization_id, v.tender_id, p_item_id, v.document_id, v_ver.id, p_decision, p_comments, auth.uid());
  update documents set review_status = p_decision where id = v.document_id;
  perform set_config('tenderflow.checklist_engine', 'on', true);
  update tender_checklist_items set signature_confirmed = coalesce(p_signature_ok, false), notarization_confirmed = coalesce(p_notarization_ok, false)
  where id = p_item_id;
  perform set_config('tenderflow.checklist_engine', 'off', true);
  perform _checklist_update(p_item_id, jsonb_build_object(
    'status', p_decision, 'reviewer_id', auth.uid(), 'review_comments', p_comments,
    'rejection_reason', case when p_decision = 'ACCEPTED' then null else p_comments end,
    'accepted_version_id', case when p_decision = 'ACCEPTED' then v_ver.id else null end,
    'approved_at', case when p_decision = 'ACCEPTED' then now() else null end));
  if p_decision <> 'ACCEPTED' then
    perform _notify_tender(v.tender_id, coalesce(v.owner_id, v_ver.uploaded_by), 'DOCUMENT_REJECTED',
      'Document ' || lower(replace(p_decision, '_', ' ')) || ': ' || v.title, p_comments, 'doc-rej:' || v_ver.id);
  end if;
end $$;

create or replace function public.request_checklist_waiver(p_item_id uuid, p_kind text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  perform require_reason(p_reason);
  select * into v from tender_checklist_items where id = p_item_id for update;
  perform require_tender_permission(v.tender_id, 'checklist', 'update');
  if p_kind not in ('NOT_APPLICABLE','WAIVED') then raise exception 'Invalid waiver kind'; end if;
  if v.waiver_status = 'PENDING' then raise exception 'A waiver request is already pending'; end if;
  if v.status = 'ACCEPTED' then raise exception 'Item is already accepted'; end if;
  perform _checklist_update(p_item_id, jsonb_build_object('waiver_kind', p_kind, 'waiver_reason', p_reason, 'waiver_status', 'PENDING'));
  perform start_approval(v.tender_id, 'WAIVER', 'tender_checklist_items', p_item_id, null, null, p_kind || ': ' || v.title || ' — ' || p_reason);
end $$;

create or replace function public._apply_checklist_waiver_outcome(p_item_id uuid, p_outcome text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  select * into v from tender_checklist_items where id = p_item_id;
  if p_outcome = 'APPROVED' then
    perform _checklist_update(p_item_id, jsonb_build_object('status', v.waiver_kind, 'waiver_status', 'APPROVED', 'approved_at', now()));
  else
    perform _checklist_update(p_item_id, jsonb_build_object('waiver_status', case p_outcome when 'CANCELLED' then 'CANCELLED' else 'REJECTED' end));
  end if;
end $$;
revoke execute on function public._apply_checklist_waiver_outcome(uuid, text, text) from public, anon, authenticated;

-- A new document version after review sends linked checklist items back for review.
create or replace function public.documents_version_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.current_version_id is distinct from old.current_version_id then
    perform set_config('tenderflow.checklist_engine', 'on', true);
    update tender_checklist_items set status = 'UPLOADED', accepted_version_id = null
    where document_id = new.id and status in ('ACCEPTED','UNDER_REVIEW','REJECTED','REVISION_REQUIRED','IN_PROGRESS','REQUESTED','NOT_STARTED','EXPIRED');
    perform set_config('tenderflow.checklist_engine', 'off', true);
    update documents set review_status = 'NOT_REVIEWED' where id = new.id and review_status <> 'NOT_REVIEWED';
  end if;
  return new;
end $$;
create trigger trg_documents_version_changed after update of current_version_id on public.documents
  for each row execute function public.documents_version_changed();

-- Daily: flag expired accepted documents and notify (also shown live in the UI).
create or replace function public.flag_expired_documents() returns int
language plpgsql security definer set search_path = public as $$
declare v_n int := 0; r record;
begin
  for r in select * from tender_checklist_items where status = 'ACCEPTED' and expiry_date < current_date loop
    v_n := v_n + 1;
    perform _checklist_update(r.id, jsonb_build_object('status', 'EXPIRED'));
    perform notify(coalesce(r.owner_id, (select manager_id from tenders where id = r.tender_id)), r.tender_id, 'DOCUMENT_EXPIRED',
      'Document expired: ' || r.title, null, '/tenders/' || r.tender_id || '/checklist', 'expired:' || r.id || ':' || r.expiry_date);
  end loop;
  for r in select * from tender_checklist_items where status = 'ACCEPTED' and expiry_date between current_date and current_date + 14 loop
    perform notify(coalesce(r.owner_id, (select manager_id from tenders where id = r.tender_id)), r.tender_id, 'DOCUMENT_EXPIRING',
      'Document expiring ' || r.expiry_date || ': ' || r.title, null, '/tenders/' || r.tender_id || '/checklist', 'expiring:' || r.id || ':' || r.expiry_date);
  end loop;
  return v_n;
end $$;
revoke execute on function public.flag_expired_documents() from public, anon, authenticated;

create or replace function public.checklist_blockers(p_tender_id uuid)
returns table (item_id uuid, title text, status text, problem text)
language sql stable security definer set search_path = public as $$
  select id, title, status,
    case
      when status in ('NOT_APPLICABLE','WAIVED') and waiver_status <> 'APPROVED' then 'Waiver not approved'
      when status = 'ACCEPTED' and expiry_date < current_date then 'Expired'
      when status = 'EXPIRED' then 'Expired'
      when status not in ('ACCEPTED','NOT_APPLICABLE','WAIVED') then 'Not accepted (' || lower(replace(status, '_', ' ')) || ')'
    end
  from tender_checklist_items
  where tender_id = p_tender_id and is_mandatory
    and (status not in ('ACCEPTED','NOT_APPLICABLE','WAIVED')
      or (status = 'ACCEPTED' and expiry_date < current_date)
      or (status in ('NOT_APPLICABLE','WAIVED') and waiver_status <> 'APPROVED'))
$$;

create or replace function public.complete_document_stage(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform require_tender_permission(p_tender_id, 'checklist', 'update');
  if not exists (select 1 from tender_checklist_items where tender_id = p_tender_id) then
    raise exception 'Checklist is empty' using errcode = '22023';
  end if;
  select count(*) into v_n from checklist_blockers(p_tender_id);
  if v_n > 0 then raise exception '% mandatory checklist item(s) are not accepted, waived or valid', v_n using errcode = '22023'; end if;
  perform _set_stage(p_tender_id, 'DOCUMENTS', 'COMPLETED', 'Mandatory documents accepted');
  perform _set_stage(p_tender_id, 'BID_PREPARATION', 'IN_PROGRESS', 'Documents complete');
  perform _transition(p_tender_id, 'BID_PREPARATION', 'Mandatory documents accepted', 'BID_PREPARATION');
end $$;

-- RLS
create or replace function public._apply_org_rls(p_table text, p_module text) returns void
language plpgsql as $$
begin
  execute format('alter table public.%I enable row level security', p_table);
  execute format('create policy %I on public.%I for select to authenticated using (organization_id = (select public.current_org_id()))', p_table || '_select', p_table);
  execute format('create policy %I on public.%I for insert to authenticated with check (organization_id = (select public.current_org_id()) and (select public.has_permission(%L, ''create'')))', p_table || '_insert', p_table, p_module);
  execute format('create policy %I on public.%I for update to authenticated using (organization_id = (select public.current_org_id()) and (select public.has_permission(%L, ''update''))) with check (organization_id = (select public.current_org_id()))', p_table || '_update', p_table, p_module);
  execute format('create policy %I on public.%I for delete to authenticated using (organization_id = (select public.current_org_id()) and (select public.has_permission(%L, ''delete'')))', p_table || '_delete', p_table, p_module);
  execute format('create trigger trg_%s_defaults before insert on public.%I for each row execute function public.set_row_defaults()', p_table, p_table);
  execute format('revoke all on public.%I from anon', p_table);
end $$;

select public._apply_org_rls('document_types', 'settings');
select public._apply_org_rls('checklist_templates', 'settings');
select public._apply_org_rls('checklist_template_items', 'settings');

select public._apply_tender_rls('tender_checklist_items', 'checklist', 'rw');
create trigger trg_checklist_defaults before insert on public.tender_checklist_items for each row execute function public.set_row_defaults();
create or replace function public.checklist_insert_guard() returns trigger
language plpgsql as $$
begin
  if current_setting('tenderflow.checklist_engine', true) is distinct from 'on' then
    new.status := 'NOT_STARTED'; new.waiver_status := 'NONE'; new.accepted_version_id := null; new.document_id := null; new.approved_at := null;
  end if;
  return new;
end $$;
create trigger trg_checklist_insert_guard before insert on public.tender_checklist_items for each row execute function public.checklist_insert_guard();
create or replace function public.checklist_delete_guard() returns trigger
language plpgsql as $$
begin
  if old.status in ('ACCEPTED','WAIVED','NOT_APPLICABLE') or old.waiver_status = 'PENDING' then
    raise exception 'Accepted, waived or pending items cannot be deleted';
  end if;
  return old;
end $$;
create trigger trg_checklist_delete_guard before delete on public.tender_checklist_items for each row execute function public.checklist_delete_guard();

select public._apply_tender_rls('document_reviews', 'document_reviews', 'r');

-- Documents center view
create view public.document_center_v with (security_invoker = true) as
select d.id, d.tender_id, t.internal_number, t.title as tender_title, d.module_key, d.category, d.title, d.review_status, d.expiry_date,
  d.created_by, d.created_at, v.id as version_id, v.version_no, v.original_filename, v.uploaded_by, v.uploaded_at, v.size_bytes,
  ci.id as checklist_item_id, ci.status as checklist_status, ci.expiry_date as checklist_expiry, ci.reviewer_id
from public.documents d
join public.tenders t on t.id = d.tender_id
left join public.document_versions v on v.id = d.current_version_id
left join public.tender_checklist_items ci on ci.document_id = d.id
where d.archived_at is null;

select public._attach_audit(t) from unnest(array['tender_checklist_items','document_reviews','checklist_templates','checklist_template_items','document_types']) t;
