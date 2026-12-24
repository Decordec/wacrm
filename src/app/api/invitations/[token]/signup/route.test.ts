import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invite: null as null | Record<string, unknown>,
  createUser: vi.fn(),
}));

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: mocks.invite, error: null }) }),
      }),
    }),
    auth: { admin: { createUser: mocks.createUser } },
  }),
}));

import { POST } from './route';

function call(body: Record<string, unknown>, token = 'tok123') {
  const req = new Request(`http://x.test/api/invitations/${token}/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ token }) });
}

const future = new Date(Date.now() + 86_400_000).toISOString();

describe('POST /api/invitations/:token/signup', () => {
  beforeEach(() => {
    mocks.createUser.mockReset();
    mocks.createUser.mockResolvedValue({ data: {}, error: null });
    mocks.invite = { id: 'i1', expires_at: future, accepted_at: null, invitee_email: null };
  });

  it('creates a confirmed login for a valid invite', async () => {
    const res = await call({ email: 'New@Example.com', password: 'longenough1', fullName: 'Sara' });
    expect(res.status).toBe(201);
    expect(mocks.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'new@example.com', email_confirm: true }),
    );
  });

  it('refuses an expired or used invite', async () => {
    mocks.invite = { id: 'i1', expires_at: new Date(Date.now() - 1000).toISOString(), accepted_at: null, invitee_email: null };
    expect((await call({ email: 'a@b.com', password: 'longenough1' })).status).toBe(410);
    mocks.invite = null;
    expect((await call({ email: 'a@b.com', password: 'longenough1' })).status).toBe(410);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('only lets the invited email use an emailed invite', async () => {
    mocks.invite = { id: 'i1', expires_at: future, accepted_at: null, invitee_email: 'sara@example.com' };
    expect((await call({ email: 'other@example.com', password: 'longenough1' })).status).toBe(403);
    expect((await call({ email: 'sara@example.com', password: 'longenough1' })).status).toBe(201);
  });

  it('rejects short passwords and bad emails', async () => {
    expect((await call({ email: 'a@b.com', password: 'short' })).status).toBe(400);
    expect((await call({ email: 'nope', password: 'longenough1' })).status).toBe(400);
  });

  it('says sign in instead when the email already has a login', async () => {
    mocks.createUser.mockResolvedValue({ data: null, error: { message: 'A user with this email address has already been registered', status: 422 } });
    const res = await call({ email: 'a@b.com', password: 'longenough1' });
    expect(res.status).toBe(409);
  });
});
