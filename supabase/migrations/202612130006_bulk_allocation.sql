begin;
alter table public.domains add column capacity integer check(capacity >= 0);

create function public.admin_set_capacities(p_admin uuid,p_event uuid,p_capacities jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare item jsonb; d uuid; cap integer;
begin
 if not exists(select 1 from public.user_roles where user_id=p_admin and role='ADMIN') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 perform 1 from public.events where id=p_event and active for update;
 if not found then raise exception 'EVENT_CHANGED' using errcode='40001'; end if;
 if jsonb_typeof(p_capacities)<>'array' or jsonb_array_length(p_capacities) not between 1 and 4 then raise exception 'INVALID_CAPACITIES' using errcode='22023'; end if;
 for item in select value from jsonb_array_elements(p_capacities) loop
 d:=(item->>'id')::uuid; cap:=(item->>'capacity')::integer;
 update public.domains set capacity=cap where id=d and event_id=p_event;
 if not found then raise exception 'INVALID_TRACK' using errcode='22023'; end if;
 end loop;
end; $$;

create or replace function public.admin_update_participant(p_admin uuid,p_id uuid,p_revision integer,p_name text,p_year text,p_status text,p_domain uuid,p_preferences uuid[],p_archive boolean)
returns jsonb language plpgsql security invoker set search_path='' as $participant_update$
declare old_p public.participants%rowtype; new_p public.participants%rowtype; old_prefs jsonb; new_prefs jsonb; domain_name text;
begin
 if not exists(select 1 from public.user_roles where user_id=p_admin and role='ADMIN') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 perform 1 from public.events where active for update;
 select p.* into old_p from public.participants p join public.events e on e.id=p.event_id where p.id=p_id and e.active for update of p;
 if not found then raise exception 'PARTICIPANT_NOT_FOUND' using errcode='P0002'; end if;
 if old_p.revision<>p_revision then raise exception 'STALE_REVISION' using errcode='40001'; end if;
 if p_name is null or char_length(trim(p_name)) not between 1 and 120 or p_year is null or p_year not in ('FIRST','SECOND','THIRD','FINAL','MASTERS') or p_status is null or p_status not in ('PENDING','APPROVED','REJECTED') or p_archive is null then raise exception 'INVALID_DETAILS' using errcode='22023'; end if;
 if p_preferences is null or cardinality(p_preferences) not between 3 and 4 or (select count(distinct x) from unnest(p_preferences) x)<>cardinality(p_preferences) or (select count(*) from public.domains where event_id=old_p.event_id and id=any(p_preferences))<>cardinality(p_preferences) then raise exception 'INVALID_PREFERENCES' using errcode='22023'; end if;
 if p_domain is not null and (p_status<>'APPROVED' or p_archive or not exists(select 1 from public.domains where event_id=old_p.event_id and id=p_domain)) then raise exception 'INVALID_ALLOCATION' using errcode='22023'; end if;
 select coalesce(jsonb_agg(domain_id order by preference_rank),'[]'::jsonb) into old_prefs from public.domain_preferences where participant_id=p_id;
 update public.participants set full_name=trim(p_name),academic_year=p_year,application_status=p_status,current_domain_id=p_domain,
 archived_at=case when p_archive then coalesce(old_p.archived_at,now()) else null end,revision=revision+1 where id=p_id returning * into new_p;
 delete from public.domain_preferences where participant_id=p_id;
 insert into public.domain_preferences(participant_id,event_id,domain_id,preference_rank)
 select p_id,old_p.event_id,x.id,x.ord::integer from unnest(p_preferences) with ordinality x(id,ord);
 new_prefs=to_jsonb(p_preferences);
 insert into public.participant_audit(participant_id,admin_id,before_state,after_state) values(p_id,p_admin,to_jsonb(old_p)||jsonb_build_object('preferences',old_prefs),to_jsonb(new_p)||jsonb_build_object('preferences',new_prefs));
 if old_p.current_domain_id is distinct from new_p.current_domain_id then
 select name into domain_name from public.domains where id=new_p.current_domain_id;
 insert into public.participant_notifications(participant_id,message) values(p_id,case when domain_name is null then 'Your track allocation has been removed. Check Mission Control for updates.' else 'Your assigned track is now '||domain_name||'. Visit your Knowledge Vault for updated resources.' end);
 end if;
 return to_jsonb(new_p);
end; $participant_update$;

create function public.admin_bulk_participants(p_admin uuid,p_event uuid,p_changes jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare item jsonb; old_p public.participants%rowtype; new_p public.participants%rowtype;
 target uuid; new_status text; d public.domains%rowtype; used integer; n integer:=0; pref jsonb;
begin
 if not exists(select 1 from public.user_roles where user_id=p_admin and role='ADMIN') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 perform 1 from public.events where id=p_event and active for update;
 if not found then raise exception 'EVENT_CHANGED' using errcode='40001'; end if;
 if jsonb_typeof(p_changes)<>'array' or jsonb_array_length(p_changes) not between 1 and 500 then raise exception 'INVALID_BATCH' using errcode='22023'; end if;
 if (select count(distinct value->>'id') from jsonb_array_elements(p_changes))<>jsonb_array_length(p_changes) then raise exception 'DUPLICATE_PARTICIPANT' using errcode='22023'; end if;
 for item in select value from jsonb_array_elements(p_changes) order by value->>'id' loop
 select * into old_p from public.participants where id=(item->>'id')::uuid and event_id=p_event for update;
 if not found or old_p.archived_at is not null or old_p.revision is distinct from (item->>'revision')::integer then raise exception 'STALE_PARTICIPANT' using errcode='40001'; end if;
 new_status:=item->>'status';
 target:=(item->>'domainId')::uuid;
 if new_status is null or new_status not in ('APPROVED','REJECTED','PENDING') or (target is not null and new_status<>'APPROVED') then raise exception 'INVALID_STATUS' using errcode='22023'; end if;
 if old_p.current_domain_id is not null and target is distinct from old_p.current_domain_id then raise exception 'USE_INDIVIDUAL_EDITOR_FOR_REALLOCATION' using errcode='22023'; end if;
 if target is not null then
 select * into d from public.domains where id=target and event_id=p_event;
 if not found then raise exception 'INVALID_TRACK' using errcode='22023'; end if;
 if target is distinct from old_p.current_domain_id then
 if d.slug='python' and old_p.academic_year is distinct from 'FIRST' then raise exception 'PYTHON_INELIGIBLE' using errcode='22023'; end if;
 select count(*) into used from public.participants where event_id=p_event and archived_at is null and application_status='APPROVED' and current_domain_id=target;
 if d.capacity is not null and used>=d.capacity then raise exception 'TRACK_FULL' using errcode='40001'; end if;
 end if;
 end if;
 select coalesce(jsonb_agg(domain_id order by preference_rank),'[]'::jsonb) into pref from public.domain_preferences where participant_id=old_p.id;
 update public.participants set application_status=new_status,current_domain_id=target,revision=revision+1 where id=old_p.id returning * into new_p;
 insert into public.participant_audit(participant_id,admin_id,before_state,after_state) values(old_p.id,p_admin,to_jsonb(old_p)||jsonb_build_object('preferences',pref),to_jsonb(new_p)||jsonb_build_object('preferences',pref));
 if target is distinct from old_p.current_domain_id then insert into public.participant_notifications(participant_id,message) values(old_p.id,'Your assigned track is now '||d.name||'. Visit your Knowledge Vault for updated resources.'); end if;
 n:=n+1;
 end loop;
 return n;
end; $$;
revoke all on function public.admin_set_capacities(uuid,uuid,jsonb),public.admin_bulk_participants(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_set_capacities(uuid,uuid,jsonb),public.admin_bulk_participants(uuid,uuid,jsonb) to service_role;
commit;
