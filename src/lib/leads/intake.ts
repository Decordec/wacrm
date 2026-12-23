// ============================================================
// Website lead intake — what Zoho's webform did, inside the CRM.
//
// One submission becomes:
//   * a `leads` row (Lead Source "Website", Channel, Type, page, UTM …),
//     flagged as a duplicate when the brand already has a lead with the
//     same email or phone (Zoho's "Approve Leads" queue);
//   * a contact, found by phone or email, or created with source
//     "website" and the brand that brought them in;
//   * a deal in the brand's pipeline, first stage, assigned to the
//     brand's lead owner — unless the contact already has an open deal
//     there, in which case the enquiry is added to that deal's notes;
//   * a contact note with the enquiry, so it shows on the contact page.
//
// No message of any kind is sent to the visitor.
// Runs with the service-role client: the caller is a website, not a
// signed-in member. Every write is scoped to the form's account.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { findExistingContact, isUniqueViolation } from '@/lib/contacts/dedupe';
import { normalizeLeadPhone, type ParsedLead } from './parse-submission';

export interface LeadFormRow {
  id: string;
  account_id: string;
  brand_id: string;
  name: string;
  default_channel: string | null;
  default_lead_type: string | null;
  allowed_origins: string[];
  active: boolean;
}

export interface BrandRow {
  id: string;
  account_id: string;
  name: string;
  pipeline_id: string | null;
  owner_profile_id: string | null;
  default_country_code: string;
}

export interface IntakeResult {
  leadId: string;
  contactId: string | null;
  dealId: string | null;
  duplicate: boolean;
}

export class IntakeError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function auditUserId(db: SupabaseClient, accountId: string): Promise<string> {
  const { data } = await db
    .from('accounts')
    .select('owner_user_id')
    .eq('id', accountId)
    .maybeSingle();
  const owner = data?.owner_user_id as string | undefined;
  if (!owner) throw new IntakeError('Account owner could not be resolved', 500);
  return owner;
}

async function findContactByEmail(
  db: SupabaseClient,
  accountId: string,
  email: string,
): Promise<{ id: string; name: string | null; email: string | null; company: string | null; lead_brand_id: string | null } | null> {
  const { data } = await db
    .from('contacts')
    .select('id, name, email, company, lead_brand_id')
    .eq('account_id', accountId)
    .ilike('email', email.replace(/[%_\\]/g, (c) => `\\${c}`))
    .order('created_at', { ascending: true })
    .limit(1);
  return (data?.[0] as never) ?? null;
}

/** Find or create the contact for a lead. Fills blanks on an existing one. */
async function resolveContact(
  db: SupabaseClient,
  brand: BrandRow,
  ownerUserId: string,
  lead: ParsedLead,
  phone: string | null,
  contactSource: 'website' | 'email' = 'website',
): Promise<{ id: string; created: boolean }> {
  let existing: { id: string; name?: string | null; email?: string | null; company?: string | null; lead_brand_id?: string | null } | null = null;
  if (phone) {
    const byPhone = await findExistingContact(db, brand.account_id, phone);
    if (byPhone) existing = byPhone as never;
  }
  if (!existing && lead.email) {
    existing = await findContactByEmail(db, brand.account_id, lead.email);
  }

  if (existing) {
    const patch: Record<string, unknown> = {};
    const placeholderName = !existing.name || /^\+?\d+$/.test(existing.name);
    if (lead.name && placeholderName) patch.name = lead.name;
    if (lead.email && !existing.email) patch.email = lead.email;
    if (lead.company && !existing.company) patch.company = lead.company;
    if (!existing.lead_brand_id) patch.lead_brand_id = brand.id;
    if (Object.keys(patch).length) {
      patch.updated_at = new Date().toISOString();
      await db.from('contacts').update(patch).eq('id', existing.id).eq('account_id', brand.account_id);
    }
    return { id: existing.id, created: false };
  }

  const insert = {
    account_id: brand.account_id,
    user_id: ownerUserId,
    phone: phone ?? '',
    name: lead.name ?? lead.email ?? phone ?? 'Website lead',
    email: lead.email,
    company: lead.company,
    source: contactSource,
    lead_brand_id: brand.id,
  };
  const { data, error } = await db.from('contacts').insert(insert).select('id').single();
  if (error || !data) {
    if (phone && isUniqueViolation(error)) {
      const raced = await findExistingContact(db, brand.account_id, phone);
      if (raced) return { id: raced.id, created: false };
    }
    console.error('[leads/intake] contact insert failed:', error?.message);
    throw new IntakeError('Could not save the contact', 500);
  }
  return { id: data.id as string, created: true };
}

function enquiryText(lead: ParsedLead, formName: string, source: 'Website' | 'Email' = 'Website'): string {
  const lines = [
    `${source === 'Email' ? 'Email enquiry' : 'Website enquiry'} (${formName})`,
    lead.lead_type ? `Type: ${lead.lead_type}` : null,
    lead.lead_channel ? `Channel: ${lead.lead_channel}` : null,
    lead.company ? `Company: ${lead.company}` : null,
    lead.country ? `Country: ${lead.country}` : null,
    lead.city ? `City: ${lead.city}` : null,
    lead.page_url ? `Page: ${lead.page_url}` : null,
    ...Object.entries(lead.extra).slice(0, 15).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`),
    lead.message ? `\n${lead.message}` : null,
  ].filter(Boolean);
  return lines.join('\n').slice(0, 8000);
}

async function resolveDeal(
  db: SupabaseClient,
  brand: BrandRow,
  ownerUserId: string,
  contactId: string,
  lead: ParsedLead,
  note: string,
): Promise<string | null> {
  if (!brand.pipeline_id) return null;

  const { data: open } = await db
    .from('deals')
    .select('id, notes')
    .eq('account_id', brand.account_id)
    .eq('pipeline_id', brand.pipeline_id)
    .eq('contact_id', contactId)
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(1);
  if (open?.[0]) {
    const prev = (open[0].notes as string | null) ?? '';
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const notes = `${prev ? `${prev}\n\n` : ''}[${stamp} UTC] ${note}`.slice(-20000);
    await db.from('deals').update({ notes, updated_at: new Date().toISOString() }).eq('id', open[0].id);
    return open[0].id as string;
  }

  const { data: stages } = await db
    .from('pipeline_stages')
    .select('id')
    .eq('pipeline_id', brand.pipeline_id)
    .order('position', { ascending: true })
    .limit(1);
  const stageId = stages?.[0]?.id as string | undefined;
  if (!stageId) return null;

  const { data: account } = await db
    .from('accounts')
    .select('default_currency')
    .eq('id', brand.account_id)
    .maybeSingle();

  const who = lead.name ?? lead.email ?? lead.phone ?? 'Website lead';
  const what = lead.lead_type ?? lead.lead_channel ?? 'Website enquiry';
  const { data, error } = await db
    .from('deals')
    .insert({
      account_id: brand.account_id,
      user_id: ownerUserId,
      pipeline_id: brand.pipeline_id,
      stage_id: stageId,
      contact_id: contactId,
      title: `${who} · ${what}`.slice(0, 200),
      notes: note,
      assigned_to: brand.owner_profile_id,
      ...(account?.default_currency ? { currency: account.default_currency } : {}),
    })
    .select('id')
    .single();
  if (error) {
    console.error('[leads/intake] deal insert failed:', error.message);
    return null;
  }
  return (data?.id as string) ?? null;
}

async function findDuplicateLead(
  db: SupabaseClient,
  brand: BrandRow,
  email: string | null,
  phone: string | null,
): Promise<string | null> {
  const ors: string[] = [];
  if (email) ors.push(`email.eq.${email.replace(/[,()]/g, '')}`);
  if (phone) ors.push(`phone.eq.${phone}`);
  if (!ors.length) return null;
  const { data } = await db
    .from('leads')
    .select('id')
    .eq('account_id', brand.account_id)
    .eq('brand_id', brand.id)
    .or(ors.join(','))
    .order('created_at', { ascending: true })
    .limit(1);
  return (data?.[0]?.id as string) ?? null;
}

export interface IngestOptions {
  /** "Website" (default) for form posts, "Email" for leads made from the inbox. */
  source?: 'Website' | 'Email';
}

export async function ingestLead(
  db: SupabaseClient,
  form: LeadFormRow | null,
  brand: BrandRow,
  lead: ParsedLead,
  opts: IngestOptions = {},
): Promise<IntakeResult> {
  const source = opts.source ?? 'Website';
  const phone = normalizeLeadPhone(lead.phone, brand.default_country_code);
  if (!lead.email && !phone) {
    throw new IntakeError('A lead needs an email address or a phone number', 422);
  }

  lead.lead_channel = lead.lead_channel ?? form?.default_channel ?? null;
  lead.lead_type = lead.lead_type ?? form?.default_lead_type ?? null;

  const duplicateOf = await findDuplicateLead(db, brand, lead.email, phone);
  const ownerUserId = await auditUserId(db, brand.account_id);
  const contact = await resolveContact(db, brand, ownerUserId, lead, phone, source === 'Email' ? 'email' : 'website');

  const note = enquiryText(lead, form?.name ?? `${brand.name} mailbox`, source);
  const dealId = await resolveDeal(db, brand, ownerUserId, contact.id, lead, note);

  await db.from('contact_notes').insert({
    account_id: brand.account_id,
    contact_id: contact.id,
    user_id: ownerUserId,
    note_text: note,
  });

  const { data, error } = await db
    .from('leads')
    .insert({
      account_id: brand.account_id,
      brand_id: brand.id,
      lead_form_id: form?.id ?? null,
      contact_id: contact.id,
      deal_id: dealId,
      name: lead.name,
      email: lead.email,
      phone,
      company: lead.company,
      country: lead.country,
      city: lead.city,
      message: lead.message,
      lead_source: source,
      lead_channel: lead.lead_channel,
      lead_type: lead.lead_type,
      page_url: lead.page_url,
      referrer: lead.referrer,
      utm_source: lead.utm_source,
      utm_medium: lead.utm_medium,
      utm_campaign: lead.utm_campaign,
      owner_profile_id: brand.owner_profile_id,
      is_duplicate: duplicateOf != null,
      duplicate_of: duplicateOf,
      extra: lead.extra,
    })
    .select('id')
    .single();
  if (error || !data) {
    console.error('[leads/intake] lead insert failed:', error?.message);
    throw new IntakeError('Could not save the lead', 500);
  }

  if (form) {
  const { data: counts } = await db
    .from('lead_forms')
    .select('submission_count')
    .eq('id', form.id)
    .maybeSingle();
  await db
    .from('lead_forms')
    .update({
      submission_count: ((counts?.submission_count as number) ?? 0) + 1,
      last_submission_at: new Date().toISOString(),
    })
    .eq('id', form.id);
  }

  return { leadId: data.id as string, contactId: contact.id, dealId, duplicate: duplicateOf != null };
}
