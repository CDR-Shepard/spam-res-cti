import { beforeEach, describe, expect, it } from 'vitest';
import { FakeRetell } from '../test/fake-retell.js';
import { FakeTestCallStore } from '../test/fake-test-call-store.js';
import { createTestCallService, isSettled, NEVER_CREATED_MS, NEVER_JOINED_MS, NOT_PROMPT_AGENT, promptHash, RESULTS_WAIT_MS, TestCallProblem, type TestCallService } from './service.js';
import type { TestCallRow } from './store.js';

let retell: FakeRetell;
let store: FakeTestCallStore;
let service: TestCallService;
let clock: Date;

async function newCall(over: { voiceId?: string | null; prompt?: string } = {}): Promise<TestCallRow> {
  const id = await store.create({ orgId: 'O1', userId: 'U1', voiceId: over.voiceId ?? null, prompt: over.prompt ?? 'You are Alex.' });
  return (await store.byId('O1', id))!;
}

beforeEach(() => {
  retell = new FakeRetell();
  store = new FakeTestCallStore();
  clock = new Date('2026-12-08T12:00:00Z');
  service = createTestCallService({ retell, agentId: 'agent_619', store, now: () => clock });
});

describe('starting a test call', () => {
  it('the live voice and the untouched live prompt run the agent exactly as it is', async () => {
    const row = await newCall({ prompt: '  You are Alex.\n' });
    const started = await service.start(row);
    expect(started.retellCallId).toBe('call_1');
    expect(retell.webCalls).toEqual([{ agent_id: 'agent_619', metadata: { test_call_id: row.id } }]);
    expect(retell.createdLlms).toEqual([]);
  });

  it('an edited prompt is saved to Retell once, as a copy of the live settings with only the prompt changed', async () => {
    const prompt = 'You are Alex. Be brief.';
    await service.start(await newCall({ prompt }));
    expect(retell.createdLlms).toEqual([{ general_prompt: prompt, begin_message: 'Hi, this is Alex.', start_speaker: 'agent', model_config: { primary: 'gpt-x' }, general_tools: [{ type: 'end_call', name: 'end_call' }] }]);
    expect(retell.webCalls[0]!.agent_override).toEqual({ agent: { response_engine: { type: 'retell-llm', llm_id: 'llm_new_1' } } });
    expect(store.llms.get(`llm_live:${promptHash(JSON.stringify(retell.createdLlms[0]))}`)).toBe('llm_new_1');
    // The live agent's settings changed: the same prompt is saved again, with the new settings.
    retell.llm = { ...retell.llm, model_config: { primary: 'gpt-y' } };
    clock = new Date(clock.getTime() + 61_000);
    await service.start(await newCall({ prompt }));
    expect(retell.createdLlms).toHaveLength(2);
    retell.llm = { ...retell.llm, model_config: { primary: 'gpt-x' } };
    clock = new Date(clock.getTime() + 61_000);
    await service.start(await newCall({ prompt }));
    expect(retell.createdLlms).toHaveLength(2);
    expect(retell.webCalls[2]!.agent_override).toEqual({ agent: { response_engine: { type: 'retell-llm', llm_id: 'llm_new_1' } } });
  });

  it('a chosen voice is imported from ElevenLabs the first time and remembered after', async () => {
    retell.community = [{ providerVoiceId: 'other', publicUserId: 'x', name: 'Other' }, { providerVoiceId: 'eXpIbVcVbLo8ZJQDlDnl', publicUserId: 'owner_1', name: 'Siren' }];
    await service.start(await newCall({ voiceId: 'siren' }));
    expect(retell.addedVoices).toEqual([{ providerVoiceId: 'eXpIbVcVbLo8ZJQDlDnl', publicUserId: 'owner_1', voiceName: 'Lead Specialist siren' }]);
    expect(retell.webCalls[0]!.agent_override).toEqual({ agent: { voice_id: 'custom-eXpIbVcVbLo8ZJQDlDnl' } });
    await service.start(await newCall({ voiceId: 'siren' }));
    expect(retell.addedVoices).toHaveLength(1);
  });

  it('a voice already imported under our name is reused, not imported twice', async () => {
    retell.voices = [{ voiceId: 'custom-old', voiceName: 'Lead Specialist hope-2' }];
    await service.start(await newCall({ voiceId: 'hope-2' }));
    expect(retell.addedVoices).toEqual([]);
    expect(store.voices.get('hope-2')).toBe('custom-old');
  });

  it('says so when the voice is unknown, missing from the library, or the agent has no single prompt', async () => {
    await expect(service.start(await newCall({ voiceId: 'nobody' }))).rejects.toBeInstanceOf(TestCallProblem);
    await expect(service.start(await newCall({ voiceId: 'siren' }))).rejects.toThrow(/could not find that voice/);
    retell.agent.llmId = null;
    clock = new Date(clock.getTime() + 61_000);
    await expect(service.livePrompt()).rejects.toThrow(NOT_PROMPT_AGENT);
    expect(retell.webCalls).toEqual([]);
  });

  it('reads the live agent at most once a minute', async () => {
    expect(await service.livePrompt()).toBe('You are Alex.');
    await service.livePrompt();
    expect(retell.agentReads).toBe(1);
    clock = new Date(clock.getTime() + 61_000);
    await service.livePrompt();
    expect(retell.agentReads).toBe(2);
  });
});

describe('a test call\'s results', () => {
  const started = async (): Promise<TestCallRow> => {
    const row = await newCall();
    await store.update(row.id, { status: 'started', retellCallId: 'call_9' });
    return (await store.byId('O1', row.id))!;
  };

  it('a finished call brings its transcript (agent and caller lines only), recording, length and reason', async () => {
    const row = await started();
    retell.calls.set('call_9', { status: 'ended', durationMs: 42_000, recordingUrl: 'https://r/9.wav', endReason: 'user_hangup', transcript: [{ role: 'agent', content: 'Hi' }, { role: 'tool_call_invocation', content: 'x' }, { role: 'user', content: 'Hey' }] });
    expect(await service.changes(row)).toEqual({ status: 'ended', endedAt: clock, durationMs: 42_000, recordingUrl: 'https://r/9.wav', endReason: 'user_hangup', transcript: [{ role: 'agent', content: 'Hi' }, { role: 'user', content: 'Hey' }] });
  });

  it('keeps asking for a late recording, then stops', async () => {
    const row = { ...(await started()), status: 'ended' as const, endedAt: clock };
    retell.calls.set('call_9', { status: 'ended', durationMs: 1, recordingUrl: null, endReason: null, transcript: [] });
    expect((await service.changes(row))?.recordingUrl).toBeNull();
    clock = new Date(clock.getTime() + RESULTS_WAIT_MS + 1);
    retell.failWith = new Error('must not be asked');
    expect(await service.changes(row)).toBeNull();
    expect(await service.changes({ ...row, recordingUrl: 'https://r/9.wav' })).toBeNull();
  });

  it('a call still going changes nothing; one that errored or was never joined is marked failed', async () => {
    const row = await started();
    retell.calls.set('call_9', { status: 'ongoing', durationMs: null, recordingUrl: null, endReason: null, transcript: null });
    expect(await service.changes(row)).toBeNull();
    retell.calls.set('call_9', { status: 'error', durationMs: null, recordingUrl: null, endReason: 'error_llm', transcript: null });
    expect(await service.changes(row)).toMatchObject({ status: 'failed', endReason: 'error_llm' });
    retell.calls.delete('call_9');
    expect(await service.changes(row)).toBeNull();
    clock = new Date(row.createdAt.getTime() + NEVER_JOINED_MS + 1);
    expect(await service.changes(row)).toMatchObject({ status: 'failed', endReason: 'never_joined' });
  });

  it('a call claimed here that Retell never confirmed stops being waited on after two minutes', async () => {
    const row = { ...(await newCall()), status: 'started' as const };
    expect(isSettled(row, new Date(row.createdAt.getTime() + 1_000))).toBe(false);
    expect(isSettled(row, new Date(row.createdAt.getTime() + NEVER_CREATED_MS + 1))).toBe(true);
  });

  it('never asks Retell about a call that failed or was never created there', async () => {
    retell.failWith = new Error('must not be asked');
    expect(await service.changes(await newCall())).toBeNull();
    expect(await service.changes({ ...(await started()), status: 'failed' })).toBeNull();
  });
});
