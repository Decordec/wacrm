-- ============================================================
-- 067: Email inbox per brand.
--
-- Each brand's mailbox (info@…) is read over IMAP, read-only: nothing is
-- deleted, moved or marked read on the mail server. Every new email lands
-- in inbox_emails with a suggested category (lead, customer, supplier,
-- other, spam). A member confirms or changes the category, and can turn
-- any email into a lead in the brand's pipeline with one click.
--
-- IMAP uses the same mailbox login as sending (brand_email_secrets).
-- Idempotent: safe to re-run. Requires 066.
-- ============================================================

-- ---- 1. brand inbox settings -------------------------------------------------

ALTER TABLE brands
  ADD COLUMN IF NOT EXISTS inbox_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS imap_host          TEXT,
  ADD COLUMN IF NOT EXISTS imap_port          INTEGER NOT NULL DEFAULT 993 CHECK (imap_port BETWEEN 1 AND 65535),
  ADD COLUMN IF NOT EXISTS imap_username      TEXT,
  -- When on, emails sorted as "lead" become leads without a click.
  ADD COLUMN IF NOT EXISTS inbox_auto_lead    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS inbox_uidvalidity  BIGINT,
  ADD COLUMN IF NOT EXISTS inbox_last_uid     BIGINT,
  ADD COLUMN IF NOT EXISTS inbox_last_sync_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS inbox_last_error   TEXT;

-- Contacts made from an email.
ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_source_check;
ALTER TABLE contacts ADD CONSTRAINT contacts_source_check
  CHECK (source IS NULL OR source IN ('whatsapp', 'import', 'manual', 'api', 'broadcast_csv', 'website', 'email'));

-- ---- 2. inbox_emails ---------------------------------------------------------

CREATE TABLE IF NOT EXISTS inbox_emails (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  brand_id          UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  -- RFC Message-ID (or a uid-based stand-in when the email has none).
  message_id        TEXT NOT NULL,
  imap_uid          BIGINT,
  in_reply_to       TEXT,
  from_email        TEXT,
  from_name         TEXT,
  to_emails         TEXT[] NOT NULL DEFAULT '{}',
  cc_emails         TEXT[] NOT NULL DEFAULT '{}',
  subject           TEXT,
  snippet           TEXT,
  body_text         TEXT,
  attachment_names  TEXT[] NOT NULL DEFAULT '{}',
  received_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  category          TEXT NOT NULL DEFAULT 'unsorted'
                    CHECK (category IN ('unsorted', 'lead', 'customer', 'supplier', 'other', 'spam')),
  category_source   TEXT NOT NULL DEFAULT 'auto' CHECK (category_source IN ('auto', 'manual')),
  -- Why it was sorted that way (shown next to the category).
  category_reason   TEXT,
  status            TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done', 'archived')),
  contact_id        UUID REFERENCES contacts(id) ON DELETE SET NULL,
  lead_id           UUID REFERENCES leads(id) ON DELETE SET NULL,
  -- auth user who sorted it or made the lead
  handled_by        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_inbox_emails_list ON inbox_emails(account_id, brand_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbox_emails_category ON inbox_emails(account_id, category, status, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbox_emails_from ON inbox_emails(account_id, lower(from_email));

-- ---- 3. RLS (members read, agents sort and convert) --------------------------

ALTER TABLE inbox_emails ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inbox_emails_select ON inbox_emails;
DROP POLICY IF EXISTS inbox_emails_insert ON inbox_emails;
DROP POLICY IF EXISTS inbox_emails_update ON inbox_emails;
DROP POLICY IF EXISTS inbox_emails_delete ON inbox_emails;
CREATE POLICY inbox_emails_select ON inbox_emails FOR SELECT USING (is_account_member(account_id));
CREATE POLICY inbox_emails_insert ON inbox_emails FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY inbox_emails_update ON inbox_emails FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY inbox_emails_delete ON inbox_emails FOR DELETE USING (is_account_member(account_id, 'admin'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'inbox_emails'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE inbox_emails;
  END IF;
END $$;

-- Mailbox defaults from what each brand already sends with.
UPDATE brands SET imap_host = CASE
    WHEN smtp_host ILIKE '%gmail.com' THEN 'imap.gmail.com'
    WHEN smtp_host ILIKE '%hostinger.com' THEN 'imap.hostinger.com'
    ELSE imap_host END
  WHERE imap_host IS NULL AND smtp_host IS NOT NULL;

-- ---- 4. redeem_invitation also checks inbox_emails ------------------------
-- (same function as 066, with inbox_emails added to the data check)

CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_opt_outs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_segments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM brands WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM lead_forms WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM leads WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM email_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM email_campaigns WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM email_campaign_recipients WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM email_unsubscribes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM inbox_emails WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
