import { describe, expect, it } from 'vitest';
import { liveCallErrorWords } from './test-call-session';
import { durationWords, endWords } from './test-calls';


describe('test call words', () => {
  it('writes lengths as minutes:seconds and end reasons in plain words', () => {
    expect(durationWords(65_400)).toBe('1:05');
    expect(durationWords(null)).toBe('');
    expect(endWords('user_hangup')).toBe('You ended the call');
    expect(endWords('dial_no_answer')).toBe('dial no answer');
    expect(endWords(null)).toBe('');
  });

  it('names a blocked microphone, passes a short message through, and replaces anything else', () => {
    const denied = Object.assign(new Error('x'), { name: 'NotAllowedError' });
    expect(liveCallErrorWords(denied)).toMatch(/did not allow the microphone/);
    expect(liveCallErrorWords(new Error('Retell did not go through with that. Try again.'))).toBe('Retell did not go through with that. Try again.');
    expect(liveCallErrorWords(new Error('Try again in a minute.'))).toBe('The call could not connect. Start again.');
    expect(liveCallErrorWords(new Error('No valid payment method.'))).toBe('The call could not connect. Start again.');
    expect(liveCallErrorWords('nope')).toBe('The call could not connect. Start again.');
    expect(liveCallErrorWords(new Error('y'.repeat(300)))).toBe('The call could not connect. Start again.');
  });
});
