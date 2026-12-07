begin;
select plan(25);

insert into organizations (id, name) values ('00000000-0000-0000-0000-0000000000f0', 'Gate Org');
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@g.test');
insert into profiles (id, organization_id, email, is_admin)
values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f0', 'admin@g.test', true);

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';

-- Intake: nothing required
create temp table blank as select create_tender('{}'::jsonb) as id;
select is((select title from tenders where id = (select id from blank)), 'Untitled tender', 'blank title stored as Untitled tender');
select ok((select buyer_name is null from tenders where id = (select id from blank)), 'buyer is optional');
select is((select count(*)::int from tender_stage_instances where tender_id = (select id from blank)), 5, 'five stages');

create temp table g as select create_tender(jsonb_build_object('title', 'Gate tender', 'buyer_name', 'Buyer', 'category', 'WEB_APP',
  'source_type', 'EMAIL', 'submission_deadline_at', (now() + interval '30 days')::text, 'manager_id', '00000000-0000-0000-0000-0000000000f1')) as id;

-- Estimation before feasibility: optional title, automatic item number, finalise from Draft
create temp table ev as select create_estimate_version((select id from g)) as id;
select is((select pricing_pct from estimate_versions where id = (select id from ev)), 0::numeric, 'new version has no markup');
insert into estimate_items (tender_id, version_id, role, total_hours, developers, hourly_rate, tax_rate_pct)
values ((select id from g), (select id from ev), 'BACKEND', 10, 2, 100, 18);
select is((select item_no from estimate_items where version_id = (select id from ev)), '1', 'item number assigned');
select lives_ok($$ select finalize_quotation((select id from ev)) $$, 'quotation finalised before feasibility (no terms or assumptions needed)');
select is((select quoted_price from estimate_versions where id = (select id from ev)), 1000.00::numeric, 'quotation = total hours × rate (developers do not multiply cost)');
select is((select hours_per_dev from estimate_items where version_id = (select id from ev)), 5.00::numeric, 'hours per developer calculated');
select is((select overall_status from tenders where id = (select id from g)), 'DRAFT', 'tender stays in draft until feasibility');
select throws_ok($$ update estimate_items set total_hours = 20 where version_id = (select id from ev) $$, '42501', null, 'final quotation is locked');

-- Feasibility: criteria, then yes / no
insert into feasibility_criteria (tender_id, title, status) values ((select id from g), 'Similar projects', 'FEASIBLE');
select is((select created_by from feasibility_criteria where tender_id = (select id from g)), '00000000-0000-0000-0000-0000000000f1'::uuid, 'criterion owner set by server');
select throws_ok($$ select record_feasibility_decision((select id from g), 'NEED_INFO', null, null) $$, '22023', null, 'only yes or no');
select lives_ok($$ select record_feasibility_decision((select id from g), 'FEASIBLE', null, null) $$, 'feasible from draft');
select is((select overall_status from tenders where id = (select id from g)), 'DOCUMENT_PREPARATION', 'final quotation in place: straight to documents');
select throws_ok($$ select record_feasibility_decision((select id from g), 'FEASIBLE', null, null) $$, '22023', null, 'decided once');

-- Documents: submit needs the checklist done
select throws_ok($$ select submit_tender((select id from g)) $$, '22023', null, 'empty checklist cannot be submitted');
insert into tender_checklist_items (tender_id, title, category, is_mandatory) values ((select id from g), 'GST certificate', 'OTHER', true);
select throws_ok($$ select submit_tender((select id from g)) $$, '22023', null, 'open mandatory item blocks submission');
do $$ begin perform mark_checklist_not_applicable(id, 'Exempt') from tender_checklist_items where tender_id = (select id from g); end $$;
select lives_ok($$ select submit_tender((select id from g), 'Filed on portal') $$, 'tender submitted');
select is((select overall_status from tenders where id = (select id from g)), 'SUBMITTED', 'status submitted');
select is((select jsonb_array_length(documents) from tender_submissions where tender_id = (select id from g)), 1, 'submission records the checklist');
select throws_ok($$ insert into tender_checklist_items (tender_id, title, category) values ((select id from g), 'Late', 'OTHER') $$,
  '22023', null, 'checklist is locked after submission');
select throws_ok($$ select * from begin_document_upload((select id from g), null, 'documents', 'OTHER', 'Late file', 'a.pdf', 'application/pdf', 100, 1000) $$,
  '22023', null, 'documents are locked after submission');
select throws_ok($$ insert into feasibility_criteria (tender_id, title) values ((select id from g), 'Late') $$, '22023', null, 'criteria locked after submission');

-- Not feasible stops the tender
select lives_ok($$ select record_feasibility_decision((select id from blank), 'NOT_FEASIBLE', 'No similar work', null) $$, 'not feasible');
select is((select overall_status from tenders where id = (select id from blank)), 'STOPPED', 'not feasible stops the tender');
reset role;

select * from finish();
rollback;
