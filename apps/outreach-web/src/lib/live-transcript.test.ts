import { describe, expect, it } from 'vitest';
import { mergeLiveLines, spokenLines, type LiveLine } from './live-transcript';

const agent = (content: string): LiveLine => ({ role: 'agent', content });
const user = (content: string): LiveLine => ({ role: 'user', content });

describe('spokenLines', () => {
  it('keeps what Alex and the caller said, and drops tool lines and empty ones', () => {
    const raw = [
      { role: 'agent', content: 'Hi, this is Alex.' },
      { role: 'tool_call_invocation', name: 'end_call', arguments: '{}' },
      { role: 'user', content: '   ' },
      { role: 'user', content: 'I want to sell.' },
      null,
      { role: 'agent', content: 42 },
    ];
    expect(spokenLines(raw)).toEqual([agent('Hi, this is Alex.'), user('I want to sell.')]);
  });
  it('gives nothing for something that is not a list', () => {
    expect(spokenLines(undefined)).toEqual([]);
    expect(spokenLines('x')).toEqual([]);
  });
});

describe('mergeLiveLines', () => {
  it('a first update is the transcript', () => {
    expect(mergeLiveLines([], [agent('Hi')])).toEqual([agent('Hi')]);
  });
  it('a line that is still being spoken grows in place', () => {
    const next = mergeLiveLines([agent('Hi, this')], [agent('Hi, this is Alex.')]);
    expect(next).toEqual([agent('Hi, this is Alex.')]);
  });
  it('a full transcript sent again replaces rather than repeats', () => {
    const prev = [agent('Hi.'), user('Hello')];
    expect(mergeLiveLines(prev, [agent('Hi.'), user('Hello there.'), agent('How can I help?')]))
      .toEqual([agent('Hi.'), user('Hello there.'), agent('How can I help?')]);
  });
  it('when only the last few lines are sent, the earlier ones are kept', () => {
    const prev = [agent('one'), user('two'), agent('three'), user('four')];
    const next = mergeLiveLines(prev, [agent('three'), user('four and more'), agent('five')]);
    expect(next).toEqual([agent('one'), user('two'), agent('three'), user('four and more'), agent('five')]);
  });
  it('the same short answer twice in a row stays twice', () => {
    const prev = [agent('Ready?'), user('Yes.'), agent('Sure?'), user('Yes.')];
    const next = mergeLiveLines(prev, [agent('Sure?'), user('Yes.'), agent('Great.')]);
    expect(next).toEqual([agent('Ready?'), user('Yes.'), agent('Sure?'), user('Yes.'), agent('Great.')]);
  });
  it('a whole transcript with an earlier line reworded replaces what was known, with nothing shown twice', () => {
    const prev = [agent('Hi.'), user('I got your leather'), agent('Great.'), user('Yes')];
    const whole = [agent('Hi.'), user('I got your letter.'), agent('Great.'), user('Yes'), agent('When?')];
    expect(mergeLiveLines(prev, whole)).toEqual(whole);
  });
  it('the last few lines with one reworded still land in place', () => {
    const prev = [agent('one'), user('two'), agent('three'), user('for'), agent('five')];
    const next = mergeLiveLines(prev, [user('four'), agent('five'), user('six')]);
    expect(next).toEqual([agent('one'), user('two'), agent('three'), user('four'), agent('five'), user('six')]);
  });
  it('a line Alex was cut off in gets shorter in place', () => {
    const prev = [agent('one'), user('two'), agent('We buy houses in any condition and'), user('wait')];
    const next = mergeLiveLines(prev, [agent('We buy houses'), user('wait, how much?')]);
    expect(next).toEqual([agent('one'), user('two'), agent('We buy houses'), user('wait, how much?')]);
  });
  it('a few new lines that match nothing known are added at the end', () => {
    const prev = [agent('one'), user('two'), agent('three')];
    expect(mergeLiveLines(prev, [user('four'), agent('five')])).toEqual([...prev, user('four'), agent('five')]);
  });
  it('an empty update changes nothing, and the earlier list is never altered', () => {
    const prev = [agent('one')];
    expect(mergeLiveLines(prev, [])).toBe(prev);
    const longer = [agent('one'), user('two'), agent('three')];
    mergeLiveLines(longer, [agent('three and more')]);
    expect(longer).toEqual([agent('one'), user('two'), agent('three')]);
  });
});
