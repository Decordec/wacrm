-- ============================================================
-- 065: scheduled broadcasts + auto-resolve per number
--
-- broadcasts already has scheduled_at and the 'scheduled' status
-- (001); this adds the index the every-minute scheduler reads, and a
-- per-number setting to close conversations that have been quiet for
-- N hours. NULL = never auto-close (the default).
--
-- The scheduler itself is GET /api/scheduler/cron, triggered by
-- Supabase pg_cron — see docs/scheduler.md for the one-time setup.
--
-- Idempotent: safe to re-run.
-- ============================================================

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS auto_resolve_hours INTEGER
    CHECK (auto_resolve_hours IS NULL OR auto_resolve_hours BETWEEN 1 AND 720);

CREATE INDEX IF NOT EXISTS idx_broadcasts_scheduled_due
  ON broadcasts(scheduled_at)
  WHERE status = 'scheduled';

CREATE INDEX IF NOT EXISTS idx_conversations_auto_resolve
  ON conversations(whatsapp_config_id, last_message_at)
  WHERE status IN ('open', 'pending');
