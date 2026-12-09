import { describe, expect, it, vi } from 'vitest';

vi.mock('retell-client-js-sdk', () => ({ RetellClient: class {} }));
import { loudnessScale } from './test-call-session';

describe('loudnessScale', () => {
  it('reads silence and line noise as quiet, and speech as loud, whatever the raw range', () => {
    for (const top of [0.08, 0.9]) {
      const scale = loudnessScale(() => 0);
      expect(scale(0)).toBe(0);
      expect(scale(0.002)).toBe(0);
      expect(scale(top)).toBe(1);
      expect(scale(top * 0.6)).toBeGreaterThan(0.4);
      expect(scale(top * 0.1)).toBe(0);
    }
  });
  it('forgets an old loud moment, so a quieter voice still registers later', () => {
    let now = 0;
    const scale = loudnessScale(() => now);
    scale(1);
    const soon = scale(0.2);
    now = 120_000;
    expect(scale(0.2)).toBeGreaterThan(soon);
  });
  it('stays between 0 and 1', () => {
    const scale = loudnessScale(() => 0);
    for (const raw of [0, 0.01, 0.5, 3, 0.2]) {
      const level = scale(raw);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
    }
  });
});
