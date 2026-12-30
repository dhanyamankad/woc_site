begin;
-- Lock the active event using the same lock order as registration/admin writes.
select id from public.events where active for update;

create or replace function public.woc_academic_year_from_email(p_email text)
returns text language sql immutable strict set search_path='' as $$
 select case
   when lower(btrim(p_email)) !~ '^[0-9]{9}@dau[.]ac[.]in$' then null
   when substring(btrim(p_email),5,1) <> '0' then 'MASTERS'
   when left(btrim(p_email),4) = '2026' then 'FIRST'
   when left(btrim(p_email),4) = '2025' then 'SECOND'
   when left(btrim(p_email),4) = '2024' then 'THIRD'
   when left(btrim(p_email),4) = '2023' then 'FINAL'
   else null
 end;
$$;
revoke all on function public.woc_academic_year_from_email(text) from public,anon,authenticated;
grant execute on function public.woc_academic_year_from_email(text) to service_role;

-- Also protect admin edits and other participant writes.
create or replace function public.woc_enforce_academic_year()
returns trigger language plpgsql security invoker set search_path='' as $$
declare derived text;
begin
 if exists(select 1 from public.events where id=new.event_id and active) then
   select public.woc_academic_year_from_email(email) into derived
   from public.profiles where id=new.user_id;
   if derived is not null then new.academic_year := derived; end if;
 end if;
 return new;
end;
$$;
revoke all on function public.woc_enforce_academic_year() from public,anon,authenticated;
grant execute on function public.woc_enforce_academic_year() to service_role;
drop trigger if exists woc_enforce_academic_year on public.participants;
create trigger woc_enforce_academic_year
before insert or update of academic_year,user_id,event_id on public.participants
for each row execute function public.woc_enforce_academic_year();

create or replace function public.register_woc(p_user_id uuid,p_full_name text,p_preferences text[],p_academic_year text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 ev public.events%rowtype;
 participant public.participants%rowtype;
 expected_count integer;
 student_email text;
begin
 select * into ev from public.events where active for share;
 if not found or not ev.registration_open then
   raise exception using message='REGISTRATION_CLOSED',errcode='P0001';
 end if;
 select email into student_email from public.profiles where id=p_user_id;
 if student_email is null or lower(student_email) !~ '^[^@]+@dau[.]ac[.]in$' then
   raise exception using message='DOMAIN_NOT_ALLOWED',errcode='42501';
 end if;
 p_academic_year := coalesce(public.woc_academic_year_from_email(student_email),p_academic_year);
 if p_academic_year is null or p_academic_year not in ('FIRST','SECOND','THIRD','FINAL','MASTERS') then
   raise exception using message='INVALID_ACADEMIC_YEAR',errcode='22023';
 end if;
 expected_count := case when p_academic_year='FIRST' then 4 else 3 end;
 if p_full_name is null or char_length(trim(p_full_name)) not between 1 and 120
 or p_preferences is null or cardinality(p_preferences) <> expected_count
 or (select count(distinct x) from unnest(p_preferences) x) <> expected_count
 or not (p_preferences <@ array['python','ai-ml','backend','system-design']::text[])
 or (p_academic_year <> 'FIRST' and 'python'=any(p_preferences))
 or (select count(*) from public.domains where event_id=ev.id and slug=any(p_preferences)) <> expected_count then
   raise exception using message='INVALID_REGISTRATION',errcode='22023';
 end if;
 insert into public.participants(user_id,event_id,full_name,academic_year)
 values(p_user_id,ev.id,trim(p_full_name),p_academic_year) returning * into participant;
 insert into public.domain_preferences(participant_id,event_id,domain_id,preference_rank)
 select participant.id,ev.id,d.id,p.ord::integer from unnest(p_preferences) with ordinality p(slug,ord)
 join public.domains d on d.event_id=ev.id and d.slug=p.slug;
 return jsonb_build_object('id',participant.id,'fullName',participant.full_name,'academicYear',participant.academic_year,
 'applicationStatus',participant.application_status,'currentDomainId',participant.current_domain_id,
 'preferences',to_jsonb(p_preferences),'createdAt',participant.created_at);
end;
$$;
-- Backfill only current-event participants with recognizable IDs.
-- Keep original preferences, track allocations, application status and history.
update public.participants p
set academic_year=public.woc_academic_year_from_email(pr.email),revision=p.revision+1
from public.profiles pr, public.events e
where p.user_id=pr.id and p.event_id=e.id and e.active
and public.woc_academic_year_from_email(pr.email) is not null
and p.academic_year is distinct from public.woc_academic_year_from_email(pr.email);

commit;
