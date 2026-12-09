begin;
select plan(16);

-- Fixture: org A admin
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@d.test');
insert into organizations (id, name) values ('00000000-0000-0000-0000-00000000000d', 'Org D');
insert into profiles (id, organization_id, email, is_admin) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000d', 'admin@d.test', true);

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';

-- Tender categories and third-party collaboration
create temp table t_ids as select create_tender(jsonb_build_object(
  'title', 'HRMS', 'categories', jsonb_build_array('MOBILE_APP', 'WEB_APP', 'MOBILE_APP'), 'third_party_collaboration', true)) as id;
select is((select categories from tenders where id = (select id from t_ids)), array['MOBILE_APP','WEB_APP'], 'several categories, duplicates removed');
select is((select category from tenders where id = (select id from t_ids)), 'MOBILE_APP', 'category is the first of categories');
select is((select third_party_collaboration from tenders where id = (select id from t_ids)), true, 'third-party collaboration stored');

insert into t_ids select create_tender(jsonb_build_object('title', 'Old client', 'category', 'CONSULTING'));
select is((select categories from tenders where title = 'Old client'), array['CONSULTING'], 'a single category is still accepted');
select is((select third_party_collaboration from tenders where title = 'Old client'), false, 'third-party collaboration defaults to no');

update tenders set categories = '{}' where title = 'Old client';
select is((select categories from tenders where title = 'Old client'), array['OTHER'], 'no category selected becomes Other');
select throws_ok($$ update tenders set categories = array['NOT_A_CATEGORY'] where title = 'HRMS' $$,
  '23514', null, 'unknown category rejected');
select is((select categories from tender_list_v where title = 'HRMS'), array['MOBILE_APP','WEB_APP'], 'list view exposes categories');

-- Estimate lines by category
create temp table v_ids as select create_estimate_version((select id from t_ids where id = (select id from tenders where title = 'HRMS'))) as id;
insert into estimate_items (tender_id, version_id, sort_order, title, line_category, total_hours, hourly_rate, overhead_pct, tax_rate_pct)
values ((select id from tenders where title = 'HRMS'), (select id from v_ids), 0, 'Build', 'DEVELOPMENT', 1400, 2500, 10, 18);
select is((select direct_amount from estimate_items where title = 'Build'), 3500000.00::numeric, 'development: hours × rate');

insert into estimate_items (tender_id, version_id, sort_order, title, line_category, total_hours, hourly_rate, fixed_amount, yearwise_amount, overhead_pct, tax_rate_pct)
values ((select id from tenders where title = 'HRMS'), (select id from v_ids), 1, 'Deployment', 'OTHER', 10, 1000, 60000, 20000, 5, 18);
select is((select direct_amount from estimate_items where title = 'Deployment'), 60000.00::numeric, 'other: direct amount is priced; hours, rate and year-wise amount are not');
select is((select yearwise_amount from estimate_items where title = 'Deployment'), 20000.00::numeric, 'other: year-wise amount kept for reference');
select ok((select overhead_amount = 0 and tax_rate_pct = 0 from estimate_items where title = 'Deployment'), 'other: no overhead and no tax');

insert into estimate_items (tender_id, version_id, sort_order, title, line_category, contract_years, yearly_rate)
values ((select id from tenders where title = 'HRMS'), (select id from v_ids), 2, 'AMC', 'AMC', 3, 200000);
select is((select direct_amount from estimate_items where title = 'AMC'), 600000.00::numeric, 'AMC: total rate = yearly rate × contract years');
insert into estimate_items (tender_id, version_id, sort_order, title, line_category, yearly_rate)
values ((select id from tenders where title = 'HRMS'), (select id from v_ids), 3, 'AMC no years', 'AMC', 50000);
select is((select contract_years from estimate_items where title = 'AMC no years'), 1::smallint, 'AMC: blank contract years become 1');

update estimate_items set line_category = 'DEVELOPMENT' where title = 'Deployment';
select is((select fixed_amount from estimate_items where title = 'Deployment'), 0.00::numeric, 'leaving Other clears the fixed amount');

select is((select direct_cost from recalculate_estimate_version((select id from v_ids))), 4150000.00::numeric, 'version totals include every category');
reset role;

select * from finish();
rollback;
