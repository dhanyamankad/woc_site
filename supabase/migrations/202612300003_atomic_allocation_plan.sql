begin;
-- Commit a reviewed full-event plan with the same event lock used by registration and admin edits.
-- Changes, capacities, audit and notifications are committed together or rolled back together.
create or replace function public.admin_apply_allocation_plan(
 p_admin uuid,p_event uuid,p_expected_participants jsonb,p_expected_domains jsonb,p_capacities jsonb,p_changes jsonb
) returns integer language plpgsql security invoker set search_path='' as $$
declare ev public.events%rowtype; actual_participants jsonb; actual_domains jsonb; n integer;
begin
 if not exists(select 1 from public.user_roles where user_id=p_admin and role='ADMIN') then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 select * into ev from public.events where id=p_event and active for update;
 if not found or ev.registration_open then raise exception 'EVENT_OR_REGISTRATION_CHANGED' using errcode='40001'; end if;

 select coalesce(jsonb_agg(jsonb_build_object(
   'id',p.id,'revision',p.revision,'academicYear',p.academic_year,'status',p.application_status,
   'domainId',p.current_domain_id,'archived',p.archived_at is not null,
   'preferences',coalesce((select jsonb_agg(jsonb_build_array(dp.preference_rank,dp.domain_id) order by dp.preference_rank)
     from public.domain_preferences dp where dp.participant_id=p.id),'[]'::jsonb)
 ) order by p.id),'[]'::jsonb) into actual_participants
 from public.participants p where p.event_id=p_event;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'slug',d.slug,'capacity',d.capacity) order by d.id),'[]'::jsonb)
 into actual_domains from public.domains d where d.event_id=p_event;
 if actual_participants is distinct from p_expected_participants or actual_domains is distinct from p_expected_domains then
   raise exception 'STALE_PLAN' using errcode='40001';
 end if;

 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 500
 or jsonb_typeof(p_capacities) is distinct from 'array' or jsonb_array_length(p_capacities)<>4 then
   raise exception 'INVALID_PLAN' using errcode='22023';
 end if;
 if exists(
   select 1 from jsonb_array_elements(p_changes) x
   left join public.participants p on p.id=(x->>'id')::uuid and p.event_id=p_event
   left join public.domains d on d.id=(x->>'domainId')::uuid and d.event_id=p_event
   where p.id is null or d.id is null or p.archived_at is not null or p.application_status='REJECTED'
     or p.current_domain_id is not null or x->>'status' is distinct from 'APPROVED'
     or (d.slug='python' and p.academic_year is distinct from 'FIRST')
     or not exists(select 1 from public.domain_preferences dp where dp.participant_id=p.id and dp.domain_id=d.id)
 ) then raise exception 'INELIGIBLE_OR_UNRANKED_ALLOCATION' using errcode='22023'; end if;
 if (select count(distinct x->>'id') from jsonb_array_elements(p_capacities) x)<>4
 or exists(select 1 from jsonb_array_elements(p_capacities) x
    left join public.domains d on d.id=(x->>'id')::uuid and d.event_id=p_event
    where d.id is null or (d.slug='python' and x->>'capacity' is not null)
      or (d.slug<>'python' and (x->>'capacity' is null or (x->>'capacity')::int <
        (select count(*) from public.participants p where p.event_id=p_event and p.current_domain_id=d.id and p.archived_at is null and p.application_status='APPROVED'))))
 then raise exception 'INVALID_CAPACITIES' using errcode='22023'; end if;

 perform public.admin_set_capacities(p_admin,p_event,p_capacities);
 n:=public.admin_bulk_participants(p_admin,p_event,p_changes);
 insert into public.admin_activity(actor_id,event_id,action,details)
 values(p_admin,p_event,'PREFERENCE_ROUND_ALLOCATION_APPLIED',jsonb_build_object('updated',n,'capacities',p_capacities));
 return n;
end; $$;
revoke all on function public.admin_apply_allocation_plan(uuid,uuid,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.admin_apply_allocation_plan(uuid,uuid,jsonb,jsonb,jsonb,jsonb) to service_role;
commit;
