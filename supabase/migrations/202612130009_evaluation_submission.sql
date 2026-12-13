begin;
create function public.submit_evaluation(p_user uuid,p_window uuid,p_url text)
returns jsonb language plpgsql security invoker set search_path='' as $submit_evaluation$
declare e uuid; p public.participants%rowtype; w public.evaluation_windows%rowtype; s public.evaluation_submissions%rowtype; submitted timestamptz;
begin
 if p_url is null or char_length(p_url)>500 or p_url !~ '^https://github[.]com/[A-Za-z0-9-]+/[A-Za-z0-9_.-]+/?$' then
 raise exception 'INVALID_REPOSITORY' using errcode='22023'; end if;
 select id into e from public.events where active for update;
 if not found then raise exception 'EVENT_INACTIVE' using errcode='42501'; end if;
 select * into p from public.participants where event_id=e and user_id=p_user for update;
 if not found or p.archived_at is not null or p.application_status<>'APPROVED' or p.current_domain_id is null then
 raise exception 'NOT_ELIGIBLE' using errcode='42501'; end if;
 select * into w from public.evaluation_windows where id=p_window and domain_id=p.current_domain_id for update;
 if not found then raise exception 'NOT_ELIGIBLE' using errcode='42501'; end if;
 submitted:=clock_timestamp();
 if not w.published or w.opens_at is null or w.closes_at is null or submitted<w.opens_at or submitted>=w.closes_at then
 raise exception 'WINDOW_CLOSED' using errcode='55000'; end if;
 insert into public.evaluation_submissions(participant_id,window_id,domain_id,github_url,submitted_at)
 values(p.id,w.id,w.domain_id,p_url,submitted) returning * into s;
 return jsonb_build_object('id',s.id,'github_url',s.github_url,'submitted_at',s.submitted_at);
end; $submit_evaluation$;
revoke all on function public.submit_evaluation(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.submit_evaluation(uuid,uuid,text) to service_role;
commit;
