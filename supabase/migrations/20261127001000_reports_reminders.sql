-- Phase 10: dashboard + report functions (security invoker: RLS applies), daily reminders, scheduling.

create or replace function public.dashboard_summary() returns jsonb
language sql stable security invoker set search_path = public as $$
  with t as (select * from tenders where archived_at is null),
  active as (select * from t where overall_status not in ('AWARDED','NOT_AWARDED','NO_BID','CANCELLED','CLOSED'))
  select jsonb_build_object(
    'active', (select count(*) from active),
    'new_received', (select count(*) from t where overall_status in ('DRAFT','RECEIVED')),
    'feasibility', (select count(*) from t where overall_status = 'FEASIBILITY_REVIEW'),
    'pending_approval', (select count(*) from approval_requests where status in ('PENDING','UNDER_REVIEW')),
    'estimating', (select count(*) from t where overall_status = 'ESTIMATION_IN_PROGRESS'),
    'documents_pending', (select count(*) from tender_checklist_items c join active a on a.id = c.tender_id
                          where c.is_mandatory and c.status not in ('ACCEPTED','NOT_APPLICABLE','WAIVED')),
    'ready_to_submit', (select count(*) from t where overall_status = 'READY_TO_SUBMIT'),
    'submitted', (select count(*) from t where overall_status in ('SUBMITTED','POST_SUBMISSION_TRACKING')),
    'awarded', (select count(*) from t where overall_status = 'AWARDED' or (overall_status = 'CLOSED' and exists (select 1 from tender_outcomes o where o.tender_id = t.id and o.is_current and o.outcome = 'AWARDED'))),
    'lost_or_no_bid', (select count(*) from t where overall_status in ('NOT_AWARDED','NO_BID')),
    'blocked', (select count(distinct s.tender_id) from tender_stage_instances s join active a on a.id = s.tender_id where s.status = 'BLOCKED'),
    'overdue_tasks', (select count(*) from tasks where status in ('TODO','IN_PROGRESS','WAITING') and due_date < current_date),
    'on_hold', (select count(*) from t where overall_status = 'ON_HOLD')
  )
$$;

create or replace function public.report_pipeline()
returns table (overall_status text, tenders bigint, total_value numeric)
language sql stable security invoker set search_path = public as $$
  select overall_status, count(*), coalesce(sum(estimated_value), 0) from tenders where archived_at is null group by overall_status
$$;

create or replace function public.report_pipeline_by_stage()
returns table (current_stage text, tenders bigint)
language sql stable security invoker set search_path = public as $$
  select current_stage, count(*) from tenders
  where archived_at is null and overall_status not in ('AWARDED','NOT_AWARDED','NO_BID','CANCELLED','CLOSED')
  group by current_stage
$$;

create or replace function public.report_stage_ageing()
returns table (stage_key text, open_count bigint, avg_days numeric, max_days numeric)
language sql stable security invoker set search_path = public as $$
  select s.stage_key, count(*), round(avg(extract(epoch from now() - s.started_at) / 86400)::numeric, 1),
    round(max(extract(epoch from now() - s.started_at) / 86400)::numeric, 1)
  from tender_stage_instances s join tenders t on t.id = s.tender_id and t.archived_at is null
  where s.started_at is not null and s.completed_at is null and s.status not in ('NOT_STARTED')
  group by s.stage_key
$$;

create or replace function public.report_approval_turnaround()
returns table (approval_type text, decided bigint, avg_hours numeric, overdue_open bigint)
language sql stable security invoker set search_path = public as $$
  select approval_type,
    count(*) filter (where decided_at is not null),
    round(avg(extract(epoch from decided_at - submitted_at) / 3600) filter (where decided_at is not null)::numeric, 1),
    count(*) filter (where status in ('PENDING','UNDER_REVIEW') and due_date < current_date)
  from approval_requests group by approval_type
$$;

create or replace function public.report_no_bid_reasons()
returns table (tender_id uuid, internal_number text, title text, stage text, reason text, decided_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select h.tender_id, t.internal_number, t.title, h.stage_key, h.reason, h.created_at
  from tender_status_history h join tenders t on t.id = h.tender_id
  where h.scope = 'OVERALL' and h.to_status = 'NO_BID'
  order by h.created_at desc
$$;

create or replace function public.report_submissions()
returns table (status text, attempts bigint)
language sql stable security invoker set search_path = public as $$
  select status, count(*) from submission_attempts group by status
$$;

create or replace function public.report_outcomes()
returns table (outcome text, tenders bigint, final_value numeric)
language sql stable security invoker set search_path = public as $$
  select outcome, count(*), coalesce(sum(final_price), 0) from tender_outcomes where is_current group by outcome
$$;

-- Needs estimation:read (RLS on estimate tables applies).
create or replace function public.report_estimate_vs_quote()
returns table (tender_id uuid, internal_number text, title text, currency text, tender_value numeric, total_cost numeric, quoted_price numeric, profit numeric, margin_pct numeric)
language sql stable security invoker set search_path = public as $$
  select t.id, t.internal_number, t.title, t.currency, t.estimated_value, ev.total_cost, ev.quoted_price, ev.profit,
    case when ev.quoted_price = 0 then 0 else round(ev.profit / ev.quoted_price * 100, 2) end
  from estimates e
  join estimate_versions ev on ev.id = e.current_approved_version_id
  join tenders t on t.id = e.tender_id
  order by t.created_at desc
$$;

create or replace function public.report_workload()
returns table (assignee_id uuid, open_tasks bigint, overdue bigint, due_7_days bigint)
language sql stable security invoker set search_path = public as $$
  select assignee_id, count(*), count(*) filter (where due_date < current_date),
    count(*) filter (where due_date between current_date and current_date + 7)
  from tasks where status in ('TODO','IN_PROGRESS','WAITING') and assignee_id is not null group by assignee_id
$$;

-- ---------- daily reminders (service role / pg_cron) ----------
create or replace function public.run_daily_reminders() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_expired int;
begin
  -- Submission deadline in 3 days / 1 day
  for r in
    select t.*, (t.submission_deadline_at at time zone t.timezone)::date - (now() at time zone t.timezone)::date as d
    from tenders t
    where t.archived_at is null and t.submission_deadline_at > now()
      and t.overall_status not in ('SUBMITTED','POST_SUBMISSION_TRACKING','AWARDED','NOT_AWARDED','NO_BID','CANCELLED','CLOSED')
      and (t.submission_deadline_at at time zone t.timezone)::date - (now() at time zone t.timezone)::date in (1, 3, 7)
  loop
    perform notify(u, r.id, 'DEADLINE_APPROACHING', 'Submission deadline in ' || r.d || ' day(s)', r.title, '/tenders/' || r.id, 'deadline:' || r.id || ':' || r.d)
    from (select r.manager_id as u union select user_id from tender_assignments where tender_id = r.id and removed_at is null and user_id is not null) x where u is not null;
    v_n := v_n + 1;
  end loop;

  -- Clarification deadline in 2 days
  for r in select * from tenders where archived_at is null and clarification_deadline_at between now() and now() + interval '2 days' loop
    perform notify(r.manager_id, r.id, 'CLARIFICATION_DEADLINE', 'Clarification deadline approaching', r.title, '/tenders/' || r.id, 'clar:' || r.id || ':' || r.clarification_deadline_at::date);
  end loop;

  -- Tasks due today / overdue
  for r in select * from tasks where status in ('TODO','IN_PROGRESS','WAITING') and assignee_id is not null and due_date <= current_date loop
    perform notify(r.assignee_id, r.tender_id, case when r.due_date < current_date then 'TASK_OVERDUE' else 'TASK_DUE' end,
      case when r.due_date < current_date then 'Task overdue: ' else 'Task due today: ' end || r.title, null, '/tasks', 'task-due:' || r.id || ':' || current_date);
  end loop;

  -- Approvals overdue
  for r in select * from approval_requests where status in ('PENDING','UNDER_REVIEW') and due_date < current_date loop
    if r.approver_id is not null then
      perform notify(r.approver_id, r.tender_id, 'APPROVAL_OVERDUE', 'Approval overdue: ' || r.step_name, null, '/approvals', 'appr-overdue:' || r.id || ':' || current_date);
    end if;
    perform notify(r.requested_by, r.tender_id, 'APPROVAL_OVERDUE', 'Your approval request is overdue: ' || r.step_name, null, '/tenders/' || r.tender_id || '/approvals', 'appr-overdue-req:' || r.id || ':' || current_date);
  end loop;

  -- Hold review date reached
  for r in select * from tenders where overall_status = 'ON_HOLD' and hold_review_date <= current_date loop
    perform notify(r.hold_owner_id, r.id, 'HOLD_REVIEW_DUE', 'Hold review due', r.title, '/tenders/' || r.id, 'hold:' || r.id || ':' || r.hold_review_date);
  end loop;

  -- Post-submission follow-ups due
  for r in select * from post_submission_events where status = 'OPEN' and owner_id is not null and due_date <= current_date + 1 loop
    perform notify(r.owner_id, r.tender_id, 'FOLLOW_UP_DUE', 'Follow-up due: ' || r.follow_up, null, '/tenders/' || r.tender_id || '/post-submission', 'fu:' || r.id || ':' || current_date);
  end loop;

  v_expired := flag_expired_documents();
  return jsonb_build_object('deadline_tenders', v_n, 'expired_documents', v_expired);
end $$;
revoke execute on function public.run_daily_reminders() from public, anon, authenticated;
grant execute on function public.run_daily_reminders() to service_role;

-- Schedule if pg_cron is available (enable it under Database → Extensions on hosted projects).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('tenderflow-daily-reminders', '30 1 * * *', 'select public.run_daily_reminders()');
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;

-- Report data is limited by RLS; the Reports screen additionally requires reports:read.
grant execute on function public.dashboard_summary(), public.report_pipeline(), public.report_pipeline_by_stage(), public.report_stage_ageing(),
  public.report_approval_turnaround(), public.report_no_bid_reasons(), public.report_submissions(), public.report_outcomes(),
  public.report_estimate_vs_quote(), public.report_workload() to authenticated;
revoke execute on function public.dashboard_summary(), public.report_pipeline(), public.report_pipeline_by_stage(), public.report_stage_ageing(),
  public.report_approval_turnaround(), public.report_no_bid_reasons(), public.report_submissions(), public.report_outcomes(),
  public.report_estimate_vs_quote(), public.report_workload() from anon;
