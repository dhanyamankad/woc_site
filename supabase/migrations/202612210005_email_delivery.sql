BEGIN;

ALTER TABLE public.email_outbox
ADD COLUMN lease_token uuid;

CREATE TABLE public.email_delivery_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email_id uuid NOT NULL REFERENCES public.email_outbox(id),
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    outcome text CHECK (
        outcome IN ('SENT','FAILED','RETRY','UNCERTAIN')
    ),
    provider_message_id text,
    error_message text
);

CREATE INDEX delivery_attempt_time_idx
ON public.email_delivery_attempts(started_at);


-- ============================================================
-- 1. CLAIM ONE EMAIL EXCLUSIVELY
-- ============================================================

CREATE FUNCTION public.claim_email_job(p_daily_limit integer)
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


-- ============================================================
-- 2. RECORD DELIVERY OUTCOME
-- ============================================================

CREATE FUNCTION public.finish_email_job(
    p_email uuid,
    p_lease uuid,
    p_outcome text,
    p_message_id text,
    p_error text
)
RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    o public.email_outbox%ROWTYPE;
    v_event uuid;
    v_now timestamptz;
    v_status text;
BEGIN
    IF p_outcome NOT IN ('SENT','FAILED','RETRY','UNCERTAIN') THEN
        RAISE EXCEPTION 'INVALID_DELIVERY_OUTCOME';
    END IF;

    SELECT a.event_id INTO v_event
    FROM public.email_outbox o0
    JOIN public.allotment_publications a ON a.id=o0.publication_id
    WHERE o0.id=p_email;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    PERFORM 1 FROM public.events
    WHERE id=v_event FOR UPDATE;

    SELECT * INTO o FROM public.email_outbox
    WHERE id=p_email
      AND lease_token=p_lease
      AND status IN ('SENDING','UNCERTAIN')
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    v_now:=clock_timestamp();

    v_status:=CASE
        WHEN p_outcome='RETRY' AND o.attempts<5 THEN 'QUEUED'
        WHEN p_outcome='RETRY' THEN 'FAILED'
        ELSE p_outcome
    END;

    UPDATE public.email_delivery_attempts
    SET
        finished_at=v_now,
        outcome=p_outcome,
        provider_message_id=left(p_message_id,500),
        error_message=left(p_error,1000)
    WHERE id=p_lease;

    UPDATE public.email_outbox
    SET
        status=v_status,
        lease_until=NULL,
        lease_token=CASE
            WHEN v_status='UNCERTAIN' THEN p_lease
            ELSE NULL
        END,
        provider_message_id=CASE
            WHEN p_outcome='SENT' THEN left(p_message_id,500)
            ELSE NULL
        END,
        sent_at=CASE
            WHEN p_outcome='SENT' THEN v_now
            ELSE NULL
        END,
        last_error=left(p_error,1000),
        available_at=CASE
            WHEN v_status='QUEUED' THEN
                v_now+least(3600,60*greatest(1,o.attempts))*interval '1 second'
            ELSE available_at
        END
    WHERE id=o.id;

    -- Start ML deadlines only after successful acceptance.

    IF p_outcome='SENT' AND o.kind='ML_ALLOTMENT' THEN
        UPDATE public.participant_pathway_cycles c
        SET initial_email_sent_at=coalesce(c.initial_email_sent_at,v_now)
        FROM public.allotment_publications a
        WHERE c.id=o.cycle_id
          AND a.id=c.publication_id
          AND a.revoked_at IS NULL
          AND c.archived_at IS NULL;

    ELSIF p_outcome='SENT' AND o.kind='ML_REMINDER' THEN
        UPDATE public.participant_pathway_cycles c
        SET reminder_email_sent_at=coalesce(c.reminder_email_sent_at,v_now)
        FROM public.allotment_publications a
        WHERE c.id=o.cycle_id
          AND a.id=c.publication_id
          AND a.revoked_at IS NULL
          AND c.archived_at IS NULL
          AND c.pathway_id IS NULL
          AND c.initial_email_sent_at IS NOT NULL;
    END IF;

    RETURN true;
END;
$$;


-- ============================================================
-- 3. SECURITY
-- ============================================================

ALTER TABLE public.email_delivery_attempts
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.email_delivery_attempts
FROM PUBLIC,anon,authenticated;

GRANT SELECT,INSERT,UPDATE ON public.email_delivery_attempts
TO service_role;

REVOKE ALL ON FUNCTION
    public.claim_email_job(integer),
    public.finish_email_job(uuid,uuid,text,text,text)
FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION
    public.claim_email_job(integer),
    public.finish_email_job(uuid,uuid,text,text,text)
TO service_role;

COMMIT;
