/**
 * What is being said on a test call, while it is still going. A browser call to Retell carries only sound: the words
 * come from a separate stream (Retell's "monitor" WebSocket) that needs the API key, so this server listens to that
 * stream for each running test call and the page asks this server. One process holds these in memory; another
 * process simply starts listening when it is first asked.
 */
import type { BrowserCallLine } from '@cti/contracts';

const MONITOR_URL = 'wss://api.retellai.com/v2/monitor-call/';
/** Close codes Retell uses: 4004 = the call is not live yet; the rest of 4000–4999 = refused. */
const NOT_LIVE_YET = 4004;
const NORMAL_CLOSE = 1000;
const MAX_TRIES = 8;
const MAX_CALL_MS = 30 * 60_000;
const FORGET_AFTER_MS = 5 * 60_000;
const MAX_WATCHED = 200;
const retryDelayMs = (tries: number): number => Math.min(15_000, 500 * 2 ** tries);

/** The part of a WebSocket this needs (Node's own, or a stand-in in tests). */
export interface LiveSocket {
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  close(): void;
}
export type OpenLiveSocket = (url: string, protocols: string[]) => LiveSocket;

export interface LiveTranscript { lines: BrowserCallLine[]; ended: boolean }
export interface LiveTranscripts {
  /** Start listening to this call if nobody is yet. Safe to call again and again. */
  watch(testCallId: string, retellCallId: string): void;
  /** What has been said so far; null when this process is not listening to that call. */
  read(testCallId: string): LiveTranscript | null;
  closeAll(): void;
}

interface Said { role: 'agent' | 'user'; content: string; at: number; order: number }
interface Watched {
  said: Map<string, Said>;
  ended: boolean;
  tries: number;
  socket: LiveSocket | null;
  retry: ReturnType<typeof setTimeout> | null;
  limit: ReturnType<typeof setTimeout> | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parse(data: unknown): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(String(data));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function createLiveTranscripts(deps: { apiKey: string; openSocket: OpenLiveSocket }): LiveTranscripts {
  const watched = new Map<string, Watched>();

  function finish(id: string, call: Watched): void {
    if (call.ended) return;
    call.ended = true;
    if (call.retry) clearTimeout(call.retry);
    if (call.limit) clearTimeout(call.limit);
    const socket = call.socket;
    call.socket = null;
    call.retry = null;
    call.limit = null;
    if (socket) {
      socket.onmessage = null;
      socket.onclose = null;
      try { socket.close(); } catch { /* already closed */ }
    }
    // Kept for a while so the page's last ask still gets the final words, then dropped.
    setTimeout(() => { if (watched.get(id) === call) watched.delete(id); }, FORGET_AFTER_MS).unref?.();
  }

  function take(call: Watched, lines: unknown): void {
    if (!Array.isArray(lines)) return;
    for (const raw of lines) {
      if (!isRecord(raw) || typeof raw.id !== 'string') continue;
      const { role, content } = raw;
      if ((role !== 'agent' && role !== 'user') || typeof content !== 'string') continue;
      const before = call.said.get(raw.id);
      const at = typeof raw.time_sec === 'number' ? raw.time_sec : before?.at ?? Number.MAX_SAFE_INTEGER;
      call.said.set(raw.id, { role, content, at, order: before?.order ?? call.said.size });
    }
  }

  function connect(id: string, retellCallId: string, call: Watched): void {
    if (call.ended) return;
    let socket: LiveSocket;
    try {
      socket = deps.openSocket(`${MONITOR_URL}${encodeURIComponent(retellCallId)}`, ['bearer', deps.apiKey]);
    } catch {
      again(id, retellCallId, call);
      return;
    }
    call.socket = socket;
    socket.onerror = () => { /* the close that follows decides what happens */ };
    socket.onmessage = (event) => {
      const message = parse(event.data);
      if (!message) return;
      if (message.type === 'transcript_snapshot' || message.type === 'transcript_updated') {
        call.tries = 0;
        take(call, message.transcripts);
      } else if (message.type === 'call_ended') {
        finish(id, call);
      }
    };
    socket.onclose = (event) => {
      if (call.socket !== socket) return;
      call.socket = null;
      const refused = event.code >= 4000 && event.code <= 4999 && event.code !== NOT_LIVE_YET;
      if (event.code === NORMAL_CLOSE || refused) finish(id, call);
      else again(id, retellCallId, call);
    };
  }

  function again(id: string, retellCallId: string, call: Watched): void {
    if (call.ended) return;
    if (call.tries >= MAX_TRIES) { finish(id, call); return; }
    const delay = retryDelayMs(call.tries);
    call.tries += 1;
    call.retry = setTimeout(() => { call.retry = null; connect(id, retellCallId, call); }, delay);
    call.retry.unref?.();
  }

  return {
    watch(testCallId, retellCallId) {
      if (watched.has(testCallId) || watched.size >= MAX_WATCHED) return;
      const call: Watched = { said: new Map(), ended: false, tries: 0, socket: null, retry: null, limit: null };
      watched.set(testCallId, call);
      call.limit = setTimeout(() => finish(testCallId, call), MAX_CALL_MS);
      call.limit.unref?.();
      connect(testCallId, retellCallId, call);
    },
    read(testCallId) {
      const call = watched.get(testCallId);
      if (!call) return null;
      const lines = [...call.said.values()]
        .filter((line) => line.content.trim() !== '')
        .sort((a, b) => a.at - b.at || a.order - b.order)
        .map(({ role, content }) => ({ role, content }));
      return { lines, ended: call.ended };
    },
    closeAll() {
      for (const [id, call] of watched) finish(id, call);
      watched.clear();
    },
  };
}
