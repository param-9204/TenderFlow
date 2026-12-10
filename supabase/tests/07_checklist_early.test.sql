begin;
select plan(5);

-- Fixture: org admin
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@e.test');
insert into organizations (id, name) values ('00000000-0000-0000-0000-00000000000e', 'Org E');
insert into profiles (id, organization_id, email, is_admin) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000e', 'admin@e.test', true);

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';

create temp table d as select create_tender(jsonb_build_object('title', 'Early checklist')) as id;
select is((select overall_status from tenders where id = (select id from d)), 'DRAFT', 'tender starts in draft');

select lives_ok($$ insert into tender_checklist_items (tender_id, title, category, is_mandatory) values ((select id from d), 'GST certificate', 'OTHER', true) $$,
  'checklist item added in draft, before estimation');
select lives_ok($$ update tender_checklist_items set title = 'GST registration certificate' where tender_id = (select id from d) $$,
  'checklist item edited in draft');
select lives_ok($$ select mark_checklist_not_applicable(id, 'Exempt') from tender_checklist_items where tender_id = (select id from d) $$,
  'checklist action allowed in draft');
select throws_ok($$ select submit_tender((select id from d)) $$, '22023', null, 'submitting still needs document preparation');
reset role;

select * from finish();
rollback;
