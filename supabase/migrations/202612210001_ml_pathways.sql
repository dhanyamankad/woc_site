BEGIN;

-- ============================================================
-- 1. MACHINE LEARNING PATHWAY DEFINITIONS
-- ============================================================

CREATE TABLE public.pathways (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL,
    domain_id uuid NOT NULL,
    code text NOT NULL CHECK (code IN ('A', 'B')),
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    topics jsonb NOT NULL DEFAULT '[]'::jsonb,
    mentors jsonb NOT NULL DEFAULT '[]'::jsonb,
    projects jsonb NOT NULL DEFAULT '[]'::jsonb,
    community_url text,
    created_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (domain_id, code),
    UNIQUE (event_id, domain_id, id),

    FOREIGN KEY (event_id, domain_id)
        REFERENCES public.domains(event_id, id)
);

INSERT INTO public.pathways (
    event_id, domain_id, code, name, description, topics
)
SELECT
    d.event_id,
    d.id,
    v.code,
    v.name,
    v.description,
    v.topics
FROM public.domains d
CROSS JOIN (
    VALUES
    (
        'A',
        'Machine Learning Foundations',
        'Build a strong foundation in understanding data and machine learning.',
        '[
            "Foundations",
            "Dataset Understanding",
            "Exploratory Data Analysis (EDA)",
            "Machine Learning"
        ]'::jsonb
    ),
    (
        'B',
        'Deep Learning & LLMs',
        'Explore neural networks, deep learning and LLM performance.',
        '[
            "Deep Learning",
            "Neural Networks",
            "LLM Accuracy & Performance Evaluation"
        ]'::jsonb
    )
) AS v(code, name, description, topics)
WHERE d.slug = 'ai-ml';


-- ============================================================
-- 2. PARTICIPANT PATHWAY ASSIGNMENT AND HISTORY
-- ============================================================

CREATE TABLE public.participant_pathway_cycles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id uuid NOT NULL,
    event_id uuid NOT NULL,
    domain_id uuid NOT NULL,
    pathway_id uuid,

    published_at timestamptz,
    initial_email_sent_at timestamptz,
    reminder_email_sent_at timestamptz,

    selected_at timestamptz,
    selection_source text CHECK (
        selection_source IN ('SELF', 'ADMIN', 'DEFAULT')
    ),

    assigned_by uuid REFERENCES public.profiles(id),

    archived_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (id, pathway_id),

    FOREIGN KEY (event_id, participant_id)
        REFERENCES public.participants(event_id, id),

    FOREIGN KEY (event_id, domain_id)
        REFERENCES public.domains(event_id, id),

    FOREIGN KEY (event_id, domain_id, pathway_id)
        REFERENCES public.pathways(event_id, domain_id, id),

    CHECK (
        (
            pathway_id IS NULL
            AND selected_at IS NULL
            AND selection_source IS NULL
        )
        OR
        (
            pathway_id IS NOT NULL
            AND selected_at IS NOT NULL
            AND selection_source IS NOT NULL
        )
    ),

    CHECK (
        initial_email_sent_at IS NULL
        OR (
            published_at IS NOT NULL
            AND initial_email_sent_at >= published_at
        )
    ),

    CHECK (
        reminder_email_sent_at IS NULL
        OR (
            initial_email_sent_at IS NOT NULL
            AND reminder_email_sent_at >= initial_email_sent_at
        )
    )
);

CREATE UNIQUE INDEX one_active_pathway_cycle
ON public.participant_pathway_cycles(participant_id)
WHERE archived_at IS NULL;

CREATE INDEX pathway_cycle_selection_lookup
ON public.participant_pathway_cycles(pathway_id)
WHERE archived_at IS NULL;

CREATE INDEX pathway_cycle_deadline_lookup
ON public.participant_pathway_cycles(
    initial_email_sent_at,
    reminder_email_sent_at
)
WHERE archived_at IS NULL
AND pathway_id IS NULL;


-- ============================================================
-- 3. INDEPENDENT WEEKWISE CHECKPOINTS
-- ============================================================

CREATE TABLE public.pathway_checkpoints (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pathway_id uuid NOT NULL REFERENCES public.pathways(id),
    week integer NOT NULL CHECK (week > 0),
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    resource_url text CHECK (
        resource_url IS NULL
        OR (
            resource_url ~ '^https?://'
            AND char_length(resource_url) <= 4000
        )
    ),
    published boolean NOT NULL DEFAULT false,
    due_at timestamptz,

    UNIQUE (pathway_id, week),
    UNIQUE (id, pathway_id)
);


-- ============================================================
-- 4. PATHWAY-SPECIFIC PROGRESS
-- ============================================================

CREATE TABLE public.pathway_checkpoint_progress (
    cycle_id uuid NOT NULL,
    checkpoint_id uuid NOT NULL,
    pathway_id uuid NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (cycle_id, checkpoint_id),

    FOREIGN KEY (cycle_id, pathway_id)
        REFERENCES public.participant_pathway_cycles(id, pathway_id),

    FOREIGN KEY (checkpoint_id, pathway_id)
        REFERENCES public.pathway_checkpoints(id, pathway_id)
);


-- ============================================================
-- 5. INDEPENDENT EVALUATION WINDOWS
-- ============================================================

CREATE TABLE public.pathway_evaluation_windows (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pathway_id uuid NOT NULL REFERENCES public.pathways(id),
    stage text NOT NULL CHECK (stage IN ('MID', 'FINAL')),
    instructions text NOT NULL DEFAULT '',
    opens_at timestamptz,
    closes_at timestamptz,
    published boolean NOT NULL DEFAULT false,

    UNIQUE (pathway_id, stage),
    UNIQUE (id, pathway_id),

    CHECK (
        opens_at IS NULL
        OR closes_at IS NULL
        OR opens_at < closes_at
    )
);

CREATE TABLE public.pathway_evaluation_submissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cycle_id uuid NOT NULL,
    pathway_id uuid NOT NULL,
    window_id uuid NOT NULL,
    github_url text NOT NULL,
    private_remark text NOT NULL DEFAULT '',
    submitted_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (cycle_id, window_id),

    FOREIGN KEY (cycle_id, pathway_id)
        REFERENCES public.participant_pathway_cycles(id, pathway_id),

    FOREIGN KEY (window_id, pathway_id)
        REFERENCES public.pathway_evaluation_windows(id, pathway_id)
);


-- ============================================================
-- 6. PATHWAY-SPECIFIC ANNOUNCEMENTS
-- ============================================================

CREATE TABLE public.pathway_announcements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pathway_id uuid NOT NULL REFERENCES public.pathways(id),
    title text NOT NULL,
    body text NOT NULL,
    published boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);


-- ============================================================
-- 7. DATABASE SECURITY
-- ============================================================

ALTER TABLE public.pathways
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.participant_pathway_cycles
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pathway_checkpoints
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pathway_checkpoint_progress
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pathway_evaluation_windows
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pathway_evaluation_submissions
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pathway_announcements
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
    public.pathways,
    public.participant_pathway_cycles,
    public.pathway_checkpoints,
    public.pathway_checkpoint_progress,
    public.pathway_evaluation_windows,
    public.pathway_evaluation_submissions,
    public.pathway_announcements
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.pathways,
    public.participant_pathway_cycles,
    public.pathway_checkpoints,
    public.pathway_checkpoint_progress,
    public.pathway_evaluation_windows,
    public.pathway_evaluation_submissions,
    public.pathway_announcements
TO service_role;

COMMIT;
