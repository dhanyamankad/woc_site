begin;
create table public.admin_founder (
 singleton boolean primary key default true check (singleton),
 user_id uuid not null unique references public.profiles(id) on delete restrict,
 created_at timestamptz not null default now()
);
alter table public.admin_founder enable row level security;
revoke all on public.admin_founder from public,anon,authenticated,service_role;
grant select on public.admin_founder to service_role;
-- Bootstrap once as database owner, using the verified founding admin's profile ID.
-- Insert the ADMIN role and the founder row in the same transaction.
commit;
