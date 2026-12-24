-- 007: retain structured per-level goodput summaries in the POC schema.
-- NULL means the producer did not report a joint summary; scalar goodput remains
-- separate for legacy GuideLLM rates.
ALTER TABLE metrics ADD COLUMN joint_goodput JSONB CHECK (joint_goodput IS NULL OR jsonb_typeof(joint_goodput) = 'object');
ALTER TABLE experiments ADD COLUMN capability TEXT CHECK (capability IS NULL OR capability ~ '^[a-z][a-z0-9_-]{0,39}$');
