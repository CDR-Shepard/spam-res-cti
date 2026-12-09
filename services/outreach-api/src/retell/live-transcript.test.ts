import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveTranscripts, type LiveSocket, type LiveTranscripts } from './live-transcript.js';

class FakeSocket implements LiveSocket {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string, public protocols: string[]) {}
  close() { this.closed = true; }
  say(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  drop(code: number) { this.onclose?.({ code }); }
}

let sockets: FakeSocket[];
let live: LiveTranscripts;
const last = () => sockets[sockets.length - 1]!;
const line = (id: string, role: string, content: string, time_sec: number) => ({ id, role, content, time_sec });

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  live = createLiveTranscripts({ apiKey: 'key_secret', openSocket: (url, protocols) => { const s = new FakeSocket(url, protocols); sockets.push(s); return s; } });
});
afterEach(() => { live.closeAll(); vi.useRealTimers(); });

describe('live transcripts', () => {
  it('opens Retell\'s stream for the call once, with the key, and knows nothing about other calls', () => {
    live.watch('t1', 'call_1');
    live.watch('t1', 'call_1');
    expect(sockets).toHaveLength(1);
    expect(last().url).toBe('wss://api.retellai.com/v2/monitor-call/call_1');
    expect(last().protocols).toEqual(['bearer', 'key_secret']);
    expect(live.read('t1')).toEqual({ lines: [], ended: false });
    expect(live.read('t2')).toBeNull();
  });

  it('keeps what was said in order, with a line that grows or is reworded updated in place', () => {
    live.watch('t1', 'call_1');
    last().say({ type: 'transcript_snapshot', transcripts: [line('a', 'agent', 'Hey, thanks', 0.5)] });
    last().say({ type: 'transcript_updated', transcripts: [line('b', 'user', 'I got your leather', 3), line('a', 'agent', 'Hey, thanks for calling.', 0.5)] });
    last().say({ type: 'transcript_updated', transcripts: [line('b', 'user', 'I got your letter.', 3)] });
    expect(live.read('t1')!.lines).toEqual([{ role: 'agent', content: 'Hey, thanks for calling.' }, { role: 'user', content: 'I got your letter.' }]);
  });

  it('leaves out tool lines, empty lines and anything that is not a line', () => {
    live.watch('t1', 'call_1');
    last().say({ type: 'transcript_snapshot', transcripts: [line('a', 'agent', 'Hi', 1), { id: 't', role: 'tool_call_invocation', name: 'end_call', time_sec: 2 }, line('c', 'user', '  ', 3), null, 'x', { role: 'user', content: 'no id' }] });
    last().say('not json at all');
    last().say({ type: 'something_new' });
    expect(live.read('t1')!.lines).toEqual([{ role: 'agent', content: 'Hi' }]);
  });

  it('is over when Retell says the call ended, and stops listening', () => {
    live.watch('t1', 'call_1');
    last().say({ type: 'transcript_snapshot', transcripts: [line('a', 'agent', 'Bye', 1)] });
    last().say({ type: 'call_ended', disconnection_reason: 'user_hangup' });
    expect(live.read('t1')).toEqual({ lines: [{ role: 'agent', content: 'Bye' }], ended: true });
    expect(last().closed).toBe(true);
    live.watch('t1', 'call_1');
    expect(sockets).toHaveLength(1);
  });

  it('tries again when the call is not live yet or the line drops, keeping what it has', () => {
    live.watch('t1', 'call_1');
    last().drop(4004);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    last().say({ type: 'transcript_snapshot', transcripts: [line('a', 'agent', 'Hi', 1)] });
    last().drop(1006);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(3);
    expect(live.read('t1')).toEqual({ lines: [{ role: 'agent', content: 'Hi' }], ended: false });
  });

  it('gives up when Retell refuses the stream, after too many tries, and on a normal close', () => {
    live.watch('t1', 'call_1');
    last().drop(4001);
    expect(live.read('t1')!.ended).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);

    live.watch('t2', 'call_2');
    for (let i = 0; i < 20; i += 1) { last().drop(1006); vi.advanceTimersByTime(20_000); }
    expect(live.read('t2')!.ended).toBe(true);
    expect(sockets.length).toBeLessThan(12);

    live.watch('t3', 'call_3');
    last().drop(1000);
    expect(live.read('t3')!.ended).toBe(true);
  });

  it('stops a call that runs too long and forgets a finished one after a while', () => {
    live.watch('t1', 'call_1');
    vi.advanceTimersByTime(31 * 60_000);
    expect(last().closed).toBe(true);
    expect(live.read('t1')!.ended).toBe(true);
    vi.advanceTimersByTime(6 * 60_000);
    expect(live.read('t1')).toBeNull();
  });

  it('survives a stream that cannot be opened at all', () => {
    const broken = createLiveTranscripts({ apiKey: 'k', openSocket: () => { throw new Error('no network'); } });
    broken.watch('t1', 'call_1');
    expect(broken.read('t1')).toEqual({ lines: [], ended: false });
    broken.closeAll();
  });
});
