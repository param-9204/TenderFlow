-- Admins can permanently delete a tender.
--
-- delete_tender(id, confirm, reason): admin only. The caller types the tender number (e.g. TND-2026-0012) to confirm and
-- gives a reason. Everything under the tender is removed (its tables first, then the tender): stages, history,
-- feasibility, estimates and quotations (final ones too), checklist, document records, comments, notifications.
-- Kept: audit_logs (no foreign key to tenders). A 'delete' entry with the full tender row and the reason is written first.
-- Not removed: uploaded files in S3 / MinIO. Their database records go; the objects stay in the bucket (decided 2026-12-09).
-- DATA LOSS (permanent, by design): the deleted tender and everything under it. Use Archive to hide a tender instead.
--
-- Guards that lock content (final quotation versions, accepted checklist items, criteria of submitted tenders) would
-- block the cascade. They step aside only for the tender being deleted, through a transaction-local setting that only
-- this function sets.

create or replace function public._deleting_tender(p_tender_id uuid) returns boolean
language sql stable as $$
  select p_tender_id is not null and current_setting('tenderflow.tender_delete', true) = p_tender_id::text
$$;
revoke execute on function public._deleting_tender(uuid) from public, anon, authenticated;

-- Estimate lines, cost heads and terms: editable only on a draft version, except while their tender is deleted.
create or replace function public.estimate_content_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text; v_vid uuid := coalesce(new.version_id, old.version_id);
begin
  if tg_op = 'DELETE' and _deleting_tender(old.tender_id) then return old; end if;
  select status into v_status from estimate_versions where id = v_vid;
  if v_status is distinct from 'DRAFT' then
    raise exception 'This quotation version is % and locked. Create a new version to make changes.', lower(coalesce(v_status, 'missing')) using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.checklist_delete_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if _deleting_tender(old.tender_id) then return old; end if;
  perform _require_document_stage(old.tender_id);
  if old.status in ('ACCEPTED','NOT_APPLICABLE') then raise exception 'Accepted or N/A items cannot be deleted; reopen them first'; end if;
  return old;
end $$;

create or replace function public.feasibility_criteria_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if tg_op = 'DELETE' and _deleting_tender(old.tender_id) then return old; end if;
  select overall_status into v_status from tenders where id = coalesce(new.tender_id, old.tender_id);
  if v_status in ('SUBMITTED','STOPPED') then
    raise exception 'The tender is %; its feasibility criteria are locked', lower(v_status) using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    new.organization_id := (select organization_id from tenders where id = new.tender_id);
    new.created_by := auth.uid();
  elsif tg_op = 'UPDATE' then
    new.organization_id := old.organization_id; new.tender_id := old.tender_id;
    new.created_by := old.created_by; new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.delete_tender(p_tender_id uuid, p_confirm text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_t tenders; v_tables text[]; v_table text; v_pass int; v_blocked int; v_removed int; v_n int;
begin
  perform _require_admin();
  perform require_reason(p_reason);
  -- Row lock: no concurrent change while the tender is removed. Same organization only.
  select * into v_t from tenders where id = p_tender_id and organization_id = current_org_id() for update;
  if v_t.id is null then raise exception 'Tender not found' using errcode = 'P0002'; end if;
  if btrim(coalesce(p_confirm, '')) <> v_t.internal_number then
    raise exception 'Type the tender number % to confirm', v_t.internal_number using errcode = '22023';
  end if;

  perform write_audit(v_t.organization_id, v_t.id, 'tenders', v_t.id::text, 'delete_tender', to_jsonb(v_t), null, btrim(p_reason));

  perform set_config('tenderflow.tender_delete', v_t.id::text, true);

  -- Child tables reference each other with plain (no action) foreign keys, e.g. checklist item -> document version.
  -- Inside one cascade Postgres may check such a key before the referencing row is gone, so the children are removed
  -- first: every table with a tender_id foreign key to tenders, retried until a pass removes no more. A table still
  -- referenced fails, rolls back to its savepoint and is tried again after the tables that reference it.
  select coalesce(array_agg(distinct c.conrelid::regclass::text), '{}') into v_tables
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey) and a.attname = 'tender_id'
  where c.contype = 'f' and c.confrelid = 'public.tenders'::regclass and c.conrelid <> 'public.tenders'::regclass;

  for v_pass in 1..20 loop
    v_blocked := 0;
    v_removed := 0;
    foreach v_table in array v_tables loop
      begin
        execute format('delete from %s where tender_id = $1', v_table) using v_t.id;
        get diagnostics v_n = row_count;
        v_removed := v_removed + v_n;
      exception when foreign_key_violation then
        v_blocked := v_blocked + 1;
      end;
    end loop;
    exit when v_blocked = 0;
    if v_removed = 0 then
      raise exception 'The tender could not be deleted: some of its records are still referenced' using errcode = '23503';
    end if;
  end loop;
  if v_blocked > 0 then
    raise exception 'The tender could not be deleted: some of its records are still referenced' using errcode = '23503';
  end if;

  delete from tenders where id = v_t.id;
  perform set_config('tenderflow.tender_delete', '', true);
end $$;
revoke execute on function public.delete_tender(uuid, text, text) from public, anon;
grant execute on function public.delete_tender(uuid, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
