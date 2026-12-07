-- Removing an approver step must not be blocked by past approval requests.
-- Requests keep their own copy of step_name and step_order; only the link to the deleted step is cleared.
alter table public.approval_requests drop constraint if exists approval_requests_step_id_fkey;
alter table public.approval_requests add constraint approval_requests_step_id_fkey
  foreign key (step_id) references public.approval_workflow_steps(id) on delete set null;
