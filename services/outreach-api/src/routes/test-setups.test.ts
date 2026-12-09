import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { TEST_SETUPS_MAX } from '@cti/contracts';
import { buildApp } from '../app.js';
import { fakeDb, testConfig } from '../test/harness.js';
import { memoryTestSetupStore } from '../test-setups/memory-store.js';
import { registerTestSetupRoutes } from './test-setups.js';

const state = vi.hoisted(() => ({ session: null as Record<string, unknown> | null }));
vi.mock('@cti/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cti/auth')>()),
  resolveSession: async () => state.session,
}));

const org = { id: 'O1', name: 'GG Homes', slug: 'gg-homes', status: 'active', timezone: 'America/Los_Angeles', workosOrgId: null };
const erick = { userId: 'U1', orgId: 'O1', email: 'erick@gg.co', isAdmin: false, powerDialerEnabled: false, kind: 'human', isSuperAdmin: false };
const admin = { ...erick, userId: 'U9', email: 'boss@gg.co', isAdmin: true };
const auth = { authorization: 'Bearer t' };

let app: FastifyInstance;
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: Record<string, unknown>) => app.inject({ method, url, headers: auth, payload });
const make = async (over: Record<string, unknown> = {}) => (await call('POST', '/api/test-setups', { name: 'Friendly', voiceId: null, prompt: 'You are Alex.', ...over })).json().setup;

beforeEach(async () => {
  state.session = erick;
  let tick = 0;
  const store = memoryTestSetupStore(() => new Date(Date.UTC(2026, 11, 9, 12, 0, tick++)));
  app = await buildApp({ cfg: testConfig(), readiness: async () => ({ dbOk: true, jobsOk: true }), apiRoutes: [(scope) => registerTestSetupRoutes(scope, { db: fakeDb({ organizations: [org], users: [] }).db, store })] });
});
afterEach(async () => { await app.close(); });

describe('test setups', () => {
  it('saves a new setup as version 1 and lists it', async () => {
    const setup = await make();
    expect(setup).toMatchObject({ name: 'Friendly', voiceId: null, prompt: 'You are Alex.', version: 1, unsaved: false });
    expect((await call('GET', '/api/test-setups')).json().setups.map((s: { id: string }) => s.id)).toEqual([setup.id]);
  });

  it('keeps the working copy as it is typed, and marks it unsaved until a version is saved', async () => {
    const { id } = await make();
    const typed = (await call('PATCH', `/api/test-setups/${id}`, { prompt: 'You are Alex. Be brief.', voiceId: 'siren' })).json().setup;
    expect(typed).toMatchObject({ prompt: 'You are Alex. Be brief.', voiceId: 'siren', version: 1, unsaved: true });
    const saved = (await call('POST', `/api/test-setups/${id}/versions`)).json().setup;
    expect(saved).toMatchObject({ version: 2, unsaved: false });
    // Saving again with nothing changed keeps no new version.
    expect((await call('POST', `/api/test-setups/${id}/versions`)).json().setup.version).toBe(2);
    const versions = (await call('GET', `/api/test-setups/${id}/versions`)).json().versions;
    expect(versions.map((v: { number: number; prompt: string }) => [v.number, v.prompt])).toEqual([[2, 'You are Alex. Be brief.'], [1, 'You are Alex.']]);
  });

  it('puts an old version back as the working copy, without losing the newer ones', async () => {
    const { id } = await make();
    await call('PATCH', `/api/test-setups/${id}`, { prompt: 'Second' });
    await call('POST', `/api/test-setups/${id}/versions`);
    const back = (await call('POST', `/api/test-setups/${id}/restore`, { number: 1 })).json().setup;
    expect(back).toMatchObject({ prompt: 'You are Alex.', version: 2, matches: 1, unsaved: false });
    // Saving it again brings the old one forward as the newest version.
    expect((await call('POST', `/api/test-setups/${id}/versions`)).json().setup).toMatchObject({ version: 3, matches: 3 });
    expect((await call('GET', `/api/test-setups/${id}/versions`)).json().versions).toHaveLength(3);
    expect((await call('POST', `/api/test-setups/${id}/restore`, { number: 9 })).statusCode).toBe(404);
  });

  it('lets the prompt be emptied while writing, but will not save an empty version', async () => {
    const { id } = await make();
    expect((await call('PATCH', `/api/test-setups/${id}`, { prompt: '' })).statusCode).toBe(200);
    const res = await call('POST', `/api/test-setups/${id}/versions`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('Write a prompt before saving a version.');
  });

  it('renames and deletes', async () => {
    const { id } = await make();
    expect((await call('PATCH', `/api/test-setups/${id}`, { name: 'Warm opener' })).json().setup).toMatchObject({ name: 'Warm opener', unsaved: false });
    expect((await call('DELETE', `/api/test-setups/${id}`)).statusCode).toBe(204);
    expect((await call('GET', '/api/test-setups')).json().setups).toEqual([]);
    expect((await call('GET', `/api/test-setups/${id}/versions`)).statusCode).toBe(404);
  });

  it('keeps a setup private: nobody else can read, change, save, restore or delete it, not even an admin', async () => {
    const { id } = await make();
    state.session = admin;
    expect((await call('GET', '/api/test-setups')).json().setups).toEqual([]);
    expect((await call('PATCH', `/api/test-setups/${id}`, { prompt: 'x' })).statusCode).toBe(404);
    expect((await call('GET', `/api/test-setups/${id}/versions`)).statusCode).toBe(404);
    expect((await call('POST', `/api/test-setups/${id}/versions`)).statusCode).toBe(404);
    expect((await call('POST', `/api/test-setups/${id}/restore`, { number: 1 })).statusCode).toBe(404);
    expect((await call('DELETE', `/api/test-setups/${id}`)).statusCode).toBe(404);
  });

  it('refuses a missing name, an empty prompt, an unknown voice and a made-up id', async () => {
    for (const bad of [{ name: ' ' }, { prompt: '  ' }, { voiceId: 'Not A Voice' }, { name: 'x'.repeat(81) }]) {
      expect((await call('POST', '/api/test-setups', { name: 'A', voiceId: null, prompt: 'P', ...bad })).statusCode).toBe(400);
    }
    expect((await call('PATCH', '/api/test-setups/not-an-id', { prompt: 'x' })).statusCode).toBe(404);
  });

  it('stops at the limit, in plain words', async () => {
    for (let i = 0; i < TEST_SETUPS_MAX; i++) await make({ name: `S${i}` });
    const res = await call('POST', '/api/test-setups', { name: 'One more', voiceId: null, prompt: 'P' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain(String(TEST_SETUPS_MAX));
  });

  it('needs a sign-in', async () => {
    state.session = null;
    expect((await call('GET', '/api/test-setups')).statusCode).toBe(401);
    expect((await call('POST', '/api/test-setups', { name: 'A', voiceId: null, prompt: 'P' })).statusCode).toBe(401);
  });
});
