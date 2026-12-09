import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { RetellError } from '../retell/client.js';
import type { LiveTranscript, LiveTranscripts } from '../retell/live-transcript.js';
import { FakeRetell } from '../test/fake-retell.js';
import { FakeTestCallStore } from '../test/fake-test-call-store.js';
import { fakeDb, testConfig } from '../test/harness.js';
import { createTestCallService } from '../test-calls/service.js';
import { memoryTestSetupStore } from '../test-setups/memory-store.js';
import type { TestSetupStore } from '../test-setups/store.js';
import { NOT_SET_UP, registerTestCallRoutes } from './test-calls.js';

const state = vi.hoisted(() => ({ session: null as Record<string, unknown> | null }));
vi.mock('@cti/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cti/auth')>()),
  resolveSession: async () => state.session,
}));

const org = { id: 'O1', name: 'GG Homes', slug: 'gg-homes', status: 'active', timezone: 'America/Los_Angeles', workosOrgId: null };
const erick = { userId: 'U1', orgId: 'O1', email: 'erick@gg.co', isAdmin: false, powerDialerEnabled: false, kind: 'human', isSuperAdmin: false };
const scott = { ...erick, userId: 'U2', email: 'scott@gg.co' };
const admin = { ...erick, userId: 'U9', email: 'boss@gg.co', isAdmin: true };
const auth = { authorization: 'Bearer t' };

let app: FastifyInstance;
let store: FakeTestCallStore;
let retell: FakeRetell;
let setups: TestSetupStore;
/** A stand-in for the listener: records which calls it was told to watch and answers from `heard`. */
let watching: Array<[string, string]>;
let heard: Map<string, LiveTranscript>;
const live: LiveTranscripts = { watch: (id, retellId) => { watching.push([id, retellId]); }, read: (id) => heard.get(id) ?? null, closeAll: () => {} };

async function build(withRetell = true): Promise<void> {
  const db = fakeDb({ organizations: [org], users: [] }).db;
  const service = withRetell ? createTestCallService({ retell, agentId: 'agent_619', store }) : null;
  app = await buildApp({ cfg: testConfig(), readiness: async () => ({ dbOk: true, jobsOk: true }), apiRoutes: [(scope) => registerTestCallRoutes(scope, { db, store, setups, service, live: withRetell ? live : null })] });
}
const get = (url: string) => app.inject({ method: 'GET', url, headers: auth });
const post = (url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth, payload });
const create = async (payload: Record<string, unknown> = { voiceId: null, prompt: 'You are Alex.' }): Promise<string> => (await post('/api/test-calls', payload)).json().call.id;

beforeEach(async () => {
  state.session = erick;
  store = new FakeTestCallStore();
  store.people.set('U1', 'Erick').set('U2', 'Scott');
  retell = new FakeRetell();
  setups = memoryTestSetupStore();
  watching = [];
  heard = new Map();
  await build();
});
afterEach(async () => { await app.close(); });

describe('test calls: setup', () => {
  it('hands the page the live agent\'s own prompt to start from', async () => {
    expect((await get('/api/test-calls/setup')).json()).toEqual({ ready: true, problem: null, livePrompt: 'You are Alex.' });
  });

  it('says calls are not set up when there is no Retell key, and refuses to start one', async () => {
    await app.close();
    await build(false);
    expect((await get('/api/test-calls/setup')).json()).toEqual({ ready: false, problem: NOT_SET_UP, livePrompt: null });
    expect((await post('/api/test-calls', { voiceId: null, prompt: 'x' })).statusCode).toBe(503);
    expect(store.rows).toEqual([]);
  });

  it('says Retell could not be reached, without the detail', async () => {
    retell.failWith = new RetellError(500, 'Retell refused GET get-agent (500): internal detail');
    const body = (await get('/api/test-calls/setup')).json();
    expect(body.ready).toBe(false);
    expect(body.problem).not.toContain('internal detail');
  });

  it('needs a sign-in', async () => {
    state.session = null;
    for (const url of ['/api/test-calls/setup', '/api/test-calls']) expect((await get(url)).statusCode).toBe(401);
    expect((await post('/api/test-calls', { voiceId: null, prompt: 'x' })).statusCode).toBe(401);
  });
});

describe('test calls: starting one', () => {
  it('saves the voice and prompt, then creates the call at Retell from the saved row, not from what the browser sends', async () => {
    const id = await create({ voiceId: null, prompt: 'You are Alex. Be brief.' });
    const res = await post(`/api/test-calls/${id}/web-call`, { agent_id: 'agent_someone_elses', agent_override: { agent: { voice_id: 'x' } } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ call_id: 'call_1', access_token: 'tok', transport: 'gateway', ice_servers: [], expires_at: 1 });
    expect(retell.webCalls).toEqual([{ agent_id: 'agent_619', metadata: { test_call_id: id }, agent_override: { agent: { response_engine: { type: 'retell-llm', llm_id: 'llm_new_1' } } } }]);
    expect(store.rows[0]).toMatchObject({ status: 'started', retellCallId: 'call_1', userId: 'U1', orgId: 'O1' });
  });

  it('starts a saved call once, and only for the person who made it', async () => {
    const id = await create();
    state.session = scott;
    expect((await post(`/api/test-calls/${id}/web-call`)).statusCode).toBe(404);
    state.session = erick;
    expect((await post(`/api/test-calls/${id}/web-call`)).statusCode).toBe(200);
    expect((await post(`/api/test-calls/${id}/web-call`)).statusCode).toBe(409);
    expect(retell.webCalls).toHaveLength(1);
  });

  it('refuses an empty prompt, an over-long one and a made-up voice id', async () => {
    for (const payload of [{ voiceId: null, prompt: '   ' }, { voiceId: null, prompt: 'x'.repeat(60_001) }, { voiceId: '<b>', prompt: 'x' }, { prompt: 'x' }]) {
      expect((await post('/api/test-calls', payload)).statusCode).toBe(400);
    }
    expect(store.rows).toEqual([]);
  });

  it('stops a person at the daily limit', async () => {
    // The route counts the last 24 hours by the real clock, so these calls are made "now".
    store.clock = new Date();
    for (let i = 0; i < 60; i += 1) await store.create({ orgId: 'O1', userId: 'U1', voiceId: null, prompt: 'p' });
    const res = await post('/api/test-calls', { voiceId: null, prompt: 'x' });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatch(/limit of 60 test calls/);
    state.session = scott;
    expect((await post('/api/test-calls', { voiceId: null, prompt: 'x' })).statusCode).toBe(201);
  });

  it('marks the call failed and says why when the voice cannot be used', async () => {
    const id = await create({ voiceId: 'siren', prompt: 'You are Alex.' });
    const res = await post(`/api/test-calls/${id}/web-call`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatch(/could not find that voice/);
    expect(store.rows[0]).toMatchObject({ status: 'failed', endReason: 'could_not_start' });
  });

  it('marks the call failed when Retell refuses, and keeps Retell\'s detail out of the answer', async () => {
    const id = await create();
    retell.failWith = new RetellError(401, 'Retell refused POST v3 (401): Invalid API key key_abc');
    const res = await post(`/api/test-calls/${id}/web-call`);
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain('key_abc');
    expect(res.json().error).toMatch(/did not accept the key/);
    expect(store.rows[0]).toMatchObject({ status: 'failed', endReason: 'retell_error' });
  });
});

describe('test calls: the words while the call is going', () => {
  it('starts listening when the call starts, and hands the page what has been said', async () => {
    const id = await create();
    await post(`/api/test-calls/${id}/web-call`);
    expect(watching).toEqual([[id, 'call_1']]);
    expect((await get(`/api/test-calls/${id}/live`)).json()).toEqual({ lines: [], ended: false });
    heard.set(id, { lines: [{ role: 'agent', content: 'Hi, this is Alex.' }], ended: false });
    expect((await get(`/api/test-calls/${id}/live`)).json()).toEqual({ lines: [{ role: 'agent', content: 'Hi, this is Alex.' }], ended: false });
  });

  it('says nothing more is coming for a call that never started or has finished', async () => {
    const id = await create();
    expect((await get(`/api/test-calls/${id}/live`)).json()).toEqual({ lines: [], ended: true });
    expect(watching).toEqual([]);
    await post(`/api/test-calls/${id}/web-call`);
    await store.update(id, { status: 'ended' });
    watching = [];
    expect((await get(`/api/test-calls/${id}/live`)).json()).toEqual({ lines: [], ended: true });
    expect(watching).toEqual([]);
  });

  it('is only for the person who made the call, or an admin', async () => {
    const id = await create();
    await post(`/api/test-calls/${id}/web-call`);
    state.session = scott;
    expect((await get(`/api/test-calls/${id}/live`)).statusCode).toBe(404);
    state.session = admin;
    expect((await get(`/api/test-calls/${id}/live`)).statusCode).toBe(200);
    state.session = null;
    expect((await get(`/api/test-calls/${id}/live`)).statusCode).toBe(401);
  });
});

describe('test calls: results, lists and notes', () => {
  const finished = async (): Promise<string> => {
    const id = await create();
    await post(`/api/test-calls/${id}/web-call`);
    retell.calls.set('call_1', { status: 'ended', durationMs: 30_000, recordingUrl: 'https://r/1.wav', endReason: 'user_hangup', transcript: [{ role: 'agent', content: 'Hi' }, { role: 'user', content: 'Hey' }] });
    return id;
  };

  it('reading a call after it ends saves and returns the recording, transcript and length', async () => {
    const id = await finished();
    const call = (await get(`/api/test-calls/${id}`)).json().call;
    expect(call).toMatchObject({ id, by: 'Erick', mine: true, pending: false, status: 'ended', durationMs: 30_000, recordingUrl: 'https://r/1.wav', endReason: 'user_hangup', transcript: [{ role: 'agent', content: 'Hi' }, { role: 'user', content: 'Hey' }], voiceId: null, prompt: 'You are Alex.', notes: '' });
    expect(call).not.toHaveProperty('retellCallId');
    expect(store.rows[0]).toMatchObject({ status: 'ended', recordingUrl: 'https://r/1.wav' });
  });

  it('still shows the saved call when Retell cannot be asked', async () => {
    const id = await finished();
    retell.failWith = new RetellError(0, 'Retell did not answer');
    const res = await get(`/api/test-calls/${id}`);
    expect(res.statusCode).toBe(200);
    expect(res.json().call.status).toBe('started');
  });

  it('a person sees only their own calls; an admin can see everyone\'s, named', async () => {
    await create();
    state.session = scott;
    const scotts = await create({ voiceId: 'hope-2', prompt: 'Scott prompt' });
    expect((await get('/api/test-calls')).json().calls.map((c: { id: string }) => c.id)).toEqual([scotts]);
    expect((await get('/api/test-calls?scope=everyone')).statusCode).toBe(403);
    state.session = admin;
    const all = (await get('/api/test-calls?scope=everyone')).json().calls;
    expect(all.map((c: { by: string; mine: boolean }) => [c.by, c.mine])).toEqual([['Scott', false], ['Erick', false]]);
    expect((await get('/api/test-calls')).json().calls).toEqual([]);
  });

  it('someone else\'s call is not found; an admin can open it but not write its notes', async () => {
    const id = await create();
    state.session = scott;
    expect((await get(`/api/test-calls/${id}`)).statusCode).toBe(404);
    expect((await app.inject({ method: 'PATCH', url: `/api/test-calls/${id}`, headers: auth, payload: { notes: 'mine now' } })).statusCode).toBe(404);
    state.session = admin;
    expect((await get(`/api/test-calls/${id}`)).json().call.mine).toBe(false);
    expect((await app.inject({ method: 'PATCH', url: `/api/test-calls/${id}`, headers: auth, payload: { notes: 'admin edit' } })).statusCode).toBe(404);
    expect(store.rows[0]!.notes).toBe('');
    expect((await get('/api/test-calls/not-a-uuid')).statusCode).toBe(404);
  });

  it('the caller saves notes on their own call', async () => {
    const id = await create();
    const res = await app.inject({ method: 'PATCH', url: `/api/test-calls/${id}`, headers: auth, payload: { notes: 'Too fast at the start.' } });
    expect(res.json().call.notes).toBe('Too fast at the start.');
    expect((await app.inject({ method: 'PATCH', url: `/api/test-calls/${id}`, headers: auth, payload: { notes: 'x'.repeat(5_001) } })).statusCode).toBe(400);
  });

  it('another tenant\'s call is not found', async () => {
    const id = await create();
    store.rows = store.rows.map((r) => ({ ...r, orgId: 'O2' }));
    expect((await get(`/api/test-calls/${id}`)).statusCode).toBe(404);
  });
});

describe('test calls: the setup a call ran on', () => {
  const mine = { orgId: 'O1', userId: 'U1' };

  it('records the saved version when the call runs on exactly what was saved', async () => {
    const setupId = await setups.create(mine, { name: 'Friendly', voiceId: null, prompt: 'You are Alex.' });
    store.setupNames.set(setupId, 'Friendly');
    const res = await post('/api/test-calls', { voiceId: null, prompt: 'You are Alex.', setupId });
    expect(res.statusCode).toBe(201);
    expect(res.json().call.setup).toEqual({ id: setupId, name: 'Friendly', version: 1 });
  });

  it('records no version when the call runs on unsaved changes', async () => {
    const setupId = await setups.create(mine, { name: 'Friendly', voiceId: null, prompt: 'You are Alex.' });
    store.setupNames.set(setupId, 'Friendly');
    await setups.update(mine, setupId, { prompt: 'You are Alex. Be brief.' });
    const res = await post('/api/test-calls', { voiceId: null, prompt: 'You are Alex. Be brief.', setupId });
    expect(res.json().call.setup).toEqual({ id: setupId, name: 'Friendly', version: null });
  });

  it('records the old version when the call runs on one that was put back', async () => {
    const setupId = await setups.create(mine, { name: 'Friendly', voiceId: null, prompt: 'First.' });
    store.setupNames.set(setupId, 'Friendly');
    await setups.update(mine, setupId, { prompt: 'Second.' });
    await setups.saveVersion(mine, setupId);
    await setups.restore(mine, setupId, 1);
    const res = await post('/api/test-calls', { voiceId: null, prompt: 'First.', setupId });
    expect(res.json().call.setup).toEqual({ id: setupId, name: 'Friendly', version: 1 });
  });

  it('refuses a setup that is someone else\'s, and leaves calls without a setup as they were', async () => {
    const theirs = await setups.create({ orgId: 'O1', userId: 'U2' }, { name: 'Scott\'s', voiceId: null, prompt: 'P' });
    expect((await post('/api/test-calls', { voiceId: null, prompt: 'P', setupId: theirs })).statusCode).toBe(404);
    expect((await post('/api/test-calls', { voiceId: null, prompt: 'P', setupId: 'not-an-id' })).statusCode).toBe(400);
    expect(store.rows).toEqual([]);
    expect((await post('/api/test-calls', { voiceId: null, prompt: 'P' })).json().call.setup).toBeNull();
  });
});
