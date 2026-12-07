import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/render';
import { VOICES } from '../lib/voice-picker';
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
  it('lists all 30 voices, each with a play button and a pick button', () => {
    renderWithProviders(<VoicePickerPage />);
    expect(VOICES).toHaveLength(30);
    for (const voice of VOICES) {
      expect(screen.getByRole('button', { name: `Play ${voice.name}` })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Pick ${voice.name}` })).toBeInTheDocument();
    }
  });

  it('plays the clip for the voice that was pressed, and pauses it on a second press', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: 'Play Grace' }));
    expect(play).toHaveBeenCalledTimes(1);
    const audio = document.querySelector('audio')!;
    expect(audio.getAttribute('src')).toBe('/voices/grace.mp3');
    await user.click(screen.getByRole('button', { name: 'Pause Grace' }));
    expect(pause).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Play Grace' })).toBeInTheDocument();
  });

  it('tells the listener when a clip will not play', async () => {
    play.mockRejectedValueOnce(new Error('blocked'));
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: 'Play Anna' }));
    expect(await screen.findByText('That clip would not play. Press play again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play Anna' })).toBeInTheDocument();
  });

  it('keeps the second voice playing when the first clip is cut off by the switch', async () => {
    let rejectFirst: (reason: Error) => void = () => {};
    play.mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectFirst = reject; }));
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: 'Play Anna' }));
    await user.click(screen.getByRole('button', { name: 'Play Brynne' }));
    await act(async () => { rejectFirst(new DOMException('interrupted by a new load', 'AbortError')); });
    expect(screen.getByRole('button', { name: 'Pause Brynne' })).toBeInTheDocument();
    expect(screen.queryByText('That clip would not play. Press play again.')).not.toBeInTheDocument();
  });

  it('shows no error when a clip that is still loading is paused', async () => {
    let rejectFirst: (reason: Error) => void = () => {};
    play.mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectFirst = reject; }));
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: 'Play Anna' }));
    await user.click(screen.getByRole('button', { name: 'Pause Anna' }));
    await act(async () => { rejectFirst(new DOMException('interrupted by pause', 'AbortError')); });
    expect(screen.getByRole('button', { name: 'Play Anna' })).toBeInTheDocument();
    expect(screen.queryByText('That clip would not play. Press play again.')).not.toBeInTheDocument();
  });

  it('keeps picks in the order chosen and lets one be removed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    const picks = screen.getByRole('region', { name: 'Your picks' });
    expect(within(picks).getByText('None yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pick Siren' }));
    await user.click(screen.getByRole('button', { name: 'Pick Anna' }));
    expect(within(picks).getByText('1. Siren')).toBeInTheDocument();
    expect(within(picks).getByText('2. Anna')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove Siren' }));
    expect(within(picks).getByText('1. Anna')).toBeInTheDocument();
    expect(within(picks).queryByText(/Siren/)).not.toBeInTheDocument();
  });

  it('stops at three picks and says why', async () => {
    const user = userEvent.setup();
    renderWithProviders(<VoicePickerPage />);
    for (const name of ['Anna', 'Cleo', 'Grace']) await user.click(screen.getByRole('button', { name: `Pick ${name}` }));
    await user.click(screen.getByRole('button', { name: 'Pick Zuri' }));
    expect(screen.getByText('You can pick up to three. Remove one to add another.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pick Zuri' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('remembers picks on this device and ignores saved names it does not know', () => {
    localStorage.setItem('lead-specialist-voice-picks-v1', JSON.stringify(['kate', 'not-a-voice', 'mia']));
    renderWithProviders(<VoicePickerPage />);
    const picks = screen.getByRole('region', { name: 'Your picks' });
    expect(within(picks).getByText('1. Kate')).toBeInTheDocument();
    expect(within(picks).getByText('2. Mia')).toBeInTheDocument();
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
    await user.click(screen.getByRole('button', { name: 'Pick Grace' }));
    await user.click(screen.getByRole('button', { name: 'Pick Nia' }));
    await user.click(screen.getByRole('button', { name: 'Copy my picks' }));
    const line = 'My favorite voices for Alex: 1. Grace, 2. Nia';
    expect(writeText).toHaveBeenCalledWith(line);
    expect(screen.getByRole('textbox', { name: 'Your picks as a message' })).toHaveValue(line);
    expect(await screen.findByText('Copied. Paste it in a text or chat to send your picks.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('asks the listener to copy by hand when the clipboard is refused', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    renderWithProviders(<VoicePickerPage />);
    await user.click(screen.getByRole('button', { name: 'Pick Grace' }));
    await user.click(screen.getByRole('button', { name: 'Copy my picks' }));
    expect(await screen.findByText('Select the text above, copy it, and send it over.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
