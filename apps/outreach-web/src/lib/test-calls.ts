import { BrowserCallListResponse, BrowserCallLiveResponse, BrowserCallResponse, BrowserCallSetupResponse, type BrowserCall } from '@cti/contracts';
import { api, json } from './api';

/**
 * The page is up but locked while it is in beta: people can open it and read the notice, and nothing on it can be used.
 * Admins are let in regardless (see the page), so the owner can try it first. Set to true to open it for everyone.
 */
export const TEST_CALLS_OPEN: boolean = false;
export const BETA_NOTICE = 'Test calls is in beta, so there may be bugs. The full version is coming out tonight.';

export const testCallKeys = {
  setup: ['test-calls', 'setup'] as const,
  list: (scope: 'mine' | 'everyone') => ['test-calls', 'list', scope] as const,
  one: (id: string) => ['test-calls', 'one', id] as const,
  live: (id: string) => ['test-calls', 'live', id] as const,
};

export const getTestCallSetup = (): Promise<BrowserCallSetupResponse> => api('/api/test-calls/setup', BrowserCallSetupResponse);

export async function listTestCalls(scope: 'mine' | 'everyone'): Promise<BrowserCall[]> {
  return (await api(`/api/test-calls${scope === 'everyone' ? '?scope=everyone' : ''}`, BrowserCallListResponse)).calls;
}

export async function createTestCall(input: { voiceId: string | null; prompt: string }): Promise<BrowserCall> {
  return (await api('/api/test-calls', BrowserCallResponse, { method: 'POST', body: json(input) })).call;
}

/** Reading a call also has the server fetch anything new from Retell (the recording and transcript, once the call has ended). */
export async function getTestCall(id: string): Promise<BrowserCall> {
  return (await api(`/api/test-calls/${id}`, BrowserCallResponse)).call;
}

/** What has been said so far on a call that is still going (the server listens to Retell for it). */
export const getTestCallLive = (id: string): Promise<BrowserCallLiveResponse> => api(`/api/test-calls/${id}/live`, BrowserCallLiveResponse);

export async function saveTestCallNotes(id: string, notes: string): Promise<BrowserCall> {
  return (await api(`/api/test-calls/${id}`, BrowserCallResponse, { method: 'PATCH', body: json({ notes }) })).call;
}

export function durationWords(ms: number | null): string {
  if (ms === null) return '';
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const END_WORDS: Record<string, string> = {
  user_hangup: 'You ended the call',
  agent_hangup: 'The agent ended the call',
  inactivity: 'Ended after a long silence',
  max_duration_reached: 'Reached the longest call length',
  never_joined: 'The call never connected',
  could_not_start: 'The call could not start',
  retell_error: 'Retell could not start the call',
};

/** Why a call ended, in plain words; Retell's own reason, tidied, when it is one this list does not know. */
export const endWords = (reason: string | null): string => (reason ? END_WORDS[reason] ?? reason.replace(/_/g, ' ') : '');
