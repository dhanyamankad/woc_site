begin;
alter table public.participants add column academic_year text
 check (academic_year in ('FIRST','SECOND','THIRD','FINAL','MASTERS'));
-- Existing registrations are preserved; their academic year remains unconfirmed.
drop function public.register_woc(uuid,text,text[]);
create function public.register_woc(p_user_id uuid,p_full_name text,p_preferences text[],p_academic_year text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 ev public.events%rowtype;
 participant public.participants%rowtype;
 expected_count integer;
begin
 select * into ev from public.events where active for share;
 if not found or not ev.registration_open then
   raise exception using message='REGISTRATION_CLOSED',errcode='P0001';
 end if;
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
 if not exists(select 1 from public.profiles where id=p_user_id and lower(email) ~ '^[^@]+@dau[.]ac[.]in$') then
   raise exception using message='DOMAIN_NOT_ALLOWED',errcode='42501';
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
revoke all on function public.register_woc(uuid,text,text[],text) from public,anon,authenticated;
grant execute on function public.register_woc(uuid,text,text[],text) to service_role;
commit;
