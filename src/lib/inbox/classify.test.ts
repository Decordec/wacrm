import { describe, expect, it } from 'vitest';

import { classifyEmail, extractPhone, makeSnippet } from './classify';

const base = { ownDomains: ['rmccollections.com'], knownContact: false, headers: {} };

describe('classifyEmail', () => {
  it('treats our own form notifications as other (no double lead)', () => {
    const r = classifyEmail({ ...base, fromEmail: 'noreply@rmccollections.com', subject: 'New Trade Enquiry #41', text: 'Name: X' });
    expect(r.category).toBe('other');
  });
  it('sorts a buyer asking for prices as a lead', () => {
    const r = classifyEmail({ ...base, fromEmail: 'buyer@hotelgroup.ae', subject: 'Rugs for our new property', text: 'Please send your price list and MOQ for 200 pieces.' });
    expect(r.category).toBe('lead');
  });
  it('sorts invoices as supplier', () => {
    const r = classifyEmail({ ...base, fromEmail: 'accounts@yarnmill.in', subject: 'Invoice 2231 for December', text: 'Please find attached.' });
    expect(r.category).toBe('supplier');
  });
  it('sorts newsletters as other', () => {
    const r = classifyEmail({ ...base, fromEmail: 'news@shop.com', subject: 'Our winter sale', text: 'Prices slashed', headers: { 'list-unsubscribe': '<mailto:x>' } });
    expect(r.category).toBe('other');
  });
  it('sorts SEO pitches as spam', () => {
    const r = classifyEmail({ ...base, fromEmail: 'raj@seoexperts.biz', subject: 'Get your website on the first page of Google', text: 'We offer SEO services' });
    expect(r.category).toBe('spam');
  });
  it('sorts known contacts as customer unless they ask about products', () => {
    expect(classifyEmail({ ...base, knownContact: true, fromEmail: 'a@b.com', subject: 'Thanks', text: 'Got the parcel.' }).category).toBe('customer');
    expect(classifyEmail({ ...base, knownContact: true, fromEmail: 'a@b.com', subject: 'Re: samples', text: 'Can you quote 50 more?' }).category).toBe('lead');
  });
  it('sorts platform notifications as other, even with enquiry words', () => {
    const li = classifyEmail({ ...base, fromEmail: 'messages-noreply@linkedin.com', subject: 'People are noticing your page', text: 'discover potential new clients interested in your page' });
    expect(li.category).toBe('other');
    const etsy = classifyEmail({ ...base, fromEmail: 'hello@etsy.com', subject: 'This week in your shop', text: 'prices and wholesale tips' });
    expect(etsy.category).toBe('other');
  });
  it('does not treat a person named like a keyword as no-reply', () => {
    const r = classifyEmail({ ...base, fromEmail: 'newsom@buyer.com', subject: 'Quote please', text: 'price list' });
    expect(r.category).toBe('lead');
  });
  it('leaves the rest unsorted', () => {
    expect(classifyEmail({ ...base, fromEmail: 'a@b.com', subject: 'Hello', text: 'Call me back' }).category).toBe('unsorted');
  });
  it('treats bounces as other', () => {
    expect(classifyEmail({ ...base, fromEmail: 'mailer-daemon@googlemail.com', subject: 'Delivery Status Notification (Failure)', text: '' }).category).toBe('other');
  });
});

describe('extractPhone', () => {
  it('finds an international number', () => {
    expect(extractPhone('Call me on +971 50 123 4567 please')).toBe('+971501234567');
  });
  it('finds a local number', () => {
    expect(extractPhone('Mobile: 98765 43210')).toBe('9876543210');
  });
  it('ignores short numbers and dates', () => {
    expect(extractPhone('Order 1234 on 20261223')).toBeNull();
  });
});

describe('makeSnippet', () => {
  it('drops quoted lines and squashes whitespace', () => {
    expect(makeSnippet('Hi there\n\n> old reply\nThanks')).toBe('Hi there Thanks');
  });
});
