import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { fakeDb, testConfig } from '../test/harness.js';
import type { PersonPicks, VoicePickStore } from '../voice-picks/store.js';
import { registerVoicePickRoutes } from './voice-picks.js';

const state = vi.hoisted(() => ({ session: null as Record<string, unknown> | null }));
vi.mock('@cti/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cti/auth')>()),
  resolveSession: async () => state.session,
}));

const org = { id: 'O1', name: 'GG Homes', slug: 'gg-homes', status: 'active', timezone: 'America/Los_Angeles', workosOrgId: null };
const rep = { userId: 'U1', orgId: 'O1', email: 'erick@gg.co', isAdmin: false, powerDialerEnabled: false, kind: 'human', isSuperAdmin: false };
const auth = { authorization: 'Bearer t' };

class FakeStore implements VoicePickStore {
  byUser = new Map<string, string[]>();
  people: PersonPicks[] = [];
  askedOrg: string | null = null;
  async mine(userId: string) { return this.byUser.get(userId) ?? []; }
  async replace(userId: string, voiceIds: readonly string[]) { this.byUser.set(userId, [...voiceIds]); }
  async everyone(orgId: string) { this.askedOrg = orgId; return this.people; }
}

let app: FastifyInstance;
let store: FakeStore;
const put = (picks: unknown, headers: Record<string, string> = auth) => app.inject({ method: 'PUT', url: '/api/voice-picks', headers, payload: { picks } as Record<string, unknown> });

beforeEach(async () => {
  state.session = rep;
  store = new FakeStore();
  const db = fakeDb({ organizations: [org], users: [] }).db;
  app = await buildApp({ cfg: testConfig(), readiness: async () => ({ dbOk: true, jobsOk: true }), apiRoutes: [(scope) => registerVoicePickRoutes(scope, { db, store })] });
});
afterEach(async () => { await app.close(); });

describe('voice picks', () => {
  it('a person saves their stars and reads them back, in the order they chose', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/voice-picks', headers: auth })).json()).toEqual({ picks: [] });
    const saved = await put(['siren', 'hope-2']);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ picks: ['siren', 'hope-2'] });
    expect((await app.inject({ method: 'GET', url: '/api/voice-picks', headers: auth })).json()).toEqual({ picks: ['siren', 'hope-2'] });
    expect((await put([])).json()).toEqual({ picks: [] });
    expect(store.byUser.get('U1')).toEqual([]);
  });

  it('only ever writes the signed-in person\'s own list', async () => {
    store.byUser.set('U2', ['ava']);
    await app.inject({ method: 'PUT', url: '/api/voice-picks', headers: auth, payload: { picks: ['siren'], userId: 'U2' } });
    expect(store.byUser.get('U2')).toEqual(['ava']);
    expect(store.byUser.get('U1')).toEqual(['siren']);
  });

  it('refuses a fourth pick, a repeat and a made-up id, and saves nothing', async () => {
    for (const picks of [['a', 'b', 'c', 'd'], ['hope', 'hope'], ['<b>'], 'siren', null]) expect((await put(picks)).statusCode).toBe(400);
    expect(store.byUser.has('U1')).toBe(false);
  });

  it('needs a sign-in', async () => {
    state.session = null;
    expect((await app.inject({ method: 'GET', url: '/api/voice-picks', headers: auth })).statusCode).toBe(401);
    expect((await put(['siren'])).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/voice-picks/everyone', headers: auth })).statusCode).toBe(401);
    expect(store.byUser.size).toBe(0);
  });

  it('only an admin sees who starred which, for their own tenant', async () => {
    store.people = [{ userId: 'U1', email: 'erick@gg.co', displayName: 'Erick', picks: ['siren', 'hope-2'] }];
    expect((await app.inject({ method: 'GET', url: '/api/voice-picks/everyone', headers: auth })).statusCode).toBe(403);
    expect(store.askedOrg).toBeNull();
    state.session = { ...rep, userId: 'ADMIN', isAdmin: true };
    const res = await app.inject({ method: 'GET', url: '/api/voice-picks/everyone', headers: auth });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ people: store.people });
    expect(store.askedOrg).toBe('O1');
  });
});
