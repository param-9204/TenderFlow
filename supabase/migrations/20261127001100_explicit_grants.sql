-- Newer Supabase projects do not auto-grant table privileges to API roles. Grant explicitly.
-- RLS (enabled on every table) still decides which rows are visible; writes stay limited to direct-edit tables.

grant usage on schema public to anon, authenticated, service_role;

-- Read: every table and view; RLS filters rows.
grant select on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Server-side (Edge Functions with the secret key).
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Direct writes from the app (RLS + guard triggers enforce rules).
grant insert, update, delete on public.tender_requirements, public.feasibility_conditions, public.risk_register,
  public.tender_checklist_items, public.tasks, public.document_types, public.checklist_templates,
  public.checklist_template_items, public.approval_workflow_templates, public.approval_workflow_steps to authenticated;
grant insert, delete on public.estimate_items, public.estimate_cost_heads, public.bid_package_documents to authenticated;
grant insert on public.comments, public.submission_files to authenticated;

-- Column-level update grants from earlier migrations (tenders, documents, organizations, quotation_terms, estimate_items,
-- estimate_cost_heads, feasibility_section_reviews, technical_responses, financial_bid_*, post_submission_events,
-- tender_handover_records) remain in place.

-- Future tables: read for authenticated, full for service_role. Writes must still be granted per table.
alter default privileges in schema public grant select on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
