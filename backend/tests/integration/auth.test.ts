import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSignInWithIdToken,
  mockGetUser,
  mockRefreshSession,
  mockAdminSignOut,
  mockFrom
} = vi.hoisted(() => ({
  mockSignInWithIdToken: vi.fn(),
  mockGetUser: vi.fn(),
  mockRefreshSession: vi.fn(),
  mockAdminSignOut: vi.fn(),
  mockFrom: vi.fn()
}));

vi.mock('../../src/config/supabase', () => ({
  createSupabaseAuthClient: () => ({
    auth: {
      signInWithIdToken: mockSignInWithIdToken,
      getUser: mockGetUser,
      refreshSession: mockRefreshSession
    }
  }),
  createSupabaseUserClient: () => ({}),
  supabaseAdmin: {
    auth: {
      admin: {
        signOut: mockAdminSignOut
      }
    },
    from: mockFrom
  }
}));

import { createApp } from '../../src/app';
import { env } from '../../src/config/env';

function makeGoogleJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.mock-sig`;
}

describe('Authentication endpoints (Google GSI + Supabase Auth + HTTP-only cookies)', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    // Simulate pre-migration DB state cleanly (table not created yet)
    mockFrom.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({
        error: { code: '42P01', message: 'relation "profiles" does not exist' }
      })
    });
  });

  it('rejects cross-origin and originless login requests', async () => {
    for(const origin of ['https://untrusted.example','']){
      const req=request(app).post('/api/login');
      if(origin)req.set('Origin',origin);
      const res=await req.send({credential:'test'});
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('INVALID_ORIGIN');
    }
    expect(mockSignInWithIdToken).not.toHaveBeenCalled();
  });
  it('rejects non-Google sessions even with a verified DAU email', async()=>{
    mockGetUser.mockResolvedValue({data:{user:{id:'test',email:'test@dau.ac.in',email_confirmed_at:'2026-12-12T00:00:00Z',app_metadata:{provider:'email'}}},error:null});
    const res=await request(app).get('/api/session').set('Cookie',[`${env.accessCookieName}=test`]);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('GOOGLE_REQUIRED');
  });
  it('GET /api/config returns { clientId } matching backend config', async () => {
    const res = await request(app).get('/api/config');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clientId: env.googleClientId });
  });

  it('GET /api/session returns { user: null, registration: null } when unauthenticated', async () => {
    const res = await request(app).get('/api/session');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: null, registration: null });
  });

  it('POST /api/login rejects missing credential with 400', async () => {
    const res = await request(app).post('/api/login').set('Origin',new URL(env.appOrigin).origin).send({});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/login rejects non-dau.ac.in Google accounts with 403 before exchange', async () => {
    const nonDauToken = makeGoogleJwt({
      iss: 'https://accounts.google.com',
      ...(env.isGoogleClientIdConfigured ? { aud: env.googleClientId } : {}),
      email: 'outsider@gmail.com',
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    const res = await request(app).post('/api/login').set('Origin',new URL(env.appOrigin).origin).send({ credential: nonDauToken });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EMAIL_DOMAIN_NOT_ALLOWED');
    expect(mockSignInWithIdToken).not.toHaveBeenCalled();
  });

  it('POST /api/login exchanges valid @dau.ac.in Google ID token and sets HTTP-only cookies', async () => {
    const dauToken = makeGoogleJwt({
      iss: 'https://accounts.google.com',
      ...(env.isGoogleClientIdConfigured ? { aud: env.googleClientId } : {}),
      email: '202401042@dau.ac.in',
      email_verified: true,
      hd: 'dau.ac.in',
      name: 'Aarav Patel',
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    mockSignInWithIdToken.mockResolvedValue({
      data: {
        user: {
          id: 'user-uuid-123',
          email: '202401042@dau.ac.in',
          email_confirmed_at: '2026-12-12T00:00:00Z',
          app_metadata: { provider: 'google' },
          user_metadata: {
            full_name: 'Aarav Patel',
            avatar_url: 'https://lh3.googleusercontent.com/avatar.png',
            email_verified: true
          }
        },
        session: {
          access_token: 'sb-access-token-123',
          refresh_token: 'sb-refresh-token-456',
          expires_in: 3600
        }
      },
      error: null
    });

    const res = await request(app).post('/api/login').set('Origin',new URL(env.appOrigin).origin).send({ credential: dauToken });
    expect(res.status).toBe(200);
    expect(mockSignInWithIdToken).toHaveBeenCalledWith({
      provider: 'google',
      token: dauToken
    });
    expect(res.body).toEqual({
      user: {
        id: 'user-uuid-123',
        email: '202401042@dau.ac.in',
        name: 'Aarav Patel',
        avatarUrl: 'https://lh3.googleusercontent.com/avatar.png',
        roles: ['PARTICIPANT']
      },
      registration: null
    });

    const setCookies = res.headers['set-cookie'] as unknown as string[];
    expect(Array.isArray(setCookies)).toBe(true);
    expect(setCookies.some((c) => c.includes(`${env.accessCookieName}=sb-access-token-123`) && c.includes('HttpOnly'))).toBe(true);
    expect(setCookies.some((c) => c.includes(`${env.refreshCookieName}=sb-refresh-token-456`) && c.includes('HttpOnly'))).toBe(true);
  });

  it('GET /api/session restores user from HTTP-only access cookie', async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: 'user-uuid-123',
          email: '202401042@dau.ac.in',
          email_confirmed_at: '2026-12-12T00:00:00Z',
          app_metadata: { provider: 'google' },
          user_metadata: { full_name: 'Aarav Patel', email_verified: true }
        }
      },
      error: null
    });

    const res = await request(app)
      .get('/api/session')
      .set('Cookie', [`${env.accessCookieName}=sb-access-token-123`]);

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('202401042@dau.ac.in');
    expect(res.body.registration).toBeNull();
  });

  it('GET /api/session refreshes expired access token using refresh cookie', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'JWT expired' }
    });
    mockRefreshSession.mockResolvedValue({
      data: {
        user: {
          id: 'user-uuid-123',
          email: '202401042@dau.ac.in',
          email_confirmed_at: '2026-12-12T00:00:00Z',
          app_metadata: { provider: 'google' },
          user_metadata: { full_name: 'Aarav Patel', email_verified: true }
        },
        session: {
          access_token: 'sb-access-token-new',
          refresh_token: 'sb-refresh-token-new',
          expires_in: 3600
        }
      },
      error: null
    });

    const res = await request(app)
      .get('/api/session')
      .set('Cookie', [
        `${env.accessCookieName}=expired-token`,
        `${env.refreshCookieName}=valid-refresh-token`
      ]);

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('202401042@dau.ac.in');
    const setCookies = res.headers['set-cookie'] as unknown as string[];
    expect(setCookies.some((c) => c.includes(`${env.accessCookieName}=sb-access-token-new`))).toBe(true);
  });

  it('GET /api/auth/me requires authentication and returns 401 when missing', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('POST /api/logout revokes Supabase session and clears HTTP-only cookies', async () => {
    mockAdminSignOut.mockResolvedValue({ error: null });

    const res = await request(app)
      .post('/api/logout')
      .set('Origin',new URL(env.appOrigin).origin)
      .set('Cookie', [
        `${env.accessCookieName}=sb-access-token-123`,
        `${env.refreshCookieName}=sb-refresh-token-456`
      ])
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(mockAdminSignOut).toHaveBeenCalledWith('sb-access-token-123', 'global');

    const setCookies = res.headers['set-cookie'] as unknown as string[];
    expect(setCookies.some((c) => c.includes(`${env.accessCookieName}=;`) && c.includes('Expires='))).toBe(true);
    expect(setCookies.some((c) => c.includes(`${env.refreshCookieName}=;`) && c.includes('Expires='))).toBe(true);
  });
});
