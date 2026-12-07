import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password-hash.js';

describe('password hashing', () => {
  it('a hash verifies its own password and nothing else, and never contains it', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(hash).not.toContain('correct horse');
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('correct horse batterx', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('two hashes of one password differ (a fresh salt each time)', async () => {
    const [a, b] = await Promise.all([hashPassword('same password'), hashPassword('same password')]);
    expect(a).not.toBe(b);
    expect(await verifyPassword('same password', a)).toBe(true);
    expect(await verifyPassword('same password', b)).toBe(true);
  });

  it('many at once all finish, each with its own right answer', async () => {
    const hash = await hashPassword('queue me');
    const answers = await Promise.all(Array.from({ length: 8 }, (_, i) => verifyPassword(i % 2 === 0 ? 'queue me' : 'wrong', hash)));
    expect(answers).toEqual([true, false, true, false, true, false, true, false]);
  });

  it('a stored value that is not one of our hashes is a plain no, even with an absurd cost', async () => {
    for (const stored of ['', 'plaintext', 'bcrypt$10$abc$def', 'scrypt$0$8$1$c2FsdA$aGFzaA', 'scrypt$1073741824$8$1$c2FsdA$aGFzaA', 'scrypt$32768$8$1$$', 'scrypt$3$8$1$c2FsdA$aGFzaA']) {
      expect(await verifyPassword('anything', stored)).toBe(false);
    }
  });
});
