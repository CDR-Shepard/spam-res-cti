import { describe, expect, it } from 'vitest';
import { httpRetellApi, RetellError } from './client.js';

interface Sent { url: string; method: string; auth: string | null; body: unknown }

function fakeFetch(answers: Array<{ status?: number; body: unknown }>): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    sent.push({ url: String(url), method: init?.method ?? 'GET', auth: headers.get('authorization'), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const next = answers.shift() ?? { body: {} };
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
  }) as typeof fetch;
  return { fetch: impl, sent };
}

describe('Retell API client', () => {
  it('reads the agent\'s voice and its saved prompt\'s id, with the key as a bearer', async () => {
    const f = fakeFetch([{ body: { agent_id: 'agent_1', voice_id: 'retell-Cimo', response_engine: { type: 'retell-llm', llm_id: 'llm_1' } } }]);
    expect(await httpRetellApi('key_abc', f.fetch).getAgent('agent_1')).toEqual({ voiceId: 'retell-Cimo', llmId: 'llm_1' });
    expect(f.sent[0]).toMatchObject({ url: 'https://api.retellai.com/get-agent/agent_1', method: 'GET', auth: 'Bearer key_abc' });
  });

  it('an agent that is not prompt-based has no saved prompt id', async () => {
    const f = fakeFetch([{ body: { voice_id: 'v', response_engine: { type: 'conversation-flow', conversation_flow_id: 'cf' } } }]);
    expect((await httpRetellApi('k', f.fetch).getAgent('a')).llmId).toBeNull();
  });

  it('imports an ElevenLabs voice with its owner and returns Retell\'s id for it', async () => {
    const f = fakeFetch([{ body: { voices: [{ provider_voice_id: 'EL1', public_user_id: 'owner', name: 'Hope' }, { name: 'no id' }] } }, { body: { voice_id: 'custom-1' } }]);
    const api = httpRetellApi('k', f.fetch);
    expect(await api.searchCommunityVoices('EL1')).toEqual([{ providerVoiceId: 'EL1', publicUserId: 'owner', name: 'Hope' }]);
    expect(await api.addCommunityVoice({ providerVoiceId: 'EL1', publicUserId: 'owner', voiceName: 'LS hope' })).toBe('custom-1');
    expect(f.sent[0]!.body).toEqual({ search_query: 'EL1', voice_provider: 'elevenlabs' });
    expect(f.sent[1]).toMatchObject({ url: 'https://api.retellai.com/add-community-voice', body: { provider_voice_id: 'EL1', voice_name: 'LS hope', voice_provider: 'elevenlabs', public_user_id: 'owner' } });
  });

  it('reads a finished call: who said what, the recording, the length and why it ended', async () => {
    const f = fakeFetch([{ body: { call_status: 'ended', duration_ms: 61234.4, recording_url: 'https://r/x.wav', disconnection_reason: 'user_hangup', transcript_object: [{ role: 'agent', content: 'Hi', words: [] }, { role: 'user', content: 'Hello' }, { bad: 1 }] } }]);
    expect(await httpRetellApi('k', f.fetch).getCall('call_1')).toEqual({ status: 'ended', durationMs: 61234, recordingUrl: 'https://r/x.wav', endReason: 'user_hangup', transcript: [{ role: 'agent', content: 'Hi' }, { role: 'user', content: 'Hello' }] });
    expect(f.sent[0]!.url).toBe('https://api.retellai.com/v2/get-call/call_1');
    const odd = fakeFetch([{ body: { call_status: 'ended', recording_url: 'javascript:alert(1)' } }, { body: { call_status: 'ended', recording_url: 'http://r/x.wav' } }]);
    expect((await httpRetellApi('k', odd.fetch).getCall('c')).recordingUrl).toBeNull();
    expect((await httpRetellApi('k', odd.fetch).getCall('c')).recordingUrl).toBeNull();
  });

  it('creates the call on v3 and hands back Retell\'s answer untouched', async () => {
    const answer = { call_id: 'c', access_token: 't', transport: 'gateway', ice_servers: [], expires_at: 1 };
    const f = fakeFetch([{ body: answer }]);
    expect(await httpRetellApi('k', f.fetch).createWebCall({ agent_id: 'a' })).toEqual(answer);
    expect(f.sent[0]).toMatchObject({ url: 'https://api.retellai.com/v3/create-web-call', method: 'POST', body: { agent_id: 'a' } });
  });

  it('turns a refusal or no answer into an error that never carries the key', async () => {
    const refused = fakeFetch([{ status: 401, body: { message: 'Invalid API key' } }]);
    const err = await httpRetellApi('key_secret', refused.fetch).getLlm('llm_1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RetellError);
    expect((err as RetellError).status).toBe(401);
    expect((err as RetellError).message).toContain('Invalid API key');
    expect((err as RetellError).message).not.toContain('key_secret');
    const down = (async () => { throw new Error('boom key_secret'); }) as unknown as typeof fetch;
    const none = await httpRetellApi('key_secret', down).listVoices().catch((e: unknown) => e);
    expect(none).toMatchObject({ status: 0, message: 'Retell did not answer' });
  });
});
