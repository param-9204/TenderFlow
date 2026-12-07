-- Feasibility criteria come in two lists on the Feasibility tab:
--   ELIGIBILITY = "Tender criteria" (what the tender requires)
--   SCORE       = "Score criteria"  (how the tender is scored)
-- Existing rows become ELIGIBILITY. The kind is set on insert only; it is not updatable.

alter table public.feasibility_criteria
  add column if not exists kind text not null default 'ELIGIBILITY';

alter table public.feasibility_criteria drop constraint if exists feasibility_criteria_kind_check;
alter table public.feasibility_criteria
  add constraint feasibility_criteria_kind_check check (kind in ('ELIGIBILITY','SCORE'));

drop index if exists public.idx_feasibility_criteria_tender;
create index if not exists idx_feasibility_criteria_tender
  on public.feasibility_criteria (tender_id, kind, sort_order, created_at);

-- Column grants: allow kind on insert; update grants stay as before (kind excluded).
grant insert (tender_id, kind, title, description, status, sort_order) on public.feasibility_criteria to authenticated;
