import { describe, expect, it } from 'vitest';

import {
  cleanInviteEmail,
  cleanInvitePhone,
  inviteEmailHtml,
  inviteMessage,
  mailtoInviteUrl,
  whatsappInviteUrl,
} from './invite-contact';

describe('cleanInviteEmail', () => {
  it('accepts and lower-cases a normal address', () => {
    expect(cleanInviteEmail('  Sara@Example.COM ')).toBe('sara@example.com');
  });
  it('rejects junk and header tricks', () => {
    expect(cleanInviteEmail('sara')).toBeNull();
    expect(cleanInviteEmail('a@b.com, c@d.com')).toBeNull();
    expect(cleanInviteEmail('a@b.com\nbcc:x@y.com')).toBeNull();
    expect(cleanInviteEmail(42)).toBeNull();
  });
});

describe('cleanInvitePhone', () => {
  it('adds 91 to a 10-digit Indian number', () => {
    expect(cleanInvitePhone('98100 12345')).toBe('919810012345');
    expect(cleanInvitePhone('098100 12345')).toBe('919810012345');
  });
  it('keeps numbers that already have a country code', () => {
    expect(cleanInvitePhone('+91 98100-12345')).toBe('919810012345');
    expect(cleanInvitePhone('+1 (555) 430 7259')).toBe('15554307259');
    expect(cleanInvitePhone('0044 7700 900123')).toBe('447700900123');
  });
  it('rejects too short or too long', () => {
    expect(cleanInvitePhone('12345')).toBeNull();
    expect(cleanInvitePhone('1234567890123456')).toBeNull();
    expect(cleanInvitePhone('')).toBeNull();
  });
});

describe('invite links', () => {
  const msg = inviteMessage({ teamName: 'Decordec', inviteeName: 'Sara', roleLabel: 'Agent', days: 7, url: 'https://x.test/join/abc' });
  it('builds the message', () => {
    expect(msg).toContain('Hi Sara,');
    expect(msg).toContain('https://x.test/join/abc');
    expect(msg).toContain('7 days');
  });
  it('builds wa.me with and without a number', () => {
    expect(whatsappInviteUrl('919810012345', 'hi there')).toBe('https://wa.me/919810012345?text=hi%20there');
    expect(whatsappInviteUrl(null, 'hi')).toBe('https://wa.me/?text=hi');
  });
  it('builds mailto with encoded parts', () => {
    expect(mailtoInviteUrl('a@b.com', 'S & T', 'x\ny')).toBe('mailto:a%40b.com?subject=S%20%26%20T&body=x%0Ay');
  });
  it('escapes HTML in the email', () => {
    const html = inviteEmailHtml({ teamName: '<b>T</b>', inviteeName: '<i>', roleLabel: 'Agent', days: 1, url: 'https://x.test/join/a"b' });
    expect(html).not.toContain('<b>T</b>');
    expect(html).toContain('&lt;b&gt;T&lt;/b&gt;');
    expect(html).toContain('a&quot;b');
    expect(html).toContain('1 day.');
  });
});
