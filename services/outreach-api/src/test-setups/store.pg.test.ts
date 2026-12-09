import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@cti/db';
import { createTestDb, pgLane, type TestDb } from '../test/pg.js';
import { dbTestCallStore } from '../test-calls/store.js';
import { dbTestSetupStore, type SetupOwner, type TestSetupStore } from './store.js';

/** The store's SQL against real rows (migration 0066 included). */
describe.skipIf(!pgLane)('test setups (real Postgres)', () => {
  let t: TestDb;
  let store: TestSetupStore;
  let scott: SetupOwner;
  let erick: SetupOwner;
  let outsider: SetupOwner;

  beforeAll(async () => {
    t = await createTestDb();
    store = dbTestSetupStore(t.db);
    const [org, other] = await t.db.insert(schema.organizations).values([{ name: 'GG', slug: 'ts-gg' }, { name: 'Other', slug: 'ts-other' }]).returning();
    const users = await t.db.insert(schema.users).values([
      { orgId: org!.id, email: 'scott@gg.co', displayName: 'Scott' },
      { orgId: org!.id, email: 'erick@gg.co', displayName: null },
      { orgId: other!.id, email: 'outsider@x.co', displayName: 'Outsider' },
    ]).returning();
    scott = { orgId: org!.id, userId: users[0]!.id };
    erick = { orgId: org!.id, userId: users[1]!.id };
    outsider = { orgId: other!.id, userId: users[2]!.id };
  }, 120_000);
  afterAll(async () => { await t?.drop(); });

  it('saves a setup as version 1, tracks unsaved changes, and numbers each saved version', async () => {
    const id = await store.create(scott, { name: 'Friendly', voiceId: null, prompt: 'P1' });
    expect(await store.byId(scott, id)).toMatchObject({ name: 'Friendly', voiceId: null, prompt: 'P1', version: 1, unsaved: false });
    expect(await store.update(scott, id, { voiceId: 'siren' })).toBe(true);
    expect(await store.byId(scott, id)).toMatchObject({ voiceId: 'siren', version: 1, unsaved: true });
    expect(await store.saveVersion(scott, id)).toBe(true);
    expect(await store.byId(scott, id)).toMatchObject({ version: 2, unsaved: false });
    // Nothing changed: no version 3.
    expect(await store.saveVersion(scott, id)).toBe(true);
    expect((await store.versions(scott, id)).map((v) => [v.number, v.voiceId, v.prompt])).toEqual([[2, 'siren', 'P1'], [1, null, 'P1']]);
    // Renaming is not an unsaved change to the prompt or voice.
    await store.update(scott, id, { name: 'Warm' });
    expect(await store.byId(scott, id)).toMatchObject({ name: 'Warm', unsaved: false });
  });

  it('puts an old version back as the working copy', async () => {
    const id = await store.create(scott, { name: 'Back', voiceId: 'siren', prompt: 'First' });
    await store.update(scott, id, { prompt: 'Second', voiceId: null });
    await store.saveVersion(scott, id);
    expect(await store.restore(scott, id, 1)).toBe(true);
    expect(await store.byId(scott, id)).toMatchObject({ prompt: 'First', voiceId: 'siren', version: 2, matches: 1, unsaved: false });
    await store.update(scott, id, { prompt: 'Third' });
    expect(await store.byId(scott, id)).toMatchObject({ matches: null, unsaved: true });
    expect(await store.restore(scott, id, 7)).toBe(false);
  });

  it('keeps a setup to its owner and tenant, and drops a deleted one from the list', async () => {
    const id = await store.create(scott, { name: 'Private', voiceId: null, prompt: 'P' });
    for (const other of [erick, outsider, { orgId: outsider.orgId, userId: scott.userId }]) {
      expect(await store.byId(other, id)).toBeNull();
      expect(await store.update(other, id, { prompt: 'x' })).toBe(false);
      expect(await store.saveVersion(other, id)).toBe(false);
      expect(await store.versions(other, id)).toEqual([]);
      expect(await store.restore(other, id, 1)).toBe(false);
      expect(await store.archive(other, id)).toBe(false);
    }
    const before = await store.count(scott);
    expect((await store.list(scott)).some((s) => s.id === id)).toBe(true);
    expect(await store.archive(scott, id)).toBe(true);
    expect(await store.count(scott)).toBe(before - 1);
    expect(await store.byId(scott, id)).toBeNull();
  });

  it('a call remembers its setup, version and verdict; the setup name follows a rename', async () => {
    const calls = dbTestCallStore(t.db);
    const id = await store.create(scott, { name: 'Tracked', voiceId: null, prompt: 'P' });
    const callId = await calls.create({ ...scott, voiceId: null, prompt: 'P', setupId: id, setupVersion: 1 });
    const draftCall = await calls.create({ ...scott, voiceId: null, prompt: 'P2', setupId: id, setupVersion: null });
    const plain = await calls.create({ ...scott, voiceId: null, prompt: 'P3' });
    await store.update(scott, id, { name: 'Renamed' });
    expect(await calls.byId(scott.orgId, callId)).toMatchObject({ setupId: id, setupName: 'Renamed', setupVersion: 1, rating: null });
    expect(await calls.byId(scott.orgId, draftCall)).toMatchObject({ setupId: id, setupVersion: null });
    expect(await calls.byId(scott.orgId, plain)).toMatchObject({ setupId: null, setupName: null, setupVersion: null });
    expect(await calls.annotate(scott.orgId, callId, scott.userId, { rating: 'good' })).toBe(true);
    expect(await calls.byId(scott.orgId, callId)).toMatchObject({ rating: 'good', notes: '' });
    expect(await calls.annotate(scott.orgId, callId, scott.userId, { rating: null, notes: 'n' })).toBe(true);
    expect(await calls.byId(scott.orgId, callId)).toMatchObject({ rating: null, notes: 'n' });
  });
});
