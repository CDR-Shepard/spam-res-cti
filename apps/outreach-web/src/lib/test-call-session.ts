import { RetellClient } from 'retell-client-js-sdk';
import { apiSession } from './api';

export type LiveStatus = 'connecting' | 'live' | 'ended';
export interface LiveCall { end(): Promise<void>; mute(): void; unmute(): void }
export interface LiveCallHooks { onStatus(status: LiveStatus): void; onError(message: string): void }

const MIC_BLOCKED = 'The browser did not allow the microphone. Allow it for this site, then start again.';

/** What went wrong, in words for the page. A blocked microphone is the usual cause and gets its own sentence. */
export function liveCallErrorWords(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : '';
  if (name === 'NotAllowedError' || name === 'NotFoundError' || /permission|microphone|device not found/i.test(message)) return MIC_BLOCKED;
  return message && message.length < 200 ? message : 'The call could not connect. Start again.';
}

/**
 * Joins the saved test call `testCallId` from this browser (it asks for the microphone; call it from a click).
 * Retell's library normally creates the call at Retell with a key in the page. Here that one request is sent to our
 * own server instead, which holds the key and creates the call from the saved voice and prompt.
 */
export function joinTestCall(testCallId: string, hooks: LiveCallHooks): LiveCall {
  const viaOurServer: typeof fetch = (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    // The library's only other request here would be a best-effort stop of a call abandoned mid-create; it could not
    // succeed without a key, and Retell drops a call nobody joins, so it is answered locally.
    if (url.pathname !== '/v3/create-web-call') return Promise.resolve(new Response(null, { status: 204 }));
    const session = apiSession.get();
    const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json' });
    if (session?.token) headers.set('Authorization', `Bearer ${session.token}`);
    if (session?.orgId) headers.set('X-Org-Id', session.orgId);
    return fetch(`/api/test-calls/${testCallId}/web-call`, { method: 'POST', headers, body: '{}', credentials: 'same-origin' });
  };
  // The key is never sent anywhere: the only request that would carry it goes to our server, with our own sign-in.
  const client = new RetellClient({ key: 'unused', fetch: viaOurServer });
  const session = client.createWebCall({
    agent_id: 'set-by-server',
    hooks: {
      onStatus: (status) => { if (status === 'connecting' || status === 'live' || status === 'ended') hooks.onStatus(status); },
      onError: (err) => hooks.onError(liveCallErrorWords(err)),
    },
  });
  return { end: () => session.end(), mute: () => session.mute(), unmute: () => session.unmute() };
}
