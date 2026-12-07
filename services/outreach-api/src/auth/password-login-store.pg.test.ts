import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema, type Db } from '@cti/db';
import { buildTestApp, testConfig } from '../test/harness.js';
import { createTestDb, pgLane, type TestDb } from '../test/pg.js';
import { fakeHash, fakeVerify } from '../test/fake-password-store.js';
import { LOCK_MS, MAX_FAILED_ATTEMPTS, grantPasswordLogins, signInWithPassword, type PasswordDeps } from './password-login.js';
import { dbPasswordLoginStore } from './password-login-store.js';

// `issueSession`/`resolveSession` reach the database through `getDb()`; point that at the throwaway database.
const lane = vi.hoisted(() => ({ db: null as Db | null }));
vi.mock('@cti/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cti/db')>()),
  getDb: () => lane.db!,
}));

/** The store's SQL against real rows (migration 0063 included): the unit suite only ever sees the in-memory fake. */
describe.skipIf(!pgLane)('password logins (real Postgres)', () => {
  let t: TestDb;
  let app: FastifyInstance;
  let deps: PasswordDeps;
  let orgId = '';
  let adminId = '';
  let n = 0;
  const logins = schema.outreachPasswordLogins;
  const loginOf = async (userId: string) => (await t.db.select().from(logins).where(eq(logins.userId, userId)))[0];
  const userByEmail = async (email: string) => (await t.db.select().from(schema.users).where(eq(schema.users.email, email)))[0];

  beforeAll(async () => {
    t = await createTestDb();
    lane.db = t.db;
    deps = { store: dbPasswordLoginStore(t.db), hash: fakeHash, verify: fakeVerify };
    app = await buildTestApp({ cfg: testConfig(), db: t.db, idp: null, passwords: deps });
  }, 120_000);
  afterAll(async () => {
    await app?.close();
    await t?.drop();
  });
  beforeEach(async () => {
    n += 1;
    const [org] = await t.db.insert(schema.organizations).values({ name: `Org ${n}`, slug: `pw-org-${n}` }).returning();
    orgId = org!.id;
    const [admin] = await t.db.insert(schema.users).values({ orgId, email: `admin-${n}@gg.co`, isAdmin: true }).returning();
    adminId = admin!.id;
  });
  const grant = (emails: string[]) => grantPasswordLogins(deps, { userId: adminId, orgId, isSuperAdmin: false }, emails, 'Starter-2026');

  it('grant adds a new human member with a starter login, and a second grant replaces it in place', async () => {
    const email = `erick-${n}@gg.co`;
    expect(await grant([email, `admin-${n}@gg.co`])).toEqual([{ email, outcome: 'added' }, { email: `admin-${n}@gg.co`, outcome: 'updated' }]);
    const erick = (await userByEmail(email))!;
    expect(erick).toMatchObject({ orgId, kind: 'human', isAdmin: false, isSuperAdmin: false, displayName: `Erick ${n}` });
    expect(await loginOf(erick.id)).toMatchObject({ passwordHash: 'h:Starter-2026', mustChange: true, failedAttempts: 0, lockedUntil: null, createdBy: adminId });
    await t.db.update(logins).set({ mustChange: false, failedAttempts: 3 }).where(eq(logins.userId, erick.id));
    expect(await grant([email])).toEqual([{ email, outcome: 'updated' }]);
    expect(await loginOf(erick.id)).toMatchObject({ mustChange: true, failedAttempts: 0 });
    expect(await t.db.select().from(logins).where(eq(logins.userId, erick.id))).toHaveLength(1);
  });

  it('finds a login by email whatever its case, and counts wrong passwords up to a lock that ends about 15 minutes out', async () => {
    const email = `scott-${n}@gg.co`;
    await grant([email]);
    const scott = (await userByEmail(email))!;
    await t.db.update(schema.users).set({ email: `Scott-${n}@GG.co` }).where(eq(schema.users.id, scott.id));
    for (let i = 1; i < MAX_FAILED_ATTEMPTS; i += 1) {
      expect(await signInWithPassword(deps, email, 'guess')).toEqual({ status: 'invalid' });
      expect(await loginOf(scott.id)).toMatchObject({ failedAttempts: i, lockedUntil: null });
    }
    expect(await signInWithPassword(deps, email, 'guess')).toEqual({ status: 'invalid' });
    const locked = (await loginOf(scott.id))!;
    expect(locked.failedAttempts).toBe(MAX_FAILED_ATTEMPTS);
    const lockLeft = locked.lockedUntil!.getTime() - Date.now();
    expect(lockLeft).toBeGreaterThan(LOCK_MS - 60_000);
    expect(lockLeft).toBeLessThanOrEqual(LOCK_MS + 60_000);
    expect(await signInWithPassword(deps, email, 'Starter-2026')).toEqual({ status: 'locked' });
    // The lock has ended: the next wrong password is the first of a new count, not an instant re-lock.
    await t.db.update(logins).set({ lockedUntil: new Date(Date.now() - 1000) }).where(eq(logins.userId, scott.id));
    expect(await signInWithPassword(deps, email, 'guess')).toEqual({ status: 'invalid' });
    expect(await loginOf(scott.id)).toMatchObject({ failedAttempts: 1, lockedUntil: null });
    // A grant finds the capitalised row instead of adding a second user.
    expect(await grant([email])).toEqual([{ email, outcome: 'updated' }]);
    expect(await t.db.select().from(schema.users).where(eq(schema.users.orgId, orgId))).toHaveLength(2);
    const expiresIn = (await loginOf(scott.id))!.starterExpiresAt!.getTime() - Date.now();
    expect(Math.abs(expiresIn - 7 * 24 * 60 * 60 * 1000)).toBeLessThan(60_000);
  });

  it('matches nobody in a suspended tenant, for a service user, or when two tenants share the address', async () => {
    const email = `shared-${n}@gg.co`;
    await grant([email]);
    expect(await signInWithPassword(deps, email, 'Starter-2026')).toEqual({ status: 'must_change' });
    const [other] = await t.db.insert(schema.organizations).values({ name: `Other ${n}`, slug: `pw-other-${n}` }).returning();
    expect(await grantPasswordLogins(deps, { userId: adminId, orgId: other!.id, isSuperAdmin: false }, [email], 'Starter-2026')).toEqual([{ email, outcome: 'taken' }]);
    const [twin] = await t.db.insert(schema.users).values({ orgId: other!.id, email }).returning();
    await t.db.insert(logins).values({ userId: twin!.id, passwordHash: 'h:Starter-2026' });
    expect(await signInWithPassword(deps, email, 'Starter-2026')).toEqual({ status: 'invalid' });
    await t.db.delete(schema.users).where(eq(schema.users.id, twin!.id));
    expect(await signInWithPassword(deps, email, 'Starter-2026')).toEqual({ status: 'must_change' });
    await t.db.update(schema.users).set({ kind: 'service' }).where(eq(schema.users.email, email));
    expect(await signInWithPassword(deps, email, 'Starter-2026')).toEqual({ status: 'invalid' });
    await t.db.update(schema.users).set({ kind: 'human' }).where(eq(schema.users.email, email));
    await t.db.update(schema.organizations).set({ status: 'suspended' }).where(eq(schema.organizations.id, orgId));
    expect(await signInWithPassword(deps, email, 'Starter-2026')).toEqual({ status: 'invalid' });
  });

  it('end to end through the routes: a starter password gets no session, the changed one gets a working one', async () => {
    const email = `phil-${n}@gg.co`;
    await grant([email]);
    const post = (url: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url, payload });
    const starter = await post('/api/auth/password/sign-in', { email, password: 'Starter-2026' });
    expect(starter.json()).toEqual({ status: 'must_change' });
    expect(starter.cookies).toEqual([]);
    const changed = await post('/api/auth/password/change', { email, currentPassword: 'Starter-2026', newPassword: 'a password of my own' });
    expect(changed.json()).toEqual({ status: 'signed_in' });
    const cookie = changed.cookies[0]!;
    const session = await app.inject({ method: 'GET', url: '/api/auth/session', cookies: { [cookie.name]: cookie.value } });
    expect(session.statusCode).toBe(200);
    expect(session.json().user).toMatchObject({ email, isAdmin: false });
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${session.json().token}` } });
    expect(me.statusCode).toBe(200);
    expect((await post('/api/auth/password/sign-in', { email, password: 'Starter-2026' })).statusCode).toBe(401);
    expect((await post('/api/auth/password/sign-in', { email, password: 'a password of my own' })).json()).toEqual({ status: 'signed_in' });
  });
});
