-- 071: Zoho-style lead statuses.
-- Adds attempted / pre_qualified / quote_sent / contact_later /
-- not_qualified / lost to the existing new / contacted / qualified /
-- converted / junk. Existing rows keep their value.

ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_status_check;
ALTER TABLE leads ADD CONSTRAINT leads_status_check CHECK (status IN (
  'new', 'attempted', 'contacted', 'pre_qualified', 'qualified', 'quote_sent',
  'contact_later', 'not_qualified', 'lost', 'converted', 'junk'
));
