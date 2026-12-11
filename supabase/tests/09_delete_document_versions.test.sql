begin;
select plan(11);

-- ---------- fixtures (as postgres) ----------
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin-f@test.local');
select is(
  bootstrap_super_admin('00000000-0000-0000-0000-0000000000f1', 'admin-f@test.local', 'Admin F', 'Test Org F', 'Asia/Kolkata', true),
  'created', 'bootstrap creates admin');

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
create temp table f_tender as
  select create_tender(jsonb_build_object(
    'title', 'Version Tender', 'buyer_name', 'Buyer F', 'category', 'WEB_APP', 'source_type', 'GEM',
    'submission_deadline_at', (now() + interval '10 days')::text, 'manager_id', '00000000-0000-0000-0000-0000000000f1')) as id;
create temp table f_v1 as
  select version_id, document_id from begin_document_upload(
    (select id from f_tender), null, 'documents', 'OTHER', 'Cover letter', 'cover.pdf', 'application/pdf', 100, 10485760);
create temp table f_v2 as
  select version_id from begin_document_upload(
    (select id from f_tender), (select document_id from f_v1), 'documents', 'OTHER', null, 'cover.pdf', 'application/pdf', 100, 10485760);
create temp table f_v3 as
  select version_id from begin_document_upload(
    (select id from f_tender), (select document_id from f_v1), 'documents', 'OTHER', null, 'cover.pdf', 'application/pdf', 100, 10485760);
reset role;

-- Simulate finalized uploads: three uploaded versions, v3 current, v2 accepted on a checklist item.
update document_versions set upload_status = 'UPLOADED', uploaded_at = now()
  where document_id = (select document_id from f_v1);
update documents set current_version_id = (select version_id from f_v3) where id = (select document_id from f_v1);
insert into tender_checklist_items (organization_id, tender_id, title, category, status, document_id, accepted_version_id)
  select t.organization_id, t.id, 'Cover letter', 'OTHER', 'ACCEPTED', (select document_id from f_v1), (select version_id from f_v2)
  from tenders t where t.id = (select id from f_tender);

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';

select throws_ok($$ select delete_document_versions(array[(select version_id from f_v3)]) $$,
  '22023', null, 'the latest version cannot be deleted');
select throws_ok($$ select delete_document_versions(array[(select version_id from f_v2)]) $$,
  '22023', null, 'a version accepted on the checklist cannot be deleted');
select throws_ok($$ select delete_document_versions(array[(select version_id from f_v1), (select version_id from f_v2)]) $$,
  '22023', null, 'all or nothing: a blocked version stops the whole request');
select is((select count(*)::int from document_versions where document_id = (select document_id from f_v1)), 3,
  'nothing was deleted by the failed requests');

select is(delete_document_versions(array[(select version_id from f_v1)], 'Superseded'), 1, 'an older version is deleted');
select is((select count(*)::int from document_versions where document_id = (select document_id from f_v1)), 2,
  'the deleted version is hidden from reads');
select is((select allowed from authorize_document_downloads(array[(select version_id from f_v1)])), false,
  'the deleted version cannot be downloaded');
select is(delete_document_versions(array[(select version_id from f_v1)]), 1, 'deleting it again is a no-op');
reset role;

select ok((select deleted_at is not null and delete_reason = 'Superseded' from document_versions where id = (select version_id from f_v1)),
  'the row is kept with when and why it was deleted');
select ok(exists (select 1 from audit_logs where entity_type = 'document_versions' and entity_id = (select version_id from f_v1)::text and action = 'delete_version'),
  'the deletion is in the audit log');

select * from finish();
rollback;
