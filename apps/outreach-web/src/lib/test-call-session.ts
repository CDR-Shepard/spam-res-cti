import { RetellClient } from 'retell-client-js-sdk';
import { apiSession } from './api';

export type LiveStatus = 'connecting' | 'live' | 'ended';
export interface LiveCall {
  end(): Promise<void>;
  mute(): void;
  unmute(): void;
  /** How loud Alex is right now, 0 (silent) to 1, read from the call's own sound; null when it cannot be read. */
  level(): number | null;
}
export interface LiveCallHooks { onStatus(status: LiveStatus): void; onError(message: string): void }

/** The quietest "loudest so far" the scale assumes, so line noise before the first word does not read as speech. */
const QUIET_PEAK = 0.02;
/** How long the loudest sound so far takes to fade from the scale, in milliseconds. */
const PEAK_FADE_MS = 20_000;

/**
 * Turns the library's raw loudness into 0 to 1. The raw number's range depends on how the call is carried, so it is
 * measured against the loudest it has been lately rather than against a fixed top.
 */
export function loudnessScale(now: () => number = Date.now): (raw: number) => number {
  let peak = QUIET_PEAK;
  let at = now();
  return (raw) => {
    const t = now();
    peak = Math.max(QUIET_PEAK, raw, peak * Math.exp(-(t - at) / PEAK_FADE_MS));
    at = t;
    return Math.min(1, Math.max(0, (raw - 0.15 * peak) / (0.85 * peak)));
  };
}

const MIC_BLOCKED = 'The browser did not allow the microphone. Allow it for this site, then start again.';

const COULD_NOT_CONNECT = 'The call could not connect. Start again.';
const MONEY_WORDS = /cost|price|pa(y|id)|minute|\$|credit|billing|charge|balance|fund/i;

/** What went wrong, in words for the page. A blocked microphone is the usual cause and gets its own sentence. */
export function liveCallErrorWords(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : '';
  if (name === 'NotAllowedError' || name === 'NotFoundError' || /permission|microphone|device not found/i.test(message)) return MIC_BLOCKED;
  // A message that touches on money or minutes is never shown on this page, whoever wrote it.
  return message && message.length < 200 && !MONEY_WORDS.test(message) ? message : COULD_NOT_CONNECT;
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
  // The call carries sound only. What is said comes from our server (see getTestCallLive), which holds the key.
  const session = client.createWebCall({
    agent_id: 'set-by-server',
    // Gives the session a loudness reading of Alex's voice, which the orb follows.
    audio: { emitRawAudioSamples: true },
    hooks: {
      onStatus: (status) => { if (status === 'connecting' || status === 'live' || status === 'ended') hooks.onStatus(status); },
      onError: (err) => hooks.onError(liveCallErrorWords(err)),
    },
  });
  const scale = loudnessScale();
  const level = () => {
    try {
      const raw = session.analyzerComponent?.calculateVolume();
      return typeof raw === 'number' && Number.isFinite(raw) ? scale(raw) : null;
    } catch {
      return null; // the reading is decoration: a call never fails over it
    }
  };
  return { end: () => session.end(), mute: () => session.mute(), unmute: () => session.unmute(), level };
}
