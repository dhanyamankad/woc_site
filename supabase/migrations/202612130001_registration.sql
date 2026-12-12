begin;
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null, email text not null unique, avatar_url text
);
create table public.user_roles (
 user_id uuid references public.profiles(id) on delete cascade,
 role text check (role in ('PARTICIPANT','MENTOR','ADMIN')),
 primary key(user_id,role)
);
create table public.events (
 id uuid primary key default gen_random_uuid(), slug text not null unique,
 name text not null, active boolean not null default false,
 registration_open boolean not null default false
);
create unique index one_active_event on public.events(active) where active;
create table public.domains (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 slug text not null, name text not null,
 unique(event_id,slug), unique(event_id,id)
);
create table public.participants (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id),
 event_id uuid not null references public.events(id),
 full_name text not null check(char_length(trim(full_name)) between 1 and 120),
 application_status text not null default 'PENDING' check(application_status in ('PENDING','APPROVED','REJECTED')),
 current_domain_id uuid,
 created_at timestamptz not null default now(),
 unique(event_id,user_id), unique(event_id,id),
 foreign key(event_id,current_domain_id) references public.domains(event_id,id)
);
create table public.domain_preferences (
 participant_id uuid not null, event_id uuid not null, domain_id uuid not null,
 preference_rank integer not null check(preference_rank between 1 and 4),
 primary key(participant_id,preference_rank), unique(participant_id,domain_id),
 foreign key(event_id,participant_id) references public.participants(event_id,id) on delete cascade,
 foreign key(event_id,domain_id) references public.domains(event_id,id)
);
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.events enable row level security;
alter table public.domains enable row level security;
alter table public.participants enable row level security;
alter table public.domain_preferences enable row level security;
-- Backend-only writes and reads for this release. No direct browser table access.
revoke all on public.profiles,public.user_roles,public.events,public.domains,public.participants,public.domain_preferences from anon,authenticated;
grant select,insert,update,delete on public.profiles,public.user_roles,public.events,public.domains,public.participants,public.domain_preferences to service_role;
insert into public.events(slug,name,active,registration_open) values ('woc-9','Winter of Code 9.0',true,false);
insert into public.domains(event_id,slug,name)
select e.id,d.slug,d.name from public.events e cross join (values
 ('python','Python Track'),('ai-ml','AI/ML'),('backend','Backend Development'),('system-design','System Design')
) d(slug,name) where e.slug='woc-9';
create function public.register_woc(p_user_id uuid,p_full_name text,p_preferences text[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 ev public.events%rowtype;
 participant public.participants%rowtype;
begin
 select * into ev from public.events where active for share;
 if not found or not ev.registration_open then
   raise exception using message='REGISTRATION_CLOSED',errcode='P0001';
 end if;
 if p_full_name is null or char_length(trim(p_full_name)) not between 1 and 120
 or p_preferences is null or cardinality(p_preferences) <> 4
 or (select count(distinct x) from unnest(p_preferences) x) <> 4
 or (select count(*) from public.domains where event_id=ev.id and slug=any(p_preferences)) <> 4 then
   raise exception using message='INVALID_REGISTRATION',errcode='22023';
 end if;
 if not exists(select 1 from public.profiles where id=p_user_id and lower(email) ~ '^[^@]+@dau[.]ac[.]in$') then
   raise exception using message='DOMAIN_NOT_ALLOWED',errcode='42501';
 end if;
 insert into public.participants(user_id,event_id,full_name) values(p_user_id,ev.id,trim(p_full_name)) returning * into participant;
 insert into public.domain_preferences(participant_id,event_id,domain_id,preference_rank)
 select participant.id,ev.id,d.id,p.ord::integer from unnest(p_preferences) with ordinality p(slug,ord)
 join public.domains d on d.event_id=ev.id and d.slug=p.slug;
 return jsonb_build_object('id',participant.id,'applicationStatus',participant.application_status,
 'currentDomainId',participant.current_domain_id,'preferences',to_jsonb(p_preferences),'createdAt',participant.created_at);
end;
$$;
revoke all on function public.register_woc(uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.register_woc(uuid,text,text[]) to service_role;
commit;
