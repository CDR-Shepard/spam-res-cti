import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestCallPanel, type TestCallPanelProps } from './test-call-panel';

const base: TestCallPanelProps = { phase: 'idle', canStart: true, muted: false, lines: [], wordsUnavailable: false, problem: '', onStart: () => {}, onEnd: () => {}, onToggleMute: () => {} };
const orb = (container: HTMLElement) => container.querySelector('[data-orb]')?.getAttribute('data-orb');

describe('TestCallPanel orb', () => {
  afterEach(() => vi.useRealTimers());

  it('rests before a call and says it is connecting while the call is set up', () => {
    const { container, rerender } = render(<TestCallPanel {...base} />);
    expect(orb(container)).toBe('idle');
    rerender(<TestCallPanel {...base} phase="connecting" />);
    expect(orb(container)).toBe('idle');
    expect(screen.getByText('Connecting…')).toBeInTheDocument();
  });

  it('stirs while Alex has new words, then goes back to listening', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<TestCallPanel {...base} phase="live" />);
    expect(orb(container)).toBe('listening');
    rerender(<TestCallPanel {...base} phase="live" lines={[{ role: 'agent', content: 'Thanks for calling' }]} />);
    expect(orb(container)).toBe('talking');
    expect(screen.getByText('Alex is talking')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1000); });
    rerender(<TestCallPanel {...base} phase="live" lines={[{ role: 'agent', content: 'Thanks for calling Superior' }]} />);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(orb(container)).toBe('talking');
    act(() => { vi.advanceTimersByTime(700); });
    expect(orb(container)).toBe('listening');
  });

  it('goes by the sound of the call when it can be read, ahead of the words', () => {
    vi.useFakeTimers();
    let loud = 0;
    const voiceLevel = () => loud;
    // The words say Alex spoke last, but the call is silent: the sound wins.
    const lines = [{ role: 'agent' as const, content: 'Hello' }];
    const { container } = render(<TestCallPanel {...base} phase="live" lines={lines} voiceLevel={voiceLevel} />);
    act(() => { vi.advanceTimersByTime(600); });
    expect(orb(container)).toBe('listening');
    loud = 0.7;
    act(() => { vi.advanceTimersByTime(100); });
    expect(orb(container)).toBe('talking');
    // A gap between words is not the end of the sentence.
    loud = 0;
    act(() => { vi.advanceTimersByTime(250); });
    expect(orb(container)).toBe('talking');
    act(() => { vi.advanceTimersByTime(400); });
    expect(orb(container)).toBe('listening');
  });

  it('falls back to the words when the sound cannot be read', () => {
    const { container } = render(<TestCallPanel {...base} phase="live" lines={[{ role: 'agent', content: 'Hello' }]} voiceLevel={() => null} />);
    expect(orb(container)).toBe('talking');
  });

  it('listens while the caller is the one speaking, and shows no orb once the call has ended', () => {
    const lines = [{ role: 'agent' as const, content: 'Hello' }, { role: 'user' as const, content: 'Hi there' }];
    const { container, rerender } = render(<TestCallPanel {...base} phase="live" lines={lines} />);
    expect(orb(container)).toBe('listening');
    rerender(<TestCallPanel {...base} phase="ended" lines={lines} />);
    expect(container.querySelector('[data-orb]')).toBeNull();
  });
});
