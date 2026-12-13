begin;
create table public.checkpoints (
 id uuid primary key default gen_random_uuid(),
 domain_id uuid not null references public.domains(id),
 week integer not null check(week>0),
 title text not null, description text not null default '',
 published boolean not null default false, due_at timestamptz,
 unique(domain_id,week), unique(id,domain_id)
);
create table public.checkpoint_resources (
 id uuid primary key default gen_random_uuid(),
 checkpoint_id uuid not null references public.checkpoints(id) on delete cascade,
 title text not null, kind text not null check(kind in ('PDF','VIDEO','LINK','TASK')),
 url text not null check(url ~ '^https://'), position integer not null default 0
);
create table public.checkpoint_progress (
 participant_id uuid not null, checkpoint_id uuid not null,
 domain_id uuid not null, event_id uuid not null,
 completed_at timestamptz not null default now(),
 primary key(participant_id,checkpoint_id),
 foreign key(event_id,participant_id) references public.participants(event_id,id) on delete cascade,
 foreign key(checkpoint_id,domain_id) references public.checkpoints(id,domain_id) on delete cascade,
 foreign key(event_id,domain_id) references public.domains(event_id,id)
);
alter table public.checkpoints enable row level security;
alter table public.checkpoint_resources enable row level security;
alter table public.checkpoint_progress enable row level security;
revoke all on public.checkpoints,public.checkpoint_resources,public.checkpoint_progress from anon,authenticated;
grant select,insert,update,delete on public.checkpoints,public.checkpoint_resources,public.checkpoint_progress to service_role;
commit;
