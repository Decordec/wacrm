import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('nodemailer', () => ({ default: {} }));
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (s: string) => s }));

import { accountResendKey, senderProblem, type BrandSender } from './send';

const brand = (over: Partial<BrandSender> = {}): BrandSender => ({
  id: 'b1',
  name: 'Decordec',
  email_provider: 'resend',
  email_from_name: null,
  email_from_address: 'info@decordec.com',
  email_reply_to: null,
  smtp_host: 'smtp.hostinger.com',
  smtp_port: 465,
  smtp_secure: true,
  smtp_username: 'info@decordec.com',
  email_daily_limit: 500,
  email_footer: null,
  website: null,
  ...over,
});

afterEach(() => {
  delete process.env.RESEND_API_KEY;
});

describe('Resend uses the CRM-wide key', () => {
  it('asks for the CRM key when none is set', () => {
    expect(senderProblem(brand(), false)).toMatch(/RESEND_API_KEY/);
  });

  it('is ready when RESEND_API_KEY is set, even without a brand secret', () => {
    process.env.RESEND_API_KEY = ' re_test ';
    expect(accountResendKey()).toBe('re_test');
    expect(senderProblem(brand(), false)).toBeNull();
  });

  it('still needs the mailbox password for SMTP brands', () => {
    process.env.RESEND_API_KEY = 're_test';
    expect(senderProblem(brand({ email_provider: 'smtp' }), false)).toMatch(/mailbox password/);
  });
});
