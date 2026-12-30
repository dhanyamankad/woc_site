# DAU ID-based academic year rollout (WoC 9.0)

Apply `migrations/202612300001_id_based_academic_year.sql` to the production Supabase project after the preceding migrations. It is transactional and can be reapplied safely; it updates only mismatched, recognized IDs for the active event. The API and frontend changes are compatible with the preceding DB schema.

The digit immediately following the four-digit cohort is the programme indicator. Nonzero = MASTERS; zero = undergraduate, keeping the existing 2026 FIRST, 2025 SECOND, 2024 THIRD, 2023 FINAL mapping. Unrecognized emails/cohorts retain the manual selection. Update the undergraduate cohort mapping for a new WoC edition.

Before migration, preview the counts (no personal data):
```sql
select p.academic_year as stored_year,
  case when substring(pr.email,5,1) <> '0' then 'MASTERS'
       when left(pr.email,4)='2026' then 'FIRST'
       when left(pr.email,4)='2025' then 'SECOND'
       when left(pr.email,4)='2024' then 'THIRD'
       when left(pr.email,4)='2023' then 'FINAL' end as expected_year,
  count(*)
from public.participants p
join public.profiles pr on pr.id=p.user_id
join public.events e on e.id=p.event_id and e.active
where lower(pr.email) ~ '^[0-9]{9}@dau[.]ac[.]in$'
group by 1,2 order by 1,2;
```

After migration, verify that the first query returns zero and review any legacy Python allocations or preferences (the migration deliberately preserves these):
```sql
select count(*) as remaining_mismatches
from public.participants p
join public.profiles pr on pr.id=p.user_id
join public.events e on e.id=p.event_id and e.active
where public.woc_academic_year_from_email(pr.email) is not null
and p.academic_year is distinct from public.woc_academic_year_from_email(pr.email);

select count(*) filter (where d.slug='python') as masters_assigned_python,
       count(*) filter (where exists (
           select 1 from public.domain_preferences dp
           join public.domains pd on pd.id=dp.domain_id
           where dp.participant_id=p.id and pd.slug='python'
       )) as masters_with_python_preference
from public.participants p
join public.events e on e.id=p.event_id and e.active
left join public.domains d on d.id=p.current_domain_id
where p.academic_year='MASTERS' and p.archived_at is null;
```

Existing track rankings and assignments are not changed by this classification migration. Bulk allocation already excludes non-first-year participants from new Python allocations. The individual editor retains its existing deliberate eligibility override for assignments; the academic-year field itself is locked for recognized IDs.

Run the unit tests and `backend/tests/academic-year-db.sql` on staging. Do not open production registration for testing.
