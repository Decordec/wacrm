-- ============================================================
-- 070: who an invite is for.
--
-- The Invite dialog takes the person's email and WhatsApp number.
-- Keeping them on the invite lets the Members page show who each
-- pending invite is for, resend it, and lets the invite sign-up
-- check that the link is used with the email it was sent to.
-- Admin-only like the rest of account_invitations (existing RLS).
-- ============================================================

ALTER TABLE account_invitations
  ADD COLUMN IF NOT EXISTS invitee_email TEXT,
  ADD COLUMN IF NOT EXISTS invitee_phone TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'account_invitations_invitee_email_chk') THEN
    ALTER TABLE account_invitations
      ADD CONSTRAINT account_invitations_invitee_email_chk
      CHECK (invitee_email IS NULL OR (char_length(invitee_email) <= 254 AND invitee_email = lower(invitee_email)));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'account_invitations_invitee_phone_chk') THEN
    ALTER TABLE account_invitations
      ADD CONSTRAINT account_invitations_invitee_phone_chk
      CHECK (invitee_phone IS NULL OR invitee_phone ~ '^[0-9]{11,15}$');
  END IF;
END $$;
