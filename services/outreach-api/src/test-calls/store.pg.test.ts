import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@cti/db';
import { createTestDb, pgLane, type TestDb } from '../test/pg.js';
import { dbTestCallStore, type TestCallStore } from './store.js';

/** The store's SQL against real rows (migration 0065 included). */
describe.skipIf(!pgLane)('test calls (real Postgres)', () => {
  let t: TestDb;
  let store: TestCallStore;
  let orgId = '';
  let otherOrgId = '';
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb();
    store = dbTestCallStore(t.db);
    const [org, other] = await t.db.insert(schema.organizations).values([{ name: 'GG', slug: 'tc-gg' }, { name: 'Other', slug: 'tc-other' }]).returning();
    orgId = org!.id;
    otherOrgId = other!.id;
    const users = await t.db.insert(schema.users).values([
      { orgId, email: 'scott@gg.co', displayName: 'Scott' },
      { orgId, email: 'erick@gg.co', displayName: null },
      { orgId: otherOrgId, email: 'outsider@x.co', displayName: 'Outsider' },
    ]).returning();
    for (const u of users) ids[u.email] = u.id;
  }, 120_000);
  afterAll(async () => { await t?.drop(); });

  it('keeps a call with who made it, and lists newest first per person or per tenant', async () => {
    const first = await store.create({ orgId, userId: ids['scott@gg.co']!, voiceId: 'siren', prompt: 'P1' });
    const second = await store.create({ orgId, userId: ids['erick@gg.co']!, voiceId: null, prompt: 'P2' });
    await store.create({ orgId: otherOrgId, userId: ids['outsider@x.co']!, voiceId: null, prompt: 'P3' });
    expect(await store.byId(orgId, first)).toMatchObject({ id: first, by: 'Scott', voiceId: 'siren', prompt: 'P1', status: 'created', notes: '', retellCallId: null, transcript: null });
    expect((await store.byId(orgId, second))!.by).toBe('erick@gg.co');
    expect(await store.byId(otherOrgId, first)).toBeNull();
    expect((await store.list(orgId)).map((c) => c.id)).toEqual([second, first]);
    expect((await store.list(orgId, ids['scott@gg.co']!)).map((c) => c.id)).toEqual([first]);
    expect((await store.list(otherOrgId)).map((c) => c.by)).toEqual(['Outsider']);
  });

  it('a call is claimed once, by its owner only, and takes its results', async () => {
    const id = await store.create({ orgId, userId: ids['scott@gg.co']!, voiceId: null, prompt: 'P' });
    expect(await store.claim(id, ids['erick@gg.co']!)).toBe(false);
    expect(await store.claim(id, ids['scott@gg.co']!)).toBe(true);
    expect(await store.claim(id, ids['scott@gg.co']!)).toBe(false);
    const endedAt = new Date('2026-12-08T12:00:00Z');
    await store.update(id, { retellCallId: 'call_pg_1', status: 'ended', endedAt, durationMs: 1234, recordingUrl: 'https://r/1.wav', endReason: 'user_hangup', transcript: [{ role: 'agent', content: 'Hi' }] });
    await store.update(id, {});
    expect(await store.byId(orgId, id)).toMatchObject({ retellCallId: 'call_pg_1', status: 'ended', endedAt, durationMs: 1234, recordingUrl: 'https://r/1.wav', endReason: 'user_hangup', transcript: [{ role: 'agent', content: 'Hi' }] });
  });

  it('only the caller writes the notes, and only inside their tenant', async () => {
    const id = await store.create({ orgId, userId: ids['scott@gg.co']!, voiceId: null, prompt: 'P' });
    expect(await store.annotate(orgId, id, ids['erick@gg.co']!, { notes: 'no' })).toBe(false);
    expect(await store.annotate(otherOrgId, id, ids['scott@gg.co']!, { notes: 'no' })).toBe(false);
    expect(await store.annotate(orgId, id, ids['scott@gg.co']!, { notes: 'Too fast.', rating: 'meh' })).toBe(true);
    expect((await store.byId(orgId, id))!.notes).toBe('Too fast.');
  });

  it('remembers a saved prompt and an imported voice, replacing an older answer', async () => {
    expect(await store.savedLlm('llm_live', 'h1')).toBeNull();
    await store.saveLlm('llm_live', 'h1', 'llm_a');
    await store.saveLlm('llm_live', 'h1', 'llm_b');
    expect(await store.savedLlm('llm_live', 'h1')).toBe('llm_b');
    expect(await store.savedLlm('llm_other', 'h1')).toBeNull();
    expect(await store.savedVoice('siren')).toBeNull();
    await store.saveVoice('siren', 'custom-1');
    await store.saveVoice('siren', 'custom-2');
    expect(await store.savedVoice('siren')).toBe('custom-2');
  });
});
