-- Phase 9: submission exceptions, attempts, files, post-submission events, outcomes, handover.

insert into public.tender_status_transitions values ('SUBMITTED','AWARDED'), ('SUBMITTED','NOT_AWARDED') on conflict do nothing;

create table public.submission_exceptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  kind text not null check (kind in ('LATE_SUBMISSION','NO_EVIDENCE')),
  reason text not null,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','CANCELLED')),
  requested_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  used_by_attempt_id uuid
);

create table public.submission_attempts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  attempt_no int not null,
  final_review_id uuid not null references public.final_reviews(id),
  snapshot jsonb not null,
  portal_name text not null,
  portal_url text,
  operator_id uuid not null references public.profiles(id),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  ack_number text,
  transaction_id text,
  status text not null default 'SUBMISSION_IN_PROGRESS' check (status in ('SUBMISSION_IN_PROGRESS','SUBMITTED','SUBMISSION_FAILED','SUBMISSION_CONFIRMED','WITHDRAWN')),
  failure_reason text,
  notes text,
  late_exception_id uuid references public.submission_exceptions(id),
  evidence_exception_id uuid references public.submission_exceptions(id),
  recorded_at timestamptz,
  recorded_by uuid references public.profiles(id),
  unique (tender_id, attempt_no)
);

create table public.submission_files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  attempt_id uuid not null references public.submission_attempts(id) on delete cascade,
  document_version_id uuid not null references public.document_versions(id),
  kind text not null check (kind in ('MANIFEST','ACKNOWLEDGEMENT','SCREENSHOT','OTHER')),
  added_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (attempt_id, document_version_id, kind)
);

create table public.post_submission_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  event_type text not null check (event_type in ('BID_SUBMITTED','TECHNICAL_OPENED','CLARIFICATION_RECEIVED','CLARIFICATION_RESPONSE_DUE',
    'TECHNICAL_RESULT','FINANCIAL_OPENED','REVERSE_AUCTION','REVISED_QUOTE_REQUEST','EVALUATION_UPDATE','LOI_AWARD','WORK_ORDER',
    'PBG_SUBMITTED','TENDER_CANCELLED','BID_REJECTED','BID_WITHDRAWN','CLOSED_WITHOUT_AWARD','OTHER')),
  event_at timestamptz not null,
  source text not null,
  description text,
  document_id uuid references public.documents(id),
  owner_id uuid references public.profiles(id),
  follow_up text,
  due_date date,
  status text not null default 'OPEN' check (status in ('OPEN','DONE')),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

create table public.tender_outcomes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  outcome text not null check (outcome in ('AWARDED','NOT_AWARDED','DISQUALIFIED','CANCELLED_BY_BUYER','WITHDRAWN','NO_RESULT','CLOSED')),
  reason text not null,
  source text,
  evidence_document_id uuid references public.documents(id),
  final_price numeric(18,2),
  is_current boolean not null default true,
  decided_by uuid not null references public.profiles(id),
  decided_at timestamptz not null default now()
);

create table public.tender_handover_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null unique references public.tenders(id) on delete cascade,
  award_letter_document_id uuid references public.documents(id),
  work_order_document_id uuid references public.documents(id),
  final_price numeric(18,2),
  completion_timeline text,
  pbg_obligations text,
  key_obligations text,
  handover_owner_id uuid references public.profiles(id),
  status text not null default 'DRAFT' check (status in ('DRAFT','ACCEPTED')),
  accepted_by uuid references public.profiles(id),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- exceptions ----------
create or replace function public.request_submission_exception(p_tender_id uuid, p_kind text, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_org uuid;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'submission', 'create');
  select organization_id into v_org from tenders where id = p_tender_id;
  insert into submission_exceptions (organization_id, tender_id, kind, reason, requested_by)
  values (v_org, p_tender_id, p_kind, p_reason, auth.uid()) returning id into v_id;
  perform start_approval(p_tender_id, 'EXCEPTION', 'submission_exceptions', v_id, null, null, p_kind || ': ' || p_reason);
  return v_id;
end $$;

create or replace function public._apply_submission_exception_outcome(p_id uuid, p_outcome text, p_comment text) returns void
language sql security definer set search_path = public as $$
  update submission_exceptions set status = case p_outcome when 'APPROVED' then 'APPROVED' when 'CANCELLED' then 'CANCELLED' else 'REJECTED' end, decided_at = now()
  where id = p_id
$$;
revoke execute on function public._apply_submission_exception_outcome(uuid, text, text) from public, anon, authenticated;

create or replace function public._approved_exception(p_tender uuid, p_kind text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from submission_exceptions where tender_id = p_tender and kind = p_kind and status = 'APPROVED' and used_by_attempt_id is null
  order by decided_at desc limit 1
$$;

-- ---------- attempts ----------
create or replace function public.start_submission_attempt(p_tender_id uuid, p_portal_name text, p_portal_url text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tenders; fr final_reviews; v_no int; v_id uuid; v_late uuid;
begin
  perform require_tender_permission(p_tender_id, 'submission', 'create');
  select * into t from tenders where id = p_tender_id for update;
  if t.overall_status <> 'READY_TO_SUBMIT' then raise exception 'Tender is not ready to submit (status %)', t.overall_status using errcode = '22023'; end if;
  select * into fr from final_reviews where tender_id = p_tender_id order by created_at desc limit 1;
  if fr.id is null or fr.status <> 'APPROVED_FOR_SUBMISSION' or not fr.is_valid then
    raise exception 'Submission requires a valid final review approval' using errcode = '42501';
  end if;
  if fr.snapshot <> bid_snapshot(p_tender_id) then
    perform check_bid_integrity(p_tender_id);
    raise exception 'The bid changed after final approval; re-review is required';
  end if;
  if coalesce(btrim(p_portal_name), '') = '' then raise exception 'Portal name is required'; end if;
  if t.submission_deadline_at is not null and now() > t.submission_deadline_at then
    v_late := _approved_exception(p_tender_id, 'LATE_SUBMISSION');
    if v_late is null then raise exception 'Deadline has passed; an approved late-submission exception is required' using errcode = '22023'; end if;
  end if;

  select coalesce(max(attempt_no), 0) + 1 into v_no from submission_attempts where tender_id = p_tender_id;
  insert into submission_attempts (organization_id, tender_id, attempt_no, final_review_id, snapshot, portal_name, portal_url, operator_id, late_exception_id)
  values (t.organization_id, p_tender_id, v_no, fr.id, fr.snapshot, p_portal_name, p_portal_url, auth.uid(), v_late) returning id into v_id;
  if v_late is not null then update submission_exceptions set used_by_attempt_id = v_id where id = v_late; end if;

  -- Manifest: every file in the frozen packages approved in final review.
  insert into submission_files (organization_id, tender_id, attempt_id, document_version_id, kind)
  select t.organization_id, p_tender_id, v_id, d.document_version_id, 'MANIFEST'
  from bid_package_documents d join bid_package_versions v on v.id = d.package_version_id
  where v.tender_id = p_tender_id and v.status = 'FROZEN'
  on conflict do nothing;

  perform _set_stage(p_tender_id, 'SUBMISSION', 'IN_PROGRESS', 'Attempt ' || v_no || ' started', 'submission_attempts', v_id, v_no::text);
  perform _transition(p_tender_id, 'SUBMISSION_IN_PROGRESS', 'Submission attempt ' || v_no, 'SUBMISSION', 'submission_attempts', v_id, v_no::text);
  return v_id;
end $$;

create or replace function public.record_submission_result(
  p_attempt_id uuid, p_success boolean, p_submitted_at timestamptz, p_ack_number text, p_transaction_id text, p_failure_reason text, p_notes text
) returns void
language plpgsql security definer set search_path = public as $$
declare a submission_attempts; t tenders; v_evidence boolean; v_noev uuid;
begin
  select * into a from submission_attempts where id = p_attempt_id for update;
  perform require_tender_permission(a.tender_id, 'submission', 'update');
  if a.status <> 'SUBMISSION_IN_PROGRESS' then raise exception 'Attempt already recorded as %', a.status; end if;
  select * into t from tenders where id = a.tender_id;

  if not p_success then
    perform require_reason(p_failure_reason);
    update submission_attempts set status = 'SUBMISSION_FAILED', failure_reason = p_failure_reason, notes = p_notes, recorded_at = now(), recorded_by = auth.uid()
    where id = p_attempt_id;
    perform _set_stage(a.tender_id, 'SUBMISSION', 'BLOCKED', 'Attempt ' || a.attempt_no || ' failed: ' || p_failure_reason, 'submission_attempts', a.id, a.attempt_no::text);
    perform _transition(a.tender_id, 'READY_TO_SUBMIT', 'Submission attempt failed: ' || p_failure_reason, 'SUBMISSION', 'submission_attempts', a.id, a.attempt_no::text);
    perform _notify_tender(a.tender_id, t.manager_id, 'SUBMISSION_FAILED', 'Submission attempt failed', p_failure_reason, 'sub-fail:' || a.id);
    return;
  end if;

  if p_submitted_at is null then raise exception 'Submission time is required'; end if;
  if p_submitted_at > now() + interval '5 minutes' or p_submitted_at < a.started_at - interval '5 minutes' then
    raise exception 'Submission time must be between the attempt start and now (no backdating)' using errcode = '22023';
  end if;
  if t.submission_deadline_at is not null and p_submitted_at > t.submission_deadline_at and a.late_exception_id is null then
    raise exception 'Submission time is after the deadline without an approved exception' using errcode = '22023';
  end if;
  select exists (select 1 from submission_files where attempt_id = p_attempt_id and kind in ('ACKNOWLEDGEMENT','SCREENSHOT')) into v_evidence;
  if not v_evidence then
    v_noev := _approved_exception(a.tender_id, 'NO_EVIDENCE');
    if v_noev is null then
      raise exception 'Attach acknowledgement or screenshot evidence, or get a no-evidence exception approved' using errcode = '22023';
    end if;
    update submission_exceptions set used_by_attempt_id = p_attempt_id where id = v_noev;
  end if;

  update submission_attempts set status = case when coalesce(btrim(p_ack_number), '') <> '' then 'SUBMISSION_CONFIRMED' else 'SUBMITTED' end,
    submitted_at = p_submitted_at, ack_number = nullif(btrim(p_ack_number), ''), transaction_id = p_transaction_id, notes = p_notes,
    evidence_exception_id = v_noev, recorded_at = now(), recorded_by = auth.uid()
  where id = p_attempt_id;
  perform _set_stage(a.tender_id, 'SUBMISSION', 'COMPLETED', 'Submitted at ' || p_submitted_at, 'submission_attempts', a.id, a.attempt_no::text);
  perform _transition(a.tender_id, 'SUBMITTED', 'Submission recorded with evidence', 'POST_SUBMISSION', 'submission_attempts', a.id, a.attempt_no::text);
  perform _notify_tender(a.tender_id, t.manager_id, 'SUBMISSION_RECORDED', 'Submission recorded', t.title, 'sub-ok:' || a.id);
end $$;

create or replace function public.confirm_submission(p_attempt_id uuid, p_ack_number text) returns void
language plpgsql security definer set search_path = public as $$
declare a submission_attempts;
begin
  select * into a from submission_attempts where id = p_attempt_id for update;
  perform require_tender_permission(a.tender_id, 'submission', 'update');
  if a.status <> 'SUBMITTED' then raise exception 'Only submitted attempts can be confirmed'; end if;
  if coalesce(btrim(p_ack_number), '') = '' then raise exception 'Acknowledgement / receipt number is required'; end if;
  update submission_attempts set status = 'SUBMISSION_CONFIRMED', ack_number = p_ack_number where id = p_attempt_id;
  perform write_audit(a.organization_id, a.tender_id, 'submission_attempts', a.id::text, 'confirm', null, jsonb_build_object('ack', p_ack_number));
end $$;

-- ---------- post-submission ----------
create or replace function public.add_post_submission_event(
  p_tender_id uuid, p_type text, p_event_at timestamptz, p_source text, p_description text, p_document_id uuid,
  p_owner uuid, p_follow_up text, p_due date
) returns uuid
language plpgsql security definer set search_path = public as $$
declare t tenders; v_id uuid;
begin
  perform require_tender_permission(p_tender_id, 'outcomes', 'create');
  select * into t from tenders where id = p_tender_id;
  if t.overall_status not in ('SUBMITTED','POST_SUBMISSION_TRACKING','AWARDED','NOT_AWARDED') then
    raise exception 'Post-submission events are recorded after submission';
  end if;
  if coalesce(btrim(p_source), '') = '' then raise exception 'Source is required'; end if;
  if p_follow_up is not null and (p_owner is null or p_due is null) then raise exception 'Follow-up needs an owner and due date'; end if;
  insert into post_submission_events (organization_id, tender_id, event_type, event_at, source, description, document_id, owner_id, follow_up, due_date, created_by)
  values (t.organization_id, p_tender_id, p_type, p_event_at, p_source, p_description, p_document_id, p_owner, p_follow_up, p_due, auth.uid())
  returning id into v_id;
  if t.overall_status = 'SUBMITTED' then
    perform _set_stage(p_tender_id, 'POST_SUBMISSION', 'IN_PROGRESS', 'First post-submission event');
    perform _transition(p_tender_id, 'POST_SUBMISSION_TRACKING', 'Event: ' || p_type, 'POST_SUBMISSION', 'post_submission_events', v_id);
  end if;
  if p_owner is not null then
    perform _notify_tender(p_tender_id, p_owner, case when p_type like 'CLARIFICATION%' then 'CLARIFICATION_RECEIVED' else 'FOLLOW_UP_ASSIGNED' end,
      replace(initcap(replace(p_type, '_', ' ')), ' ', ' ') || ': follow-up due ' || coalesce(p_due::text, '—'), p_follow_up, 'evt:' || v_id);
  end if;
  return v_id;
end $$;

create or replace function public.record_outcome(
  p_tender_id uuid, p_outcome text, p_reason text, p_source text, p_evidence_document_id uuid, p_final_price numeric
) returns void
language plpgsql security definer set search_path = public as $$
declare t tenders; v_overall text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'outcomes', 'update');
  select * into t from tenders where id = p_tender_id for update;
  if t.overall_status not in ('SUBMITTED','POST_SUBMISSION_TRACKING') then
    raise exception 'Outcome is recorded after submission (status %)', t.overall_status;
  end if;
  if p_outcome = 'AWARDED' and (p_evidence_document_id is null or p_final_price is null) then
    raise exception 'An award needs evidence (award letter) and the final accepted price' using errcode = '22023';
  end if;
  if p_evidence_document_id is not null and not exists (select 1 from documents where id = p_evidence_document_id and tender_id = p_tender_id) then
    raise exception 'Evidence document must belong to this tender';
  end if;
  update tender_outcomes set is_current = false where tender_id = p_tender_id and is_current;
  insert into tender_outcomes (organization_id, tender_id, outcome, reason, source, evidence_document_id, final_price, decided_by)
  values (t.organization_id, p_tender_id, p_outcome, p_reason, p_source, p_evidence_document_id, p_final_price, auth.uid());

  v_overall := case p_outcome when 'AWARDED' then 'AWARDED' when 'CLOSED' then 'NOT_AWARDED' else 'NOT_AWARDED' end;
  if t.overall_status = 'SUBMITTED' then
    perform _set_stage(p_tender_id, 'POST_SUBMISSION', 'IN_PROGRESS', 'Outcome recorded');
  end if;
  perform _transition(p_tender_id, v_overall, p_outcome || ': ' || p_reason, 'POST_SUBMISSION');
  if p_outcome = 'AWARDED' then
    insert into tender_handover_records (organization_id, tender_id, award_letter_document_id, final_price)
    values (t.organization_id, p_tender_id, p_evidence_document_id, p_final_price) on conflict (tender_id) do nothing;
  else
    perform _set_stage(p_tender_id, 'POST_SUBMISSION', 'COMPLETED', p_outcome);
  end if;
  perform _notify_tender(p_tender_id, t.manager_id, 'OUTCOME_UPDATED', 'Outcome: ' || lower(replace(p_outcome, '_', ' ')), p_reason, 'outcome:' || p_tender_id || ':' || p_outcome);
end $$;

create or replace function public.accept_handover(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h tender_handover_records;
begin
  perform require_tender_permission(p_tender_id, 'outcomes', 'update');
  select * into h from tender_handover_records where tender_id = p_tender_id for update;
  if h.id is null then raise exception 'No handover record'; end if;
  if h.status = 'ACCEPTED' then raise exception 'Already accepted'; end if;
  if h.handover_owner_id is null or h.award_letter_document_id is null or coalesce(btrim(h.completion_timeline), '') = '' or coalesce(btrim(h.key_obligations), '') = '' then
    raise exception 'Handover owner, award letter, timeline and key obligations are required' using errcode = '22023';
  end if;
  update tender_handover_records set status = 'ACCEPTED', accepted_by = auth.uid(), accepted_at = now() where id = h.id;
  perform _set_stage(p_tender_id, 'POST_SUBMISSION', 'COMPLETED', 'Handover accepted');
  perform write_audit(h.organization_id, p_tender_id, 'tender_handover_records', h.id::text, 'accept', null, null);
end $$;

-- Closing an awarded tender requires an accepted handover.
create or replace function public.close_tender(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'tenders', 'update');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status = 'AWARDED' and not exists (select 1 from tender_handover_records where tender_id = p_tender_id and status = 'ACCEPTED') then
    raise exception 'Complete the handover before closing an awarded tender' using errcode = '22023';
  end if;
  perform _transition(p_tender_id, 'CLOSED', p_reason);
end $$;

-- ---------- RLS ----------
select public._apply_tender_rls('submission_exceptions', 'submission', 'r');
select public._apply_tender_rls('submission_attempts', 'submission', 'r');
alter table public.submission_files enable row level security;
create policy submission_files_select on public.submission_files for select to authenticated using (public.has_tender_permission(tender_id, 'submission', 'read'));
create policy submission_files_insert on public.submission_files for insert to authenticated
  with check (kind <> 'MANIFEST' and public.has_tender_permission(tender_id, 'submission', 'update')
    and exists (select 1 from public.document_versions v where v.id = document_version_id and v.tender_id = submission_files.tender_id and v.upload_status = 'UPLOADED'));
revoke update, delete on public.submission_files from anon, authenticated;
create trigger trg_subfiles_defaults before insert on public.submission_files for each row execute function public.set_row_defaults();

select public._apply_tender_rls('post_submission_events', 'outcomes', 'ru');
revoke update on public.post_submission_events from authenticated;
grant update (status, follow_up, due_date, owner_id) on public.post_submission_events to authenticated;
select public._apply_tender_rls('tender_outcomes', 'outcomes', 'r');
select public._apply_tender_rls('tender_handover_records', 'outcomes', 'ru');
revoke update on public.tender_handover_records from authenticated;
grant update (work_order_document_id, completion_timeline, pbg_obligations, key_obligations, handover_owner_id) on public.tender_handover_records to authenticated;
create or replace function public.handover_guard() returns trigger language plpgsql as $$
begin
  if old.status = 'ACCEPTED' then raise exception 'Accepted handover is locked'; end if;
  return new;
end $$;
create trigger trg_handover_guard before update on public.tender_handover_records for each row execute function public.handover_guard();

select public._attach_audit(t) from unnest(array['submission_exceptions','submission_attempts','submission_files','post_submission_events','tender_outcomes','tender_handover_records']) t;
