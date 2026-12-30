// ============================================================
// Suggests a category for an email that reached a brand's mailbox.
//
// Plain rules, no AI: the suggestion is shown with its reason and a
// member can always change it. Order matters: the first rule that
// matches wins.
//   * our own website-form notifications → other (the form already
//     made the lead; making another would double it)
//   * our own outgoing mail / bounces / auto-replies → other
//   * newsletters, notifications, no-reply senders → other
//   * spam words → spam
//   * someone who already has a contact → customer
//   * invoices, purchase orders, shipments, payments → supplier
//   * enquiry words (price, quote, MOQ, sample, catalogue …) → lead
//   * anything else → unsorted (a person decides)
// ============================================================

export type InboxCategory = 'unsorted' | 'lead' | 'customer' | 'supplier' | 'other' | 'spam';

export const INBOX_CATEGORIES: InboxCategory[] = ['unsorted', 'lead', 'customer', 'supplier', 'other', 'spam'];

export interface ClassifyInput {
  fromEmail: string | null;
  fromName?: string | null;
  subject: string | null;
  text: string | null;
  /** Lower-cased header names present on the email. */
  headers?: Record<string, string>;
  /** The brand's own addresses and website domain(s). */
  ownDomains: string[];
  /** True when the sender already has a contact in the CRM. */
  knownContact: boolean;
}

export interface Classification {
  category: InboxCategory;
  reason: string;
}

// Matches the whole local part or one dash/dot-separated piece of it, so
// "messages-noreply" (LinkedIn) and "notification+abc" count too.
const NO_REPLY =
  /(^|[._+-])(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|alerts?|bounces?|newsletters?|news|updates?|marketing|digest|info-noreply)([._+-]|$)/i;

// Platforms whose mail is account news, not enquiries.
const PLATFORM_DOMAINS = /(^|\.)(linkedin\.com|etsy\.com|judge\.me|facebookmail\.com|mailchimp\.com|mcsv\.net|mailchi\.mp)$/i;

const FORM_NOTIFICATION =
  /(new (trade )?enquiry|new (form )?submission|new message from|contact form|new customer message|website enquiry|form submission|elementor|you('|’)ve received a new|new lead)/i;

const AUTO_REPLY = /^(auto(matic)? ?reply|out of (the )?office|undeliverable|delivery status notification|mail delivery (failed|subsystem)|returned mail)/i;

const SPAM_WORDS =
  /(seo (services|ranking|audit)|rank (your|on) (website|google)|backlinks?|guest post|web ?design (services|company)|lottery|crypto|bitcoin|casino|loan offer|increase (your )?(traffic|sales)|first page of google|app development (company|services)|bulk email|lead generation services|dear (sir|madam)\/?(madam)?,? (we|i) (are|am) (a|an) )/i;

const SUPPLIER_WORDS =
  /\b(invoice|proforma|pro-forma|purchase order|p\.?o\.? ?(no|number|#)|payment (advice|receipt|received|reminder)|remittance|statement of account|shipment|tracking (number|id)|bill of lading|\bawb\b|dispatch(ed)?|consignment|gst ?invoice|e-?way bill|debit note|credit note)\b/i;

const LEAD_WORDS =
  /\b(quote|quotation|price ?list|pricing|prices?|rates?|cost|moq|minimum order|samples?|catalog(ue)?s?|wholesale|bulk|distributor|dealer(ship)?|importer|retailer|stockist|enquiry|inquiry|interested in|requirement|looking for|custom (rug|carpet|size|design|order)|order (for|of) \d+|hospitality|hotel project|project for|supply|source|sourcing|collaborat(e|ion))\b/i;

function domainOf(email: string | null): string | null {
  if (!email) return null;
  const at = email.lastIndexOf('@');
  return at > 0 ? email.slice(at + 1).toLowerCase() : null;
}

function isOwnDomain(domain: string | null, own: string[]): boolean {
  if (!domain) return false;
  return own.some((d) => {
    const o = d.toLowerCase().replace(/^www\./, '');
    return domain === o || domain.endsWith(`.${o}`);
  });
}

export function classifyEmail(input: ClassifyInput): Classification {
  const subject = (input.subject ?? '').trim();
  const text = (input.text ?? '').slice(0, 6000);
  const from = (input.fromEmail ?? '').toLowerCase();
  const local = from.split('@')[0] ?? '';
  const domain = domainOf(from);
  const headers = input.headers ?? {};
  const own = isOwnDomain(domain, input.ownDomains);

  if (FORM_NOTIFICATION.test(subject) && (own || NO_REPLY.test(local) || /wordpress|shopify|elementor/i.test(from))) {
    return { category: 'other', reason: 'Website form notification (the form already made the lead)' };
  }
  if (AUTO_REPLY.test(subject) || headers['auto-submitted'] && headers['auto-submitted'] !== 'no') {
    return { category: 'other', reason: 'Automatic reply or bounce' };
  }
  if (own) {
    return { category: 'other', reason: 'Sent from our own domain' };
  }
  if (
    NO_REPLY.test(local) ||
    (domain && PLATFORM_DOMAINS.test(domain)) ||
    headers['list-unsubscribe'] ||
    /^(bulk|list|junk)$/i.test(headers['precedence'] ?? '')
  ) {
    return { category: 'other', reason: 'Newsletter or automatic notification' };
  }
  const haystack = `${subject}\n${text}`;
  if (SPAM_WORDS.test(haystack)) {
    return { category: 'spam', reason: 'Looks like a sales pitch or spam' };
  }
  if (input.knownContact) {
    if (LEAD_WORDS.test(haystack)) return { category: 'lead', reason: 'Existing contact asking about products or prices' };
    return { category: 'customer', reason: 'Sender is already a contact' };
  }
  if (SUPPLIER_WORDS.test(haystack)) {
    return { category: 'supplier', reason: 'Mentions an invoice, order, payment or shipment' };
  }
  const m = haystack.match(LEAD_WORDS);
  if (m) {
    return { category: 'lead', reason: `Enquiry words ("${m[0].toLowerCase()}")` };
  }
  return { category: 'unsorted', reason: 'No rule matched; needs a person to decide' };
}

/** First phone-looking number in a text (for leads made from an email). */
export function extractPhone(text: string | null): string | null {
  if (!text) return null;
  const re = /(?:\+|00)?\d[\d\s().-]{8,18}\d/g;
  for (const m of text.matchAll(re)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15 && !/^(19|20)\d{6}$/.test(digits)) {
      return m[0].trim().startsWith('+') ? `+${digits}` : digits;
    }
  }
  return null;
}

/** Plain-text snippet for the list view. */
export function makeSnippet(text: string | null, max = 220): string {
  return (text ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
