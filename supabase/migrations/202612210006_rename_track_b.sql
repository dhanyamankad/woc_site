BEGIN;

UPDATE public.pathways
SET name = 'Neural Networks'
WHERE code = 'B'
AND name = 'Deep Learning & LLMs';

COMMIT;
