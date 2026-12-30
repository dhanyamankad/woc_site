\set ON_ERROR_STOP on

BEGIN;

-- Create fictional authentication identities.

INSERT INTO auth.users(id) VALUES
('10000000-0000-0000-0000-000000000001'),
('10000000-0000-0000-0000-000000000002'),
('10000000-0000-0000-0000-000000000003'),
('10000000-0000-0000-0000-000000000004');

INSERT INTO public.profiles(id,full_name,email) VALUES
('10000000-0000-0000-0000-000000000001','Test Administrator','test-admin@dau.ac.in'),
('10000000-0000-0000-0000-000000000002','Test ML Student','test-ml@dau.ac.in'),
('10000000-0000-0000-0000-000000000003','Test Deadline Student','test-deadline@dau.ac.in'),
('10000000-0000-0000-0000-000000000004','Test Backend Student','test-backend@dau.ac.in');

INSERT INTO public.user_roles(user_id,role)
VALUES ('10000000-0000-0000-0000-000000000001','ADMIN');

-- Exercise the same privileges used by our backend.

SET LOCAL ROLE service_role;

DO $test$
DECLARE
    admin_user uuid := '10000000-0000-0000-0000-000000000001';
    ml_user uuid := '10000000-0000-0000-0000-000000000002';
    deadline_user uuid := '10000000-0000-0000-0000-000000000003';
    backend_user uuid := '10000000-0000-0000-0000-000000000004';

    event_id uuid;
    ml_domain uuid;
    backend_domain uuid;
    system_domain uuid;

    track_a uuid;
    track_b uuid;

    p_ml uuid;
    p_deadline uuid;
    p_backend uuid;

    cycle_b uuid;
    cycle_a uuid;
    cycle_b_new uuid;
    deadline_cycle uuid;

    checkpoint_a uuid;
    checkpoint_b uuid;
    eval_a uuid;
    eval_b uuid;
    eval_backend uuid;
    legacy_ml_eval uuid;

    job jsonb;
    result jsonb;
    expected jsonb;

    processed integer := 0;
BEGIN

    SELECT e.id INTO STRICT event_id
    FROM public.events e WHERE e.active;

    SELECT id INTO STRICT ml_domain
    FROM public.domains WHERE slug='ai-ml';

    SELECT id INTO STRICT backend_domain
    FROM public.domains WHERE slug='backend';

    SELECT id INTO STRICT system_domain
    FROM public.domains WHERE slug='system-design';

    SELECT id INTO STRICT track_a
    FROM public.pathways WHERE code='A';

    SELECT id INTO STRICT track_b
    FROM public.pathways WHERE code='B';

    ASSERT track_a<>track_b,'Pathway IDs must be distinct';
    UPDATE public.pathways SET community_url='https://chat.whatsapp.com/FictionalA' WHERE id=track_a;
    UPDATE public.pathways SET community_url='https://chat.whatsapp.com/FictionalB' WHERE id=track_b;
    UPDATE public.domains SET community_url='https://chat.whatsapp.com/FictionalSharedML' WHERE id=ml_domain;
    UPDATE public.domains SET community_url='https://chat.whatsapp.com/FictionalBackend' WHERE id=backend_domain;

    -- ========================================================
    -- TEST 1: EXISTING REGISTRATION AND ALLOCATION
    -- ========================================================

    UPDATE public.events SET registration_open=true
    WHERE id=event_id;

    PERFORM public.register_woc(
        ml_user,'Test ML Student',
        ARRAY['ai-ml','backend','system-design'],'SECOND'
    );

    PERFORM public.register_woc(
        deadline_user,'Test Deadline Student',
        ARRAY['ai-ml','backend','system-design'],'SECOND'
    );

    PERFORM public.register_woc(
        backend_user,'Test Backend Student',
        ARRAY['backend','system-design','ai-ml'],'SECOND'
    );

    SELECT id INTO STRICT p_ml
    FROM public.participants WHERE user_id=ml_user;

    SELECT id INTO STRICT p_deadline
    FROM public.participants WHERE user_id=deadline_user;

    SELECT id INTO STRICT p_backend
    FROM public.participants WHERE user_id=backend_user;

    ASSERT public.admin_bulk_participants(
        admin_user,event_id,
        jsonb_build_array(
            jsonb_build_object(
                'id',p_ml,'revision',0,
                'status','APPROVED','domainId',ml_domain
            ),
            jsonb_build_object(
                'id',p_deadline,'revision',0,
                'status','APPROVED','domainId',ml_domain
            ),
            jsonb_build_object(
                'id',p_backend,'revision',0,
                'status','APPROVED','domainId',backend_domain
            )
        )
    )=3,'Category allocation failed';

    ASSERT (SELECT count(*) FROM public.domain_preferences)=9,
        'Registration preferences were not preserved';

    ASSERT (SELECT count(*) FROM public.email_outbox)=0,
        'Draft category allocation must not queue emails';

    RAISE NOTICE 'PASS 1: Original registration and allocation preserved';


    -- ========================================================
    -- TEST 2: SELECTION BEFORE PUBLICATION IS BLOCKED
    -- ========================================================

    BEGIN
        PERFORM public.select_ml_pathway(ml_user,track_b);
        RAISE EXCEPTION 'TEST FAILURE: Pre-publication selection allowed';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM<>'ALLOTMENT_NOT_PUBLISHED' THEN
            RAISE;
        END IF;
    END;

    RAISE NOTICE 'PASS 2: Unpublished allotments cannot select pathways';


    -- ========================================================
    -- TEST 3: CHECKED PUBLICATION AND DEDUPLICATION
    -- ========================================================

    BEGIN
        PERFORM public.publish_checked_allotments(
            admin_user,event_id,
            jsonb_build_array(jsonb_build_object(
                'participantId',p_ml,
                'revision',0,
                'domainId',ml_domain
            ))
        );
        RAISE EXCEPTION 'TEST FAILURE: Stale publication accepted';
    EXCEPTION WHEN serialization_failure THEN
        NULL;
    END;

    SELECT jsonb_agg(jsonb_build_object(
        'participantId',p.id,
        'revision',p.revision,
        'domainId',p.current_domain_id
    ))
    INTO expected
    FROM public.participants p;

    ASSERT public.publish_checked_allotments(
        admin_user,event_id,expected
    )=3,'Expected three published allotments';

    ASSERT public.publish_checked_allotments(
        admin_user,event_id,expected
    )=0,'Duplicate publication was not prevented';

    ASSERT (
        SELECT count(*) FROM public.email_outbox
        WHERE kind='ML_ALLOTMENT'
    )=2,'Incorrect ML emails';

    ASSERT (
        SELECT count(*) FROM public.email_outbox
        WHERE kind='CATEGORY_ALLOTMENT'
    )=1,'Incorrect standard email';

    ASSERT (
        SELECT count(*) FROM public.participant_pathway_cycles
    )=2,'Only ML participants should have cycles';

    RAISE NOTICE 'PASS 3: Checked publication and email deduplication';


    -- ========================================================
    -- TEST 4: NON-ML SELECTION BLOCKED
    -- ========================================================

    BEGIN
        PERFORM public.select_ml_pathway(backend_user,track_a);
        RAISE EXCEPTION 'TEST FAILURE: Backend student selected ML';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM<>'ALLOTMENT_NOT_PUBLISHED' THEN
            RAISE;
        END IF;
    END;

    RAISE NOTICE 'PASS 4: Non-ML pathway selection rejected';


    -- ========================================================
    -- TEST 5: PERMANENT STUDENT SELECTION
    -- ========================================================

    cycle_b:=public.select_ml_pathway(ml_user,track_b);

    ASSERT EXISTS (
        SELECT 1 FROM public.participant_pathway_cycles
        WHERE id=cycle_b
          AND pathway_id=track_b
          AND selection_source='SELF'
    ),'Track B selection not recorded';

    BEGIN
        PERFORM public.select_ml_pathway(ml_user,track_a);
        RAISE EXCEPTION 'TEST FAILURE: Participant changed pathway';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM<>'PATHWAY_ALREADY_SELECTED' THEN
            RAISE;
        END IF;
    END;

    BEGIN
        PERFORM public.admin_set_ml_pathway(ml_user,p_ml,track_a);
        RAISE EXCEPTION 'TEST FAILURE: Non-admin reassigned pathway';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    RAISE NOTICE 'PASS 5: Self-selection is final; admin access required';


    -- ========================================================
    -- TEST 6: CHECKPOINT ISOLATION AND PROGRESS
    -- ========================================================

    INSERT INTO public.pathway_checkpoints(
        pathway_id,week,title,resource_url,published
    )
    VALUES(track_a,1,'Track A Week 1','https://example.com/a',true)
    RETURNING id INTO checkpoint_a;

    INSERT INTO public.pathway_checkpoints(
        pathway_id,week,title,resource_url,published
    )
    VALUES(track_b,1,'Track B Week 1','https://example.com/b',true)
    RETURNING id INTO checkpoint_b;

    BEGIN
        PERFORM public.complete_ml_checkpoint(ml_user,checkpoint_a);
        RAISE EXCEPTION 'TEST FAILURE: Cross-pathway checkpoint accepted';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    PERFORM public.complete_ml_checkpoint(ml_user,checkpoint_b);
    PERFORM public.complete_ml_checkpoint(ml_user,checkpoint_b);

    ASSERT (
        SELECT count(*) FROM public.pathway_checkpoint_progress
        WHERE cycle_id=cycle_b
    )=1,'Duplicate progress recorded';

    RAISE NOTICE 'PASS 6: Checkpoint isolation and progress idempotency';


    -- ========================================================
    -- TEST 7: EVALUATION ISOLATION
    -- ========================================================

    INSERT INTO public.pathway_evaluation_windows(
        pathway_id,stage,opens_at,closes_at,published
    )
    VALUES(
        track_a,'MID',
        now()-interval '1 hour',
        now()+interval '1 hour',
        true
    )
    RETURNING id INTO eval_a;

    INSERT INTO public.pathway_evaluation_windows(
        pathway_id,stage,opens_at,closes_at,published
    )
    VALUES(
        track_b,'MID',
        now()-interval '1 hour',
        now()+interval '1 hour',
        true
    )
    RETURNING id INTO eval_b;

    BEGIN
        PERFORM public.submit_ml_evaluation(
            ml_user,eval_a,'https://github.com/test/project'
        );
        RAISE EXCEPTION 'TEST FAILURE: Cross-pathway evaluation accepted';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    PERFORM public.submit_ml_evaluation(
        ml_user,eval_b,'https://github.com/test/project'
    );

    ASSERT (
        SELECT count(*) FROM public.pathway_evaluation_submissions
        WHERE cycle_id=cycle_b
    )=1,'Valid ML evaluation missing';

    BEGIN
        PERFORM public.submit_ml_evaluation(
            ml_user,eval_b,'https://github.com/test/project'
        );
        RAISE EXCEPTION 'TEST FAILURE: Duplicate evaluation accepted';
    EXCEPTION WHEN unique_violation THEN
        NULL;
    END;

    RAISE NOTICE 'PASS 7: Evaluation isolation and duplicate prevention';


    -- ========================================================
    -- TEST 8: LEGACY ML BLOCK AND BACKEND COMPATIBILITY
    -- ========================================================

    INSERT INTO public.evaluation_windows(
        domain_id,stage,opens_at,closes_at,published
    )
    VALUES(
        ml_domain,'MID',
        now()-interval '1 hour',
        now()+interval '1 hour',true
    )
    RETURNING id INTO legacy_ml_eval;

    BEGIN
        PERFORM public.submit_evaluation(
            ml_user,legacy_ml_eval,'https://github.com/test/project'
        );
        RAISE EXCEPTION 'TEST FAILURE: Legacy ML evaluation accepted';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    INSERT INTO public.evaluation_windows(
        domain_id,stage,opens_at,closes_at,published
    )
    VALUES(
        backend_domain,'MID',
        now()-interval '1 hour',
        now()+interval '1 hour',true
    )
    RETURNING id INTO eval_backend;

    PERFORM public.submit_evaluation(
        backend_user,eval_backend,'https://github.com/test/backend'
    );

    ASSERT (
        SELECT count(*) FROM public.evaluation_submissions
        WHERE participant_id=p_backend
    )=1,'Existing Backend evaluation broken';

    RAISE NOTICE 'PASS 8: Existing category functionality preserved';


    -- ========================================================
    -- TEST 9: SIMULATE INITIAL EMAIL ACCEPTANCE
    -- ========================================================

    LOOP
        job:=public.claim_email_job(1000);
        EXIT WHEN job IS NULL;

        processed:=processed+1;

        ASSERT processed<=4,'Duplicate email claim';
        IF job->>'kind'='ML_ALLOTMENT' THEN
            ASSERT job->>'communityUrl' IS NULL,'Initial ML email leaked group';
        ELSIF job->>'kind'='ML_PATHWAY_CHANGED' THEN
            ASSERT job->>'communityUrl'='https://chat.whatsapp.com/FictionalB','Wrong self-selection group';
        ELSE
            ASSERT job->>'communityUrl'='https://chat.whatsapp.com/FictionalBackend','Backend link changed';
        END IF;

        ASSERT NOT public.finish_email_job(
            (job->>'id')::uuid,
            gen_random_uuid(),
            'SENT','fake-message',NULL
        ),'Incorrect lease token accepted';

        ASSERT public.finish_email_job(
            (job->>'id')::uuid,
            (job->>'leaseToken')::uuid,
            'SENT','simulated-initial-email',NULL
        ),'Could not record simulated email acceptance';
    END LOOP;

    ASSERT processed=4,'Expected three initial emails and one self-selection confirmation';

    SELECT id INTO STRICT deadline_cycle
    FROM public.participant_pathway_cycles
    WHERE participant_id=p_deadline AND archived_at IS NULL;

    ASSERT EXISTS (
        SELECT 1 FROM public.participant_pathway_cycles
        WHERE id=deadline_cycle
          AND initial_email_sent_at IS NOT NULL
    ),'Initial deadline timestamp not recorded';

    RAISE NOTICE 'PASS 9: Email claiming and acceptance timestamps';


    -- ========================================================
    -- TEST 10: SIMULATE FIRST 24 HOURS
    -- ========================================================

    UPDATE public.participant_pathway_cycles
    SET
        published_at=now()-interval '26 hours',
        initial_email_sent_at=now()-interval '25 hours'
    WHERE id=deadline_cycle;

    ASSERT public.advance_ml_pathway_deadlines()=0,'Deadline worker assigned a participant';
    ASSERT NOT EXISTS (SELECT 1 FROM public.email_outbox WHERE cycle_id=deadline_cycle AND kind='ML_REMINDER'),'Reminder was queued';
    ASSERT EXISTS (SELECT 1 FROM public.participant_pathway_cycles WHERE id=deadline_cycle AND pathway_id IS NULL),'Participant was auto-assigned';
    BEGIN
        PERFORM public.select_ml_pathway(deadline_user,track_b);
        RAISE EXCEPTION 'TEST FAILURE: Expired selection accepted';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM<>'SELECTION_DEADLINE_EXPIRED' THEN RAISE; END IF;
    END;
    ASSERT public.admin_assign_ml_pathways(admin_user,track_a,jsonb_build_array(jsonb_build_object(
        'participantId',p_deadline,'cycleId',deadline_cycle,'expectedPathwayId',NULL,'overdueOnly',true)))=1,'Manual Track A failed';
    ASSERT EXISTS (SELECT 1 FROM public.participant_pathway_cycles WHERE id=deadline_cycle AND pathway_id=track_a AND selection_source='ADMIN'),'Manual assignment missing';
    ASSERT NOT EXISTS (SELECT 1 FROM public.email_outbox WHERE cycle_id=deadline_cycle AND kind='ML_PATHWAY_CHANGED'),'Manual assignment sent email automatically';
    ASSERT public.admin_queue_ml_pathway_emails(admin_user,ARRAY[deadline_cycle])=1,'Manual email queue failed';
    ASSERT public.admin_queue_ml_pathway_emails(admin_user,ARRAY[deadline_cycle])=0,'Duplicate manual email';
    RAISE NOTICE 'PASS 10–11: Single deadline, manual Track A and deduplicated queue';

    -- ========================================================
    -- TEST 12: ADMIN REASSIGNMENT AND ARCHIVED PROGRESS
    -- ========================================================

    cycle_a:=public.admin_set_ml_pathway(admin_user,p_ml,track_a);

    ASSERT cycle_a<>cycle_b,'Admin change did not create new cycle';

    ASSERT EXISTS (
        SELECT 1 FROM public.participant_pathway_cycles
        WHERE id=cycle_b AND archived_at IS NOT NULL
    ),'Previous cycle was not archived';

    ASSERT EXISTS (
        SELECT 1 FROM public.pathway_checkpoint_progress
        WHERE cycle_id=cycle_b AND checkpoint_id=checkpoint_b
    ),'Archived progress was lost';

    ASSERT EXISTS (
        SELECT 1 FROM public.pathway_evaluation_submissions
        WHERE cycle_id=cycle_b AND window_id=eval_b
    ),'Archived evaluation was lost';

    ASSERT NOT EXISTS (
        SELECT 1 FROM public.pathway_checkpoint_progress
        WHERE cycle_id=cycle_a
    ),'New pathway inherited previous progress';

    cycle_b_new:=public.admin_set_ml_pathway(admin_user,p_ml,track_b);

    ASSERT cycle_b_new<>cycle_b,'Previous Track B cycle was reused';

    ASSERT NOT EXISTS (
        SELECT 1 FROM public.pathway_checkpoint_progress
        WHERE cycle_id=cycle_b_new
    ),'Reassigned Track B inherited archived progress';

    ASSERT NOT EXISTS (SELECT 1 FROM public.email_outbox WHERE cycle_id=cycle_b_new AND kind='ML_PATHWAY_CHANGED'),'Reassignment queued email automatically';
    ASSERT public.admin_queue_ml_pathway_emails(admin_user,ARRAY[cycle_b_new])=1,'Reassignment email not queued';
    RAISE NOTICE 'PASS 12: Admin reassignment preserves history and resets progress';


    -- ========================================================
    -- TEST 13: FAILED DELIVERY AND AMBIGUOUS OUTCOME
    -- ========================================================

    job:=public.claim_email_job(1000);

    ASSERT job IS NOT NULL,'Expected a queued confirmation';

    ASSERT public.finish_email_job(
        (job->>'id')::uuid,
        (job->>'leaseToken')::uuid,
        'RETRY',NULL,'Simulated temporary SMTP rejection'
    ),'Could not record retry';

    ASSERT EXISTS (
        SELECT 1 FROM public.email_outbox
        WHERE id=(job->>'id')::uuid
          AND status='QUEUED'
          AND available_at>now()
    ),'Retry delay missing';

    job:=public.claim_email_job(1000);

    ASSERT job IS NOT NULL,'Expected another queued confirmation';

    UPDATE public.email_outbox
    SET lease_until=now()-interval '1 minute'
    WHERE id=(job->>'id')::uuid;

    PERFORM public.claim_email_job(1000);

    ASSERT EXISTS (
        SELECT 1 FROM public.email_outbox
        WHERE id=(job->>'id')::uuid AND status='UNCERTAIN'
    ),'Expired send lease was automatically eligible for duplicate sending';

    RAISE NOTICE 'PASS 13: Retry handling and uncertain delivery protection';


    -- ========================================================
    -- TEST 14: CATEGORY REALLOCATION
    -- ========================================================

    PERFORM public.admin_update_participant(
        admin_user,
        p_ml,
        1,
        'Test ML Student',
        'SECOND',
        'APPROVED',
        backend_domain,
        ARRAY[ml_domain,backend_domain,system_domain],
        false
    );

    ASSERT NOT EXISTS (
        SELECT 1 FROM public.participant_pathway_cycles
        WHERE participant_id=p_ml AND archived_at IS NULL
    ),'ML cycle remained active after category change';

    ASSERT NOT EXISTS (
        SELECT 1 FROM public.allotment_publications
        WHERE participant_id=p_ml AND revoked_at IS NULL
    ),'Old category publication remained active';

    ASSERT (SELECT count(*) FROM public.domain_preferences)=9,
        'Original preferences lost during reassignment';

    RAISE NOTICE 'PASS 14: Category change invalidates old pathway access';


    -- ========================================================
    -- TEST 15: DATABASE PERMISSIONS
    -- ========================================================

    ASSERT NOT has_table_privilege(
        'authenticated','public.pathway_checkpoints','SELECT'
    ),'Direct authenticated read access incorrectly enabled';

    ASSERT NOT has_table_privilege(
        'anon','public.email_outbox','SELECT'
    ),'Anonymous email queue access incorrectly enabled';

    ASSERT NOT has_function_privilege(
        'authenticated','public.admin_set_ml_pathway(uuid,uuid,uuid)','EXECUTE'
    ),'Direct administrator procedure access incorrectly enabled';

    ASSERT NOT has_function_privilege(
        'anon','public.claim_email_job(integer)','EXECUTE'
    ),'Anonymous worker access incorrectly enabled';

    RAISE NOTICE 'PASS 15: Database permissions and isolation';

    RAISE NOTICE 'ALL 15 INTEGRATION TEST GROUPS PASSED';

END;
$test$;

ROLLBACK;

