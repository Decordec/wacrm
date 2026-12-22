-- ============================================================
-- 066: website leads and email campaigns (what Zoho CRM + Zoho
-- Campaigns did for the three sites, now inside the CRM)
--
--   1. brands — one row per business (Decordec, RMC Collections,
--      Saze Home). A brand owns a sales pipeline, a lead owner, an
--      optional WhatsApp number and its own email sender. Kept apart
--      from whatsapp_config so a brand works before its number is
--      connected.
--   2. lead_forms — the "webform" of each website: a secret key that
--      a site's form handler posts to. One brand can have several
--      forms (contact form, quote form, newsletter …).
--   3. leads — every website enquiry, with Lead Source / Channel /
--      Type, the page it came from and a duplicate flag. A lead is
--      linked to a contact and to a deal in its brand's pipeline.
--   4. email_templates, email_campaigns, email_campaign_recipients —
--      per-brand email broadcasts with open / click / unsubscribe
--      tracking.
--   5. email_unsubscribes — per-brand email opt-out. Unsubscribing
--      from one brand does not unsubscribe from the others.
--
-- Contacts: source gains 'website', and lead_brand_id records the
-- brand whose website brought the contact in. An email-only lead is
-- stored with phone '' (the unique phone index skips empty values).
--
-- Idempotent: safe to re-run. Requires 063.
-- ============================================================

-- ---- 1. brands ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS brands (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id                UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name                      TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  website                   TEXT,
  pipeline_id               UUID REFERENCES pipelines(id) ON DELETE SET NULL,
  whatsapp_config_id        UUID REFERENCES whatsapp_config(id) ON DELETE SET NULL,
  -- Lead owner: new deals from this brand's website are assigned here.
  owner_profile_id          UUID REFERENCES profiles(id) ON DELETE SET NULL,
  -- Phone numbers typed without a country code get this prefix.
  default_country_code      TEXT NOT NULL DEFAULT '91' CHECK (default_country_code ~ '^[0-9]{1,4}$'),
  -- Email sending
  email_provider            TEXT CHECK (email_provider IS NULL OR email_provider IN ('smtp', 'resend')),
  email_from_name           TEXT,
  email_from_address        TEXT,
  email_reply_to            TEXT,
  smtp_host                 TEXT,
  smtp_port                 INTEGER CHECK (smtp_port IS NULL OR smtp_port BETWEEN 1 AND 65535),
  smtp_secure               BOOLEAN NOT NULL DEFAULT TRUE,
  smtp_username             TEXT,
  -- Passwords / API keys live in brand_email_secrets (server only).
  has_email_secret          BOOLEAN NOT NULL DEFAULT FALSE,
  email_daily_limit         INTEGER NOT NULL DEFAULT 300 CHECK (email_daily_limit BETWEEN 1 AND 100000),
  -- Shown under every campaign (address line, why they get this email).
  email_footer              TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, name)
);

CREATE INDEX IF NOT EXISTS idx_brands_account ON brands(account_id);

-- Encrypted SMTP password or Resend API key. RLS on with no policies:
-- only the server (service role) reads or writes it.
CREATE TABLE IF NOT EXISTS brand_email_secrets (
  brand_id          UUID PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
  secret_encrypted  TEXT NOT NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE brand_email_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON brand_email_secrets FROM anon, authenticated;

-- ---- 2. lead_forms --------------------------------------------------------

CREATE TABLE IF NOT EXISTS lead_forms (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  brand_id            UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name                TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  -- SHA-256 of the form key; the key itself is shown once.
  key_hash            TEXT NOT NULL UNIQUE,
  key_prefix          TEXT NOT NULL,
  default_channel     TEXT,
  default_lead_type   TEXT,
  -- Browser posts (Shopify pixel) are only accepted from these origins.
  allowed_origins     TEXT[] NOT NULL DEFAULT '{}',
  active              BOOLEAN NOT NULL DEFAULT TRUE,
  submission_count    INTEGER NOT NULL DEFAULT 0,
  last_submission_at  TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_forms_brand ON lead_forms(account_id, brand_id);

-- ---- 3. contacts + leads --------------------------------------------------

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS lead_brand_id UUID REFERENCES brands(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_lead_brand ON contacts(account_id, lead_brand_id);
CREATE INDEX IF NOT EXISTS idx_contacts_email_lower ON contacts(account_id, lower(email));

ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_source_check;
ALTER TABLE contacts ADD CONSTRAINT contacts_source_check
  CHECK (source IS NULL OR source IN ('whatsapp', 'import', 'manual', 'api', 'broadcast_csv', 'website'));

CREATE TABLE IF NOT EXISTS leads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  brand_id        UUID REFERENCES brands(id) ON DELETE SET NULL,
  lead_form_id    UUID REFERENCES lead_forms(id) ON DELETE SET NULL,
  contact_id      UUID REFERENCES contacts(id) ON DELETE SET NULL,
  deal_id         UUID REFERENCES deals(id) ON DELETE SET NULL,
  name            TEXT,
  email           TEXT,
  phone           TEXT,
  company         TEXT,
  country         TEXT,
  city            TEXT,
  message         TEXT,
  lead_source     TEXT NOT NULL DEFAULT 'Website',
  lead_channel    TEXT,
  lead_type       TEXT,
  page_url        TEXT,
  referrer        TEXT,
  utm_source      TEXT,
  utm_medium      TEXT,
  utm_campaign    TEXT,
  status          TEXT NOT NULL DEFAULT 'new'
                  CHECK (status IN ('new', 'contacted', 'qualified', 'converted', 'junk')),
  owner_profile_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  -- Same email or phone as an earlier lead of this brand.
  is_duplicate    BOOLEAN NOT NULL DEFAULT FALSE,
  duplicate_of    UUID REFERENCES leads(id) ON DELETE SET NULL,
  -- Every other field the form sent, kept as-is.
  extra           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leads_brand_created ON leads(account_id, brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_contact ON leads(contact_id);
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(account_id, brand_id, lower(email));
CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(account_id, brand_id, phone);

-- ---- 4. email ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS email_templates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  brand_id    UUID REFERENCES brands(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  subject     TEXT NOT NULL DEFAULT '',
  preheader   TEXT,
  html        TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_templates_brand ON email_templates(account_id, brand_id);

CREATE TABLE IF NOT EXISTS email_campaigns (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  brand_id          UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  created_by        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name              TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  subject           TEXT NOT NULL DEFAULT '',
  preheader         TEXT,
  html              TEXT NOT NULL DEFAULT '',
  -- Audience filter: { lead_types, lead_channels, lead_statuses, tag_ids,
  -- created_after, include_all_brand_contacts }
  audience          JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(audience) = 'object'),
  status            TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'paused', 'cancelled', 'failed')),
  scheduled_at      TIMESTAMPTZ,
  started_at        TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,
  last_error        TEXT,
  total_recipients  INTEGER NOT NULL DEFAULT 0,
  sent_count        INTEGER NOT NULL DEFAULT 0,
  failed_count      INTEGER NOT NULL DEFAULT 0,
  opened_count      INTEGER NOT NULL DEFAULT 0,
  clicked_count     INTEGER NOT NULL DEFAULT 0,
  unsubscribed_count INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_campaigns_brand ON email_campaigns(account_id, brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_due ON email_campaigns(status, scheduled_at);

CREATE TABLE IF NOT EXISTS email_campaign_recipients (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  campaign_id      UUID NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
  contact_id       UUID REFERENCES contacts(id) ON DELETE SET NULL,
  email            TEXT NOT NULL,
  name             TEXT,
  -- Random, unguessable: used in open / click / unsubscribe links.
  token            TEXT NOT NULL UNIQUE,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  error            TEXT,
  provider_message_id TEXT,
  sent_at          TIMESTAMPTZ,
  opened_at        TIMESTAMPTZ,
  open_count       INTEGER NOT NULL DEFAULT 0,
  clicked_at       TIMESTAMPTZ,
  click_count      INTEGER NOT NULL DEFAULT 0,
  unsubscribed_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_id, email)
);

CREATE INDEX IF NOT EXISTS idx_email_recipients_pending ON email_campaign_recipients(campaign_id, status);

CREATE TABLE IF NOT EXISTS email_unsubscribes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  brand_id    UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  -- Always stored lowercase.
  email       TEXT NOT NULL CHECK (email = lower(email)),
  contact_id  UUID REFERENCES contacts(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL DEFAULT 'link' CHECK (reason IN ('link', 'manual', 'bounce', 'complaint')),
  campaign_id UUID REFERENCES email_campaigns(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_unsubscribes_brand_email
  ON email_unsubscribes(brand_id, email);

-- ---- 5. row level security -------------------------------------------------
-- Members read; agents+ write (admins for brands and lead forms, which
-- hold sending credentials and form keys).

ALTER TABLE brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_unsubscribes ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
  writer TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['brands', 'lead_forms', 'leads', 'email_templates',
                           'email_campaigns', 'email_campaign_recipients', 'email_unsubscribes']
  LOOP
    writer := CASE WHEN t IN ('brands', 'lead_forms') THEN 'admin' ELSE 'agent' END;
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_delete', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (is_account_member(account_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (is_account_member(account_id, %L))', t || '_insert', t, writer);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (is_account_member(account_id, %L))', t || '_update', t, writer);
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE USING (is_account_member(account_id, %L))', t || '_delete', t, writer);
  END LOOP;
END $$;

-- ---- 6. counters ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.email_campaign_bump(
  p_campaign_id UUID,
  p_field TEXT,
  p_by INTEGER DEFAULT 1
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_field NOT IN ('sent_count', 'failed_count', 'opened_count', 'clicked_count', 'unsubscribed_count') THEN
    RAISE EXCEPTION 'bad counter %', p_field;
  END IF;
  EXECUTE format('UPDATE email_campaigns SET %I = %I + $1, updated_at = NOW() WHERE id = $2', p_field, p_field)
    USING p_by, p_campaign_id;
END $$;

REVOKE ALL ON FUNCTION public.email_campaign_bump(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;

-- ---- 7. seed one brand per existing pipeline -------------------------------
-- Pipelines named after a brand become that brand. Runs once per
-- account: skipped when the account already has brands.

INSERT INTO brands (account_id, name, pipeline_id, website)
SELECT p.account_id,
       CASE p.name WHEN 'RMC' THEN 'RMC Collections' ELSE p.name END,
       p.id,
       CASE p.name
         WHEN 'Decordec' THEN 'https://www.decordec.com'
         WHEN 'RMC' THEN 'https://www.rmccollections.com'
         WHEN 'RMC Collections' THEN 'https://www.rmccollections.com'
         WHEN 'Saze Home' THEN 'https://sazehome.com'
       END
FROM pipelines p
WHERE p.name IN ('Decordec', 'RMC', 'RMC Collections', 'Saze Home')
  AND NOT EXISTS (SELECT 1 FROM brands b WHERE b.account_id = p.account_id)
ON CONFLICT (account_id, name) DO NOTHING;

-- ---- 8. realtime: new leads appear live on the Leads page ------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'leads'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE leads;
  END IF;
END $$;

-- ---- 9. redeem_invitation also checks the new tables --------------------
-- (same function as 064, with the 066 tables added to the data check)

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
