-- ============================================================
-- 063: brand scoping and consent
--
-- A "brand" is one connected WhatsApp number (whatsapp_config row):
-- Decordec, RMC Collections, Saze Home … Migration 061 split the inbox,
-- broadcasts and pipelines per number. This one carries the split to
-- the rest of the CRM and adds consent handling:
--
--   1. contacts gain
--        brand_config_id — the brand that first brought the contact in
--        source          — how the contact arrived (whatsapp, import,
--                          manual, api, broadcast_csv)
--        blocked         — never messaged by broadcasts or automations
--   2. tags, quick_replies and automations gain whatsapp_config_id.
--      NULL = shared by every brand (the behaviour so far).
--   3. contact_opt_outs: per-brand opt-out. Opting out of one brand does
--      not opt the person out of the others.
--   4. whatsapp_config gains opt-out / opt-in keywords and replies.
--
-- Idempotent: safe to re-run.
-- ============================================================

-- ---- 1. contacts ---------------------------------------------------------

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS brand_config_id UUID REFERENCES whatsapp_config(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS blocked BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_source_check;
ALTER TABLE contacts ADD CONSTRAINT contacts_source_check
  CHECK (source IS NULL OR source IN ('whatsapp', 'import', 'manual', 'api', 'broadcast_csv'));

-- Backfill the brand from each contact's oldest conversation.
UPDATE contacts ct
SET brand_config_id = first_conv.whatsapp_config_id
FROM (
  SELECT DISTINCT ON (contact_id) contact_id, whatsapp_config_id
  FROM conversations
  WHERE whatsapp_config_id IS NOT NULL
  ORDER BY contact_id, created_at ASC, id ASC
) first_conv
WHERE first_conv.contact_id = ct.id
  AND ct.brand_config_id IS NULL;

-- Contacts that have a conversation reached us on WhatsApp.
UPDATE contacts ct
SET source = 'whatsapp'
WHERE ct.source IS NULL
  AND EXISTS (SELECT 1 FROM conversations c WHERE c.contact_id = ct.id);

CREATE INDEX IF NOT EXISTS idx_contacts_brand ON contacts(account_id, brand_config_id);

-- ---- 2. brand-scoped catalogs -------------------------------------------

ALTER TABLE tags
  ADD COLUMN IF NOT EXISTS whatsapp_config_id UUID REFERENCES whatsapp_config(id) ON DELETE SET NULL;
ALTER TABLE quick_replies
  ADD COLUMN IF NOT EXISTS whatsapp_config_id UUID REFERENCES whatsapp_config(id) ON DELETE SET NULL;
ALTER TABLE automations
  ADD COLUMN IF NOT EXISTS whatsapp_config_id UUID REFERENCES whatsapp_config(id) ON DELETE SET NULL;

-- ---- 3. per-brand opt-outs ----------------------------------------------

CREATE TABLE IF NOT EXISTS contact_opt_outs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id          UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  whatsapp_config_id  UUID NOT NULL REFERENCES whatsapp_config(id) ON DELETE CASCADE,
  -- 'keyword' (customer sent an opt-out word) or 'manual' (a member set it)
  reason              TEXT NOT NULL DEFAULT 'manual' CHECK (reason IN ('keyword', 'manual')),
  keyword             TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (contact_id, whatsapp_config_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_opt_outs_brand
  ON contact_opt_outs(account_id, whatsapp_config_id);

ALTER TABLE contact_opt_outs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_opt_outs_select ON contact_opt_outs;
DROP POLICY IF EXISTS contact_opt_outs_insert ON contact_opt_outs;
DROP POLICY IF EXISTS contact_opt_outs_update ON contact_opt_outs;
DROP POLICY IF EXISTS contact_opt_outs_delete ON contact_opt_outs;
CREATE POLICY contact_opt_outs_select ON contact_opt_outs FOR SELECT
  USING (is_account_member(account_id));
CREATE POLICY contact_opt_outs_insert ON contact_opt_outs FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY contact_opt_outs_update ON contact_opt_outs FOR UPDATE
  USING (is_account_member(account_id, 'agent'));
CREATE POLICY contact_opt_outs_delete ON contact_opt_outs FOR DELETE
  USING (is_account_member(account_id, 'agent'));

-- ---- 4. keywords and replies per number ---------------------------------

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS opt_out_keywords TEXT[] NOT NULL DEFAULT ARRAY['STOP', 'UNSUBSCRIBE'];
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS opt_out_reply TEXT;
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS opt_in_keywords TEXT[] NOT NULL DEFAULT ARRAY['START', 'SUBSCRIBE'];
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS opt_in_reply TEXT;

-- ---- 5. contacts list filtered by brand ---------------------------------
--
-- A contact belongs to a brand when it was brought in by that brand
-- (brand_config_id) OR has a conversation on that brand's number — a
-- customer who wrote to two brands shows under both. Optional tag
-- filter (OR across tags) and search, same shape as
-- filter_contacts_by_tags (025). SECURITY INVOKER: RLS scopes it.

CREATE OR REPLACE FUNCTION public.filter_contacts_by_brand(
  p_brand UUID,
  p_tag_ids UUID[] DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 25,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (contact contacts, total_count BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH matched AS (
    SELECT c.id, c.created_at
    FROM contacts c
    WHERE (
        c.brand_config_id = p_brand
        OR EXISTS (
          SELECT 1 FROM conversations cv
          WHERE cv.contact_id = c.id AND cv.whatsapp_config_id = p_brand
        )
      )
      AND (
        p_tag_ids IS NULL
        OR cardinality(p_tag_ids) = 0
        OR EXISTS (
          SELECT 1 FROM contact_tags ct
          WHERE ct.contact_id = c.id AND ct.tag_id = ANY(p_tag_ids)
        )
      )
      AND (
        p_search IS NULL
        OR c.name ILIKE '%' || p_search || '%'
        OR c.phone ILIKE '%' || p_search || '%'
        OR c.email ILIKE '%' || p_search || '%'
      )
  ),
  page AS (
    SELECT id, count(*) OVER() AS total_count
    FROM matched
    ORDER BY created_at DESC, id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT c AS contact, page.total_count
  FROM page
  JOIN contacts c ON c.id = page.id
  ORDER BY c.created_at DESC, c.id;
$$;

ALTER FUNCTION public.filter_contacts_by_brand(UUID, UUID[], TEXT, INT, INT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_brand(UUID, UUID[], TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_brand(UUID, UUID[], TEXT, INT, INT) TO authenticated;

-- ---- 6. redeem_invitation knows the new account-scoped table -------------
--
-- Same function as 047, with contact_opt_outs added to the "does the old
-- account hold any data?" check, so redeeming an invitation can never
-- delete an account that still has opt-out records.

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
