// Row shapes for the website-leads and email-campaign screens (migration 066).

export interface BrandRecord {
  id: string;
  name: string;
  website: string | null;
  pipeline_id: string | null;
  whatsapp_config_id: string | null;
  owner_profile_id: string | null;
  default_country_code: string;
  email_provider: 'smtp' | 'resend' | null;
  email_from_name: string | null;
  email_from_address: string | null;
  email_reply_to: string | null;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_secure: boolean;
  smtp_username: string | null;
  has_email_secret: boolean;
  email_daily_limit: number;
  email_footer: string | null;
  inbox_enabled: boolean;
  inbox_auto_lead: boolean;
  imap_host: string | null;
  imap_port: number;
  imap_username: string | null;
  inbox_last_sync_at: string | null;
  inbox_last_error: string | null;
}

export const BRAND_COLUMNS =
  'id, name, website, pipeline_id, whatsapp_config_id, owner_profile_id, default_country_code, email_provider, email_from_name, email_from_address, email_reply_to, smtp_host, smtp_port, smtp_secure, smtp_username, has_email_secret, email_daily_limit, email_footer, inbox_enabled, inbox_auto_lead, imap_host, imap_port, imap_username, inbox_last_sync_at, inbox_last_error';

export interface LeadFormRecord {
  id: string;
  brand_id: string;
  name: string;
  key_prefix: string;
  default_channel: string | null;
  default_lead_type: string | null;
  allowed_origins: string[];
  active: boolean;
  submission_count: number;
  last_submission_at: string | null;
  created_at: string;
}

export const LEAD_FORM_COLUMNS =
  'id, brand_id, name, key_prefix, default_channel, default_lead_type, allowed_origins, active, submission_count, last_submission_at, created_at';

export type LeadStatus =
  | 'new'
  | 'attempted'
  | 'contacted'
  | 'pre_qualified'
  | 'qualified'
  | 'quote_sent'
  | 'contact_later'
  | 'not_qualified'
  | 'lost'
  | 'converted'
  | 'junk';

/** In working order, as in Zoho CRM (migration 071 adds the Zoho ones). */
export const LEAD_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'attempted', label: 'Attempted to contact' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'pre_qualified', label: 'Pre-qualified' },
  { value: 'qualified', label: 'Qualified' },
  { value: 'quote_sent', label: 'Quote sent' },
  { value: 'contact_later', label: 'Contact in future' },
  { value: 'not_qualified', label: 'Not qualified' },
  { value: 'lost', label: 'Lost' },
  { value: 'converted', label: 'Converted' },
  { value: 'junk', label: 'Junk' },
];

export interface LeadRecord {
  id: string;
  brand_id: string | null;
  lead_form_id: string | null;
  contact_id: string | null;
  deal_id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  country: string | null;
  city: string | null;
  message: string | null;
  lead_source: string;
  lead_channel: string | null;
  lead_type: string | null;
  page_url: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  status: LeadStatus;
  owner_profile_id: string | null;
  is_duplicate: boolean;
  duplicate_of: string | null;
  extra: Record<string, string>;
  created_at: string;
}

export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'paused' | 'cancelled' | 'failed';

export interface EmailCampaignRecord {
  id: string;
  brand_id: string;
  name: string;
  subject: string;
  preheader: string | null;
  html: string;
  audience: {
    lead_types?: string[];
    lead_channels?: string[];
    lead_statuses?: string[];
    tag_ids?: string[];
    created_after?: string | null;
  };
  status: CampaignStatus;
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  last_error: string | null;
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  opened_count: number;
  clicked_count: number;
  unsubscribed_count: number;
  created_at: string;
  updated_at: string;
}

export interface EmailTemplateRecord {
  id: string;
  brand_id: string | null;
  name: string;
  subject: string;
  preheader: string | null;
  html: string;
  created_at: string;
  updated_at: string;
}

/** Starter layout for a brand's first template ("<Brand> - Base Template" in Zoho). */
export function baseTemplateHtml(brand: { name: string; website: string | null }): string {
  const site = brand.website ?? '#';
  return `<div style="max-width:600px;margin:0 auto;font:16px/1.6 Georgia,'Times New Roman',serif;color:#2b2b2b">
  <div style="padding:28px 24px;text-align:center;border-bottom:1px solid #eee">
    <a href="${site}" style="font:600 22px/1.2 Georgia,serif;color:#2b2b2b;text-decoration:none;letter-spacing:.04em">${brand.name}</a>
  </div>
  <div style="padding:28px 24px">
    <p>Hi {{first_name|there}},</p>
    <p>Write your message here.</p>
    <p style="text-align:center;margin:32px 0">
      <a href="${site}" style="background:#9B7746;color:#fff;padding:12px 26px;border-radius:6px;text-decoration:none;font-family:Arial,sans-serif;font-size:15px">Explore the collection</a>
    </p>
    <p>Warm regards,<br>Team ${brand.name}</p>
  </div>
</div>`;
}
