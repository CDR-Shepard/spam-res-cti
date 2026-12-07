import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/render';
import { voiceLabel, VOICES } from '../lib/voice-picker';

/** The full label of a voice, by its id: what its buttons, the picks and the message call it. */
const L = (id: string): string => voiceLabel(VOICES.find((v) => v.id === id)!);
import { VoicePickerPage } from './voice-picker-page';

let play: ReturnType<typeof vi.fn<() => Promise<void>>>;
let pause: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  play = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  pause = vi.fn<() => void>();
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(play);
  vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
});

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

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

  it('keeps picks in the order chosen and lets one be removed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    const picks = screen.getByRole('region', { name: 'Your picks' });
    expect(within(picks).getByText('None yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Pick ${L('siren')}` }));
    await user.click(screen.getByRole('button', { name: `Pick ${L('jessica')}` }));
    expect(within(picks).getByText(`1. ${L('siren')}`)).toBeInTheDocument();
    expect(within(picks).getByText(`2. ${L('jessica')}`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Remove ${L('siren')}` }));
    expect(within(picks).getByText(`1. ${L('jessica')}`)).toBeInTheDocument();
    expect(within(picks).queryByText(/Siren/)).not.toBeInTheDocument();
  });

  it('stops at three picks and says why', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    for (const id of ['jessica', 'dakota', 'hope']) await user.click(screen.getByRole('button', { name: `Pick ${L(id)}` }));
    await user.click(screen.getByRole('button', { name: `Pick ${L('zuri')}` }));
    expect(screen.getByText('You can pick up to three. Remove one to add another.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Pick ${L('zuri')}` })).toHaveAttribute('aria-pressed', 'false');
  });

  it('remembers picks on this device and ignores saved names it does not know', () => {
    localStorage.setItem('lead-specialist-voice-picks-v1', JSON.stringify(['lauren', 'not-a-voice', 'eryn-2']));
    renderWithProviders(<VoicePickerPage />);
    const picks = screen.getByRole('region', { name: 'Your picks' });
    expect(within(picks).getByText(`1. ${L('lauren')}`)).toBeInTheDocument();
    expect(within(picks).getByText(`2. ${L('eryn-2')}`)).toBeInTheDocument();
  });

  it('starts with no picks when what was saved is not readable', () => {
    localStorage.setItem('lead-specialist-voice-picks-v1', '{broken');
    renderWithProviders(<VoicePickerPage />);
    expect(within(screen.getByRole('region', { name: 'Your picks' })).getByText('None yet')).toBeInTheDocument();
  });

  it('copies the picks as one line to send, and shows the line', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    renderWithProviders(<VoicePickerPage />);
    expect(screen.getByRole('button', { name: 'Copy my picks' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: `Pick ${L('hope')}` }));
    await user.click(screen.getByRole('button', { name: `Pick ${L('ava')}` }));
    await user.click(screen.getByRole('button', { name: 'Copy my picks' }));
    const line = `My favorite voices for Alex: 1. ${L('hope')}, 2. ${L('ava')}`;
    expect(writeText).toHaveBeenCalledWith(line);
    expect(screen.getByRole('textbox', { name: 'Your picks as a message' })).toHaveValue(line);
    expect(await screen.findByText('Copied. Paste it in a text or chat to send your picks.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('asks the listener to copy by hand when the clipboard is refused', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: `Pick ${L('hope')}` }));
    await user.click(screen.getByRole('button', { name: 'Copy my picks' }));
    expect(await screen.findByText('Select the text above, copy it, and send it over.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
