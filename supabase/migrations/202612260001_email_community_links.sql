BEGIN;

CREATE OR REPLACE FUNCTION public.claim_email_job(p_daily_limit integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    v_event uuid;
    v_email public.email_outbox%ROWTYPE;
    v_lease uuid;
    v_payload jsonb;
    v_now timestamptz;
BEGIN
    IF p_daily_limit NOT BETWEEN 1 AND 1500 THEN
        RAISE EXCEPTION 'INVALID_DAILY_LIMIT';
    END IF;

    -- Serialize claim decisions and daily quota accounting.
    PERFORM pg_catalog.pg_advisory_xact_lock(92132105);

    SELECT id INTO v_event
    FROM public.events WHERE active FOR UPDATE;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    v_now := clock_timestamp();

    -- An interrupted send might already have reached the recipient.
    -- Never automatically resend an ambiguous delivery.

    UPDATE public.email_delivery_attempts a
    SET
        outcome='UNCERTAIN',
        finished_at=v_now,
        error_message='Worker lease expired'
    FROM public.email_outbox o
    WHERE o.lease_token=a.id
      AND o.status='SENDING'
      AND o.lease_until<=v_now;

    UPDATE public.email_outbox
    SET
        status='UNCERTAIN',
        lease_until=NULL,
        last_error='Delivery outcome could not be confirmed'
    WHERE status='SENDING'
      AND lease_until<=v_now;

    -- Cancel emails whose allotment or pathway is no longer valid.

    UPDATE public.email_outbox o
    SET status='CANCELLED'
    WHERE o.status='QUEUED'
      AND NOT EXISTS (
        SELECT 1
        FROM public.allotment_publications a
        JOIN public.participants p ON p.id=a.participant_id
        JOIN public.events e ON e.id=a.event_id
        LEFT JOIN public.participant_pathway_cycles c
          ON c.id=o.cycle_id
        WHERE a.id=o.publication_id
          AND a.revoked_at IS NULL
          AND e.active
          AND p.archived_at IS NULL
          AND p.application_status='APPROVED'
          AND p.current_domain_id=a.domain_id
          AND (
            o.kind IN ('CATEGORY_ALLOTMENT','ML_ALLOTMENT')
            OR (
                o.kind='ML_REMINDER'
                AND c.id IS NOT NULL
                AND c.archived_at IS NULL
                AND c.pathway_id IS NULL
                AND c.reminder_email_sent_at IS NULL
                AND c.initial_email_sent_at IS NOT NULL
                AND v_now>=c.initial_email_sent_at+interval '24 hours'
            )
            OR (
                o.kind IN ('ML_PATHWAY_CHANGED','ML_DEFAULT_ASSIGNED')
                AND c.id IS NOT NULL
                AND c.archived_at IS NULL
                AND c.pathway_id IS NOT NULL
            )
          )
      );

    -- Count all attempted deliveries conservatively.

    IF (
        SELECT count(*)
        FROM public.email_delivery_attempts
        WHERE started_at>=v_now-interval '24 hours'
    )>=p_daily_limit THEN
        RETURN NULL;
    END IF;

    SELECT o.* INTO v_email
    FROM public.email_outbox o
    JOIN public.allotment_publications a ON a.id=o.publication_id
    WHERE o.status='QUEUED'
      AND o.available_at<=v_now
      AND a.event_id=v_event
      AND a.revoked_at IS NULL
    ORDER BY
        CASE WHEN o.kind='ML_REMINDER' THEN 0 ELSE 1 END,
        o.created_at,
        o.id
    LIMIT 1
    FOR UPDATE OF o SKIP LOCKED;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    v_lease := gen_random_uuid();

    INSERT INTO public.email_delivery_attempts (
        id,email_id,started_at
    )
    VALUES (
        v_lease,v_email.id,v_now
    );

    UPDATE public.email_outbox
    SET
        status='SENDING',
        attempts=attempts+1,
        lease_token=v_lease,
        lease_until=v_now+interval '3 minutes'
    WHERE id=v_email.id;

    SELECT jsonb_build_object(
        'id',v_email.id,
        'leaseToken',v_lease,
        'kind',v_email.kind,
        'recipient',pr.email,
        'fullName',p.full_name,
        'categoryName',d.name,
        'categorySlug',d.slug,
        'communityUrl',d.community_url,
        'pathwayCode',pw.code,
        'pathwayName',pw.name,
        'selectionSource',c.selection_source,
        'attempt',v_email.attempts+1
    )
    INTO v_payload
    FROM public.allotment_publications a
    JOIN public.participants p ON p.id=a.participant_id
    JOIN public.profiles pr ON pr.id=p.user_id
    JOIN public.domains d ON d.id=a.domain_id
    LEFT JOIN public.participant_pathway_cycles c
      ON c.publication_id=a.id AND c.archived_at IS NULL
    LEFT JOIN public.pathways pw ON pw.id=c.pathway_id
    WHERE a.id=v_email.publication_id;

    RETURN v_payload;
END;
$$;

COMMIT;
