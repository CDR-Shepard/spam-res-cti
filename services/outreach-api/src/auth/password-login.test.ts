import { beforeEach, describe, expect, it } from 'vitest';
import { FakePasswordStore, fakeHash, fakeVerify } from '../test/fake-password-store.js';
import { LOCK_MS, MAX_FAILED_ATTEMPTS, STARTER_TTL_MS, changePassword, grantPasswordLogins, nameFromEmail, signInWithPassword, type PasswordDeps } from './password-login.js';

let store: FakePasswordStore;
let clock: Date;
let deps: PasswordDeps;
const admin = { userId: 'ADMIN', orgId: 'O1', isSuperAdmin: false };

beforeEach(() => {
  store = new FakePasswordStore();
  clock = new Date('2026-12-07T12:00:00Z');
  store.now = () => clock;
  deps = { store, now: () => clock, hash: fakeHash, verify: fakeVerify };
  const erick = store.seedMember({ userId: 'ERICK', email: 'erick@gg.co' });
  store.seedLogin(erick.userId, 'h:own password 1');
});

describe('signInWithPassword', () => {
  it('signs in with the right password; a wrong password and an unknown email get the same answer', async () => {
    expect(await signInWithPassword(deps, 'erick@gg.co', 'own password 1')).toEqual({ status: 'signed_in', userId: 'ERICK' });
    expect(await signInWithPassword(deps, 'erick@gg.co', 'nope')).toEqual({ status: 'invalid' });
    expect(await signInWithPassword(deps, 'nobody@gg.co', 'own password 1')).toEqual({ status: 'invalid' });
  });

  it('a starter password is right but issues no sign-in: the person must choose their own first', async () => {
    store.seedLogin('ERICK', 'h:Starter-2026', { mustChange: true });
    expect(await signInWithPassword(deps, 'erick@gg.co', 'Starter-2026')).toEqual({ status: 'must_change' });
  });

  it('a person without a password login cannot sign in this way, whatever they type', async () => {
    store.seedMember({ email: 'sf-only@gg.co' });
    expect(await signInWithPassword(deps, 'sf-only@gg.co', '')).toEqual({ status: 'invalid' });
  });

  it('an email that two tenants share matches nobody', async () => {
    const twin = store.seedMember({ orgId: 'O2', email: 'erick@gg.co' });
    store.seedLogin(twin.userId, 'h:own password 1');
    expect(await signInWithPassword(deps, 'erick@gg.co', 'own password 1')).toEqual({ status: 'invalid' });
  });

  it('locks after five wrong passwords: even the right one is refused until the lock ends', async () => {
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i += 1) expect(await signInWithPassword(deps, 'erick@gg.co', `guess ${i}`)).toEqual({ status: 'invalid' });
    expect(await signInWithPassword(deps, 'erick@gg.co', 'own password 1')).toEqual({ status: 'locked' });
    clock = new Date(clock.getTime() + LOCK_MS + 1);
    expect(await signInWithPassword(deps, 'erick@gg.co', 'own password 1')).toEqual({ status: 'signed_in', userId: 'ERICK' });
    expect(store.logins.get('ERICK')).toMatchObject({ failedAttempts: 0, lockedUntil: null });
  });

  it('once a lock has ended the count starts over: one typo does not lock the person straight back out', async () => {
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i += 1) await signInWithPassword(deps, 'erick@gg.co', 'guess');
    clock = new Date(clock.getTime() + LOCK_MS + 1);
    expect(await signInWithPassword(deps, 'erick@gg.co', 'typo')).toEqual({ status: 'invalid' });
    expect(store.logins.get('ERICK')).toMatchObject({ failedAttempts: 1, lockedUntil: null });
    expect(await signInWithPassword(deps, 'erick@gg.co', 'own password 1')).toEqual({ status: 'signed_in', userId: 'ERICK' });
  });

  it('a starter password stops working after seven days, for sign-in and for choosing a new one', async () => {
    await grantPasswordLogins(deps, admin, ['scott@gg.co'], 'Starter-2026');
    clock = new Date(clock.getTime() + STARTER_TTL_MS - 1000);
    expect(await signInWithPassword(deps, 'scott@gg.co', 'Starter-2026')).toEqual({ status: 'must_change' });
    clock = new Date(clock.getTime() + 2000);
    expect(await signInWithPassword(deps, 'scott@gg.co', 'Starter-2026')).toEqual({ status: 'expired' });
    expect(await changePassword(deps, 'scott@gg.co', 'Starter-2026', 'my new password')).toEqual({ status: 'expired' });
    expect(await signInWithPassword(deps, 'scott@gg.co', 'wrong')).toEqual({ status: 'invalid' });
  });

  it('a password the person chose never expires', async () => {
    clock = new Date(clock.getTime() + STARTER_TTL_MS * 10);
    expect(await signInWithPassword(deps, 'erick@gg.co', 'own password 1')).toEqual({ status: 'signed_in', userId: 'ERICK' });
  });

  it('a right password in between starts the count over', async () => {
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i += 1) await signInWithPassword(deps, 'erick@gg.co', 'guess');
    await signInWithPassword(deps, 'erick@gg.co', 'own password 1');
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i += 1) await signInWithPassword(deps, 'erick@gg.co', 'guess');
    expect(await signInWithPassword(deps, 'erick@gg.co', 'own password 1')).toEqual({ status: 'signed_in', userId: 'ERICK' });
  });
});

describe('changePassword', () => {
  it('replaces a starter password and signs the person in; the starter stops working', async () => {
    store.seedLogin('ERICK', 'h:Starter-2026', { mustChange: true });
    expect(await changePassword(deps, 'erick@gg.co', 'Starter-2026', 'my new password')).toEqual({ status: 'signed_in', userId: 'ERICK', wasStarter: true });
    expect(store.logins.get('ERICK')).toMatchObject({ passwordHash: 'h:my new password', mustChange: false, starterExpiresAt: null });
    expect(await changePassword(deps, 'erick@gg.co', 'my new password', 'another one of mine')).toEqual({ status: 'signed_in', userId: 'ERICK', wasStarter: false });
    store.seedLogin('ERICK', 'h:my new password');
    expect(await signInWithPassword(deps, 'erick@gg.co', 'Starter-2026')).toEqual({ status: 'invalid' });
    expect(await signInWithPassword(deps, 'erick@gg.co', 'my new password')).toEqual({ status: 'signed_in', userId: 'ERICK' });
  });

  it('needs the current password, counts a wrong one as a failed attempt, and honors the lock', async () => {
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i += 1) expect(await changePassword(deps, 'erick@gg.co', 'guess', 'my new password')).toEqual({ status: 'invalid' });
    expect(await changePassword(deps, 'erick@gg.co', 'own password 1', 'my new password')).toEqual({ status: 'locked' });
    expect(store.logins.get('ERICK')!.passwordHash).toBe('h:own password 1');
  });

  it('refuses to keep the same password, so a starter can never become the real one', async () => {
    store.seedLogin('ERICK', 'h:Starter-2026', { mustChange: true });
    expect(await changePassword(deps, 'erick@gg.co', 'Starter-2026', 'Starter-2026')).toEqual({ status: 'same_password' });
    expect(store.logins.get('ERICK')).toMatchObject({ mustChange: true });
  });
});

describe('grantPasswordLogins', () => {
  it('adds a new person as a member, updates one already on the team, and marks every password as a starter', async () => {
    const results = await grantPasswordLogins(deps, admin, ['erick@gg.co', 'scott@gg.co', 'scott@gg.co'], 'Starter-2026');
    expect(results).toEqual([{ email: 'erick@gg.co', outcome: 'updated' }, { email: 'scott@gg.co', outcome: 'added' }]);
    const scott = store.members.find((m) => m.email === 'scott@gg.co')!;
    expect(scott).toMatchObject({ orgId: 'O1', displayName: 'Scott', isSuperAdmin: false });
    expect(store.logins.get(scott.userId)).toMatchObject({ passwordHash: 'h:Starter-2026', mustChange: true, grantedBy: 'ADMIN', starterExpiresAt: new Date(clock.getTime() + STARTER_TTL_MS) });
    expect(store.logins.get('ERICK')).toMatchObject({ mustChange: true, failedAttempts: 0, lockedUntil: null });
    expect(await signInWithPassword(deps, 'scott@gg.co', 'Starter-2026')).toEqual({ status: 'must_change' });
  });

  it("only looks in the admin's own tenant: the same email elsewhere is a different person", async () => {
    store.seedMember({ userId: 'OTHER', orgId: 'O2', email: 'phil@gg.co' });
    expect(await grantPasswordLogins(deps, admin, ['phil@gg.co'], 'Starter-2026')).toEqual([{ email: 'phil@gg.co', outcome: 'added' }]);
    expect(await signInWithPassword(deps, 'phil@gg.co', 'Starter-2026')).toEqual({ status: 'must_change' });
    expect(store.logins.has('OTHER')).toBe(false);
  });

  it("a tenant admin cannot set a platform super admin's password; a super admin can", async () => {
    store.seedMember({ userId: 'STAFF', email: 'staff@gg.co', isSuperAdmin: true });
    expect(await grantPasswordLogins(deps, admin, ['staff@gg.co'], 'Starter-2026')).toEqual([{ email: 'staff@gg.co', outcome: 'refused' }]);
    expect(store.logins.has('STAFF')).toBe(false);
    expect(await grantPasswordLogins(deps, { ...admin, isSuperAdmin: true }, ['staff@gg.co'], 'Starter-2026')).toEqual([{ email: 'staff@gg.co', outcome: 'updated' }]);
  });
});

describe('grantPasswordLogins: who is refused', () => {
  it('finds a member whose saved address has capitals instead of adding a second one', async () => {
    store.seedMember({ userId: 'MARK', email: 'Mark@GG.co' });
    expect(await grantPasswordLogins(deps, admin, ['mark@gg.co'], 'Starter-2026')).toEqual([{ email: 'mark@gg.co', outcome: 'updated' }]);
    expect(store.members.filter((m) => m.email.toLowerCase() === 'mark@gg.co')).toHaveLength(1);
    expect(await signInWithPassword(deps, 'mark@gg.co', 'Starter-2026')).toEqual({ status: 'must_change' });
  });

  it("never gives the AI Agent's service user a password", async () => {
    store.seedMember({ userId: 'AGENT', email: 'agent@gg.co', kind: 'service' });
    expect(await grantPasswordLogins(deps, admin, ['agent@gg.co'], 'Starter-2026')).toEqual([{ email: 'agent@gg.co', outcome: 'refused' }]);
    expect(store.logins.has('AGENT')).toBe(false);
  });

  it('refuses an address that already signs in to another workspace, so neither person is locked out', async () => {
    store.seedLogin(store.seedMember({ userId: 'OTHER', orgId: 'O2', email: 'evren@gg.co' }).userId, 'h:theirs');
    expect(await grantPasswordLogins(deps, admin, ['evren@gg.co'], 'Starter-2026')).toEqual([{ email: 'evren@gg.co', outcome: 'taken' }]);
    expect(store.members.filter((m) => m.email === 'evren@gg.co')).toHaveLength(1);
    expect(await signInWithPassword(deps, 'evren@gg.co', 'theirs')).toEqual({ status: 'signed_in', userId: 'OTHER' });
  });

  it('one person failing is reported and does not stop the rest', async () => {
    store.failAddFor = 'mark@gg.co';
    const errors: string[] = [];
    const results = await grantPasswordLogins({ ...deps, onError: (email) => errors.push(email) }, admin, ['mark@gg.co', 'phil@gg.co'], 'Starter-2026');
    expect(results).toEqual([{ email: 'mark@gg.co', outcome: 'failed' }, { email: 'phil@gg.co', outcome: 'added' }]);
    expect(errors).toEqual(['mark@gg.co']);
  });
});

describe('nameFromEmail', () => {
  it('makes a readable name from the part before the @', () => {
    expect(nameFromEmail('erick@gg.co')).toBe('Erick');
    expect(nameFromEmail('mary.jo_smith@gg.co')).toBe('Mary Jo Smith');
    expect(nameFromEmail('@gg.co')).toBe('@gg.co');
  });
});
