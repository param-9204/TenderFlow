begin;
select plan(14);

-- ---------- fixtures (as postgres) ----------
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'member@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'invited@test.local');

select is(
  bootstrap_super_admin('00000000-0000-0000-0000-0000000000a1', 'admin@test.local', 'Admin', 'Test Org', 'Asia/Kolkata', true),
  'created', 'bootstrap creates the first admin');
select is(
  bootstrap_super_admin('00000000-0000-0000-0000-0000000000a1', 'admin@test.local', 'Admin', 'Test Org', 'Asia/Kolkata', false),
  'already_exists', 'bootstrap is idempotent');
select ok((select is_admin from profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'bootstrapped user is admin');

insert into profiles (id, organization_id, email, full_name)
values ('00000000-0000-0000-0000-0000000000a2', (select id from organizations), 'member@test.local', 'Member');

-- ---------- admin ----------
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select ok(get_my_permissions() ? 'estimation' and get_my_permissions() ? 'users', 'admin holds every module');
select throws_ok($$ select set_user_admin('00000000-0000-0000-0000-0000000000a1', false, 'test') $$,
  '42501', null, 'admin cannot change own access');
create temp table t_ids as select create_tender(jsonb_build_object(
  'title', 'Access tender', 'buyer_name', 'Buyer', 'category', 'WEB_APP', 'source_type', 'GEM',
  'submission_deadline_at', (now() + interval '10 days')::text, 'manager_id', '00000000-0000-0000-0000-0000000000a1')) as id;
reset role;

-- ---------- member: read-only, assigned tenders only ----------
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(get_my_permissions(), '{"tenders":["read"],"checklist":["read"],"dashboard":["read"],"documents":["read"]}'::jsonb,
  'member gets read on tenders, checklist, documents, dashboard');
select is((select count(*)::int from tenders), 0, 'member does not see unassigned tenders');
select throws_ok($$ select set_user_admin('00000000-0000-0000-0000-0000000000a2', true, 'self') $$,
  '42501', null, 'member cannot make themself admin');
reset role;

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$ select set_user_tenders('00000000-0000-0000-0000-0000000000a2', array[(select id from t_ids)]) $$,
  'admin adds member to a tender');
reset role;

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from tenders), 1, 'member sees the assigned tender');
select is((select count(*)::int from feasibility_forms), 0, 'member cannot read feasibility');
select throws_ok($$ select create_tender('{"title":"x","buyer_name":"y","category":"WEB_APP","source_type":"GEM"}') $$,
  '42501', null, 'member cannot create tenders');
reset role;

-- ---------- invite (service role path) ----------
select lives_ok($$ select create_invited_profile('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3',
  'invited@test.local', 'Invited', false, array[(select id from t_ids)]) $$, 'admin invites a member with tender access');
select is((select count(*)::int from tender_assignments where user_id = '00000000-0000-0000-0000-0000000000a3' and removed_at is null), 1,
  'invited member is added to the chosen tender');

select * from finish();
rollback;
