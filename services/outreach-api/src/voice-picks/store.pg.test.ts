import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '@cti/db';
import { createTestDb, pgLane, type TestDb } from '../test/pg.js';
import { dbVoicePickStore, type VoicePickStore } from './store.js';

/** The store's SQL against real rows (migration 0064 included). */
describe.skipIf(!pgLane)('voice picks (real Postgres)', () => {
  let t: TestDb;
  let store: VoicePickStore;
  let orgId = '';
  let otherOrgId = '';
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb();
    store = dbVoicePickStore(t.db);
    const [org, other] = await t.db.insert(schema.organizations).values([{ name: 'GG', slug: 'vp-gg' }, { name: 'Other', slug: 'vp-other' }]).returning();
    orgId = org!.id;
    otherOrgId = other!.id;
    const users = await t.db.insert(schema.users).values([
      { orgId, email: 'scott@gg.co', displayName: 'Scott' },
      { orgId, email: 'erick@gg.co', displayName: 'Erick' },
      { orgId, email: 'quiet@gg.co', displayName: 'Quiet' },
      { orgId, email: 'agent@gg.co', displayName: 'AI Agent', kind: 'service' },
      { orgId: otherOrgId, email: 'outsider@x.co', displayName: 'Outsider' },
    ]).returning();
    for (const u of users) ids[u.email] = u.id;
  }, 120_000);
  afterAll(async () => { await t?.drop(); });

  it('keeps each person\'s list in the order they chose and replaces it whole', async () => {
    expect(await store.mine(ids['erick@gg.co']!)).toEqual([]);
    await store.replace(ids['erick@gg.co']!, ['siren', 'ava', 'hope-2']);
    expect(await store.mine(ids['erick@gg.co']!)).toEqual(['siren', 'ava', 'hope-2']);
    await store.replace(ids['erick@gg.co']!, ['hope-2', 'siren']);
    expect(await store.mine(ids['erick@gg.co']!)).toEqual(['hope-2', 'siren']);
    await store.replace(ids['scott@gg.co']!, ['siren']);
    expect(await store.mine(ids['erick@gg.co']!)).toEqual(['hope-2', 'siren']);
  });

  it('lists who starred which for one tenant: by name, people with stars only, never the AI Agent or another tenant', async () => {
    await store.replace(ids['agent@gg.co']!, ['ava']);
    await store.replace(ids['outsider@x.co']!, ['ava']);
    expect(await store.everyone(orgId)).toEqual([
      { userId: ids['erick@gg.co'], email: 'erick@gg.co', displayName: 'Erick', picks: ['hope-2', 'siren'] },
      { userId: ids['scott@gg.co'], email: 'scott@gg.co', displayName: 'Scott', picks: ['siren'] },
    ]);
    expect((await store.everyone(otherOrgId)).map((p) => p.email)).toEqual(['outsider@x.co']);
  });

  it('clearing a list removes the person from the list, and removing a user removes their stars', async () => {
    await store.replace(ids['scott@gg.co']!, []);
    expect((await store.everyone(orgId)).map((p) => p.email)).toEqual(['erick@gg.co']);
    await t.db.delete(schema.users).where(eq(schema.users.id, ids['erick@gg.co']!));
    expect(await t.db.select().from(schema.outreachVoicePicks).where(eq(schema.outreachVoicePicks.userId, ids['erick@gg.co']!))).toEqual([]);
  });
});
