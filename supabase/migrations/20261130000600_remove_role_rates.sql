-- Remove hourly rates by role (Settings). Estimate lines take the rate typed on the line; blank saves 0.
-- DATA LOSS (permanent): organizations.role_rates (empty in production at the time of writing).
-- estimate_roles() stays: the estimate_items.role check uses it.

alter table public.organizations drop constraint if exists organizations_role_rates_valid;
alter table public.organizations drop column if exists role_rates;
drop function if exists public._valid_role_rates(jsonb);

notify pgrst, 'reload schema';
