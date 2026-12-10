begin;
select plan(6);

-- Fixture: org admin
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@f.test');
insert into organizations (id, name) values ('00000000-0000-0000-0000-00000000000f', 'Org F');
insert into profiles (id, organization_id, email, is_admin) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000f', 'admin@f.test', true);

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';

select create_tender(jsonb_build_object('title', 'With partner', 'third_party_collaboration', true, 'third_party_name', '  Acme Systems  '));
select is((select third_party_name from tenders where title = 'With partner'), 'Acme Systems', 'third-party name stored, trimmed');
select is((select third_party_name from tender_list_v where title = 'With partner'), 'Acme Systems', 'list view exposes third-party name');

select create_tender(jsonb_build_object('title', 'No partner', 'third_party_collaboration', false, 'third_party_name', 'Ignored'));
select is((select third_party_name from tenders where title = 'No partner'), null, 'name dropped when collaboration is no');

update tenders set third_party_name = '   ' where title = 'With partner';
select is((select third_party_name from tenders where title = 'With partner'), null, 'blank name becomes null');

update tenders set third_party_name = 'Acme Systems' where title = 'With partner';
update tenders set third_party_collaboration = false where title = 'With partner';
select is((select third_party_name from tenders where title = 'With partner'), null, 'name cleared when collaboration set to no');

select throws_ok($$ update tenders set third_party_collaboration = true, third_party_name = repeat('x', 201) where title = 'With partner' $$,
  '23514', null, 'name over 200 characters rejected');
reset role;

select * from finish();
rollback;
