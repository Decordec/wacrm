// ============================================================
// Turn whatever a website form posts into one lead shape.
//
// Sites send their fields under their own names: the RMC handler posts
// JSON, Elementor's webhook posts either "simple" form fields keyed by
// label ("Name", "Your Email") or "advanced" JSON
// ({ fields: { id: { title, value } }, meta: { page_url } }), and the
// Shopify pixel posts contact[name] / contact[email]. Everything is
// flattened, matched against a list of aliases per lead field, and the
// fields nobody claimed are kept in `extra`.
// ============================================================

export interface ParsedLead {
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  country: string | null;
  city: string | null;
  message: string | null;
  lead_channel: string | null;
  lead_type: string | null;
  page_url: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  extra: Record<string, string>;
  /** True when the hidden honeypot field was filled in (a bot). */
  spam: boolean;
}

const MAX_FIELD = 5000;
const MAX_EXTRA_FIELDS = 40;

/** Lowercase, drop brackets / punctuation: "contact[Your Email]" → "contact_your_email". */
export function normalizeKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const ALIASES: Record<Exclude<keyof ParsedLead, 'extra' | 'spam'>, string[]> = {
  name: ['name', 'full_name', 'fullname', 'your_name', 'contact_name', 'customer_name', 'contact_full_name'],
  email: ['email', 'email_address', 'your_email', 'e_mail', 'contact_email', 'mail'],
  phone: ['phone', 'phone_number', 'mobile', 'mobile_number', 'tel', 'telephone', 'contact_phone', 'your_phone', 'whatsapp', 'whatsapp_number', 'contact_number'],
  company: ['company', 'company_name', 'business', 'business_name', 'organisation', 'organization', 'firm', 'contact_company'],
  country: ['country', 'contact_country'],
  city: ['city', 'town', 'location', 'contact_city'],
  message: ['message', 'msg', 'comments', 'comment', 'enquiry', 'inquiry', 'requirement', 'requirements', 'details', 'your_message', 'contact_body', 'body', 'description'],
  lead_channel: ['lead_channel', 'channel', 'form_name', 'form'],
  lead_type: ['lead_type', 'type', 'enquiry_type', 'inquiry_type', 'service', 'interest', 'subject', 'product_interest'],
  page_url: ['page_url', 'page', 'url', 'source_url', 'referer_url', 'landing_page'],
  referrer: ['referrer', 'referer', 'http_referer'],
  utm_source: ['utm_source'],
  utm_medium: ['utm_medium'],
  utm_campaign: ['utm_campaign'],
};

const FIRST_NAME = ['first_name', 'firstname', 'fname', 'contact_first_name'];
const LAST_NAME = ['last_name', 'lastname', 'lname', 'surname', 'contact_last_name'];
const HONEYPOT = ['gotcha', 'hp', 'honeypot', 'website_hp', 'bot_field'];
// Never kept in `extra`: secrets and transport noise.
const DROP = new Set(['key', 'form_key', 'lead_form_key', 'api_key', 'token', 'g_recaptcha_response', 'cf_turnstile_response', 'csrf', '_token', 'nonce', 'action', 'form_id', 'post_id', 'queried_id', 'referer_title']);

function clean(value: unknown): string | null {
  if (value == null) return null;
  let s: string;
  if (typeof value === 'string') s = value;
  else if (typeof value === 'number' || typeof value === 'boolean') s = String(value);
  else if (Array.isArray(value)) s = value.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(', ');
  else return null;
  s = s.replace(/\u0000/g, '').trim();
  if (!s) return null;
  return s.length > MAX_FIELD ? s.slice(0, MAX_FIELD) : s;
}

/**
 * Flatten a body into normalized key → value. Understands Elementor's
 * advanced webhook shape ({ fields: { id: { title, value } } }) and
 * nested objects one level deep ({ contact: { name } } → contact_name).
 */
export function flattenSubmission(body: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!body || typeof body !== 'object') return out;
  const root = body as Record<string, unknown>;

  const put = (key: string, value: unknown) => {
    const k = normalizeKey(key);
    const v = clean(value);
    if (!k || v == null || out.has(k)) return;
    out.set(k, v);
  };

  // Elementor "advanced" webhook.
  const fields = root.fields;
  if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
    for (const [id, raw] of Object.entries(fields as Record<string, unknown>)) {
      if (raw && typeof raw === 'object' && 'value' in (raw as Record<string, unknown>)) {
        const f = raw as Record<string, unknown>;
        // Key by the field's label; fall back to its id only when it has none,
        // so one field isn't stored twice.
        const title = typeof f.title === 'string' && f.title.trim() ? f.title : id;
        put(title, f.value);
      } else {
        put(id, raw);
      }
    }
  }
  const meta = root.meta;
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    for (const [k, raw] of Object.entries(meta as Record<string, unknown>)) {
      const v = raw && typeof raw === 'object' && 'value' in (raw as Record<string, unknown>)
        ? (raw as Record<string, unknown>).value
        : raw;
      put(k, v);
    }
  }

  for (const [key, value] of Object.entries(root)) {
    if (key === 'fields' || key === 'meta') continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [sub, v] of Object.entries(value as Record<string, unknown>)) {
        put(`${key}_${sub}`, v);
      }
      continue;
    }
    put(key, value);
  }
  return out;
}

function take(map: Map<string, string>, keys: string[], used: Set<string>): string | null {
  for (const k of keys) {
    const v = map.get(k);
    if (v != null) {
      used.add(k);
      return v;
    }
  }
  return null;
}

export function parseSubmission(body: unknown): ParsedLead {
  const map = flattenSubmission(body);
  const used = new Set<string>();

  const spam = HONEYPOT.some((k) => (map.get(k) ?? '') !== '');
  HONEYPOT.forEach((k) => used.add(k));

  const lead: ParsedLead = {
    name: take(map, ALIASES.name, used),
    email: take(map, ALIASES.email, used),
    phone: take(map, ALIASES.phone, used),
    company: take(map, ALIASES.company, used),
    country: take(map, ALIASES.country, used),
    city: take(map, ALIASES.city, used),
    message: take(map, ALIASES.message, used),
    lead_channel: take(map, ALIASES.lead_channel, used),
    lead_type: take(map, ALIASES.lead_type, used),
    page_url: take(map, ALIASES.page_url, used),
    referrer: take(map, ALIASES.referrer, used),
    utm_source: take(map, ALIASES.utm_source, used),
    utm_medium: take(map, ALIASES.utm_medium, used),
    utm_campaign: take(map, ALIASES.utm_campaign, used),
    extra: {},
    spam,
  };

  if (!lead.name) {
    const first = take(map, FIRST_NAME, used);
    const last = take(map, LAST_NAME, used);
    const joined = [first, last].filter(Boolean).join(' ').trim();
    lead.name = joined || null;
  }

  // Fuzzy fallback for labels like "Your Email Address" or "Mobile No.".
  for (const [k, v] of map) {
    if (used.has(k)) continue;
    if (!lead.email && /(^|_)e?mail(_|$)/.test(k) && v.includes('@')) {
      lead.email = v;
      used.add(k);
    } else if (!lead.phone && /(phone|mobile|whatsapp|contact_no)/.test(k)) {
      lead.phone = v;
      used.add(k);
    } else if (!lead.name && /(^|_)name(_|$)/.test(k)) {
      lead.name = v;
      used.add(k);
    }
  }

  if (lead.email) {
    const e = lead.email.toLowerCase();
    lead.email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null;
  }

  let count = 0;
  for (const [k, v] of map) {
    if (used.has(k) || DROP.has(k)) continue;
    if (count >= MAX_EXTRA_FIELDS) break;
    lead.extra[k] = v;
    count++;
  }
  return lead;
}

/**
 * Normalize a phone typed on a website into digits with country code,
 * or null. "+91 98765 43210" → "919876543210"; "098765 43210" with
 * default country 91 → "919876543210"; "9876543210" → "919876543210".
 */
export function normalizeLeadPhone(raw: string | null, defaultCountryCode: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  if (trimmed.startsWith('+')) {
    // already international
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else {
    digits = digits.replace(/^0+/, '');
    const cc = defaultCountryCode.replace(/\D/g, '');
    // A national number (10 digits or fewer, e.g. Indian mobiles) gets the
    // brand's code. A longer number already carries a country code, such
    // as a Canadian "1 778 868 8612" typed without "+", so it is kept.
    if (digits.length <= 10) digits = cc + digits;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
