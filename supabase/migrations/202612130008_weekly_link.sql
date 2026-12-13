begin;
alter table public.checkpoints add column resource_url text
 check (resource_url is null or (resource_url ~ '^https?://' and char_length(resource_url)<=4000));
-- Keep legacy resource rows and checkpoint progress intact. Select the first
-- existing resource by explicit order, then ID, for the new weekly link.
update public.checkpoints c
set resource_url=(select r.url from public.checkpoint_resources r
 where r.checkpoint_id=c.id order by r.position,r.id limit 1)
where c.resource_url is null;
commit;
