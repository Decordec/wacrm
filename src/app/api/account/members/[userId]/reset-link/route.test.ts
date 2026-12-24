import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  ctx: { userId: '00000000-0000-0000-0000-00000000000a', role: 'admin', accountId: 'acc' },
  member: null as null | { user_id: string; account_role: string },
  generateLink: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({
    ...m.ctx,
    supabase: {
      from: () => ({
        select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.member }) }) }) }),
      }),
    },
  }),
  toErrorResponse: (e: unknown) => new Response(String(e), { status: 500 }),
}));
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { email: 'agent@example.com' } }, error: null }),
        generateLink: m.generateLink,
      },
    },
  }),
}));

import { POST } from './route';

const target = '00000000-0000-0000-0000-00000000000b';
const call = (id = target) =>
  POST(new Request(`https://brandhub-crm.vercel.app/api/account/members/${id}/reset-link`, { method: 'POST' }), {
    params: Promise.resolve({ userId: id }),
  });

describe('POST reset-link', () => {
  beforeEach(() => {
    m.ctx.role = 'admin';
    m.member = { user_id: target, account_role: 'agent' };
    m.generateLink.mockReset();
    m.generateLink.mockResolvedValue({ data: { properties: { hashed_token: 'th123' } }, error: null });
  });

  it('makes a callback link for an agent', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.url).toBe('https://brandhub-crm.vercel.app/auth/callback?token_hash=th123&type=recovery&next=%2Freset-password');
    expect(m.generateLink).toHaveBeenCalledWith({ type: 'recovery', email: 'agent@example.com' });
  });

  it('refuses yourself, the owner, other accounts, and admins unless you are owner', async () => {
    expect((await call(m.ctx.userId)).status).toBe(400);
    m.member = { user_id: target, account_role: 'owner' };
    expect((await call()).status).toBe(403);
    m.member = { user_id: target, account_role: 'admin' };
    expect((await call()).status).toBe(403);
    m.ctx.role = 'owner';
    expect((await call()).status).toBe(200);
    m.member = null;
    expect((await call()).status).toBe(404);
  });
});
