BEGIN;

CREATE FUNCTION public.lock_active_ml_cycle(p_user uuid)
RETURNS public.participant_pathway_cycles
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    v_event uuid;
    p public.participants%ROWTYPE;
    c public.participant_pathway_cycles%ROWTYPE;
BEGIN
    SELECT id INTO v_event
    FROM public.events WHERE active FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EVENT_INACTIVE' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO p FROM public.participants
    WHERE user_id = p_user AND event_id = v_event FOR UPDATE;

    IF NOT FOUND OR p.archived_at IS NOT NULL
       OR p.application_status <> 'APPROVED'
       OR p.current_domain_id IS NULL THEN
        RAISE EXCEPTION 'NOT_ELIGIBLE' USING ERRCODE = '42501';
    END IF;

    SELECT c0.* INTO c
    FROM public.participant_pathway_cycles c0
    JOIN public.allotment_publications a ON a.id = c0.publication_id
    WHERE c0.participant_id = p.id
      AND c0.domain_id = p.current_domain_id
      AND c0.archived_at IS NULL
      AND c0.pathway_id IS NOT NULL
      AND a.revoked_at IS NULL
    FOR UPDATE OF c0;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PATHWAY_REQUIRED' USING ERRCODE = '42501';
    END IF;

    RETURN c;
END;
$$;

CREATE FUNCTION public.complete_ml_checkpoint(
    p_user uuid, p_checkpoint uuid
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    c public.participant_pathway_cycles%ROWTYPE;
    v_completed timestamptz;
BEGIN
    c := public.lock_active_ml_cycle(p_user);

    PERFORM 1 FROM public.pathway_checkpoints
    WHERE id = p_checkpoint AND pathway_id = c.pathway_id
      AND published AND resource_url IS NOT NULL
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CHECKPOINT_NOT_ELIGIBLE'
        USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.pathway_checkpoint_progress (
        cycle_id, checkpoint_id, pathway_id
    ) VALUES (c.id, p_checkpoint, c.pathway_id)
    ON CONFLICT (cycle_id, checkpoint_id) DO NOTHING;

    SELECT completed_at INTO v_completed
    FROM public.pathway_checkpoint_progress
    WHERE cycle_id = c.id AND checkpoint_id = p_checkpoint;

    RETURN jsonb_build_object(
        'checkpointId', p_checkpoint,
        'completed', true,
        'completedAt', v_completed
    );
END;
$$;

CREATE FUNCTION public.submit_ml_evaluation(
    p_user uuid, p_window uuid, p_url text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    c public.participant_pathway_cycles%ROWTYPE;
    w public.pathway_evaluation_windows%ROWTYPE;
    s public.pathway_evaluation_submissions%ROWTYPE;
    v_now timestamptz;
BEGIN
    IF p_url IS NULL OR char_length(p_url) > 500
       OR p_url !~ '^https://github[.]com/[A-Za-z0-9-]+/[A-Za-z0-9_.-]+/?$' THEN
        RAISE EXCEPTION 'INVALID_REPOSITORY' USING ERRCODE = '22023';
    END IF;

    c := public.lock_active_ml_cycle(p_user);

    SELECT * INTO w FROM public.pathway_evaluation_windows
    WHERE id = p_window AND pathway_id = c.pathway_id FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'NOT_ELIGIBLE' USING ERRCODE = '42501';
    END IF;

    v_now := clock_timestamp();

    IF NOT w.published OR w.opens_at IS NULL OR w.closes_at IS NULL
       OR v_now < w.opens_at OR v_now >= w.closes_at THEN
        RAISE EXCEPTION 'WINDOW_CLOSED' USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.pathway_evaluation_submissions (
        cycle_id, pathway_id, window_id, github_url, submitted_at
    ) VALUES (c.id, c.pathway_id, w.id, p_url, v_now)
    RETURNING * INTO s;

    RETURN jsonb_build_object(
        'id', s.id,
        'github_url', s.github_url,
        'submitted_at', s.submitted_at
    );
END;
$$;

CREATE FUNCTION public.block_legacy_ml_submission()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.domains
        WHERE id = NEW.domain_id AND slug = 'ai-ml'
    ) THEN
        RAISE EXCEPTION 'ML_PATHWAY_REQUIRED' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER prevent_legacy_ml_submission
BEFORE INSERT ON public.evaluation_submissions
FOR EACH ROW
EXECUTE FUNCTION public.block_legacy_ml_submission();

REVOKE ALL ON FUNCTION
    public.lock_active_ml_cycle(uuid),
    public.complete_ml_checkpoint(uuid, uuid),
    public.submit_ml_evaluation(uuid, uuid, text),
    public.block_legacy_ml_submission()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.lock_active_ml_cycle(uuid),
    public.complete_ml_checkpoint(uuid, uuid),
    public.submit_ml_evaluation(uuid, uuid, text),
    public.block_legacy_ml_submission()
TO service_role;

COMMIT;
