\set ON_ERROR_STOP on
-- Run only against a disposable/staging DB with all migrations applied.
begin;
insert into auth.users(id) values
('21000000-0000-0000-0000-000000000001'),
('21000000-0000-0000-0000-000000000002'),
('21000000-0000-0000-0000-000000000003');
insert into public.profiles(id,full_name,email) values
('21000000-0000-0000-0000-000000000001','Test Master','202619999@dau.ac.in'),
('21000000-0000-0000-0000-000000000002','Test First Year','202639999@dau.ac.in'),
('21000000-0000-0000-0000-000000000003','Test Unknown Programme','202629999@dau.ac.in');
set local role service_role;
do $test$
declare
  master_id uuid := '21000000-0000-0000-0000-000000000001';
  first_id uuid := '21000000-0000-0000-0000-000000000002';
  result jsonb;
begin
  assert public.woc_academic_year_from_email('202632106@dau.ac.in') = 'FIRST';
  assert public.woc_academic_year_from_email('202612106@dau.ac.in') = 'MASTERS';
  assert public.woc_academic_year_from_email('202622106@dau.ac.in') is null;
  assert public.woc_academic_year_from_email('202532106@dau.ac.in') = 'SECOND';
  assert public.woc_academic_year_from_email('202602106@dau.ac.in') = 'FIRST';
  assert public.woc_academic_year_from_email('202501042@dau.ac.in') = 'SECOND';
  assert public.woc_academic_year_from_email('staff@dau.ac.in') is null;
  update public.events set registration_open=true where active;
  begin
    perform public.register_woc('21000000-0000-0000-0000-000000000003','Test Unknown Programme',array['ai-ml','backend','system-design'],'MASTERS');
    raise exception 'Expected manual review';
  exception when sqlstate '22023' then
    assert sqlerrm='ACADEMIC_YEAR_REVIEW_REQUIRED';
  end;
  begin
    perform public.register_woc(master_id,'Test Master',array['python','ai-ml','backend','system-design'],'FIRST');
    raise exception 'Expected invalid preferences';
  exception when sqlstate '22023' then null;
  end;
  result := public.register_woc(master_id,'Test Master',array['ai-ml','backend','system-design'],'FIRST');
  assert result->>'academicYear' = 'MASTERS';
  result := public.register_woc(first_id,'Test First Year',array['python','ai-ml','backend','system-design'],'MASTERS');
  assert result->>'academicYear' = 'FIRST';
  update public.participants set academic_year='FIRST' where user_id=master_id;
  assert (select academic_year from public.participants where user_id=master_id) = 'MASTERS';
end;
$test$;
rollback;
