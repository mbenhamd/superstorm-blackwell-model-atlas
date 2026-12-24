-- 005: a model may have no evidence-backed baseline tensor parallelism.
-- NULL means unknown; it is not a zero or an inferred value.
ALTER TABLE models ALTER COLUMN baseline_tp DROP NOT NULL;
