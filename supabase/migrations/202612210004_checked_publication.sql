BEGIN;

CREATE FUNCTION public.publish_checked_allotments(
    p_admin uuid,
    p_event uuid,
    p_allocations jsonb
)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    item jsonb;
    p public.participants%ROWTYPE;
    v_ids uuid[] := ARRAY[]::uuid[];
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id=p_admin AND role='ADMIN'
    ) THEN
        RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501';
    END IF;

    PERFORM 1 FROM public.events
    WHERE id=p_event AND active
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_INACTIVE';
    END IF;

    IF p_allocations IS NULL
       OR jsonb_typeof(p_allocations)<>'array'
       OR jsonb_array_length(p_allocations) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'INVALID_BATCH';
    END IF;

    FOR item IN
        SELECT value FROM jsonb_array_elements(p_allocations)
        ORDER BY value->>'participantId'
    LOOP
        SELECT * INTO p
        FROM public.participants
        WHERE id=(item->>'participantId')::uuid
          AND event_id=p_event
        FOR UPDATE;

        IF NOT FOUND
           OR p.revision IS DISTINCT FROM (item->>'revision')::integer
           OR p.current_domain_id IS DISTINCT FROM (item->>'domainId')::uuid
           OR p.application_status <> 'APPROVED'
           OR p.archived_at IS NOT NULL THEN
            RAISE EXCEPTION 'STALE_ALLOTMENT' USING ERRCODE='40001';
        END IF;

        v_ids := array_append(v_ids,p.id);
    END LOOP;

    RETURN public.publish_allotments(p_admin,p_event,v_ids);
END;
$$;

REVOKE ALL ON FUNCTION
public.publish_checked_allotments(uuid,uuid,jsonb)
FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION
public.publish_checked_allotments(uuid,uuid,jsonb)
TO service_role;

COMMIT;
