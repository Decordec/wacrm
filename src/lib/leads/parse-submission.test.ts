import { describe, expect, it } from 'vitest';

import { normalizeLeadPhone, parseSubmission } from './parse-submission';

describe('parseSubmission', () => {
  it('reads a plain JSON body (RMC handler)', () => {
    const lead = parseSubmission({
      name: 'Asha Rao',
      email: 'ASHA@Example.com',
      phone: '98765 43210',
      company: 'Rao Interiors',
      country: 'India',
      message: 'Need 20 rugs',
      service: 'Wholesale',
      quantity: '20',
    });
    expect(lead).toMatchObject({
      name: 'Asha Rao',
      email: 'asha@example.com',
      phone: '98765 43210',
      company: 'Rao Interiors',
      country: 'India',
      message: 'Need 20 rugs',
      lead_type: 'Wholesale',
      spam: false,
    });
    expect(lead.extra).toEqual({ quantity: '20' });
  });

  it('reads Elementor advanced webhook bodies', () => {
    const lead = parseSubmission({
      form: { id: 'e39caac', name: 'Contact Form' },
      fields: {
        name: { id: 'name', title: 'Name', value: 'Ravi' },
        field_b72e098: { id: 'field_b72e098', title: 'Mobile Number', value: '+91 99999 11111' },
        email: { id: 'email', title: 'Email', value: 'ravi@example.com' },
        message: { id: 'message', title: 'Message', value: 'Hello' },
      },
      meta: { page_url: { title: 'Page URL', value: 'https://sazehome.com/contact/' } },
    });
    expect(lead.name).toBe('Ravi');
    expect(lead.email).toBe('ravi@example.com');
    expect(lead.phone).toBe('+91 99999 11111');
    expect(lead.lead_channel).toBe('Contact Form');
    expect(lead.page_url).toBe('https://sazehome.com/contact/');
    expect(lead.extra).toEqual({});
  });

  it('reads Elementor simple (label-keyed) form bodies and Shopify contact[] names', () => {
    expect(parseSubmission({ 'Your Name': 'A', 'Your Email': 'a@b.co' })).toMatchObject({ name: 'A', email: 'a@b.co' });
    expect(parseSubmission({ 'contact[name]': 'B', 'contact[email]': 'b@b.co', 'contact[body]': 'Hi' })).toMatchObject({
      name: 'B',
      email: 'b@b.co',
      message: 'Hi',
    });
  });

  it('joins first and last name, drops bad emails and secrets', () => {
    const lead = parseSubmission({ first_name: 'Neha', last_name: 'K', email: 'not-an-email', key: 'lf_secret', g_recaptcha_response: 'x' });
    expect(lead.name).toBe('Neha K');
    expect(lead.email).toBeNull();
    expect(lead.extra).toEqual({});
  });

  it('flags the honeypot', () => {
    expect(parseSubmission({ email: 'a@b.co', _gotcha: 'filled' }).spam).toBe(true);
  });
});

describe('normalizeLeadPhone', () => {
  it('adds the brand country code to national numbers', () => {
    expect(normalizeLeadPhone('98765 43210', '91')).toBe('919876543210');
    expect(normalizeLeadPhone('098765-43210', '91')).toBe('919876543210');
  });
  it('keeps international numbers', () => {
    expect(normalizeLeadPhone('+1 (415) 555-1212', '91')).toBe('14155551212');
    expect(normalizeLeadPhone('0044 20 7946 0958', '91')).toBe('442079460958');
    expect(normalizeLeadPhone('919876543210', '91')).toBe('919876543210');
  });
  it('keeps a foreign number typed without a plus', () => {
    expect(normalizeLeadPhone('17788688612', '91')).toBe('17788688612');
    expect(normalizeLeadPhone('1 778 868 8612', '91')).toBe('17788688612');
    expect(normalizeLeadPhone('971501234567', '91')).toBe('971501234567');
  });
  it('rejects junk', () => {
    expect(normalizeLeadPhone('abc', '91')).toBeNull();
    expect(normalizeLeadPhone('12', '91')).toBeNull();
    expect(normalizeLeadPhone(null, '91')).toBeNull();
  });
});
