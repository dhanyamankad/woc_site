BEGIN;

-- ============================================================
-- 1. PUBLISHED CATEGORY ALLOTMENTS
-- ============================================================

CREATE TABLE public.allotment_publications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id uuid NOT NULL,
    event_id uuid NOT NULL,
    domain_id uuid NOT NULL,
    published_by uuid NOT NULL REFERENCES public.profiles(id),
    published_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,

    UNIQUE (id, participant_id, event_id, domain_id),

    FOREIGN KEY (event_id, participant_id)
        REFERENCES public.participants(event_id, id),

    FOREIGN KEY (event_id, domain_id)
        REFERENCES public.domains(event_id, id)
);

CREATE UNIQUE INDEX one_active_allotment_publication
ON public.allotment_publications(participant_id)
WHERE revoked_at IS NULL;

ALTER TABLE public.participant_pathway_cycles
ADD COLUMN publication_id uuid NOT NULL;

ALTER TABLE public.participant_pathway_cycles
ADD CONSTRAINT pathway_cycle_publication_fk
FOREIGN KEY (publication_id, participant_id, event_id, domain_id)
REFERENCES public.allotment_publications(
    id, participant_id, event_id, domain_id
);


-- ============================================================
-- 2. PERSISTENT EMAIL QUEUE
-- ============================================================

CREATE TABLE public.email_outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    publication_id uuid NOT NULL
        REFERENCES public.allotment_publications(id),

    cycle_id uuid
        REFERENCES public.participant_pathway_cycles(id),

    kind text NOT NULL CHECK (
        kind IN (
            'CATEGORY_ALLOTMENT',
            'ML_ALLOTMENT',
            'ML_REMINDER',
            'ML_PATHWAY_CHANGED',
            'ML_DEFAULT_ASSIGNED'
        )
    ),

    dedupe_key text NOT NULL UNIQUE,

    status text NOT NULL DEFAULT 'QUEUED' CHECK (
        status IN (
            'QUEUED',
            'SENDING',
            'SENT',
            'FAILED',
            'CANCELLED',
            'UNCERTAIN'
        )
    ),

    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),

    available_at timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz,
    provider_message_id text,
    sent_at timestamptz,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_outbox_pending
ON public.email_outbox(available_at)
WHERE status = 'QUEUED';


-- ============================================================
-- 3. ADMIN-CONTROLLED ALLOTMENT PUBLICATION
-- ============================================================

CREATE FUNCTION public.publish_allotments(
    p_admin uuid,
    p_event uuid,
    p_ids uuid[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    p public.participants%ROWTYPE;
    v_publication uuid;
    v_cycle uuid;
    v_slug text;
    v_count integer := 0;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = p_admin AND role = 'ADMIN'
    ) THEN
        RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.events
    WHERE id = p_event AND active
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_INACTIVE';
    END IF;

    IF p_ids IS NULL
       OR cardinality(p_ids) NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'INVALID_BATCH';
    END IF;

    IF (
        SELECT count(DISTINCT x)
        FROM unnest(p_ids) x
    ) <> cardinality(p_ids) THEN
        RAISE EXCEPTION 'DUPLICATE_PARTICIPANT';
    END IF;

    IF (
        SELECT count(*)
        FROM public.participants
        WHERE id = ANY(p_ids) AND event_id = p_event
    ) <> cardinality(p_ids) THEN
        RAISE EXCEPTION 'INVALID_PARTICIPANT';
    END IF;

    FOR p IN
        SELECT *
        FROM public.participants
        WHERE event_id = p_event
          AND id = ANY(p_ids)
        ORDER BY id
        FOR UPDATE
    LOOP
        IF p.application_status <> 'APPROVED'
           OR p.archived_at IS NOT NULL
           OR p.current_domain_id IS NULL THEN
            RAISE EXCEPTION 'PARTICIPANT_NOT_ELIGIBLE';
        END IF;

        -- Publishing twice must not create duplicate emails.
        IF EXISTS (
            SELECT 1 FROM public.allotment_publications
            WHERE participant_id = p.id
              AND revoked_at IS NULL
        ) THEN
            CONTINUE;
        END IF;

        SELECT slug INTO v_slug
        FROM public.domains
        WHERE id = p.current_domain_id;

        INSERT INTO public.allotment_publications (
            participant_id, event_id, domain_id, published_by
        )
        VALUES (
            p.id, p.event_id, p.current_domain_id, p_admin
        )
        RETURNING id INTO v_publication;

        v_cycle := NULL;

        IF v_slug = 'ai-ml' THEN
            INSERT INTO public.participant_pathway_cycles (
                participant_id,
                event_id,
                domain_id,
                publication_id,
                published_at
            )
            VALUES (
                p.id,
                p.event_id,
                p.current_domain_id,
                v_publication,
                now()
            )
            RETURNING id INTO v_cycle;
        END IF;

        INSERT INTO public.email_outbox (
            publication_id, cycle_id, kind, dedupe_key
        )
        VALUES (
            v_publication,
            v_cycle,
            CASE WHEN v_slug = 'ai-ml'
                THEN 'ML_ALLOTMENT'
                ELSE 'CATEGORY_ALLOTMENT'
            END,
            'allotment:' || v_publication::text
        );

        v_count := v_count + 1;
    END LOOP;

    RETURN v_count;
END;
$$;


-- ============================================================
-- 4. PARTICIPANT SELF-SELECTION
-- ============================================================

CREATE FUNCTION public.select_ml_pathway(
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

    IF c.reminder_email_sent_at IS NOT NULL
       AND clock_timestamp() >=
           c.reminder_email_sent_at + interval '24 hours' THEN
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

    RETURN c.id;
END;
$$;


-- ============================================================
-- 5. ADMIN PATHWAY ASSIGNMENT / REASSIGNMENT
-- ============================================================

CREATE FUNCTION public.admin_set_ml_pathway(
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

    INSERT INTO public.email_outbox (
        publication_id, cycle_id, kind, dedupe_key
    )
    VALUES (
        c.publication_id,
        v_cycle,
        'ML_PATHWAY_CHANGED',
        'pathway-change:' || v_cycle::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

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


-- ============================================================
-- 6. INVALIDATE OLD PUBLICATION ON CATEGORY CHANGE
-- ============================================================

CREATE FUNCTION public.invalidate_pathway_allotment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    IF OLD.current_domain_id IS DISTINCT FROM NEW.current_domain_id
       OR NEW.application_status <> 'APPROVED'
       OR NEW.archived_at IS NOT NULL THEN

        UPDATE public.participant_pathway_cycles
        SET archived_at = clock_timestamp()
        WHERE participant_id = NEW.id
          AND archived_at IS NULL;

        UPDATE public.email_outbox o
        SET status = 'CANCELLED'
        FROM public.allotment_publications a
        WHERE a.id = o.publication_id
          AND a.participant_id = NEW.id
          AND a.revoked_at IS NULL
          AND o.status IN ('QUEUED', 'FAILED');

        UPDATE public.allotment_publications
        SET revoked_at = clock_timestamp()
        WHERE participant_id = NEW.id
          AND revoked_at IS NULL;

    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER participant_allotment_invalidation
AFTER UPDATE OF current_domain_id, application_status, archived_at
ON public.participants
FOR EACH ROW
EXECUTE FUNCTION public.invalidate_pathway_allotment();


-- ============================================================
-- 7. REMINDERS AND AUTOMATIC TRACK A ALLOTMENT
-- ============================================================

CREATE FUNCTION public.advance_ml_pathway_deadlines()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_event uuid;
    c public.participant_pathway_cycles%ROWTYPE;
    v_default_pathway uuid;
    v_count integer := 0;
BEGIN
    SELECT id INTO v_event
    FROM public.events WHERE active
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN 0;
    END IF;

    FOR c IN
        SELECT c0.*
        FROM public.participant_pathway_cycles c0
        JOIN public.participants p ON p.id = c0.participant_id
        JOIN public.allotment_publications a
          ON a.id = c0.publication_id
        WHERE c0.event_id = v_event
          AND c0.archived_at IS NULL
          AND c0.pathway_id IS NULL
          AND a.revoked_at IS NULL
          AND p.archived_at IS NULL
          AND p.application_status = 'APPROVED'
          AND p.current_domain_id = c0.domain_id
          AND c0.initial_email_sent_at IS NOT NULL
          AND clock_timestamp() >=
              c0.initial_email_sent_at + interval '24 hours'
        ORDER BY c0.id
        FOR UPDATE OF c0
    LOOP
        IF c.reminder_email_sent_at IS NULL THEN

            INSERT INTO public.email_outbox (
                publication_id, cycle_id, kind, dedupe_key
            )
            VALUES (
                c.publication_id,
                c.id,
                'ML_REMINDER',
                'ml-reminder:' || c.id::text
            )
            ON CONFLICT (dedupe_key) DO NOTHING;

        ELSIF clock_timestamp() >=
              c.reminder_email_sent_at + interval '24 hours' THEN

            SELECT id INTO STRICT v_default_pathway
            FROM public.pathways
            WHERE domain_id = c.domain_id AND code = 'A';

            UPDATE public.participant_pathway_cycles
            SET
                pathway_id = v_default_pathway,
                selected_at = clock_timestamp(),
                selection_source = 'DEFAULT'
            WHERE id = c.id;

            INSERT INTO public.email_outbox (
                publication_id, cycle_id, kind, dedupe_key
            )
            VALUES (
                c.publication_id,
                c.id,
                'ML_DEFAULT_ASSIGNED',
                'ml-default:' || c.id::text
            )
            ON CONFLICT (dedupe_key) DO NOTHING;

            v_count := v_count + 1;

        END IF;
    END LOOP;

    RETURN v_count;
END;
$$;


-- ============================================================
-- 8. SECURITY
-- ============================================================

ALTER TABLE public.allotment_publications
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_outbox
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
    public.allotment_publications,
    public.email_outbox
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.allotment_publications,
    public.email_outbox
TO service_role;

REVOKE ALL ON FUNCTION
    public.publish_allotments(uuid, uuid, uuid[]),
    public.select_ml_pathway(uuid, uuid),
    public.admin_set_ml_pathway(uuid, uuid, uuid),
    public.advance_ml_pathway_deadlines(),
    public.invalidate_pathway_allotment()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.publish_allotments(uuid, uuid, uuid[]),
    public.select_ml_pathway(uuid, uuid),
    public.admin_set_ml_pathway(uuid, uuid, uuid),
    public.advance_ml_pathway_deadlines(),
    public.invalidate_pathway_allotment()
TO service_role;

COMMIT;
