-- ============================================================
-- 068: Only admins can start email campaigns, and only the server
-- writes delivery and unsubscribe records.
--
-- Security review 2026-12-23 found that an agent could start or resume
-- a campaign by updating email_campaigns.status straight through the
-- API (RLS allowed agent updates), skipping the admin-only send route.
-- Agents could also add recipients to a running campaign, or delete
-- unsubscribes. Signed-in members now need admin for those; the
-- server (service role, no auth.uid()) is unaffected.
-- Idempotent: safe to re-run. Requires 066 and 067.
-- ============================================================

CREATE OR REPLACE FUNCTION public.email_campaign_send_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Server-side jobs run without a signed-in user.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.status IN ('scheduled', 'sending')
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
     AND NOT is_account_member(NEW.account_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can schedule or send a campaign' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND NOT is_account_member(NEW.account_id, 'admin') THEN
    -- Results are written by the server only.
    NEW.sent_count := OLD.sent_count;
    NEW.failed_count := OLD.failed_count;
    NEW.opened_count := OLD.opened_count;
    NEW.clicked_count := OLD.clicked_count;
    NEW.unsubscribed_count := OLD.unsubscribed_count;
    NEW.total_recipients := OLD.total_recipients;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS email_campaign_send_guard ON email_campaigns;
CREATE TRIGGER email_campaign_send_guard
  BEFORE INSERT OR UPDATE ON email_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.email_campaign_send_guard();

-- Delivery rows and unsubscribes: read by members, written by the
-- server (and admins, for corrections).
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['email_campaign_recipients', 'email_unsubscribes', 'inbox_emails']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (is_account_member(account_id, %L))', t || '_insert', t, 'admin');
    IF t <> 'inbox_emails' THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_update', t);
      EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (is_account_member(account_id, %L))', t || '_update', t, 'admin');
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_delete', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE USING (is_account_member(account_id, %L))', t || '_delete', t, 'admin');
  END LOOP;
END $$;
