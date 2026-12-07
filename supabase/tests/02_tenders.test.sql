begin;
select plan(12);

-- Fixtures: org A (admin, member), org B (admin)
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@a.test'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'member@a.test'),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@b.test');
insert into organizations (id, name) values
  ('00000000-0000-0000-0000-00000000000a', 'Org A'), ('00000000-0000-0000-0000-00000000000b', 'Org B');
insert into profiles (id, organization_id, email, is_admin) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000a', 'admin@a.test', true),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000000a', 'member@a.test', false),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-00000000000b', 'admin@b.test', true);

-- Admin A creates a tender
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
create temp table t_ids as select create_tender(jsonb_build_object(
  'title', 'Road works', 'buyer_name', 'PWD', 'buyer_reference', 'PWD/1', 'category', 'WEB_APP', 'source_type', 'GEM',
  'submission_deadline_at', (now() + interval '10 days')::text, 'manager_id', '00000000-0000-0000-0000-0000000000b1')) as id;
select is((select overall_status from tenders where id = (select id from t_ids)), 'DRAFT', 'new tender is DRAFT');
select is((select count(*)::int from tender_stage_instances where tender_id = (select id from t_ids)), 5, '5 stages created');
select lives_ok($$ select complete_intake((select id from t_ids)) $$, 'intake completes (no required fields)');
select is((select overall_status from tenders where id = (select id from t_ids)), 'FEASIBILITY_REVIEW', 'status FEASIBILITY_REVIEW after intake');
select throws_ok($$ update tenders set submission_deadline_at = now() where id = (select id from t_ids) $$,
  'P0001', null, 'deadline cannot be edited directly after intake');
select lives_ok($$ select extend_deadline((select id from t_ids), 'SUBMISSION', now() + interval '20 days', 'Corrigendum 1', 'Buyer extension') $$,
  'deadline extension through function');
select is((select count(*)::int from tender_deadlines where tender_id = (select id from t_ids)), 1, 'original deadline preserved in history');
select throws_ok($$ select record_feasibility_decision((select id from t_ids), 'NOT_FEASIBLE', null, null) $$,
  '22023', null, 'not feasible requires a reason');
select lives_ok($$ select set_tender_assignments((select id from t_ids), array['00000000-0000-0000-0000-0000000000b2']::uuid[], '{}') $$,
  'admin adds member to the tender');
reset role;

-- Member sees the tender but cannot change it
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is((select count(*)::int from tenders), 1, 'member sees the tender they were added to');
update tenders set title = 'hacked';
select is((select title from tenders limit 1), 'Road works', 'member update affects no rows');
reset role;

-- Org B admin cannot read org A tender
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000b4","role":"authenticated"}';
select is((select count(*)::int from tenders), 0, 'cross-organization read denied');
reset role;

select * from finish();
rollback;
