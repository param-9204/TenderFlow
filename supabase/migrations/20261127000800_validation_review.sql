-- Phase 8: readiness confirmations, validation engine, final review bound to exact versions, invalidation on change.

create table public.readiness_confirmations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  confirmation_key text not null check (confirmation_key in ('PORTAL_DSC','DEADLINE','NAMING','STAMPS')),
  note text,
  confirmed_by uuid not null references public.profiles(id),
  confirmed_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index uq_readiness_active on public.readiness_confirmations(tender_id, confirmation_key) where revoked_at is null;

create table public.validation_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  result text not null check (result in ('PASS','FAIL','WARNINGS','NOT_RUN')),
  snapshot jsonb not null,
  is_current boolean not null default true,
  run_by uuid not null references public.profiles(id),
  run_at timestamptz not null default now()
);
create index idx_validation_runs_tender on public.validation_runs(tender_id, run_at desc);

create table public.validation_results (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  run_id uuid not null references public.validation_runs(id) on delete cascade,
  rule_no int not null,
  rule_key text not null,
  rule_name text not null,
  result text not null check (result in ('PASS','FAIL','WARNING','NOT_APPLICABLE')),
  severity text not null check (severity in ('BLOCKER','WARNING')),
  explanation text not null,
  related_entity text,
  related_ids uuid[],
  checked_at timestamptz not null default now(),
  resolution_status text not null default 'OPEN' check (resolution_status in ('OPEN','RESOLVED','ACKNOWLEDGED')),
  acknowledged_by uuid references public.profiles(id),
  acknowledged_at timestamptz,
  ack_reason text
);

create table public.final_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  validation_run_id uuid not null references public.validation_runs(id),
  snapshot jsonb not null,
  status text not null default 'IN_REVIEW' check (status in ('NOT_STARTED','IN_REVIEW','REVISION_REQUIRED','APPROVED_FOR_SUBMISSION','REJECTED')),
  reviewer_id uuid references public.profiles(id),
  decision_comment text,
  independence_warning boolean not null default false,
  decided_at timestamptz,
  is_valid boolean not null default true,
  invalidated_at timestamptz,
  invalidated_reason text,
  created_at timestamptz not null default now()
);
create index idx_final_reviews_tender on public.final_reviews(tender_id, created_at desc);

-- Exact versions that make up the bid. Any difference is a material change.
create or replace function public.bid_snapshot(p_tender_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'packages', coalesce((select jsonb_object_agg(v.package_id, jsonb_build_object('version_id', v.id, 'version_no', v.version_no, 'hash', v.content_hash))
                          from bid_package_versions v where v.tender_id = p_tender_id and v.status = 'FROZEN'), '{}'::jsonb),
    'financial', (select jsonb_build_object('id', f.id, 'version_no', f.version_no, 'hash', f.content_hash)
                  from financial_bid_versions f where f.tender_id = p_tender_id and f.status = 'FROZEN'),
    'estimate_version_id', (select current_approved_version_id from estimates where tender_id = p_tender_id),
    'accepted_documents', coalesce((select jsonb_agg(c.accepted_version_id order by c.id) from tender_checklist_items c
                                    where c.tender_id = p_tender_id and c.status = 'ACCEPTED'), '[]'::jsonb),
    'technical_hash', (select md5(coalesce(string_agg(r.requirement_id::text || r.compliance || coalesce(r.response, '') || r.deviation_status, ',' order by r.requirement_id), ''))
                       from technical_responses r where r.tender_id = p_tender_id)
  )
$$;

create or replace function public._vr(p_run uuid, p_t tenders, p_no int, p_key text, p_name text, p_result text, p_sev text, p_expl text,
  p_entity text default null, p_ids uuid[] default null) returns void
language sql security definer set search_path = public as $$
  insert into validation_results (organization_id, tender_id, run_id, rule_no, rule_key, rule_name, result, severity, explanation, related_entity, related_ids,
    resolution_status)
  values (p_t.organization_id, p_t.id, p_run, p_no, p_key, p_name, p_result, p_sev, p_expl, p_entity, p_ids,
    case when p_result in ('PASS','NOT_APPLICABLE') then 'RESOLVED' else 'OPEN' end)
$$;
revoke execute on function public._vr(uuid, tenders, int, text, text, text, text, text, text, uuid[]) from public, anon, authenticated;

create or replace function public._confirmed(p_tender uuid, p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from readiness_confirmations where tender_id = p_tender and confirmation_key = p_key and revoked_at is null)
$$;

create or replace function public.run_validation(p_tender_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t tenders; v_run uuid; v_ids uuid[]; v_n int; v_fb financial_bid_versions; v_est uuid; v_result text; v_tax numeric;
begin
  perform require_tender_permission(p_tender_id, 'validation', 'create');
  select * into t from tenders where id = p_tender_id for update;
  if t.overall_status not in ('BID_PREPARATION','PRE_SUBMISSION_VALIDATION') then
    raise exception 'Validation runs during bid preparation (status is %)', t.overall_status;
  end if;
  update validation_runs set is_current = false where tender_id = p_tender_id and is_current;
  insert into validation_runs (organization_id, tender_id, result, snapshot, run_by)
  values (t.organization_id, p_tender_id, 'NOT_RUN', bid_snapshot(p_tender_id), auth.uid()) returning id into v_run;

  -- 1 Mandatory tender fields
  perform _vr(v_run, t, 1, 'TENDER_FIELDS', 'Mandatory tender fields complete',
    case when t.submission_deadline_at is null or t.manager_id is null or coalesce(t.buyer_name, '') = '' then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when t.submission_deadline_at is null or t.manager_id is null or coalesce(t.buyer_name, '') = '' then 'Deadline, manager or buyer is missing' else 'Required intake fields present' end, 'tenders');

  -- 2 Mandatory checklist items accepted
  select array_agg(item_id), count(*) into v_ids, v_n from checklist_blockers(p_tender_id);
  perform _vr(v_run, t, 2, 'CHECKLIST_ACCEPTED', 'All mandatory checklist items accepted', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' mandatory item(s) not accepted or waived' else 'All mandatory items accepted or approved as N/A / waived' end, 'tender_checklist_items', v_ids);

  -- 3 No expired documents
  select array_agg(id), count(*) into v_ids, v_n from tender_checklist_items where tender_id = p_tender_id and (status = 'EXPIRED' or (status = 'ACCEPTED' and expiry_date < current_date));
  perform _vr(v_run, t, 3, 'NO_EXPIRED', 'No required document is expired', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' expired document(s)' else 'No expired documents' end, 'tender_checklist_items', v_ids);

  -- 4 Signatures
  select array_agg(id), count(*) into v_ids, v_n from tender_checklist_items where tender_id = p_tender_id and signature_required and status = 'ACCEPTED' and not signature_confirmed;
  perform _vr(v_run, t, 4, 'SIGNATURES', 'Required signatures present', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' item(s) without confirmed signature' else 'Signatures confirmed by reviewers' end, 'tender_checklist_items', v_ids);

  -- 5 Stamps / notarization
  select array_agg(id), count(*) into v_ids, v_n from tender_checklist_items where tender_id = p_tender_id and notarization_required and status = 'ACCEPTED' and not notarization_confirmed;
  perform _vr(v_run, t, 5, 'NOTARIZATION', 'Required stamps / notarization present', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' item(s) without confirmed notarization' else 'Notarization confirmed where required' end, 'tender_checklist_items', v_ids);

  -- 6 File formats and sizes (enforced at upload; confirm every packaged file is a completed upload)
  select count(*) into v_n from bid_package_documents d join bid_package_versions v on v.id = d.package_version_id and v.status = 'FROZEN'
    join document_versions dv on dv.id = d.document_version_id where d.tender_id = p_tender_id and dv.upload_status <> 'UPLOADED';
  perform _vr(v_run, t, 6, 'FILE_FORMATS', 'Correct file formats and sizes', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    'File type and size are checked at upload; ' || v_n || ' packaged file(s) incomplete', 'bid_package_documents');

  -- 7 Naming convention (manual)
  perform _vr(v_run, t, 7, 'NAMING', 'Naming convention, if required', case when _confirmed(p_tender_id, 'NAMING') then 'PASS' else 'WARNING' end, 'WARNING',
    case when _confirmed(p_tender_id, 'NAMING') then 'Confirmed by a user' else 'Confirm file naming matches the tender instructions, or acknowledge if none required' end);

  -- 8 Technical response covers every mandatory criterion
  select array_agg(r.id), count(*) into v_ids, v_n from tender_requirements r
    left join technical_responses tr on tr.requirement_id = r.id
    where r.tender_id = p_tender_id and r.is_mandatory and (tr.id is null or tr.compliance = 'CLARIFICATION_REQUIRED' or coalesce(btrim(tr.response), '') = '');
  perform _vr(v_run, t, 8, 'TECH_COVERAGE', 'Technical response covers every mandatory criterion', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' mandatory requirement(s) without a complete response' else 'All mandatory requirements answered' end, 'tender_requirements', v_ids);

  -- 9 Deviations disclosed and approved
  select array_agg(id), count(*) into v_ids, v_n from technical_responses where tender_id = p_tender_id and compliance in ('PARTIAL','DEVIATE') and deviation_status <> 'APPROVED';
  perform _vr(v_run, t, 9, 'DEVIATIONS', 'Deviations disclosed and approved', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' deviation(s) not approved' else 'No unapproved deviations' end, 'technical_responses', v_ids);

  -- 10 Financial totals match the approved quotation
  select * into v_fb from financial_bid_versions where tender_id = p_tender_id and status = 'FROZEN';
  select current_approved_version_id into v_est from estimates where tender_id = p_tender_id;
  perform _vr(v_run, t, 10, 'FIN_RECONCILE', 'Financial BOQ totals match the approved quotation',
    case when v_fb.id is null or v_fb.estimate_version_id is distinct from v_est or (v_fb.reconciliation_diff <> 0 and v_fb.deviation_status <> 'APPROVED') then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_fb.id is null then 'No frozen financial bid'
         when v_fb.estimate_version_id is distinct from v_est then 'Financial bid is based on an older estimate version'
         when v_fb.reconciliation_diff <> 0 and v_fb.deviation_status <> 'APPROVED' then 'Totals differ from the approved estimate without approved deviation'
         when v_fb.reconciliation_diff <> 0 then 'Totals differ; deviation approved'
         else 'Matches approved estimate' end, 'financial_bid_versions', case when v_fb.id is null then null else array[v_fb.id] end);

  -- 11 Tax consistent
  if v_fb.id is not null then
    select coalesce(sum(tax_amount), 0) into v_tax from financial_bid_items where fb_version_id = v_fb.id;
  end if;
  perform _vr(v_run, t, 11, 'TAX', 'Tax calculations consistent', case when v_fb.id is null then 'FAIL' when v_tax = v_fb.total_tax then 'PASS' else 'FAIL' end, 'BLOCKER',
    case when v_fb.id is null then 'No frozen financial bid' when v_tax = v_fb.total_tax then 'Item taxes sum to the total' else 'Item taxes do not sum to the stored total' end);

  -- 12 Financial format
  perform _vr(v_run, t, 12, 'FIN_FORMAT', 'Financial bid uses the tender format',
    case when v_fb.id is not null and coalesce(btrim(v_fb.price_schedule_format), '') <> '' then 'PASS' else 'FAIL' end, 'BLOCKER',
    coalesce('Format: ' || v_fb.price_schedule_format, 'Price schedule format not recorded'));

  -- 13 EMD evidence
  perform _vr(v_run, t, 13, 'EMD', 'EMD / bid security or exemption evidence',
    case when coalesce(t.emd_amount, 0) = 0 then 'NOT_APPLICABLE'
         when exists (select 1 from tender_checklist_items where tender_id = p_tender_id and category = 'EMD' and status in ('ACCEPTED','WAIVED','NOT_APPLICABLE')) then 'PASS'
         else 'FAIL' end, 'BLOCKER',
    case when coalesce(t.emd_amount, 0) = 0 then 'No EMD specified' else 'Requires an accepted EMD checklist item (proof or exemption)' end);

  -- 14 Tender fee evidence
  perform _vr(v_run, t, 14, 'TENDER_FEE', 'Tender fee evidence',
    case when coalesce(t.tender_fee, 0) = 0 then 'NOT_APPLICABLE'
         when exists (select 1 from tender_checklist_items where tender_id = p_tender_id and category = 'TENDER_FEE' and status in ('ACCEPTED','WAIVED','NOT_APPLICABLE')) then 'PASS'
         else 'FAIL' end, 'BLOCKER',
    case when coalesce(t.tender_fee, 0) = 0 then 'No tender fee specified' else 'Requires an accepted TENDER_FEE checklist item' end);

  -- 15 Bid validity and undertakings
  perform _vr(v_run, t, 15, 'BID_VALIDITY', 'Bid validity and undertakings', case when t.bid_validity_days is null then 'WARNING' else 'PASS' end, 'WARNING',
    case when t.bid_validity_days is null then 'Bid validity not recorded on the tender' else 'Bid validity ' || t.bid_validity_days || ' days; undertakings via checklist' end);

  -- 16 Approvals complete
  select count(*) into v_n from approval_requests where tender_id = p_tender_id and status in ('PENDING','UNDER_REVIEW');
  perform _vr(v_run, t, 16, 'APPROVALS', 'All required approvals complete',
    case when v_est is null or v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_est is null then 'No approved estimate' when v_n > 0 then v_n || ' approval request(s) pending' else 'Approvals complete' end, 'approval_requests');

  -- 17 DSC / portal readiness
  perform _vr(v_run, t, 17, 'PORTAL_DSC', 'Digital signature / portal access ready', case when _confirmed(p_tender_id, 'PORTAL_DSC') then 'PASS' else 'FAIL' end, 'BLOCKER',
    case when _confirmed(p_tender_id, 'PORTAL_DSC') then 'Confirmed' else 'Confirm DSC validity and portal login before submission' end);

  -- 18 Deadline and portal details reconfirmed
  perform _vr(v_run, t, 18, 'DEADLINE', 'Submission deadline and portal details reconfirmed',
    case when t.submission_deadline_at < now() then 'FAIL' when _confirmed(p_tender_id, 'DEADLINE') then 'PASS' else 'FAIL' end, 'BLOCKER',
    case when t.submission_deadline_at < now() then 'Deadline has passed' when _confirmed(p_tender_id, 'DEADLINE') then 'Reconfirmed on the portal' else 'Reconfirm the deadline and portal details' end);

  -- 19 Packages frozen
  -- Required: technical package; financial package unless single-envelope; any package that has files.
  select count(*) into v_n from bid_packages p
  where p.tender_id = p_tender_id
    and not exists (select 1 from bid_package_versions v where v.package_id = p.id and v.status = 'FROZEN')
    and (p.package_type = 'TECHNICAL'
      or (p.package_type = 'FINANCIAL' and t.envelope_mode <> 'SINGLE')
      or exists (select 1 from bid_package_versions v join bid_package_documents d on d.package_version_id = v.id where v.package_id = p.id));
  perform _vr(v_run, t, 19, 'PACKAGES_FROZEN', 'Technical and financial packages frozen', case when v_n > 0 then 'FAIL' else 'PASS' end, 'BLOCKER',
    case when v_n > 0 then v_n || ' package(s) not frozen' else 'All packages frozen' end, 'bid_packages');

  select case when exists (select 1 from validation_results where run_id = v_run and result = 'FAIL') then 'FAIL'
              when exists (select 1 from validation_results where run_id = v_run and result = 'WARNING') then 'WARNINGS'
              else 'PASS' end into v_result;
  update validation_runs set result = v_result where id = v_run;

  if t.overall_status = 'BID_PREPARATION' then
    perform _transition(p_tender_id, 'PRE_SUBMISSION_VALIDATION', 'Validation run', 'VALIDATION', 'validation_runs', v_run);
  end if;
  perform _set_stage(p_tender_id, 'VALIDATION', case v_result when 'FAIL' then 'BLOCKED' else 'IN_PROGRESS' end,
    'Validation ' || v_result, 'validation_runs', v_run);
  if v_result = 'FAIL' then
    perform _notify_tender(p_tender_id, t.manager_id, 'VALIDATION_FAILED', 'Validation failed', t.title, 'val-fail:' || v_run);
  end if;
  return v_run;
end $$;

create or replace function public.acknowledge_validation_warning(p_result_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r validation_results;
begin
  perform require_reason(p_reason);
  select * into r from validation_results where id = p_result_id;
  perform require_tender_permission(r.tender_id, 'validation', 'update');
  if r.result <> 'WARNING' then raise exception 'Only warnings can be acknowledged; failures must be fixed'; end if;
  if not (select is_current from validation_runs where id = r.run_id) then raise exception 'This run is no longer current'; end if;
  update validation_results set resolution_status = 'ACKNOWLEDGED', acknowledged_by = auth.uid(), acknowledged_at = now(), ack_reason = p_reason where id = p_result_id;
end $$;

create or replace function public.set_readiness_confirmation(p_tender_id uuid, p_key text, p_note text, p_confirmed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_tender_permission(p_tender_id, 'validation', 'update');
  if p_confirmed then
    insert into readiness_confirmations (organization_id, tender_id, confirmation_key, note, confirmed_by)
    select organization_id, p_tender_id, p_key, p_note, auth.uid() from tenders where id = p_tender_id
    on conflict (tender_id, confirmation_key) where revoked_at is null do nothing;
  else
    update readiness_confirmations set revoked_at = now() where tender_id = p_tender_id and confirmation_key = p_key and revoked_at is null;
  end if;
  perform write_audit(current_org_id(), p_tender_id, 'readiness_confirmations', p_key, case when p_confirmed then 'confirm' else 'revoke' end, null, jsonb_build_object('note', p_note));
end $$;

create or replace function public.complete_validation(p_tender_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_run validation_runs; v_review uuid; t tenders;
begin
  perform require_tender_permission(p_tender_id, 'validation', 'update');
  select * into t from tenders where id = p_tender_id;
  if t.overall_status <> 'PRE_SUBMISSION_VALIDATION' then raise exception 'Tender is not in validation'; end if;
  select * into v_run from validation_runs where tender_id = p_tender_id and is_current;
  if v_run.id is null then raise exception 'Run validation first'; end if;
  if v_run.result = 'FAIL' then raise exception 'Mandatory validation failures must be fixed and validation rerun' using errcode = '22023'; end if;
  if exists (select 1 from validation_results where run_id = v_run.id and result = 'WARNING' and resolution_status <> 'ACKNOWLEDGED') then
    raise exception 'Acknowledge every warning with a reason' using errcode = '22023';
  end if;
  if v_run.snapshot <> bid_snapshot(p_tender_id) then raise exception 'The bid changed since validation; rerun validation' using errcode = '22023'; end if;

  insert into final_reviews (organization_id, tender_id, validation_run_id, snapshot)
  values (t.organization_id, p_tender_id, v_run.id, v_run.snapshot) returning id into v_review;
  perform _set_stage(p_tender_id, 'VALIDATION', 'COMPLETED', 'Validation ' || v_run.result, 'validation_runs', v_run.id);
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'IN_PROGRESS', 'Final review requested', 'final_reviews', v_review);
  perform _transition(p_tender_id, 'FINAL_REVIEW', 'Validation complete', 'FINAL_REVIEW', 'validation_runs', v_run.id);
  perform notify(ur.user_id, p_tender_id, 'FINAL_REVIEW_REQUESTED', 'Final review requested', t.title, '/tenders/' || p_tender_id || '/final-review', 'fr:' || v_review)
  from user_roles ur join roles r on r.id = ur.role_id and r.key = 'final_reviewer' join profiles p on p.id = ur.user_id and p.organization_id = t.organization_id and p.is_active
  where ur.revoked_at is null;
  return v_review;
end $$;

create or replace function public.return_to_bid_preparation(p_tender_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  perform require_reason(p_reason);
  perform require_tender_permission(p_tender_id, 'validation', 'update');
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('PRE_SUBMISSION_VALIDATION','READY_TO_SUBMIT') then raise exception 'Not allowed in status %', v_status; end if;
  update validation_runs set is_current = false where tender_id = p_tender_id and is_current;
  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = p_reason where tender_id = p_tender_id and is_valid;
  perform _set_stage(p_tender_id, 'VALIDATION', 'NOT_STARTED', p_reason);
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'NOT_STARTED', p_reason);
  perform _set_stage(p_tender_id, 'BID_PREPARATION', 'IN_PROGRESS', p_reason);
  perform _transition(p_tender_id, 'BID_PREPARATION', p_reason, 'BID_PREPARATION');
end $$;

-- ---------- final review ----------
create or replace function public.decide_final_review(p_review_id uuid, p_decision text, p_comment text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r final_reviews; t tenders; v_preparer boolean; v_strict boolean;
begin
  select * into r from final_reviews where id = p_review_id for update;
  perform require_tender_permission(r.tender_id, 'final_review', 'update');
  select * into t from tenders where id = r.tender_id;
  if t.overall_status <> 'FINAL_REVIEW' or r.status <> 'IN_REVIEW' or not r.is_valid then raise exception 'This review is not open'; end if;
  if p_decision not in ('APPROVED_FOR_SUBMISSION','REVISION_REQUIRED','REJECTED') then raise exception 'Invalid decision'; end if;
  if p_decision <> 'APPROVED_FOR_SUBMISSION' then perform require_reason(p_comment); end if;

  if bid_snapshot(r.tender_id) <> r.snapshot then
    update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Bid changed during review' where id = r.id;
    raise exception 'The bid changed after validation; return to bid preparation and revalidate';
  end if;

  -- Independence: reviewer should not have prepared/frozen the packages.
  select exists (select 1 from bid_package_versions where tender_id = r.tender_id and status = 'FROZEN' and frozen_by = auth.uid())
      or exists (select 1 from financial_bid_versions where tender_id = r.tender_id and status = 'FROZEN' and (frozen_by = auth.uid() or created_by = auth.uid()))
    into v_preparer;
  select strict_final_review_independence into v_strict from organizations where id = r.organization_id;
  if v_preparer and v_strict then
    raise exception 'You prepared this package; another reviewer must decide' using errcode = '42501';
  end if;

  update final_reviews set status = p_decision, reviewer_id = auth.uid(), decision_comment = p_comment, decided_at = now(), independence_warning = v_preparer
  where id = r.id;

  case p_decision
    when 'APPROVED_FOR_SUBMISSION' then
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'COMPLETED', coalesce(p_comment, 'Approved for submission'), 'final_reviews', r.id);
      perform _transition(r.tender_id, 'READY_TO_SUBMIT', 'Approved for submission', 'SUBMISSION', 'final_reviews', r.id);
    when 'REVISION_REQUIRED' then
      update validation_runs set is_current = false where tender_id = r.tender_id and is_current;
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'REVISION_REQUIRED', p_comment, 'final_reviews', r.id);
      perform _set_stage(r.tender_id, 'VALIDATION', 'NOT_STARTED', 'Revision required in final review');
      perform _set_stage(r.tender_id, 'BID_PREPARATION', 'REVISION_REQUIRED', p_comment, 'final_reviews', r.id);
      perform _transition(r.tender_id, 'BID_PREPARATION', 'Final review: ' || p_comment, 'BID_PREPARATION', 'final_reviews', r.id);
    when 'REJECTED' then
      perform _set_stage(r.tender_id, 'FINAL_REVIEW', 'REJECTED', p_comment, 'final_reviews', r.id);
      perform _transition(r.tender_id, 'NO_BID', 'Stopped at final review: ' || p_comment, 'FINAL_REVIEW', 'final_reviews', r.id);
  end case;
  perform _notify_tender(r.tender_id, t.manager_id, 'FINAL_REVIEW_DECIDED', 'Final review: ' || lower(replace(p_decision, '_', ' ')), p_comment, 'fr-done:' || r.id);
end $$;

-- Material changes after validation/final review invalidate them and return the tender to bid preparation.
create or replace function public.check_bid_integrity(p_tender_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text; v_snap jsonb;
begin
  select overall_status into v_status from tenders where id = p_tender_id;
  if v_status not in ('PRE_SUBMISSION_VALIDATION','FINAL_REVIEW','READY_TO_SUBMIT') then return; end if;
  select coalesce(
    (select snapshot from final_reviews where tender_id = p_tender_id and is_valid order by created_at desc limit 1),
    (select snapshot from validation_runs where tender_id = p_tender_id and is_current)) into v_snap;
  if v_snap is null or v_snap = bid_snapshot(p_tender_id) then return; end if;
  update validation_runs set is_current = false where tender_id = p_tender_id and is_current;
  update final_reviews set is_valid = false, invalidated_at = now(), invalidated_reason = 'Material change to the bid' where tender_id = p_tender_id and is_valid;
  perform _set_stage(p_tender_id, 'VALIDATION', 'NOT_STARTED', 'Material change to the bid');
  perform _set_stage(p_tender_id, 'FINAL_REVIEW', 'NOT_STARTED', 'Material change to the bid');
  perform _set_stage(p_tender_id, 'BID_PREPARATION', 'IN_PROGRESS', 'Material change to the bid');
  perform _transition(p_tender_id, 'BID_PREPARATION', 'Material change after validation/review — re-review required', 'BID_PREPARATION');
end $$;
revoke execute on function public.check_bid_integrity(uuid) from public, anon, authenticated;

create or replace function public.trg_bid_integrity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform check_bid_integrity(coalesce(new.tender_id, old.tender_id));
  return null;
end $$;
create trigger trg_integrity_packages after update of status on public.bid_package_versions for each row execute function public.trg_bid_integrity();
create trigger trg_integrity_fb after update of status on public.financial_bid_versions for each row execute function public.trg_bid_integrity();
create trigger trg_integrity_checklist after update of status, accepted_version_id on public.tender_checklist_items for each row execute function public.trg_bid_integrity();
create trigger trg_integrity_estimates after update of current_approved_version_id on public.estimates for each row execute function public.trg_bid_integrity();
create trigger trg_integrity_tech after update on public.technical_responses for each row execute function public.trg_bid_integrity();

-- RLS
select public._apply_tender_rls('readiness_confirmations', 'validation', 'r');
select public._apply_tender_rls('validation_runs', 'validation', 'r');
select public._apply_tender_rls('validation_results', 'validation', 'r');
alter table public.final_reviews enable row level security;
create policy final_reviews_select on public.final_reviews for select to authenticated
  using (public.has_tender_permission(tender_id, 'final_review', 'read'));
revoke insert, update, delete on public.final_reviews from anon, authenticated;

select public._attach_audit(t) from unnest(array['validation_runs','validation_results','final_reviews','readiness_confirmations']) t;
