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

-- Serialize individual allocation updates with bulk operations using the event row.
create function public.lock_participant_event() returns trigger language plpgsql set search_path='' as $$
begin
 perform 1 from public.events where id=new.event_id for update;
 return new;
end; $$;
-- The batch locks the event before checking capacity. Individual writes use the
-- same lock via their RPC (see replacement below); no participant trigger is installed.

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
drop function public.lock_participant_event();
revoke all on function public.admin_set_capacities(uuid,uuid,jsonb),public.admin_bulk_participants(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_set_capacities(uuid,uuid,jsonb),public.admin_bulk_participants(uuid,uuid,jsonb) to service_role;
commit;
