begin;
select plan(9);

-- Fixtures: org E (admin, member), org F (admin)
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@e.test'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'member@e.test'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@f.test');
insert into organizations (id, name) values
  ('00000000-0000-0000-0000-00000000000e', 'Org E'), ('00000000-0000-0000-0000-00000000000f', 'Org F');
insert into profiles (id, organization_id, email, is_admin) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000e', 'admin@e.test', true),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-00000000000e', 'member@e.test', false),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000f', 'admin@f.test', true);

-- Admin E: tender with an estimate line
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
create temp table t_ids as select create_tender(jsonb_build_object('title', 'To delete', 'manager_id', '00000000-0000-0000-0000-0000000000e2')) as id;
create temp table v_ids as select create_estimate_version((select id from t_ids)) as id;
insert into estimate_items (tender_id, version_id, sort_order, title, total_hours, hourly_rate)
values ((select id from t_ids), (select id from v_ids), 0, 'Build', 100, 1000);
reset role;

-- The quotation is final (locked): delete must still remove it.
select set_config('tenderflow.estimate_engine', 'on', true);
update estimate_versions set status = 'FINAL' where id = (select id from v_ids);
select set_config('tenderflow.estimate_engine', 'off', true);
create temp table t_no as select internal_number as no from tenders where id = (select id from t_ids);
grant select on t_ids, t_no to authenticated;

-- Member (tender manager, not admin) cannot delete
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}';
select throws_ok($$ select delete_tender((select id from t_ids), (select no from t_no), 'cleanup') $$,
  '42501', null, 'member cannot delete a tender');
reset role;

-- Admin of another organization cannot delete it
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select throws_ok($$ select delete_tender((select id from t_ids), (select no from t_no), 'cleanup') $$,
  'P0002', null, 'admin of another organization cannot delete it');
reset role;

-- Admin E
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select throws_ok($$ select delete_tender((select id from t_ids), 'WRONG', 'cleanup') $$,
  '22023', null, 'wrong tender number is refused');
select throws_ok($$ select delete_tender((select id from t_ids), (select no from t_no), '  ') $$,
  null, null, 'a reason is required');
select lives_ok($$ select delete_tender((select id from t_ids), (select no from t_no), 'Duplicate entry') $$,
  'admin deletes the tender, final quotation included');
reset role;

select is((select count(*)::int from tenders where id = (select id from t_ids)), 0, 'tender removed');
select is((select count(*)::int from estimate_versions where tender_id = (select id from t_ids)), 0, 'quotation versions removed');
select is((select count(*)::int from estimate_items where tender_id = (select id from t_ids)), 0, 'estimate lines removed');
select is((select reason from audit_logs where tender_id = (select id from t_ids) and action = 'delete_tender'), 'Duplicate entry',
  'audit log keeps the delete with its reason');

select * from finish();
rollback;
