-- Delete older versions of a document.
--
-- Deleting hides the version everywhere in the app and blocks viewing and downloading it. The file stays in S3 / MinIO
-- and the row stays in the database with who deleted it, when and why (decided 2026-12-11), so an admin can restore it
-- by clearing deleted_at. Version numbers are never reused: the next upload still counts deleted versions.
--
-- These versions cannot be deleted, because other records depend on them:
--   - the latest version of the document (documents.current_version_id)
--   - a version accepted on a checklist item (tender_checklist_items.accepted_version_id)
--   - a version recorded in a submission (tender_submissions.documents)
-- Documents of submitted or stopped tenders are locked, as for archive_document.

alter table public.document_versions
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id),
  add column if not exists delete_reason text;

-- Deleted versions are invisible to normal reads.
drop policy if exists docver_select on public.document_versions;
create policy docver_select on public.document_versions for select to authenticated
  using (
    deleted_at is null
    and exists (select 1 from public.documents d where d.id = document_id and public.has_tender_permission(d.tender_id, d.module_key, 'read'))
  );

-- Deleted versions can't be viewed or downloaded.
create or replace function public.authorize_document_downloads(p_version_ids uuid[])
returns table (version_id uuid, object_key text, filename text, mime_type text, s3_version_id text, allowed boolean)
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if array_length(p_version_ids, 1) > 50 then raise exception 'At most 50 files per request' using errcode = '22023'; end if;
  for r in
    select v.id, v.object_key, v.original_filename, v.mime_type, v.s3_version_id, v.tender_id, v.organization_id, d.module_key, v.upload_status, v.deleted_at
    from unnest(p_version_ids) ids(id)
    left join document_versions v on v.id = ids.id
    left join documents d on d.id = v.document_id
  loop
    if r.id is not null and r.upload_status = 'UPLOADED' and r.deleted_at is null and has_tender_permission(r.tender_id, r.module_key, 'read') then
      perform write_audit(r.organization_id, r.tender_id, 'document_versions', r.id::text, 'download', null, null);
      version_id := r.id; object_key := r.object_key; filename := r.original_filename; mime_type := r.mime_type;
      s3_version_id := r.s3_version_id; allowed := true;
    else
      version_id := r.id; object_key := null; filename := null; mime_type := null; s3_version_id := null; allowed := false;
    end if;
    return next;
  end loop;
end $$;
revoke execute on function public.authorize_document_downloads(uuid[]) from public, anon;
grant execute on function public.authorize_document_downloads(uuid[]) to authenticated, service_role;

-- Delete one or more older versions of the same document. All or nothing: if any version can't be deleted, none is.
create or replace function public.delete_document_versions(p_version_ids uuid[], p_reason text default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_doc documents;
  v_status text;
  v_ids uuid[];
  v_doc_ids uuid[];
  r record;
begin
  select array_agg(distinct x) into v_ids from unnest(p_version_ids) x where x is not null;
  if v_ids is null then raise exception 'Choose at least one version to delete' using errcode = '22023'; end if;
  if array_length(v_ids, 1) > 100 then raise exception 'At most 100 versions at a time' using errcode = '22023'; end if;

  select array_agg(distinct document_id) into v_doc_ids from document_versions where id = any(v_ids);
  if v_doc_ids is null or array_length(v_doc_ids, 1) <> 1 then
    raise exception 'Versions must all belong to one document' using errcode = '22023';
  end if;
  if (select count(*) from document_versions where id = any(v_ids)) <> array_length(v_ids, 1) then
    raise exception 'Version not found' using errcode = '22023';
  end if;

  -- Lock the document so a concurrent upload or review can't change which version is current or accepted.
  select * into v_doc from documents where id = v_doc_ids[1] for update;
  perform require_tender_permission(v_doc.tender_id, v_doc.module_key, 'delete');
  select overall_status into v_status from tenders where id = v_doc.tender_id;
  if v_status in ('SUBMITTED', 'STOPPED') then
    raise exception 'The tender is %; its documents are locked', lower(v_status) using errcode = '22023';
  end if;

  for r in select * from document_versions where id = any(v_ids) order by version_no for update loop
    if r.deleted_at is not null then continue; end if;
    if r.id = v_doc.current_version_id then
      raise exception 'v% is the latest version and can''t be deleted', r.version_no using errcode = '22023';
    end if;
    if exists (select 1 from tender_checklist_items where accepted_version_id = r.id) then
      raise exception 'v% is accepted on the checklist and can''t be deleted. Reopen the item first', r.version_no using errcode = '22023';
    end if;
    if exists (
      select 1 from tender_submissions s, jsonb_array_elements(coalesce(s.documents, '[]'::jsonb)) e
      where s.tender_id = v_doc.tender_id and e->>'version_id' = r.id::text
    ) then
      raise exception 'v% was submitted with the bid and can''t be deleted', r.version_no using errcode = '22023';
    end if;

    update document_versions
      set deleted_at = now(), deleted_by = auth.uid(), delete_reason = nullif(btrim(p_reason), '')
      where id = r.id;
    perform write_audit(v_doc.organization_id, v_doc.tender_id, 'document_versions', r.id::text, 'delete_version', null,
      jsonb_build_object('document_id', v_doc.id, 'title', v_doc.title, 'version_no', r.version_no, 'filename', r.original_filename),
      nullif(btrim(p_reason), ''));
  end loop;

  return (select count(*) from document_versions where id = any(v_ids) and deleted_at is not null)::int;
end $$;
revoke execute on function public.delete_document_versions(uuid[], text) from public, anon;
grant execute on function public.delete_document_versions(uuid[], text) to authenticated, service_role;
