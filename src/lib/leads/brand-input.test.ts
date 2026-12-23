import { describe, expect, it } from 'vitest';

import { brandPatchFromBody } from './brand-input';

describe('brandPatchFromBody inbox fields', () => {
  it('accepts a real IMAP host and port', () => {
    expect(brandPatchFromBody({ imap_host: 'imap.gmail.com', imap_port: 993, inbox_enabled: true })).toEqual({
      patch: { imap_host: 'imap.gmail.com', imap_port: 993, inbox_enabled: true },
    });
  });
  it('rejects internal addresses and odd ports', () => {
    for (const h of ['127.0.0.1', 'localhost', '169.254.169.254', 'db.internal', 'intranet']) {
      expect('error' in brandPatchFromBody({ imap_host: h })).toBe(true);
    }
    expect('error' in brandPatchFromBody({ imap_port: 22 })).toBe(true);
  });
  it('validates the mailbox address', () => {
    expect('error' in brandPatchFromBody({ imap_username: 'not-an-email' })).toBe(true);
  });
});
