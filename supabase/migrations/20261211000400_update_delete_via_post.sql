-- Update and delete rows through RPC (HTTP POST) instead of PostgREST PATCH / DELETE.
--
-- Why: on some users' networks the browser's CORS preflight for PATCH is answered without PATCH in
-- Access-Control-Allow-Methods ("Method PATCH is not allowed ... in preflight response"), so edits fail with
-- "Failed to fetch". POST is already used (and works) for logins, RPCs and inserts.
--
-- Both functions are SECURITY INVOKER: they run as the calling user, so row-level security, column-level
-- update grants and every trigger apply exactly as they do for PATCH / DELETE. They add no access.
-- Only the tables listed can be used.

create or replace function public.update_row(p_table text, p_id uuid, p_patch jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare
  v_set text;
  v_bad text;
  v_count int;
begin
  if p_table not in ('tenders', 'organizations', 'feasibility_criteria', 'estimate_items', 'quotation_terms',
                     'tender_checklist_items', 'tender_penalty_terms') then
    raise exception 'Table % cannot be updated here', p_table using errcode = '42501';
  end if;
  if p_id is null then raise exception 'Row id is required' using errcode = '22023'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'Nothing to update' using errcode = '22023';
  end if;

  select k into v_bad
  from jsonb_object_keys(p_patch) k
  where k = 'id' or not exists (
    select 1 from pg_attribute a
    where a.attrelid = format('public.%I', p_table)::regclass and a.attname = k and a.attnum > 0 and not a.attisdropped)
  limit 1;
  if v_bad is not null then raise exception 'Column % cannot be updated', v_bad using errcode = '42703'; end if;

  -- Only the keys sent are set; values are converted to each column's type by jsonb_populate_record.
  select string_agg(format('%I = r.%I', k, k), ', ') into v_set from jsonb_object_keys(p_patch) k;
  execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r where t.id = $2',
                 p_table, v_set, p_table)
    using p_patch, p_id;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.update_row(text, uuid, jsonb) from public, anon;
grant execute on function public.update_row(text, uuid, jsonb) to authenticated, service_role;

create or replace function public.delete_rows(p_table text, p_ids uuid[]) returns int
language plpgsql security invoker set search_path = public as $$
declare v_count int;
begin
  if p_table not in ('feasibility_criteria', 'estimate_items', 'tender_checklist_items', 'tender_penalty_terms') then
    raise exception 'Table % cannot be deleted from here', p_table using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  if cardinality(p_ids) > 500 then raise exception 'Delete at most 500 rows at a time' using errcode = '22023'; end if;
  execute format('delete from public.%I where id = any($1)', p_table) using p_ids;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.delete_rows(text, uuid[]) from public, anon;
grant execute on function public.delete_rows(text, uuid[]) to authenticated, service_role;
