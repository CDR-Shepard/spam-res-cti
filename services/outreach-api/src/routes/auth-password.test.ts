import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SuspendedTenantError } from '@cti/auth';
import { HANDOFF_COOKIE } from '../auth/handoff.js';
import { FakePasswordStore, fakeHash, fakeVerify } from '../test/fake-password-store.js';
import { buildTestApp, fakeDb, testConfig } from '../test/harness.js';

const state = vi.hoisted(() => ({ session: null as Record<string, unknown> | null, issued: [] as string[], revoked: [] as string[], issueError: null as Error | null }));
vi.mock('@cti/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cti/auth')>()),
  issueSession: async (userId: string) => {
    if (state.issueError) throw state.issueError;
    state.issued.push(userId);
    return { token: `tok-${userId}`, expiresAt: new Date('2027-01-01T00:00:00Z') };
  },
  revokeAllSessionsForUser: async (userId: string) => { state.revoked.push(userId); },
  resolveSession: async () => state.session,
}));

const cfg = testConfig();
const org = { id: 'O1', name: 'GG Homes', slug: 'gg-homes', status: 'active', timezone: 'America/Los_Angeles', workosOrgId: null };
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const admin = { userId: ADMIN_ID, orgId: 'O1', email: 'admin@gg.co', isAdmin: true, powerDialerEnabled: false, kind: 'human', isSuperAdmin: false };
const auth = { authorization: 'Bearer t' };
let app: FastifyInstance;
let store: FakePasswordStore;

const post = (url: string, payload: unknown, headers: Record<string, string> = {}) => app.inject({ method: 'POST', url, payload: payload as Record<string, unknown>, headers });
const WRONG = 'Wrong email or password. After 5 wrong tries, sign-in pauses for 15 minutes.';
const handoffCookie = (res: { cookies: Array<{ name: string }> }) => res.cookies.find((c) => c.name === HANDOFF_COOKIE);

beforeEach(async () => {
  Object.assign(state, { session: null, issued: [], revoked: [], issueError: null });
  store = new FakePasswordStore();
  store.seedLogin(store.seedMember({ userId: 'ERICK', email: 'erick@gg.co' }).userId, 'h:own password 1');
  store.seedLogin(store.seedMember({ userId: 'SCOTT', email: 'scott@gg.co' }).userId, 'h:Starter-2026', { mustChange: true });
  app = await buildTestApp({ cfg, db: fakeDb({ organizations: [org], users: [] }).db, idp: null, passwords: { store, hash: fakeHash, verify: fakeVerify } });
});
afterEach(async () => { await app.close(); });

describe('GET /api/auth/providers', () => {
  it('says the password form is on', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/auth/providers' })).json()).toMatchObject({ password: true });
  });
});

describe('POST /api/auth/password/sign-in', () => {
  it('a right password issues the session into the handoff cookie, never into the body', async () => {
    const res = await post('/api/auth/password/sign-in', { email: ' Erick@GG.co ', password: 'own password 1' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'signed_in' });
    expect(res.body).not.toContain('tok-ERICK');
    expect(handoffCookie(res)).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/api/auth/session', maxAge: 60 });
    expect(state.issued).toEqual(['ERICK']);
  });

  it('a wrong password, an unknown email and a malformed body all answer the same 401 and issue nothing', async () => {
    const bodies = [{ email: 'erick@gg.co', password: 'nope' }, { email: 'nobody@gg.co', password: 'own password 1' }, { email: 'not-an-email', password: 'x' }, { email: 'erick@gg.co' }, null];
    for (const body of bodies) {
      const res = await post('/api/auth/password/sign-in', body);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'INVALID_CREDENTIALS', error: WRONG });
      expect(handoffCookie(res)).toBeUndefined();
    }
    expect(state.issued).toEqual([]);
  });

  it('a starter password answers must_change with no session and no cookie', async () => {
    const res = await post('/api/auth/password/sign-in', { email: 'scott@gg.co', password: 'Starter-2026' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'must_change' });
    expect(handoffCookie(res)).toBeUndefined();
    expect(state.issued).toEqual([]);
  });

  it('after five wrong passwords the login is locked even for the right one, and answers exactly as an unknown email does', async () => {
    for (let i = 0; i < 5; i += 1) await post('/api/auth/password/sign-in', { email: 'erick@gg.co', password: `guess ${i}` });
    const locked = await post('/api/auth/password/sign-in', { email: 'erick@gg.co', password: 'own password 1' });
    const unknown = await post('/api/auth/password/sign-in', { email: 'nobody@gg.co', password: 'own password 1' });
    expect(locked.statusCode).toBe(401);
    expect({ ...locked.json(), requestId: '' }).toEqual({ ...unknown.json(), requestId: '' });
    expect(state.issued).toEqual([]);
  });

  it('an expired starter password says so, to the person who knows it', async () => {
    store.logins.get('SCOTT')!.starterExpiresAt = new Date(Date.now() - 1000);
    const res = await post('/api/auth/password/sign-in', { email: 'scott@gg.co', password: 'Starter-2026' });
    expect([res.statusCode, res.json().code]).toEqual([401, 'STARTER_EXPIRED']);
    const change = await post('/api/auth/password/change', { email: 'scott@gg.co', currentPassword: 'Starter-2026', newPassword: 'a password of my own' });
    expect([change.statusCode, change.json().code]).toEqual([401, 'STARTER_EXPIRED']);
    expect(state.issued).toEqual([]);
  });

  it('a suspended workspace is refused after the password check', async () => {
    state.issueError = new SuspendedTenantError('O1');
    const res = await post('/api/auth/password/sign-in', { email: 'erick@gg.co', password: 'own password 1' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'TENANT_SUSPENDED' });
    expect(handoffCookie(res)).toBeUndefined();
  });
});

describe('POST /api/auth/password/change', () => {
  it('replaces a starter password and signs the person in, leaving their other (Salesforce, softphone) sessions alone', async () => {
    const res = await post('/api/auth/password/change', { email: 'scott@gg.co', currentPassword: 'Starter-2026', newPassword: 'a password of my own' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'signed_in' });
    expect(handoffCookie(res)).toBeDefined();
    expect(state.revoked).toEqual([]);
    expect(state.issued).toEqual(['SCOTT']);
    expect(store.logins.get('SCOTT')).toMatchObject({ passwordHash: 'h:a password of my own', mustChange: false });
  });

  it('replacing a password the person chose signs every older session out first', async () => {
    const res = await post('/api/auth/password/change', { email: 'erick@gg.co', currentPassword: 'own password 1', newPassword: 'another of my own' });
    expect(res.json()).toEqual({ status: 'signed_in' });
    expect(state.revoked).toEqual(['ERICK']);
    expect(state.issued).toEqual(['ERICK']);
  });

  it('refuses a short new password, the same password, and a wrong current one, changing nothing', async () => {
    const short = await post('/api/auth/password/change', { email: 'scott@gg.co', currentPassword: 'Starter-2026', newPassword: 'too short' });
    expect([short.statusCode, short.json().code]).toEqual([400, 'WEAK_PASSWORD']);
    const same = await post('/api/auth/password/change', { email: 'scott@gg.co', currentPassword: 'Starter-2026', newPassword: 'Starter-2026' });
    expect([same.statusCode, same.json().code]).toEqual([400, 'SAME_PASSWORD']);
    const wrong = await post('/api/auth/password/change', { email: 'scott@gg.co', currentPassword: 'guess', newPassword: 'a password of my own' });
    expect([wrong.statusCode, wrong.json().code]).toEqual([401, 'INVALID_CREDENTIALS']);
    expect(store.logins.get('SCOTT')).toMatchObject({ passwordHash: 'h:Starter-2026', mustChange: true });
    expect(state.issued).toEqual([]);
    expect(state.revoked).toEqual([]);
  });
});

describe('POST /api/team/password-logins', () => {
  const body = { emails: ['Erick@gg.co', 'phil@gg.co'], password: 'Starter-2026' };

  it('an admin hands out starter passwords: a new person is added as a member, and the password is not echoed', async () => {
    state.session = admin;
    const res = await post('/api/team/password-logins', body, auth);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ results: [{ email: 'erick@gg.co', outcome: 'updated' }, { email: 'phil@gg.co', outcome: 'added' }] });
    expect(res.body).not.toContain('Starter-2026');
    const phil = store.members.find((m) => m.email === 'phil@gg.co')!;
    expect(store.logins.get(phil.userId)).toMatchObject({ mustChange: true, grantedBy: ADMIN_ID });
    expect((await post('/api/auth/password/sign-in', { email: 'phil@gg.co', password: 'Starter-2026' })).json()).toEqual({ status: 'must_change' });
  });

  it('is for signed-in admins only', async () => {
    expect((await post('/api/team/password-logins', body)).statusCode).toBe(401);
    state.session = { ...admin, isAdmin: false };
    expect((await post('/api/team/password-logins', body, auth)).statusCode).toBe(403);
    expect(store.members.some((m) => m.email === 'phil@gg.co')).toBe(false);
  });

  it('refuses a bad email, an empty list, too many people, and a starter password under ten characters', async () => {
    state.session = admin;
    const bad = [{ emails: ['nope'], password: 'Starter-2026' }, { emails: [], password: 'Starter-2026' }, { emails: Array.from({ length: 26 }, (_, i) => `p${i}@gg.co`), password: 'Starter-2026' }, { emails: ['phil@gg.co'], password: 'short' }];
    for (const payload of bad) expect((await post('/api/team/password-logins', payload, auth)).statusCode).toBe(400);
    expect(store.members.some((m) => m.email === 'phil@gg.co')).toBe(false);
  });
});
