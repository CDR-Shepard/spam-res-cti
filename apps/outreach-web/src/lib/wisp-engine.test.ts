import { describe, expect, it } from 'vitest';
import { attachWisp, cropRect, voiceLevel, wispView } from './wisp-engine';

describe('voiceLevel', () => {
  it('is nearly still at rest, a quiet breath while listening and loudest while talking', () => {
    const peak = (mode: 'idle' | 'listen' | 'talk') => Math.max(...Array.from({ length: 400 }, (_, i) => voiceLevel(mode, i / 40)));
    expect(peak('idle')).toBeLessThan(0.1);
    expect(peak('listen')).toBeGreaterThan(peak('idle'));
    expect(peak('listen')).toBeLessThan(0.3);
    expect(peak('talk')).toBeGreaterThan(0.8);
  });
  it('stays between 0 and 1', () => {
    for (let i = 0; i < 400; i++) for (const mode of ['idle', 'listen', 'talk'] as const) {
      const level = voiceLevel(mode, i / 13);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
    }
  });
});

describe('cropRect', () => {
  it('keeps the element shape and stays inside the picture', () => {
    for (const [w, h] of [[300, 60], [40, 40], [6, 64], [2000, 20]] as const) {
      for (let seed = 0; seed < 8; seed++) {
        const { sx, sy, sw, sh } = cropRect(w, h, wispView(seed, 0.45));
        expect(sx).toBeGreaterThanOrEqual(0);
        expect(sy).toBeGreaterThanOrEqual(0);
        expect(sx + sw).toBeLessThanOrEqual(640 + 1e-6);
        expect(sy + sh).toBeLessThanOrEqual(400 + 1e-6);
        if (sw < 640) expect(sw / sh).toBeCloseTo(w / h, 5);
      }
    }
  });
  it('gives different seeds different patches', () => {
    expect(cropRect(100, 100, wispView(1, 0.45))).not.toEqual(cropRect(100, 100, wispView(2, 0.45)));
  });
});

describe('attachWisp', () => {
  it('does nothing where there is no WebGL', () => {
    const detach = attachWisp(document.createElement('canvas'), wispView(0, 0.5));
    expect(() => detach()).not.toThrow();
  });
});
