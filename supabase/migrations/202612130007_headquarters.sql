begin;
alter table public.domains add column description text not null default '', add column community_url text, add column mentors jsonb not null default '[]', add column projects jsonb not null default '[]';
alter table public.events add column community_url text, add column archive_open boolean not null default false;
create table public.announcements (
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id), domain_id uuid,
 title text not null, body text not null, published boolean not null default false, created_at timestamptz not null default now(),
 foreign key(event_id,domain_id) references public.domains(event_id,id)
);
create table public.evaluation_windows (
 id uuid primary key default gen_random_uuid(), domain_id uuid not null references public.domains(id), stage text not null check(stage in ('MID','FINAL')),
 instructions text not null default '', opens_at timestamptz, closes_at timestamptz, published boolean not null default false,
 unique(domain_id,stage), unique(id,domain_id), check(opens_at is null or closes_at is null or opens_at<closes_at)
);
create table public.evaluation_submissions (
 id uuid primary key default gen_random_uuid(), participant_id uuid not null references public.participants(id),
 window_id uuid not null, domain_id uuid not null, github_url text not null, private_remark text not null default '',
 submitted_at timestamptz not null default now(), unique(participant_id,window_id),
 foreign key(window_id,domain_id) references public.evaluation_windows(id,domain_id)
);
create table public.admin_activity (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references public.profiles(id),
 event_id uuid references public.events(id), action text not null, details jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.admin_invites (
 email text primary key check(email ~ '^[^@]+@dau[.]ac[.]in$'), created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
alter table public.evaluation_windows enable row level security;
alter table public.evaluation_submissions enable row level security;
alter table public.admin_activity enable row level security;
alter table public.admin_invites enable row level security;
revoke all on public.announcements,public.evaluation_windows,public.evaluation_submissions,public.admin_activity,public.admin_invites from public,anon,authenticated;
grant select,insert,update,delete on public.announcements,public.evaluation_windows,public.evaluation_submissions,public.admin_invites to service_role;
grant select,insert on public.admin_activity to service_role;
create function public.manage_admin(p_actor uuid,p_email text,p_add boolean) returns void language plpgsql security invoker set search_path='' as $admin_manage$
declare target uuid; founder uuid;
begin
 select user_id into founder from public.admin_founder where singleton;
 if founder is null or p_actor is distinct from founder then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(9213007);
 select id into target from public.profiles where email=p_email;
 if target=founder then raise exception 'FOUNDER_PROTECTED' using errcode='22023'; end if;
 if p_add then
 insert into public.admin_invites(email) values(p_email) on conflict do nothing;
 if target is not null then insert into public.user_roles(user_id,role) values(target,'ADMIN') on conflict do nothing; end if;
 else
 delete from public.admin_invites where email=p_email;
 delete from public.user_roles where user_id=target and role='ADMIN';
 end if;
 insert into public.admin_activity(actor_id,action,details) values(p_actor,case when p_add then 'ADMIN_GRANTED' else 'ADMIN_REVOKED' end,jsonb_build_object('email',p_email));
end; $admin_manage$;
create function public.claim_admin_invite(p_user uuid) returns void language plpgsql security invoker set search_path='' as $admin_claim$
begin
 perform pg_catalog.pg_advisory_xact_lock(9213007);
 insert into public.user_roles(user_id,role)
 select p.id,'ADMIN' from public.profiles p join public.admin_invites i on i.email=p.email where p.id=p_user on conflict do nothing;
end; $admin_claim$;
revoke all on function public.manage_admin(uuid,text,boolean),public.claim_admin_invite(uuid) from public,anon,authenticated;
grant execute on function public.manage_admin(uuid,text,boolean),public.claim_admin_invite(uuid) to service_role;
commit;
