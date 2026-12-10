begin;
select plan(17);

-- ---------- fixtures (as postgres) ----------
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin-e@test.local'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'editor@test.local');

select is(
  bootstrap_super_admin('00000000-0000-0000-0000-0000000000e1', 'admin-e@test.local', 'Admin E', 'Test Org E', 'Asia/Kolkata', true),
  'created', 'bootstrap creates admin');

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
create temp table e_tenders as
  select
    create_tender(jsonb_build_object(
      'title', 'Selected Tender', 'buyer_name', 'Buyer A', 'category', 'WEB_APP', 'source_type', 'GEM',
      'submission_deadline_at', (now() + interval '10 days')::text, 'manager_id', '00000000-0000-0000-0000-0000000000e1')) as assigned_id,
    create_tender(jsonb_build_object(
      'title', 'Unselected Tender', 'buyer_name', 'Buyer B', 'category', 'WEB_APP', 'source_type', 'GEM',
      'submission_deadline_at', (now() + interval '10 days')::text, 'manager_id', '00000000-0000-0000-0000-0000000000e1')) as unassigned_id;
reset role;

-- Invite an EDITOR assigned ONLY to assigned_id
select lives_ok($$
  select create_invited_profile(
    '00000000-0000-0000-0000-0000000000e1',
    '00000000-0000-0000-0000-0000000000e2',
    'editor@test.local',
    'Editor User',
    false,
    array[(select assigned_id from e_tenders)],
    'EDITOR'
  )
$$, 'admin invites an editor with selected tender access');

select is((select role from profiles where id = '00000000-0000-0000-0000-0000000000e2'), 'EDITOR', 'invited editor has role EDITOR');
select is((select is_admin from profiles where id = '00000000-0000-0000-0000-0000000000e2'), false, 'invited editor has is_admin false');

-- Create seed rows on the assigned tender as admin to test editor update vs delete
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
insert into feasibility_criteria (tender_id, kind, title, status)
  values ((select assigned_id from e_tenders), 'ELIGIBILITY', 'Seed Criterion', 'FEASIBLE');
insert into tender_checklist_items (tender_id, title, category)
  values ((select assigned_id from e_tenders), 'Seed Checklist Item', 'OTHER');
insert into tender_penalty_terms (tender_id, kind, title)
  values ((select assigned_id from e_tenders), 'PENALTY', 'Seed Penalty');
create temp table e_doc as
  select document_id as id from begin_document_upload(
    (select assigned_id from e_tenders), null, 'documents', 'SOURCE', 'Seed Doc', 'seed.pdf', 'application/pdf', 100, 10485760
  );
reset role;

-- ---------- editor: selected tenders only, write yes, delete/remove no ----------
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}';

select is((select count(*)::int from tenders), 1, 'editor sees only the selected tender');
select ok(get_my_permissions() ? 'feasibility' and get_my_permissions() ? 'estimation' and not (get_my_permissions() ? 'users'),
  'editor has write modules but not admin modules');

-- Cannot create new tenders
select throws_ok($$ select create_tender('{"title":"x","buyer_name":"y","category":"WEB_APP","source_type":"GEM"}') $$,
  '42501', null, 'editor cannot create new tenders');

-- Can write (insert + update) on selected tender
select lives_ok($$
  insert into feasibility_criteria (tender_id, kind, title, status)
  values ((select assigned_id from e_tenders), 'ELIGIBILITY', 'Editor Criterion', 'FEASIBLE')
$$, 'editor can create feasibility criterion on selected tender');

select lives_ok($$
  update tenders set notes = 'Updated by editor' where id = (select assigned_id from e_tenders)
$$, 'editor can update selected tender');

select lives_ok($$
  insert into tender_checklist_items (tender_id, title, category)
  values ((select assigned_id from e_tenders), 'Editor Checklist Item', 'OTHER')
$$, 'editor can create checklist item on selected tender');

-- Cannot write on unselected tender
select throws_ok($$
  insert into feasibility_criteria (tender_id, kind, title, status)
  values ((select unassigned_id from e_tenders), 'ELIGIBILITY', 'Nope', 'FEASIBLE')
$$, '42501', null, 'editor cannot write to unselected tender');

-- Cannot delete/remove anything on selected tender
select is((select count(*) from (delete from feasibility_criteria where tender_id = (select assigned_id from e_tenders) returning id) d)::int, 0,
  'editor delete on feasibility_criteria is blocked by RLS');
select is((select count(*) from (delete from tender_checklist_items where tender_id = (select assigned_id from e_tenders) returning id) d)::int, 0,
  'editor delete on tender_checklist_items is blocked by RLS');
select is((select count(*) from (delete from tender_penalty_terms where tender_id = (select assigned_id from e_tenders) returning id) d)::int, 0,
  'editor delete on tender_penalty_terms is blocked by RLS');

select throws_ok($$ select archive_document((select id from e_doc), 'try remove') $$,
  '42501', null, 'editor cannot archive/remove documents');
select throws_ok($$ select archive_tender((select assigned_id from e_tenders), 'try archive') $$,
  '42501', null, 'editor cannot archive tender');
select throws_ok($$ select delete_tender((select assigned_id from e_tenders), 'nope', 'try delete') $$,
  '42501', null, 'editor cannot delete tender');
reset role;

-- ---------- deactivation immediately revokes permissions ----------
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select lives_ok($$ select set_user_active('00000000-0000-0000-0000-0000000000e2', false, 'left project') $$,
  'admin deactivates editor');
reset role;

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}';
select is(get_my_permissions(), '{}'::jsonb, 'deactivated user gets empty permissions');
select is((select count(*)::int from tenders), 0, 'deactivated user sees zero tenders');
reset role;

select * from finish();
rollback;
