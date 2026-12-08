import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/render';
import type { StubCall } from '../test/stub-api';
import { voiceLabel, VOICES } from '../lib/voice-picker';

/** The full label of a voice, by its id: what its buttons, the picks and the message call it. */
const L = (id: string): string => voiceLabel(VOICES.find((v) => v.id === id)!);
import { VoicePickerPage } from './voice-picker-page';

let play: ReturnType<typeof vi.fn<() => Promise<void>>>;
let pause: ReturnType<typeof vi.fn<() => void>>;

/** A tiny stand-in for the picks API: it remembers what was saved, like the real one. */
interface FakeServer { picks: string[]; everyone: unknown[]; failSave: boolean; failLoad: boolean }
let server: FakeServer;
let calls: StubCall[];
const puts = (): unknown[] => calls.filter((c) => c.method === 'PUT').map((c) => (c.body as { picks: string[] }).picks);
const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  play = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  pause = vi.fn<() => void>();
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(play);
  vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
  server = { picks: [], everyone: [], failSave: false, failLoad: false };
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input).replace(/^https?:\/\/[^/]+/, '');
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url === '/api/voice-picks/everyone') return jsonResponse(200, { people: server.everyone });
    if (url !== '/api/voice-picks') return jsonResponse(404, { error: 'nf', code: 'NOT_FOUND' });
    if (method === 'GET') return server.failLoad ? jsonResponse(500, { error: 'boom', code: 'INTERNAL' }) : jsonResponse(200, { picks: server.picks });
    if (server.failSave) return jsonResponse(500, { error: 'boom', code: 'INTERNAL' });
    server.picks = (body as { picks: string[] }).picks;
    return jsonResponse(200, { picks: server.picks });
  }));
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('VoicePickerPage', () => {
  it('lists all 31 voices, each with its own play button and pick button, even where first names repeat', () => {
    renderWithProviders(<VoicePickerPage />);
    expect(VOICES).toHaveLength(31);
    expect(new Set(VOICES.map(voiceLabel)).size).toBe(31);
    for (const voice of VOICES) {
      expect(screen.getByRole('button', { name: `Play ${voiceLabel(voice)}` })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Pick ${voiceLabel(voice)}` })).toBeInTheDocument();
    }
  });

  it('plays the clip for the voice that was pressed, and pauses it on a second press', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: `Play ${L('hope')}` }));
    expect(play).toHaveBeenCalledTimes(1);
    const audio = document.querySelector('audio')!;
    expect(audio.getAttribute('src')).toBe('/voices/hope.mp3');
    await user.click(screen.getByRole('button', { name: `Pause ${L('hope')}` }));
    expect(pause).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: `Play ${L('hope')}` })).toBeInTheDocument();
  });

  it('tells the listener when a clip will not play', async () => {
    play.mockRejectedValueOnce(new Error('blocked'));
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: `Play ${L('jessica')}` }));
    expect(await screen.findByText('That clip would not play. Press play again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Play ${L('jessica')}` })).toBeInTheDocument();
  });

  it('keeps the second voice playing when the first clip is cut off by the switch', async () => {
    let rejectFirst: (reason: Error) => void = () => {};
    play.mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectFirst = reject; }));
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: `Play ${L('jessica')}` }));
    await user.click(screen.getByRole('button', { name: `Play ${L('chrissy')}` }));
    await act(async () => { rejectFirst(new DOMException('interrupted by a new load', 'AbortError')); });
    expect(screen.getByRole('button', { name: `Pause ${L('chrissy')}` })).toBeInTheDocument();
    expect(screen.queryByText('That clip would not play. Press play again.')).not.toBeInTheDocument();
  });

  it('shows no error when a clip that is still loading is paused', async () => {
    let rejectFirst: (reason: Error) => void = () => {};
    play.mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectFirst = reject; }));
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: `Play ${L('jessica')}` }));
    await user.click(screen.getByRole('button', { name: `Pause ${L('jessica')}` }));
    await act(async () => { rejectFirst(new DOMException('interrupted by pause', 'AbortError')); });
    expect(screen.getByRole('button', { name: `Play ${L('jessica')}` })).toBeInTheDocument();
    expect(screen.queryByText('That clip would not play. Press play again.')).not.toBeInTheDocument();
  });

  it('saves each star to the server as it is made, in the order chosen, and lets one be removed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    const picks = screen.getByRole('region', { name: 'Your picks' });
    expect(await within(picks).findByText('None yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Pick ${L('siren')}` }));
    await user.click(screen.getByRole('button', { name: `Pick ${L('jessica')}` }));
    expect(within(picks).getByText(`1. ${L('siren')}`)).toBeInTheDocument();
    expect(within(picks).getByText(`2. ${L('jessica')}`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Remove ${L('siren')}` }));
    expect(within(picks).getByText(`1. ${L('jessica')}`)).toBeInTheDocument();
    expect(within(picks).queryByText(/Siren/)).not.toBeInTheDocument();
    await waitFor(() => expect(puts()).toEqual([['siren'], ['siren', 'jessica'], ['jessica']]));
    expect(await within(picks).findByText('Saved')).toBeInTheDocument();
  });

  it('shows the stars the server already holds for this person, and ignores a voice the page no longer lists', async () => {
    server.picks = ['lauren', 'not-a-voice', 'eryn-2'];
    renderWithProviders(<VoicePickerPage />);
    const picks = screen.getByRole('region', { name: 'Your picks' });
    expect(await within(picks).findByText(`1. ${L('lauren')}`)).toBeInTheDocument();
    expect(within(picks).getByText(`2. ${L('eryn-2')}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Remove ${L('lauren')}` })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.length).toBe(0);
  });

  it('stops at three picks and says why, without asking the server', async () => {
    const user = userEvent.setup();
    server.picks = ['jessica', 'dakota', 'hope'];
    renderWithProviders(<VoicePickerPage />);
    await screen.findByRole('button', { name: `Remove ${L('hope')}` });
    await user.click(screen.getByRole('button', { name: `Pick ${L('zuri')}` }));
    expect(screen.getByText('You can pick up to three. Remove one to add another.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Pick ${L('zuri')}` })).toHaveAttribute('aria-pressed', 'false');
    expect(puts()).toEqual([]);
  });

  it('takes a star back and says so when the server does not save it', async () => {
    const user = userEvent.setup();
    server.failSave = true;
    renderWithProviders(<VoicePickerPage />);
    const picks = screen.getByRole('region', { name: 'Your picks' });
    await within(picks).findByText('None yet');
    await user.click(screen.getByRole('button', { name: `Pick ${L('ava')}` }));
    expect(await screen.findByText('That star did not save. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Pick ${L('ava')}` })).toHaveAttribute('aria-pressed', 'false');
    expect(within(picks).getByText('None yet')).toBeInTheDocument();
  });

  it('does not let anyone star while their picks cannot be loaded, so nothing saved is overwritten', async () => {
    server.failLoad = true;
    renderWithProviders(<VoicePickerPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Your picks could not be loaded. Reload the page to star voices.');
    expect(screen.getByRole('button', { name: `Pick ${L('ava')}` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `Play ${L('ava')}` })).toBeEnabled();
  });

  it('has no copy button: nobody has to send their picks anywhere', async () => {
    renderWithProviders(<VoicePickerPage />);
    await screen.findByText('None yet');
    expect(screen.queryByRole('button', { name: /copy/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('VoicePickerPage: everyone\'s picks', () => {
  const everyone = [
    { userId: 'U2', email: 'erick@gg.co', displayName: 'Erick', picks: ['siren', 'hope-2'] },
    { userId: 'U3', email: 'scott@gg.co', displayName: null, picks: ['hope-2', 'gone-voice'] },
  ];

  it('an admin sees which voices are ahead and who starred which', async () => {
    server.everyone = everyone;
    renderWithProviders(<VoicePickerPage />, { isAdmin: true });
    const tally = await screen.findByRole('list', { name: 'Most starred voices' });
    expect(within(tally).getAllByRole('listitem').map((li) => li.textContent)).toEqual([`${L('hope-2')}2 stars`, `${L('siren')}1 star`, 'gone-voice1 star']);
    const table = screen.getByRole('table', { name: 'Who starred which' });
    const rows = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(rows).toEqual([[`Erickerick@gg.co`, `${L('siren')}, ${L('hope-2')}`], ['scott@gg.co', `${L('hope-2')}, gone-voice`]]);
  });

  it('says so when nobody has starred anything yet', async () => {
    renderWithProviders(<VoicePickerPage />, { isAdmin: true });
    expect(await screen.findByText('Nobody has starred a voice yet.')).toBeInTheDocument();
  });

  it('someone who is not an admin sees no list and never asks for it', async () => {
    server.everyone = everyone;
    renderWithProviders(<VoicePickerPage />);
    await screen.findByText('None yet');
    expect(screen.queryByText('Everyone’s picks')).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/voice-picks/everyone')).toBe(false);
  });
});
