import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BrowserCall, TestSetup, TestSetupVersion } from '@cti/contracts';
import { renderWithProviders } from '../test/render';
import type { LiveCallHooks } from '../lib/test-call-session';
import { TestCallsPage } from './test-calls-page';

/** The browser call itself is Retell's library; here it is a stand-in the test drives. */
const live = vi.hoisted(() => ({ joined: [] as string[], hooks: null as LiveCallHooks | null, end: vi.fn(async () => {}), mute: vi.fn(), unmute: vi.fn() }));
vi.mock('../lib/test-call-session', () => ({
  joinTestCall: (id: string, hooks: LiveCallHooks) => {
    live.joined.push(id);
    live.hooks = hooks;
    return { end: live.end, mute: live.mute, unmute: live.unmute, level: () => null };
  },
}));

interface Sent { url: string; method: string; body: unknown }
interface FakeSetup extends TestSetup { versions: TestSetupVersion[] }
interface FakeServer { setup: unknown; picks: string[]; calls: BrowserCall[]; setups: FakeSetup[]; down?: boolean; slowSetups?: boolean; release?: () => void; failCreate: boolean; live: { lines: Array<{ role: 'agent' | 'user'; content: string }>; ended: boolean } }
let server: FakeServer;
let sent: Sent[];
const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const aCall = (over: Partial<BrowserCall> = {}): BrowserCall => ({
  id: 'c1', userId: 'U1', by: 'Admin', mine: true, pending: false, voiceId: null, prompt: 'You are Alex.', status: 'ended', durationMs: 65_000, transcript: [{ role: 'agent', content: 'Hi, this is Alex.' }, { role: 'user', content: 'I want to sell.' }],
  recordingUrl: 'https://rec/c1.wav', endReason: 'user_hangup', notes: '', createdAt: new Date().toISOString(), ...over,
});

/** A saved setup on the fake server, already at `version` with nothing unsaved. */
const aSetup = (over: Partial<FakeSetup> = {}): FakeSetup => {
  const base = { id: 's1', name: 'Warm opener', voiceId: null, prompt: 'You are Alex. Be warm.', version: 1, matches: 1 as number | null, unsaved: false, updatedAt: new Date().toISOString(), ...over };
  const made = { ...base, versions: over.versions ?? [{ number: base.version, voiceId: base.voiceId, prompt: base.prompt, createdAt: base.updatedAt }] };
  const matches = matchOf(made);
  return { ...made, matches, unsaved: matches === null };
};
const shown = ({ versions: _versions, ...setup }: FakeSetup): TestSetup => setup;
const matchOf = (s: FakeSetup): number | null => { const same = s.versions.filter((v) => v.prompt === s.prompt && v.voiceId === s.voiceId).map((v) => v.number); return same.length ? Math.max(...same) : null; };
/** The setup routes, with the same rules as the server's. */
function setupsAnswer(url: string, method: string, body: Record<string, unknown> | undefined): Response {
  const [, id, action] = url.match(/^\/api\/test-setups(?:\/([^/]+))?(?:\/(versions|restore))?$/) ?? [];
  if (!id && method === 'GET') return jsonResponse(200, { setups: server.setups.map(shown) });
  if (!id && method === 'POST') {
    const made = aSetup({ id: `s${server.setups.length + 1}`, ...(body as Partial<FakeSetup>) });
    server.setups = [made, ...server.setups];
    return jsonResponse(201, { setup: shown(made) });
  }
  const found = server.setups.find((s) => s.id === id);
  if (!found) return jsonResponse(404, { error: 'That setup was not found.', code: 'NOT_FOUND' });
  if (!action && method === 'DELETE') { server.setups = server.setups.filter((s) => s !== found); return new Response(null, { status: 204 }); }
  if (action === 'versions' && method === 'GET') return jsonResponse(200, { versions: [...found.versions].sort((a, b) => b.number - a.number) });
  if (!action && method === 'PATCH') Object.assign(found, body);
  if (action === 'versions' && method === 'POST' && matchOf(found) !== found.version) {
    found.version += 1;
    found.versions.push({ number: found.version, voiceId: found.voiceId, prompt: found.prompt, createdAt: new Date().toISOString() });
  }
  if (action === 'restore') {
    const version = found.versions.find((v) => v.number === (body as { number: number }).number)!;
    Object.assign(found, { voiceId: version.voiceId, prompt: version.prompt });
  }
  found.matches = matchOf(found);
  found.unsaved = found.matches === null;
  return jsonResponse(200, { setup: shown(found) });
}

beforeEach(() => {
  live.joined = [];
  live.hooks = null;
  live.end.mockClear(); live.mute.mockClear(); live.unmute.mockClear();
  server = { setup: { ready: true, problem: null, livePrompt: 'You are Alex.' }, picks: ['siren'], calls: [], setups: [], failCreate: false, live: { lines: [], ended: false } };
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input).replace(/^https?:\/\/[^/]+/, '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
    sent.push({ url, method, body });
    if (url === '/api/test-calls/setup') return jsonResponse(200, server.setup);
    if (url.startsWith('/api/test-setups')) {
      if (server.down && method !== 'GET') return jsonResponse(503, { error: 'down', code: 'UNAVAILABLE' });
      if (server.slowSetups && method === 'GET' && url === '/api/test-setups') await new Promise<void>((r) => { server.release = r; });
      return setupsAnswer(url, method, body as Record<string, unknown> | undefined);
    }
    if (url === '/api/voice-picks' && method === 'PUT') { server.picks = (body as { picks: string[] }).picks; return jsonResponse(200, { picks: server.picks }); }
    if (url === '/api/voice-picks') return jsonResponse(200, { picks: server.picks });
    if (url === '/api/test-calls' && method === 'GET') return jsonResponse(200, { calls: server.calls.filter((c) => c.mine) });
    if (url === '/api/test-calls?scope=everyone') return jsonResponse(200, { calls: server.calls });
    if (url === '/api/test-calls' && method === 'POST') {
      if (server.failCreate) return jsonResponse(503, { error: 'Test calls are not set up yet: the Retell key has not been added.', code: 'NOT_SET_UP' });
      const { setupId, ...rest } = body as { setupId?: string; voiceId: string | null; prompt: string };
      const ran = server.setups.find((s) => s.id === setupId);
      const setup = ran ? { id: ran.id, name: ran.name, version: matchOf(ran) } : null;
      const made = aCall({ id: `new${server.calls.filter((c) => c.id.startsWith('new')).length + 1}`, status: 'created', durationMs: null, transcript: null, recordingUrl: null, endReason: null, setup, ...rest });
      server.calls = [made, ...server.calls];
      return jsonResponse(201, { call: made });
    }
    if (url.endsWith('/live')) return jsonResponse(200, server.live);
    const id = url.replace('/api/test-calls/', '');
    const found = server.calls.find((c) => c.id === id);
    if (!found) return jsonResponse(404, { error: 'nf', code: 'NOT_FOUND' });
    if (method === 'PATCH') {
      server.calls = server.calls.map((c) => (c.id === id ? { ...c, ...(body as object) } : c));
      return jsonResponse(200, { call: server.calls.find((c) => c.id === id) });
    }
    return jsonResponse(200, { call: found });
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

const promptBox = () => screen.getByLabelText('Prompt') as HTMLTextAreaElement;
const voiceButton = () => screen.getByRole('button', { name: /Change voice$/ });
async function chooseVoice(user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> {
  await user.click(voiceButton());
  const dialog = await screen.findByRole('dialog', { name: 'Select voice' });
  await user.click(within(dialog).getByRole('button', { name: new RegExp(`^Choose ${name.replace(/[()]/g, '\\$&')}`) }));
  await user.click(within(dialog).getByRole('button', { name: 'Use this voice' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

describe('TestCallsPage', () => {
  it('starts with the live prompt and the live voice', async () => {
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    expect(voiceButton()).toHaveTextContent('The live agent’s current voice');
  });

  it('the voice is chosen from a list where the starred voices come first, each with a play button', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.click(voiceButton());
    const dialog = await screen.findByRole('dialog', { name: 'Select voice' });
    const rows = within(within(dialog).getByRole('list', { name: 'Voices' })).getAllByRole('listitem');
    expect(rows).toHaveLength(32);
    expect(rows[0]).toHaveTextContent('The live agent’s current voice');
    expect(within(rows[0]!).queryByRole('button', { name: /^Play/ })).toBeNull();
    expect(rows[1]).toHaveTextContent('Siren');
    expect(within(rows[1]!).getByRole('button', { name: 'Choose Siren (Natural, Realistic and Conversational), starred' })).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('button', { name: 'Play Siren (Natural, Realistic and Conversational)' })).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: /^Play / })).toHaveLength(31);
  });

  it('play starts that voice\'s sample, a second voice takes over, and closing the list stops the sound', async () => {
    const played: string[] = [];
    const pause = vi.fn();
    class FakeAudio { src = ''; onended: (() => void) | null = null; onerror: (() => void) | null = null; play() { played.push(this.src); return Promise.resolve(); } pause() { pause(); } }
    vi.stubGlobal('Audio', FakeAudio);
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.click(voiceButton());
    const dialog = await screen.findByRole('dialog', { name: 'Select voice' });
    await user.click(within(dialog).getByRole('button', { name: 'Play Siren (Natural, Realistic and Conversational)' }));
    expect(played).toEqual(['/voices/siren.mp3']);
    expect(within(dialog).getByRole('button', { name: 'Pause Siren (Natural, Realistic and Conversational)' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Play Anya' }));
    expect(played).toEqual(['/voices/siren.mp3', '/voices/anya.mp3']);
    expect(within(dialog).getByRole('button', { name: 'Play Siren (Natural, Realistic and Conversational)' })).toBeInTheDocument();
    pause.mockClear();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(pause).toHaveBeenCalled();
  });

  it('a voice can be starred and unstarred right in the list, up to three, and the row stays where it is', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.click(voiceButton());
    const dialog = await screen.findByRole('dialog', { name: 'Select voice' });
    const order = () => within(within(dialog).getByRole('list', { name: 'Voices' })).getAllByRole('listitem').slice(0, 4).map((li) => li.textContent);
    const before = order();
    expect(within(dialog).getByRole('button', { name: 'Remove star from Siren (Natural, Realistic and Conversational)' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Star Anya' }));
    await waitFor(() => expect(server.picks).toEqual(['siren', 'anya']));
    expect(await within(dialog).findByRole('button', { name: 'Remove star from Anya' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Starred (2)' })).toBeInTheDocument();
    expect(order()).toEqual(before);
    await user.click(within(dialog).getByRole('button', { name: 'Star Jessica Anne Bogart (Chatty and Friendly)' }));
    await waitFor(() => expect(server.picks).toHaveLength(3));
    await user.click(within(dialog).getByRole('button', { name: 'Star Dakota (Engaging and Steady)' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('You can star up to 3 voices');
    expect(server.picks).toHaveLength(3);
    await user.click(within(dialog).getByRole('button', { name: 'Remove star from Anya' }));
    await waitFor(() => expect(server.picks).toEqual(['siren', 'jessica-anne-bogart']));
  });

  it('search and "Starred" narrow the list, and Cancel changes nothing', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.click(voiceButton());
    const dialog = await screen.findByRole('dialog', { name: 'Select voice' });
    const names = () => within(within(dialog).getByRole('list', { name: 'Voices' })).queryAllByRole('listitem').map((li) => li.textContent);
    await user.type(within(dialog).getByRole('searchbox', { name: 'Search voices' }), 'gossipy');
    expect(names()).toEqual([expect.stringContaining('Hope')]);
    await user.clear(within(dialog).getByRole('searchbox', { name: 'Search voices' }));
    await user.click(within(dialog).getByRole('button', { name: 'Starred (1)' }));
    expect(names()).toEqual([expect.stringContaining('Siren')]);
    await user.click(within(dialog).getByRole('button', { name: 'Choose Siren (Natural, Realistic and Conversational), starred' }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(voiceButton()).toHaveTextContent('The live agent’s current voice');
  });

  it('saves the chosen voice and edited prompt, joins the call, and shows End and Mute while it runs', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await chooseVoice(user, 'Siren (Natural, Realistic and Conversational)');
    expect(voiceButton()).toHaveTextContent('Siren');
    await user.type(promptBox(), ' Be brief.');
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(live.joined).toEqual(['new1']));
    expect(sent.find((s) => s.method === 'POST')!.body).toEqual({ voiceId: 'siren', prompt: 'You are Alex. Be brief.' });
    act(() => live.hooks!.onStatus('live'));
    expect(screen.getByText('You are on the call. Talk as a seller would.')).toBeInTheDocument();
    expect(promptBox()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Mute' }));
    expect(live.mute).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Unmute' }));
    expect(live.unmute).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'End call' }));
    expect(live.end).toHaveBeenCalledTimes(1);
    act(() => live.hooks!.onStatus('ended'));
    expect(await screen.findByRole('button', { name: 'Run test' })).toBeEnabled();
    expect(screen.getByText(/Call ended/)).toBeInTheDocument();
  });

  it('shows what is said while the call is going, keeps it after the call, and clears it for the next one', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    expect(screen.getByText('Start a voice call')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(live.hooks).not.toBeNull());
    act(() => live.hooks!.onStatus('live'));
    const transcript = screen.getByRole('log', { name: 'Live transcript' });
    expect(within(transcript).getByText('Waiting for the first words…')).toBeInTheDocument();
    // The page keeps asking the server, about once a second, and shows whatever it has heard so far.
    server.live = { lines: [{ role: 'agent', content: 'Hey, thanks for calling.' }], ended: false };
    expect(await within(transcript).findByText('Hey, thanks for calling.', {}, { timeout: 3_000 })).toBeInTheDocument();
    server.live = { lines: [{ role: 'agent', content: 'Hey, thanks for calling.' }, { role: 'user', content: 'I got your letter.' }], ended: false };
    expect(await within(transcript).findByText('I got your letter.', {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(within(transcript).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['AlexHey, thanks for calling.', 'YouI got your letter.']);
    expect(sent.filter((s) => s.url === '/api/test-calls/new1/live').length).toBeGreaterThan(1);
    server.live = { lines: [...server.live.lines, { role: 'agent', content: 'Bye now.' }], ended: true };
    act(() => live.hooks!.onStatus('ended'));
    expect(await screen.findByText('Bye now.', {}, { timeout: 3_000 })).toBeInTheDocument();
    server.live = { lines: [], ended: false };
    await user.click(screen.getByRole('button', { name: 'Run another test' }));
    await waitFor(() => expect(live.joined).toHaveLength(2));
    expect(screen.queryByText('I got your letter.')).toBeNull();
  }, 15_000);

  it('the live voice is sent as no voice at all', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(live.joined).toHaveLength(1));
    expect(sent.find((s) => s.method === 'POST')!.body).toEqual({ voiceId: null, prompt: 'You are Alex.' });
  });

  it('shows what went wrong on the call (a blocked microphone) and when the call cannot be saved', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(live.hooks).not.toBeNull());
    act(() => { live.hooks!.onError('The browser did not allow the microphone.'); live.hooks!.onStatus('ended'); });
    expect(screen.getByRole('alert')).toHaveTextContent('The browser did not allow the microphone.');
    expect(screen.queryByText(/Call ended/)).toBeNull();
    server.failCreate = true;
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/not set up yet/));
    expect(live.joined).toHaveLength(1);
  });

  it('says why and keeps Start off when test calls are not set up', async () => {
    server.setup = { ready: false, problem: 'Test calls are not set up yet: the Retell key has not been added.', livePrompt: null };
    renderWithProviders(<TestCallsPage open />);
    expect(await screen.findByRole('alert')).toHaveTextContent('the Retell key has not been added');
    expect(screen.getByRole('button', { name: 'Run test' })).toBeDisabled();
  });

  it('"Back to the live prompt" undoes the person\'s edits', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    expect(screen.queryByRole('button', { name: 'Back to the live prompt' })).toBeNull();
    await user.type(promptBox(), ' More.');
    await user.click(screen.getByRole('button', { name: 'Back to the live prompt' }));
    expect(promptBox().value).toBe('You are Alex.');
  });

  it('hangs up when the page is left mid-call', async () => {
    const user = userEvent.setup();
    const view = renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(live.joined).toHaveLength(1));
    view.unmount();
    expect(live.end).toHaveBeenCalledTimes(1);
  });
});

describe('TestCallsPage: who can use it', () => {
  it('when locked: the notice shows, nothing can be used, and nothing is asked of the server', async () => {
    renderWithProviders(<TestCallsPage open={false} />);
    expect(screen.getByText('Test calls is not open for your account yet.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/beta|coming out tonight/i);
    expect(voiceButton()).toBeDisabled();
    expect(screen.getByLabelText('Prompt')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Run test' })).toBeDisabled();
    expect(screen.queryByRole('table', { name: 'Test calls' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Everyone’s' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await new Promise((r) => setTimeout(r, 30));
    expect(sent).toEqual([]);
  });

  it('is open to everyone who is signed in, admin or not, with no notice', async () => {
    const member = renderWithProviders(<TestCallsPage />);
    expect(document.body).not.toHaveTextContent(/beta|coming out tonight|not open for your account/i);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    expect(voiceButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Run test' })).toBeEnabled();
    // Only an admin gets to see everyone's calls.
    expect(screen.queryByRole('button', { name: 'Everyone’s' })).toBeNull();
    member.unmount();
    renderWithProviders(<TestCallsPage />, { isAdmin: true });
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    expect(screen.getByRole('button', { name: 'Everyone’s' })).toBeInTheDocument();
  });

  it('says nothing about cost, price or minutes anywhere on the page, locked or open', async () => {
    const locked = renderWithProviders(<TestCallsPage open={false} />);
    expect(document.body.textContent).not.toMatch(/cost|price|paid|per minute|minutes|\$/i);
    locked.unmount();
    server.calls = [aCall()];
    renderWithProviders(<TestCallsPage open />, { isAdmin: true });
    await screen.findByRole('table', { name: 'Test calls' });
    expect(document.body.textContent).not.toMatch(/cost|price|paid|per minute|minutes|\$/i);
  });
});

describe('TestCallsPage: saved calls', () => {
  const firstRow = async () => within(await screen.findByRole('table', { name: 'Test calls' })).getAllByRole('row')[1]!;

  it('a saved call is a table row that opens a panel with its recording, transcript, prompt and notes, and the notes save', async () => {
    server.calls = [aCall()];
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    const row = await firstRow();
    expect(within(row).getAllByRole('cell').slice(1, 7).map((c) => c.textContent)).toEqual(['–', 'Live voice', '–', 'Finished', '1:05', 'You ended the call']);
    await user.click(within(row).getByRole('button', { name: /^Open the call from / }));
    const panel = await screen.findByRole('dialog', { name: /^Test call · / });
    expect(within(panel).getByLabelText('Call recording')).toHaveAttribute('src', 'https://rec/c1.wav');
    expect(within(panel).getByRole('list', { name: 'Transcript' })).toHaveTextContent('AlexHi, this is Alex.YouI want to sell.');
    expect(within(panel).getByText('Prompt used')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Save notes' })).toBeDisabled();
    await user.type(within(panel).getByLabelText('Your notes'), 'Too fast.');
    await user.click(within(panel).getByRole('button', { name: 'Save notes' }));
    await waitFor(() => expect(server.calls[0]!.notes).toBe('Too fast.'));
    expect(await within(panel).findByText('Saved')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Close call' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('only an admin gets "Everyone\'s", which names who made each call and shows their notes read-only', async () => {
    server.calls = [aCall({ id: 'c2', mine: false, by: 'Scott', userId: 'U2', voiceId: 'siren', notes: 'Sounded great.' })];
    const user = userEvent.setup();
    const view = renderWithProviders(<TestCallsPage open />);
    expect(await screen.findByText('You have not made a test call yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Everyone’s' })).toBeNull();
    view.unmount();
    renderWithProviders(<TestCallsPage open />, { isAdmin: true });
    await user.click(await screen.findByRole('button', { name: 'Everyone’s' }));
    const row = await firstRow();
    expect(within(row).getAllByRole('cell').slice(1, 6).map((c) => c.textContent)).toEqual(['Scott', '–', 'Siren (Natural, Realistic and Conversational)', '–', 'Finished']);
    await user.click(within(row).getByRole('button', { name: /by Scott$/ }));
    const panel = await screen.findByRole('dialog', { name: /^Test call · / });
    expect(within(panel).getByText('Sounded great.')).toBeInTheDocument();
    expect(within(panel).queryByLabelText('Your notes')).toBeNull();
  });

  it('an opened call that just ended is asked about until its recording arrives', async () => {
    server.calls = [aCall({ recordingUrl: null, transcript: null, durationMs: null, pending: true })];
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await user.click(within(await firstRow()).getByRole('button', { name: /^Open the call from / }));
    const panel = await screen.findByRole('dialog', { name: /^Test call · / });
    expect(within(panel).getByText('The recording is on its way…')).toBeInTheDocument();
    await waitFor(() => expect(sent.some((s) => s.url === '/api/test-calls/c1')).toBe(true));
    server.calls = [aCall()];
    await waitFor(() => expect(within(panel).getByLabelText('Call recording')).toBeInTheDocument(), { timeout: 8_000 });
  }, 12_000);
});

describe('TestCallsPage: saved setups and versions', () => {
  const setupButton = () => screen.getByRole('button', { name: /^Setup: / });
  const sentTo = (url: string, method: string) => sent.filter((s) => s.url === url && s.method === method);

  it('with no setup, says the prompt is not kept, and explains why an empty prompt cannot run', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    expect(setupButton()).toHaveAccessibleName('Setup: The live agent’s prompt. Change setup');
    expect(screen.getByText('Not saved: used for your next call only')).toBeInTheDocument();
    await user.clear(promptBox());
    expect(screen.getByText('Write a prompt to run a test: a call cannot start on an empty one.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run test' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save as a setup' })).toBeDisabled();
  });

  it('saves what is in the editor as a named setup, version 1, and opens it again after a reload', async () => {
    const user = userEvent.setup();
    const view = renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.type(promptBox(), ' Be warm.');
    await user.click(screen.getByRole('button', { name: 'Save as a setup' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save as a setup' });
    await user.type(within(dialog).getByLabelText('Name'), 'Warm opener');
    await user.click(within(dialog).getByRole('button', { name: 'Save setup' }));
    await waitFor(() => expect(setupButton()).toHaveAccessibleName('Setup: Warm opener. Change setup'));
    expect(sentTo('/api/test-setups', 'POST')[0]!.body).toEqual({ name: 'Warm opener', voiceId: null, prompt: 'You are Alex. Be warm.' });
    expect(screen.getByText('Version 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled();
    view.unmount();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex. Be warm.'));
    expect(setupButton()).toHaveAccessibleName('Setup: Warm opener. Change setup');
  });

  it('keeps what is typed in a setup, shows it as unsaved, and Save version makes the next version', async () => {
    server.setups = [aSetup()];
    localStorage.setItem('lead-specialist.test-calls.setup', 's1');
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex. Be warm.'));
    await user.type(promptBox(), ' Slow down.');
    expect(screen.getByText('Version 1 · unsaved changes')).toBeInTheDocument();
    // The typing reaches the server on its own, a moment later.
    await waitFor(() => expect(server.setups[0]!.prompt).toBe('You are Alex. Be warm. Slow down.'), { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Save version' }));
    await waitFor(() => expect(screen.getByText('Version 2')).toBeInTheDocument());
    expect(server.setups[0]!.versions.map((v) => v.prompt)).toEqual(['You are Alex. Be warm.', 'You are Alex. Be warm. Slow down.']);
  });

  it('goes back to an older version from the versions panel', async () => {
    const v1 = { number: 1, voiceId: 'siren', prompt: 'First draft.', createdAt: new Date().toISOString() };
    const v2 = { number: 2, voiceId: null, prompt: 'Second draft.', createdAt: new Date().toISOString() };
    server.setups = [aSetup({ version: 2, prompt: 'Second draft.', versions: [v1, v2] })];
    localStorage.setItem('lead-specialist.test-calls.setup', 's1');
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('Second draft.'));
    await user.click(screen.getByRole('button', { name: 'Versions' }));
    const panel = await screen.findByRole('dialog', { name: 'Warm opener' });
    expect(await within(panel).findByText('In the editor now')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Use version 1' }));
    await waitFor(() => expect(promptBox().value).toBe('First draft.'));
    expect(voiceButton()).toHaveAccessibleName(/Siren/);
    // Back on version 1, word for word: not "unsaved", and a call now would be recorded as version 1.
    expect(screen.getByText('Version 1 of 2')).toBeInTheDocument();
    expect(server.setups[0]!.versions).toHaveLength(2);
  });

  it('a call made in a setup sends anything typed first, and is listed with its setup and version', async () => {
    server.setups = [aSetup()];
    localStorage.setItem('lead-specialist.test-calls.setup', 's1');
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex. Be warm.'));
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await waitFor(() => expect(live.joined).toHaveLength(1));
    expect(sentTo('/api/test-calls', 'POST')[0]!.body).toEqual({ voiceId: null, prompt: 'You are Alex. Be warm.', setupId: 's1' });
    const table = await screen.findByRole('table', { name: 'Test calls' });
    expect(within(table).getByText('Warm opener · v1')).toBeInTheDocument();
  });

  it('switching back to the live prompt leaves the setup as it was', async () => {
    server.setups = [aSetup()];
    localStorage.setItem('lead-specialist.test-calls.setup', 's1');
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex. Be warm.'));
    await user.click(setupButton());
    await user.click(await screen.findByRole('menuitem', { name: /The live agent’s prompt/ }));
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.type(promptBox(), ' Extra.');
    await new Promise((r) => setTimeout(r, 900));
    expect(sentTo('/api/test-setups/s1', 'PATCH')).toEqual([]);
    expect(server.setups[0]!.prompt).toBe('You are Alex. Be warm.');
  });

  it('renames and deletes a setup from the versions panel', async () => {
    server.setups = [aSetup()];
    localStorage.setItem('lead-specialist.test-calls.setup', 's1');
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex. Be warm.'));
    await user.click(screen.getByRole('button', { name: 'Versions' }));
    let panel = await screen.findByRole('dialog', { name: 'Warm opener' });
    await user.clear(within(panel).getByLabelText('Name'));
    await user.type(within(panel).getByLabelText('Name'), 'Friendly');
    await user.click(within(panel).getByRole('button', { name: 'Rename' }));
    panel = await screen.findByRole('dialog', { name: 'Friendly' });
    await user.click(within(panel).getByRole('button', { name: 'Delete setup' }));
    await user.click(within(panel).getByRole('button', { name: 'Yes, delete it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(server.setups).toEqual([]);
    expect(setupButton()).toHaveAccessibleName('Setup: The live agent’s prompt. Change setup');
    expect(promptBox().value).toBe('You are Alex.');
  });
});

describe('TestCallsPage: when a save does not reach the server', () => {
  it('says so, will not save a version on top of it, and sends the typing once the server is back', async () => {
    server.setups = [aSetup()];
    localStorage.setItem('lead-specialist.test-calls.setup', 's1');
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex. Be warm.'));
    server.down = true;
    await user.type(promptBox(), ' More.');
    expect(await screen.findByText(/Your last changes did not save/, undefined, { timeout: 3000 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save version' }));
    expect(await screen.findByText(/have not reached the server, so this was not done/)).toBeInTheDocument();
    expect(server.setups[0]!.versions).toHaveLength(1);
    server.down = false;
    await user.click(screen.getByRole('button', { name: 'Save version' }));
    await waitFor(() => expect(screen.getByText('Version 2')).toBeInTheDocument());
    expect(server.setups[0]!.versions[1]!.prompt).toBe('You are Alex. Be warm. More.');
    expect(screen.queryByText(/Your last changes did not save/)).toBeNull();
  });

  it('does not load the last setup over something the person already typed', async () => {
    server.setups = [aSetup()];
    server.slowSetups = true;
    localStorage.setItem('lead-specialist.test-calls.setup', 's1');
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    await waitFor(() => expect(promptBox().value).toBe('You are Alex.'));
    await user.type(promptBox(), ' Mine.');
    server.release?.();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Setup: / })).toBeEnabled());
    await new Promise((r) => setTimeout(r, 50));
    expect(promptBox().value).toBe('You are Alex. Mine.');
  });
});

describe('TestCallsPage: rating calls', () => {
  it('one press rates a call, pressing it again clears it, and the list filters by rating and setup', async () => {
    server.calls = [
      aCall({ id: 'c1', setup: { id: 's1', name: 'Warm opener', version: 2 } }),
      aCall({ id: 'c2', rating: 'bad', createdAt: new Date(Date.now() - 60_000).toISOString() }),
    ];
    const user = userEvent.setup();
    renderWithProviders(<TestCallsPage open />);
    const table = await screen.findByRole('table', { name: 'Test calls' });
    const rows = () => within(table).getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(2);
    await user.click(within(rows()[0]!).getByRole('button', { name: /^Open the call from / }));
    const panel = await screen.findByRole('dialog', { name: /^Test call · / });
    const good = within(panel).getByRole('button', { name: 'Good call' });
    await user.click(good);
    await waitFor(() => expect(server.calls[0]!.rating).toBe('good'));
    await waitFor(() => expect(good).toHaveAttribute('aria-pressed', 'true'));
    await user.click(good);
    await waitFor(() => expect(server.calls[0]!.rating).toBeNull());
    await user.click(within(panel).getByRole('button', { name: 'Meh' }));
    await waitFor(() => expect(server.calls[0]!.rating).toBe('meh'));
    await user.click(within(panel).getByRole('button', { name: 'Close call' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const filters = screen.getByRole('group', { name: 'Show calls rated' });
    await user.click(within(filters).getByRole('button', { name: 'Only bad calls' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.getByText('Showing 1 of 2')).toBeInTheDocument();
    await user.click(within(filters).getByRole('button', { name: 'Only good calls' }));
    expect(await screen.findByText('No calls match these filters.')).toBeInTheDocument();
    await user.click(within(filters).getByRole('button', { name: 'All' }));
    await user.selectOptions(screen.getByLabelText('Setup'), 'Warm opener');
    // The table was taken away while nothing matched, so it is found afresh.
    const again = await screen.findByRole('table', { name: 'Test calls' });
    await waitFor(() => expect(within(again).getAllByRole('row').slice(1)).toHaveLength(1));
    expect(within(again).getByText('Warm opener · v2')).toBeInTheDocument();
  });
});
