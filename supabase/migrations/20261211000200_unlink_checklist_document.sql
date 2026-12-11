-- A checklist item can be unlinked from its document (for example after linking the wrong file).
-- The document and its versions are untouched; only the item goes back to "not started".
-- Changes to tender_checklist_items are already audited by the table trigger.

create or replace function public.unlink_checklist_document(p_item_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v tender_checklist_items;
begin
  select * into v from tender_checklist_items where id = p_item_id for update;
  if v.id is null then raise exception 'Checklist item not found'; end if;
  perform require_tender_permission(v.tender_id, 'checklist', 'update');
  perform _require_document_stage(v.tender_id);
  if v.document_id is null then return; end if;
  if v.status = 'NOT_APPLICABLE' then raise exception 'Item is not applicable; reopen it first'; end if;
  perform _checklist_update(p_item_id, jsonb_build_object(
    'document_id', null, 'status', 'NOT_STARTED', 'accepted_version_id', null,
    'reviewer_id', null, 'review_comments', null, 'rejection_reason', null, 'approved_at', null));
end $$;
revoke execute on function public.unlink_checklist_document(uuid) from public, anon;
grant execute on function public.unlink_checklist_document(uuid) to authenticated, service_role;
