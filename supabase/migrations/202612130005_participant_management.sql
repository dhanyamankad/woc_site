begin;
alter table public.participants add column archived_at timestamptz, add column revision integer not null default 0;
create table public.participant_notes (
 id uuid primary key default gen_random_uuid(), participant_id uuid not null references public.participants(id),
 admin_id uuid not null references public.profiles(id), body text not null check(char_length(trim(body)) between 1 and 4000),
 created_at timestamptz not null default now()
);
create table public.participant_audit (
 id uuid primary key default gen_random_uuid(), participant_id uuid not null references public.participants(id),
 admin_id uuid not null references public.profiles(id), before_state jsonb not null, after_state jsonb not null,
 created_at timestamptz not null default now()
);
create table public.participant_notifications (
 id uuid primary key default gen_random_uuid(), participant_id uuid not null references public.participants(id),
 message text not null, created_at timestamptz not null default now(), read_at timestamptz
);
alter table public.participant_notes enable row level security;
alter table public.participant_audit enable row level security;
alter table public.participant_notifications enable row level security;
revoke all on public.participant_notes,public.participant_audit,public.participant_notifications from public,anon,authenticated;
grant select,insert,update on public.participant_notes,public.participant_audit,public.participant_notifications to service_role;
create function public.admin_update_participant(p_admin uuid,p_id uuid,p_revision integer,p_name text,p_year text,p_status text,p_domain uuid,p_preferences uuid[],p_archive boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare old_p public.participants%rowtype; new_p public.participants%rowtype; old_prefs jsonb; new_prefs jsonb; domain_name text;
begin
 if not exists(select 1 from public.user_roles where user_id=p_admin and role='ADMIN') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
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
end; $$;
revoke all on function public.admin_update_participant(uuid,uuid,integer,text,text,text,uuid,uuid[],boolean) from public,anon,authenticated;
grant execute on function public.admin_update_participant(uuid,uuid,integer,text,text,text,uuid,uuid[],boolean) to service_role;
commit;
