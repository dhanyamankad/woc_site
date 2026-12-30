BEGIN;

CREATE OR REPLACE FUNCTION public.select_ml_pathway(
    p_user uuid,
    p_pathway uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_event uuid;
    p public.participants%ROWTYPE;
    c public.participant_pathway_cycles%ROWTYPE;
BEGIN
    SELECT id INTO v_event
    FROM public.events
    WHERE active
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_INACTIVE';
    END IF;

    SELECT * INTO p
    FROM public.participants
    WHERE user_id = p_user
      AND event_id = v_event
    FOR UPDATE;

    IF NOT FOUND
       OR p.application_status <> 'APPROVED'
       OR p.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'NOT_ELIGIBLE';
    END IF;

    SELECT c0.* INTO c
    FROM public.participant_pathway_cycles c0
    JOIN public.allotment_publications a
      ON a.id = c0.publication_id
    WHERE c0.participant_id = p.id
      AND c0.domain_id = p.current_domain_id
      AND c0.archived_at IS NULL
      AND a.revoked_at IS NULL
    FOR UPDATE OF c0;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ALLOTMENT_NOT_PUBLISHED';
    END IF;

    IF c.pathway_id IS NOT NULL THEN
        RAISE EXCEPTION 'PATHWAY_ALREADY_SELECTED';
    END IF;

    IF c.initial_email_sent_at IS NOT NULL
       AND clock_timestamp() >=
           c.initial_email_sent_at + interval '24 hours' THEN
        RAISE EXCEPTION 'SELECTION_DEADLINE_EXPIRED';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.pathways
        WHERE id = p_pathway AND domain_id = c.domain_id
    ) THEN
        RAISE EXCEPTION 'INVALID_PATHWAY';
    END IF;

    UPDATE public.participant_pathway_cycles
    SET
        pathway_id = p_pathway,
        selected_at = clock_timestamp(),
        selection_source = 'SELF'
    WHERE id = c.id;

    UPDATE public.email_outbox
    SET status = 'CANCELLED'
    WHERE cycle_id = c.id
      AND kind = 'ML_REMINDER'
      AND status IN ('QUEUED', 'FAILED');

    INSERT INTO public.email_outbox(publication_id,cycle_id,kind,dedupe_key)
    VALUES(c.publication_id,c.id,'ML_PATHWAY_CHANGED','pathway-change:'||c.id::text)
    ON CONFLICT(dedupe_key) DO NOTHING;

    RETURN c.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_ml_pathway(
    p_admin uuid,
    p_participant uuid,
    p_pathway uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    p public.participants%ROWTYPE;
    c public.participant_pathway_cycles%ROWTYPE;
    v_cycle uuid;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = p_admin AND role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.events
    WHERE active
    FOR UPDATE;

    SELECT p0.* INTO p
    FROM public.participants p0
    JOIN public.events e ON e.id = p0.event_id
    WHERE p0.id = p_participant AND e.active
    FOR UPDATE OF p0;

    IF NOT FOUND
       OR p.application_status <> 'APPROVED'
       OR p.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'NOT_ELIGIBLE';
    END IF;

    SELECT c0.* INTO c
    FROM public.participant_pathway_cycles c0
    JOIN public.allotment_publications a
      ON a.id = c0.publication_id
    WHERE c0.participant_id = p.id
      AND c0.domain_id = p.current_domain_id
      AND c0.archived_at IS NULL
      AND a.revoked_at IS NULL
    FOR UPDATE OF c0;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ALLOTMENT_NOT_PUBLISHED';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.pathways
        WHERE id = p_pathway AND domain_id = c.domain_id
    ) THEN
        RAISE EXCEPTION 'INVALID_PATHWAY';
    END IF;

    IF c.pathway_id = p_pathway THEN
        RETURN c.id;
    END IF;

    IF EXISTS (SELECT 1 FROM public.email_outbox
      WHERE cycle_id=c.id AND kind IN ('ML_PATHWAY_CHANGED','ML_DEFAULT_ASSIGNED')
      AND status='SENDING') THEN
        RAISE EXCEPTION 'PATHWAY_EMAIL_IN_FLIGHT';
    END IF;

    IF c.pathway_id IS NULL THEN

        -- First assignment by an administrator.
        UPDATE public.participant_pathway_cycles
        SET
            pathway_id = p_pathway,
            selected_at = clock_timestamp(),
            selection_source = 'ADMIN',
            assigned_by = p_admin
        WHERE id = c.id
        RETURNING id INTO v_cycle;

    ELSE

        -- Preserve old progress and create a completely new cycle.
        UPDATE public.participant_pathway_cycles
        SET archived_at = clock_timestamp()
        WHERE id = c.id;

        INSERT INTO public.participant_pathway_cycles (
            participant_id, event_id, domain_id,
            publication_id, pathway_id,
            published_at, selected_at,
            selection_source, assigned_by
        )
        VALUES (
            c.participant_id, c.event_id, c.domain_id,
            c.publication_id, p_pathway,
            c.published_at, clock_timestamp(),
            'ADMIN', p_admin
        )
        RETURNING id INTO v_cycle;
    END IF;

    UPDATE public.email_outbox
    SET status = 'CANCELLED'
    WHERE cycle_id = c.id
      AND kind IN (
          'ML_REMINDER',
          'ML_PATHWAY_CHANGED',
          'ML_DEFAULT_ASSIGNED'
      )
      AND status IN ('QUEUED', 'FAILED');

    INSERT INTO public.admin_activity (
        actor_id, event_id, action, details
    )
    VALUES (
        p_admin,
        p.event_id,
        'ML_PATHWAY_ASSIGNED',
        jsonb_build_object(
            'participantId', p.id,
            'previousPathwayId', c.pathway_id,
            'newPathwayId', p_pathway,
            'cycleId', v_cycle
        )
    );

    RETURN v_cycle;
END;
$$;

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
        'communityUrl',CASE WHEN v_email.kind='CATEGORY_ALLOTMENT' AND d.slug<>'ai-ml' THEN d.community_url
            WHEN v_email.kind IN ('ML_PATHWAY_CHANGED','ML_DEFAULT_ASSIGNED') THEN pw.community_url
            ELSE NULL END,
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

-- The worker may still call this legacy function during deployment. No automatic assignment.
CREATE OR REPLACE FUNCTION public.advance_ml_pathway_deadlines()
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
    SELECT 0;
$$;

UPDATE public.email_outbox SET status='CANCELLED'
WHERE kind='ML_REMINDER' AND status IN ('QUEUED','FAILED');

-- Bulk admin assignment uses the exact reviewed current cycle and pathway.
CREATE FUNCTION public.admin_assign_ml_pathways(p_admin uuid,p_pathway uuid,p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r jsonb; c public.participant_pathway_cycles%ROWTYPE; n integer:=0;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_admin AND role='ADMIN')
    THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.events WHERE active FOR UPDATE;
  IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500
    THEN RAISE EXCEPTION 'INVALID_BATCH'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) ORDER BY value->>'participantId' LOOP
    SELECT c0.* INTO c FROM public.participant_pathway_cycles c0
    WHERE c0.participant_id=(r->>'participantId')::uuid AND c0.archived_at IS NULL
    FOR UPDATE;
    IF NOT FOUND OR c.id IS DISTINCT FROM (r->>'cycleId')::uuid
        OR c.pathway_id IS DISTINCT FROM (r->>'expectedPathwayId')::uuid
        OR (coalesce((r->>'overdueOnly')::boolean,false) AND
            (c.pathway_id IS NOT NULL OR c.initial_email_sent_at IS NULL
             OR clock_timestamp()<c.initial_email_sent_at+interval '24 hours'))
      THEN RAISE EXCEPTION 'STALE_PATHWAY' USING ERRCODE='40001'; END IF;
    PERFORM public.admin_set_ml_pathway(p_admin,c.participant_id,p_pathway);
    n:=n+1;
  END LOOP;
  RETURN n;
END;
$$;

-- Manual notification: current assignments only, at most one notification per cycle.
CREATE FUNCTION public.admin_queue_ml_pathway_emails(p_admin uuid,p_cycles uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c record; n integer:=0; inserted integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_admin AND role='ADMIN')
    THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.events WHERE active FOR UPDATE;
  IF p_cycles IS NULL OR cardinality(p_cycles) NOT BETWEEN 1 AND 500
    OR (SELECT count(DISTINCT x) FROM unnest(p_cycles) x)<>cardinality(p_cycles)
    THEN RAISE EXCEPTION 'INVALID_BATCH'; END IF;
  IF (SELECT count(*) FROM public.participant_pathway_cycles c0
      JOIN public.allotment_publications a ON a.id=c0.publication_id
      JOIN public.participants p ON p.id=c0.participant_id
      JOIN public.events e ON e.id=c0.event_id
      WHERE c0.id=ANY(p_cycles) AND c0.archived_at IS NULL AND c0.pathway_id IS NOT NULL
      AND a.revoked_at IS NULL AND p.archived_at IS NULL AND p.application_status='APPROVED'
      AND p.current_domain_id=c0.domain_id AND e.active)<>cardinality(p_cycles)
    THEN RAISE EXCEPTION 'STALE_PATHWAY' USING ERRCODE='40001'; END IF;
  FOR c IN SELECT c0.id,c0.publication_id,c0.event_id,pw.community_url
      FROM public.participant_pathway_cycles c0 JOIN public.pathways pw ON pw.id=c0.pathway_id
      WHERE c0.id=ANY(p_cycles) ORDER BY c0.id LOOP
    IF c.community_url IS NULL OR c.community_url !~ '^https://chat[.]whatsapp[.]com/[A-Za-z0-9]+/?([?][^[:space:]]*)?$'
      THEN RAISE EXCEPTION 'PATHWAY_LINK_MISSING'; END IF;
    INSERT INTO public.email_outbox(publication_id,cycle_id,kind,dedupe_key)
    VALUES(c.publication_id,c.id,'ML_PATHWAY_CHANGED','pathway-change:'||c.id::text)
    ON CONFLICT(dedupe_key) DO NOTHING;
    GET DIAGNOSTICS inserted=ROW_COUNT;
    n:=n+inserted;
    IF inserted>0 THEN
      INSERT INTO public.admin_activity(actor_id,event_id,action,details)
      VALUES(p_admin,c.event_id,'ML_PATHWAY_EMAIL_QUEUED',jsonb_build_object('cycleId',c.id));
    END IF;
  END LOOP;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_assign_ml_pathways(uuid,uuid,jsonb),
 public.admin_queue_ml_pathway_emails(uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_ml_pathways(uuid,uuid,jsonb),
 public.admin_queue_ml_pathway_emails(uuid,uuid[]) TO service_role;

COMMIT;
