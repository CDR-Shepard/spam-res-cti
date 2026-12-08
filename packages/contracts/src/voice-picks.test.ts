import { describe, expect, it } from 'vitest';
import { VoicePicksRequest } from './voice-picks.js';

describe('VoicePicksRequest', () => {
  it('takes up to three different voice ids, in order, and an empty list', () => {
    expect(VoicePicksRequest.parse({ picks: ['siren', 'hope-2', 'annie-beth'] })).toEqual({ picks: ['siren', 'hope-2', 'annie-beth'] });
    expect(VoicePicksRequest.parse({ picks: [] })).toEqual({ picks: [] });
  });
  it('refuses a fourth pick, a repeat, and anything that is not a voice id', () => {
    for (const picks of [['a', 'b', 'c', 'd'], ['hope', 'hope'], ['Hope'], ['hope 2'], ['<script>'], [''], ['-hope'], ['x'.repeat(41)], [7]]) {
      expect(VoicePicksRequest.safeParse({ picks }).success).toBe(false);
    }
    expect(VoicePicksRequest.safeParse({}).success).toBe(false);
  });
});
