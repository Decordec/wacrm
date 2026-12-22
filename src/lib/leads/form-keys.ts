// ============================================================
// Lead form keys — the secret a website posts its enquiries with.
//
// Same scheme as API keys (src/lib/api-keys/keys.ts): 32 random bytes,
// only the SHA-256 hash is stored, the plaintext is shown once. Each
// site gets its own key, so one site's code never carries another's.
// ============================================================

import { createHash, randomBytes } from 'node:crypto';

export const LEAD_FORM_KEY_PREFIX = 'lf_';

export interface GeneratedLeadFormKey {
  plaintext: string;
  hash: string;
  prefix: string;
}

export function generateLeadFormKey(): GeneratedLeadFormKey {
  const body = randomBytes(32).toString('base64url');
  const plaintext = `${LEAD_FORM_KEY_PREFIX}${body}`;
  return {
    plaintext,
    hash: hashLeadFormKey(plaintext),
    prefix: `${LEAD_FORM_KEY_PREFIX}${body.slice(0, 8)}`,
  };
}

export function hashLeadFormKey(plaintext: string): string {
  return createHash('sha256').update(plaintext, 'utf8').digest('hex');
}

/** Cheap shape check before any database lookup. */
export function looksLikeLeadFormKey(value: string | null | undefined): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(LEAD_FORM_KEY_PREFIX) &&
    /^[A-Za-z0-9_-]{40,60}$/.test(value.slice(LEAD_FORM_KEY_PREFIX.length))
  );
}
